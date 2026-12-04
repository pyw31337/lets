# ingest-kit — 법률·보험 원본 대량 수집 (맥미니 + 아이맥 동시 가동)

## 구조
- **작업 큐**: Cloudflare D1 `lets-ingest` (jobs / workers / docs). 기기가 가져갈 때 임대(15분)를 걸어 서로 겹치지 않고, 기기가 꺼지면 임대가 만료되어 남은 기기가 이어받는다. → 맥미니가 꺼지고 아이맥만 남아도 같은 명령으로 계속된다.
- **원본 파일**(PDF 등): 외장하드 `LETS_DATA_VAULT/services/letsinsu|letslaw/raw/<sha256 앞2자리>/<sha256>.<확장자>` (같은 파일은 한 번만 저장). R2 에는 올리지 않는다.
- **텍스트**: PDF 는 `pdftotext`/`pypdf`, 스캔본은 Apple Vision OCR(맥 전용, ko-KR·accurate). 결과는 gz JSON 으로 R2 `letsinsu-text` / `letslaw-text` 에 저장, 색인 행은 D1 `docs`.
- **무료 한도**: R2 무료는 계정 전체 월 10GB 저장·Class A 100만·Class B 1,000만 요청(버킷별이 아님, 기존 버킷과 합산). 텍스트만 gzip 하면 보험 약관 6.5만 건≈수 GB, 법령·판례 전량≈1~3GB 로 들어가지만 **약관이 예상보다 크면 10GB 를 넘을 수 있으니 `status` 의 글자 수로 점검**한다. 넘으면 GB당 월 $0.015.

## 환경변수 (두 맥 모두, 값은 직접 입력 — 저장소에 올리지 말 것)
```
export CF_ACCOUNT_ID=...            # Cloudflare 계정 ID
export CF_API_TOKEN=...             # D1 편집 권한 토큰
export R2_ACCESS_KEY_ID=...         # R2 API 토큰(Object Read & Write, 두 버킷)
export R2_SECRET_ACCESS_KEY=...
export LAW_OC=...                   # 국가법령정보센터 OC
brew install poppler; pip3 install boto3 pypdf
```

## 사용
```
python3 ingest.py probe law          # (1회) 법령 API 응답 구조 점검 — 결과를 확인한 뒤 진행
python3 ingest.py seed law           # (1회) 목록 작업 생성
python3 ingest.py seed insu          # (1회) 보험사 공시 페이지 + 후보 링크
python3 ingest.py run law --forever  # 두 맥에서 동시에
python3 ingest.py run insu --forever
python3 ingest.py status             # 큐 현황·워커 상태
```
`--delay` 로 요청 간격(기본 0.3초)을 조절한다. 두 대가 돌면 요청률이 두 배이므로 사이트 부하에 주의.
상시 실행: `launchd/com.lets.ingest.plist`(예시)를 `~/Library/LaunchAgents/` 에 복사해 로그인 시 자동 시작.

## 보험 목록(협회 공시)
보험사별 사이트는 JS/API 라서 정적 수집이 안 된다. 생명보험협회·손해보험협회 상품공시가 전 보험사 상품·판매기간별 약관을 한곳에서 보여주므로 그쪽 어댑터가 다음 단계다.
`python3 insu_probe.py <공시 URL>` 이 페이지가 부르는 JSON/파일 주소를 모아 출력한다(맥에서 실행 후 결과 공유).
