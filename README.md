# 렛츠허브 (Let's Hub) — 전 서비스 운영 원장·수집 상태를 보여주는 관제 허브

`pyw31337/lets`는 `pyw31337` 산하 서비스의 **실제 운영 원장을 그대로 보여주는 관제 허브**입니다. 화면에 보이는 서비스 목록·상태·수집량·증분은 손으로 적은 배열이 아니라 다음 파일에서 계산합니다.

| 파일 | 쓰는 곳 |
|---|---|
| `config/hub_registry.json` | 서비스 단일 목록(이름·저장소·분류·수집 방식·실행 가능 워크플로) |
| `data/live_operations.json` | GitHub Actions 실행·실패·이슈·신선도 |
| `data/collection_pulse.json` | 수집기가 보고한 오늘/전일 증분과 단계 상태 |
| `data/master_ecosystem_pulse.json` | 생태계 원장 증거(0이면 `EVIDENCE_REQUIRED`) |
| `data/service_evidence.json` | 서비스가 직접 발행한 원본 행·원장 수 |
| `data/hub/hub_view.json` | 위 파일을 합쳐 화면이 읽는 단일 뷰(`scripts/build_hub_view.py`). `live-ops.yml`이 `data/hub/`를 커밋하므로 워크플로 수정 없이도 매 집계에 갱신됩니다. 각 서비스 항목의 `series.points`가 일자별 누적·증가량입니다. |
| `js/lets-daily-chart.js` | 누적 데이터 데일리 차트 공통 부품(LDS §20) — 추이선 + 일일 증가량 막대, 0 증가·감소 구분, 클릭/터치 리더, 반응형 |

## 화면

- **`index.html`** — 서비스 관제 매트릭스. 상태·수집량·증분·증거 상태·마지막 실행·원격 제어 버튼.
- **`monitor.html`** — 서비스 카드, 자체 점검, 운영 로그, 제어 버튼.
- **`pulse.html`** — 14일 관측 수집량, 단계별 통과, 서비스별 수집기 현황, 교차검증.
- **`handoff.html`** — 회사 Mac mini → 집 아이맥 M1 인계 센터.
- **`showcase/`** — 디자인 시안.

## 표시 원칙

1. **실행 성공은 수집량이 아닙니다.** 워크플로가 성공해도 원장이 건수를 보고하지 않으면 "누적 미보고 / 실행 증거만"으로 표시합니다.
2. **0을 초록으로 칠하지 않습니다.** `master_ecosystem_pulse`가 0건이거나 생성 시각이 없으면 회색 `근거 필요(EVIDENCE_REQUIRED)`입니다.
3. **집계 신선도를 1급 지표로 표시합니다.** `live_operations.json`의 생성 시각과 "마지막 집계 N분 전"을 모든 화면에 노출합니다.
4. **정적·잠정 보류 서비스를 구분합니다.**
   - `metro` — 실시간 위치정보 수급 불가로 **잠정 보류**
   - `hair` — **추가 수집 없음(정적)**
   - `pick`·`all`·`yasu`·`source-lens` — 정적 서비스(수집 없음)
   - `music` — 로컬 아이맥 수동 수집
5. **쇼핑·가격 원장은 렛츠카트가 단일 담당합니다.** 중복 추적을 두지 않습니다.
6. 기본 브라우저 UI(`<select>`, `alert`, `confirm`, `prompt`, 기본 체크박스)를 쓰지 않고 허브 자체 컴포넌트를 씁니다.

## 원격 제어 (L2)

허브의 **실행·재시도·중지** 버튼은 정적 Pages에 토큰을 두지 않기 위해 Cloudflare 게이트웨이(`workers/lets-control`, 현재 `https://lets-control.pages.dev`에 Pages Function으로 배포)를 거칩니다. Worker는 서버 측 허용목록에 있는 서비스·워크플로만 GitHub API로 호출하고, 모든 요청은 `x-hub-key`로 보호합니다.

- 설정 방법: [`docs/LETS_CONTROL_SETUP.md`](docs/LETS_CONTROL_SETUP.md)
- 현재 게이트웨이는 연결됐지만 **GitHub 제어 토큰(PAT)이 아직 없어 버튼은 비활성**입니다. PAT를 등록하면 `Actions: Read and write` 권한으로 실행·재시도·중지가 열립니다. 상태는 숨기지 않고 상단 배너와 `/health`에 그대로 표시합니다.

## 생성

```bash
python3 scripts/build_hub_view.py        # data/hub_view.json
python3 scripts/build_worker_registry.py # Worker 허용목록
```

`live-ops.yml`의 `aggregate_collection_pulse.py`와 `daily_ingest.yml`의 `daily_ecosystem_aggregator.py`가 같은 회차에 `build_hub_view.py`를 호출합니다. 워크플로 커밋 목록에 `data/hub_view.json`·`data/master_ecosystem_pulse.json`을 넣는 패치는 [`docs/WORKFLOW_PATCH_20261207.md`](docs/WORKFLOW_PATCH_20261207.md)에 있습니다.
