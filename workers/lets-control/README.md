# 렛츠허브 원격 제어 게이트웨이 (lets-control)

정적 GitHub Pages(`pyw31337/lets`)에는 토큰을 두지 않습니다. 허브의 **실행·재시도·중지** 버튼은 이 Cloudflare Worker로 요청을 보내고, Worker가 서버 측 허용목록(`src/registry.js`)에 있는 저장소·워크플로만 GitHub API로 호출합니다.

## 엔드포인트

| 메서드 | 경로 | 설명 |
|---|---|---|
| GET | `/health` | 토큰·키·경보 채널 설정 여부(비밀값 아님) |
| POST | `/control` | `{service, action: dispatch\|rerun\|cancel, workflow?, run_id?}` |
| GET | `/control/log?limit=30` | 최근 제어 이력(KV 바인딩 시) |
| POST | `/alert` | `{message}` — 설정된 텔레그램·웹훅으로 실제 발송 |

모든 `/control`, `/alert` 요청은 `x-hub-key` 헤더가 Worker secret `HUB_CONTROL_KEY`와 같아야 합니다.

## 필요한 secret

| 이름 | 값 |
|---|---|
| `GH_CONTROL_TOKEN` | fine-grained PAT · 대상 저장소(21곳) `Actions: Read and write` + `Contents: Read` |
| `HUB_CONTROL_KEY` | 허브 화면에서 입력할 임의의 긴 문자열(32자 이상 권장) |
| `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID` | (선택) 경보 발송 |
| `ALERT_WEBHOOK_URL` | (선택) 디스코드·슬랙 등 웹훅 |

## 배포

```bash
cd workers/lets-control
npx wrangler deploy
npx wrangler secret put GH_CONTROL_TOKEN
npx wrangler secret put HUB_CONTROL_KEY
```

배포 후 나온 `https://lets-control.<subdomain>.workers.dev` 주소를 `config/hub-control.json`의 `endpoint`에 넣고 커밋하면 허브 제어 버튼이 활성화됩니다.

## 테스트

```bash
node --check src/index.js
node --test test/worker.test.mjs
```

`GH_CONTROL_TOKEN`이 없으면 `/control`은 `503 control_token_missing`을 돌려주고, 허브는 이를 숨기지 않고 그대로 표시합니다.
