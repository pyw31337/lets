# 로컬 우선 수집·동기화 인계 문서 (2026-12-05)

모든 에이전트(Claude · Codex · Gemini · Antigravity)가 수집·분석 파이프라인을 만들거나 고치기 전에 읽는 문서입니다. 규칙 원문은 각 저장소 `CLAUDE.md`/`AGENTS.md` 의 **RULE #79**.

## 1. 왜 바꿨나 (사고 요약)
- 렛츠로·렛츠인슈 수집기(iMac launchd 4개: law1~3, insu1)가 **D1을 작업 큐로** 썼다. 파일 하나를 받을 때마다 큐 조회(claim)·완료(done)·실패(fail)·heartbeat 가 D1을 거쳤고, 워커 4개가 하루 무료 읽기 한도(500만 행)를 소진했다.
- 한도가 차면 시작 시 쿼리(`ensure_indexes`)부터 `D1 HTTP 400 code 7500` 으로 프로세스가 죽어 **파일 다운로드 자체가 멈췄다**. 수집 대상 사이트가 막힌 것이 아니라 큐가 외부 서비스에 있었기 때문이다.

## 2. 현재 구조 (ingest-kit, `lets/packages/ingest-kit`)
```
iMac 수집 워커 서비스별 1개 → 내장 SSD SQLite 큐
                           └→ UUID로 확인한 외장 볼트의 서비스별 원본 및 압축 결과
매시 25분 백업 → 외장 볼트 queue_backup/<svc>.sqlite
09:15 · 15:15 · 21:15 KST 발행 → 큐 백업 → 완료 유닛의 R2 gzip → D1 색인
```

운영 설정은 INGEST_VAULT_ROOT와 INGEST_VAULT_UUID를 지정합니다. 외장 볼트 경로 또는 UUID가 달라지면 작업을 보류합니다. 법제처 JSON 원본은 원본 바이트 기준 SHA-256과 무손실 gzip으로 보관합니다. 보험 약관 파일과 공시 HTML 원본도 같은 볼트에 보관합니다.

서비스별 UTC 하루 한도는 R2 PUT 시도 500건 및 64MiB, D1 논리 행 7,500건입니다. 버킷 누적량과 인덱스를 포함한 과금 행 수는 Cloudflare 계정 지표로 확인합니다. R2 발행은 완료 레코드가 참조하는 압축본으로 제한합니다.

- 명령: `python3 ingest.py status [law|insu] [--remote]` · `seed` · `run <svc> --forever` · `sync [svc] [--budget N]` · `import-d1 [svc] [--budget N]`.
- `import-d1`: D1에 이미 쌓인 작업·문서를 로컬로 한 번 가져온다(로컬에서 이미 끝난 작업은 보존, 대기 중인 것만 원격 상태 반영). **D1 한도가 풀린 뒤**(UTC 자정 이후) 한 번 실행한다. 그 전까지는 D1에서 끝난 작업을 로컬이 다시 받을 수 있다(같은 키로 덮어쓰므로 해는 없고 시간만 더 든다).
- 환경변수는 `~/.lets_ingest.env`(저장소 밖). 저장소에 키를 올리지 않는다(RULE #73).
- 시험: `tests/test_local_first.py`(4프로세스 동시 처리, 한도 초과 시 수집 보존, R2→D1 순서·예산·이어올리기, 백업, D1 가져오기), `tests/test_queue.py`, `tests/test_law_adapter.py`.
- 설치된 launchd: `com.lets.ingest.law1|insu1`(수집), `com.lets.ingest.sync`(동기화). 설치용 원본은 `packages/ingest-kit/launchd/`.

## 3. 서비스별 점검 결과 (2026-12-05)
| 서비스 | 외부 의존 | 조치 |
|---|---|---|
| 렛츠로·렛츠인슈 | D1 작업 큐(사고 원인) | 로컬 큐 + 예산 동기화로 전환(lets PR #17) |
| 뉴스보드 `archive.yml` | 매일 400명 아카이브를 Worker→D1 직접 업로드 | `scripts/archive/build.py` 가 묶음을 `pending/` 에 먼저 저장 → 순서대로 업로드 → 성공분 삭제. Actions는 `archive-spool` 브랜치에 보존. 밀린 묶음 2,000개 초과 시 새 수집 중지(news PR #61, 실행 검증: D1 한도 상태에서 316묶음 보존 확인) |
| 라임리 `corrections-sync` | D1 읽기(보정 로그) | 읽기 실패 시 마지막 `data/v3/corrections_export.json` 유지하고 성공 처리(limery PR #420). `daily-briefing` 은 이미 보존 일정 폴백이 있음 |
| 렛츠카트 | D1 차이 반영 | 이미 로컬 shadow 방식(`scripts/d1_shadow.py`, 2026-12-01) — 변경 없음 |
| 렛츠피플 | 비공개 API Worker(D1) | 수집 파이프라인은 D1에 직접 쓰지 않음 — 변경 없음 |
| 렛츠에셋 | 매물 도구 Worker의 로그인 실패 기록만 D1 | 변경 없음 |
| 컬처플로우·지하철·육류·픽 | D1 미사용 | 해당 없음(git 파일 저장) |

## 4. 남은 일 / 주의
- **12월 6일 09:00 KST 이후**: iMac에서 `import-d1 law`, `import-d1 insu` → `status` 로 확인 → 첫 `sync` 결과 확인.
- 뉴스보드 `legal.yml`(법률 수집)은 iMac 수집이 D1 이관분까지 정상으로 돌고 로컬·R2에 데이터가 쌓이는 것을 확인한 **뒤에** 비활성화한다(그 전에 끄면 수집이 끊긴다).
- 맥미니(M2)용 launchd 설치는 맥미니를 세션에 연결해야 가능. 같은 plist·`~/.lets_ingest.env` 를 쓰되 **큐는 기기별 로컬이라** 두 기기가 같은 서비스를 동시에 돌리면 중복 수집이 생긴다 — 서비스를 기기별로 나누거나 한 기기만 돌린다.
- 보험사 어댑터: 공식 공시실 URL 확인된 출처만 `source_manifest.json` 에 `official:true, enabled:true` 로 추가(확인 못 한 URL 등록 금지).
- 보험 문서 다운로드 일부(`doc_url` 실패 77건)는 상대 사이트 응답 문제로 보이며 원인 미확인.
- Cloudflare `newsboard-sync` Workers Builds 실패는 변경 내용과 무관하게 계속 발생 중(원인 미확인, 대시보드 접근 필요).
