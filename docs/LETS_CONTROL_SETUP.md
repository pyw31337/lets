# 렛츠허브 원격 제어 게이트웨이 설정

2026-12-07 기준으로 **게이트웨이 배포·허브 UI·테스트는 완료**되어 있습니다.

- 제어 게이트웨이: `https://lets-control.pages.dev` (Cloudflare Pages 프로젝트 `lets-control`, `_worker.js` 고급 모드)
- `HUB_CONTROL_KEY`: Pages 환경변수에 secret으로 등록 완료. 허브에서 처음 버튼을 누를 때 입력합니다.
- **남은 것: GitHub fine-grained PAT** — 저장소 Actions를 실행·재시도·중지하려면 `Actions: Read and write` 권한의 PAT가 필요합니다. 에이전트는 PAT를 새로 발급할 수 없습니다.

둘 중 하나라도 없으면 허브는 숨기지 않고 그대로 표시합니다.

- Worker 미배포: `config/hub-control.json`의 `endpoint`가 `null` → 버튼 비활성
- 게이트웨이 연결, PAT 없음: `/health`가 `github_token_configured: false` → 버튼 비활성 + 상단 배너 안내

---

## 1. GitHub PAT 발급

1. https://github.com/settings/personal-access-tokens/new 접속 (계정 `pyw31337`)
2. **Token name**: `lets-hub-control`
3. **Expiration**: 90일 또는 원하는 기간
4. **Resource owner**: `pyw31337`
5. **Repository access** → `Only select repositories` → 아래 저장소 선택

   ```
   news culture meat cart camp cctv calendar law insu people asset art
   limery cultureflow-ai-test
   ```

6. **Permissions**:
   - `Actions` → **Read and write** (필수)
   - `Contents` → **Read-only** (워크플로 파일 확인용)
   - `Metadata` → Read-only (자동 포함)
7. Generate token → `github_pat_...` 값을 복사합니다. 이 값은 한 번만 보이므로 바로 Pages 환경변수에 넣습니다.

### PAT를 게이트웨이에 등록

**대시보드**: Cloudflare → Workers & Pages → `lets-control` → **Settings → Environment variables → Production** → `GH_CONTROL_TOKEN`을 **Secret**으로 추가 → 저장 → **Deployments**에서 최신 배포를 다시 실행(또는 아래 wrangler 명령).

**wrangler**:

```bash
npx wrangler pages secret put GH_CONTROL_TOKEN --project-name lets-control
# github_pat_... 붙여넣기
```

등록 후 `https://lets-control.pages.dev/health`가 `github_token_configured: true`이면 허브의 실행·재시도·중지 버튼이 활성화됩니다.

> 정적·잠정 보류 서비스(`pick`·`hair`·`metro`·`all`·`yasu`·`source-lens`)와 수동 수집(`music`)은 실행할 워크플로가 없어 PAT 대상에서 제외합니다. 쇼핑·가격 원장은 렛츠카트가 단일 담당합니다.

---

## 2. 게이트웨이 배포 (이미 완료)

현재 `https://lets-control.pages.dev`에 Pages Function으로 배포되어 있습니다. 코드를 고칠 때는:

```bash
cd workers/lets-control
python3 ../../scripts/build_worker_registry.py   # 허용목록 갱신
# dist/worker.js와 pages/_worker.js를 다시 합친 뒤
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=219da05ef86405073e2fa53d350a7716 \
  npx wrangler pages deploy pages --project-name lets-control --branch main
```

Worker(별도 스크립트)로 배포하려면 아래 방법을 씁니다.

### 방법 A — Wrangler (권장)

Cloudflare에 로그인된 PC에서:

```bash
cd workers/lets-control
npx wrangler login          # 브라우저에서 Cloudflare 계정 승인
npx wrangler deploy         # https://lets-control.<subdomain>.workers.dev 주소가 출력됨
npx wrangler secret put GH_CONTROL_TOKEN   # 위에서 만든 github_pat_... 붙여넣기
npx wrangler secret put HUB_CONTROL_KEY    # 제어 키(이미 Pages에 등록됨)
```

제어 키 생성:

```bash
openssl rand -hex 24
```

경보 발송까지 쓰려면(선택):

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put TELEGRAM_CHAT_ID
# 또는
npx wrangler secret put ALERT_WEBHOOK_URL
```

제어 이력을 서버(KV)에 남기려면(선택, 현재 미설정 — 허브는 브라우저 로컬 이력을 표시):

```bash
npx wrangler kv namespace create CONTROL_LOG
# 출력된 id를 wrangler.toml의 [[kv_namespaces]] 주석에 넣고 다시 deploy
```

### 방법 B — Cloudflare 대시보드 Quick Edit

1. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Worker** → 이름 `lets-control`
2. **Edit code** → 기존 코드를 지우고 `workers/lets-control/dist/worker.js` 전체를 붙여넣기 → **Deploy**
3. **Settings → Variables and Secrets**에서 추가
   - `GH_CONTROL_TOKEN` (Secret)
   - `HUB_CONTROL_KEY` (Secret)
   - `ALLOWED_ORIGIN` = `https://pyw31337.github.io` (Text)
4. Workers & Pages → `lets-control` → **Settings → Domains & Routes**에서 `workers.dev` 주소 확인

> `dist/worker.js`는 `src/index.js`와 `src/registry.js`를 하나로 합친 파일입니다. 코드를 고치면 `scripts/build_worker_registry.py` 후 다시 합쳐야 합니다.

---

## 3. 허브에 주소 연결

배포 후 출력된 주소를 `config/hub-control.json`에 넣습니다.

```json
{
  "endpoint": "https://lets-control.<subdomain>.workers.dev",
  "key_required": true
}
```

커밋하면 1분 안에 Pages에 반영됩니다. 허브를 새로 열고 **원격 제어**에서 처음 버튼을 누르면 제어 키 입력 창이 뜹니다. `HUB_CONTROL_KEY` 값을 넣으면 그 브라우저 탭(sessionStorage)에만 보관됩니다.

---

## 4. 확인

```bash
curl https://lets-control.<subdomain>.workers.dev/health
```

정상 예:

```json
{
  "ok": true,
  "github_token_configured": true,
  "control_key_configured": true,
  "alert_channel_configured": false,
  "log_store": true
}
```

그다음 허브에서:
- `▶ 실행` → `{service, action:"dispatch", workflow}` → GitHub Actions에 `workflow_dispatch`
- `↻ 재시도` → 실패한 실행의 `rerun-failed-jobs`
- `■ 중지` → 실행 중인 실행의 `cancel`

성공 응답은 `github_status: 204`(dispatch), `201`(rerun), `202`(cancel)입니다.

---

## 5. 보안 경계

- Worker는 `config/hub_registry.json`에서 생성한 **서버 측 허용목록**(`src/registry.js`)에 없는 저장소·워크플로를 절대 호출하지 않습니다.
- `HUB_CONTROL_KEY`가 없으면 `/control`은 `503 control_key_not_configured`, 키가 틀리면 `401`입니다.
- `GH_CONTROL_TOKEN`은 Worker secret에만 있고 Pages·브라우저·`data/*.json`에는 없습니다.
- CORS는 `https://pyw31337.github.io`(필요 시 `ALLOWED_ORIGIN`에 쉼표로 추가)만 허용합니다. CORS는 브라우저 보호일 뿐이므로 실제 방어는 제어 키입니다.
- 허브의 진입 잠금(`js/hub-gate.js`)은 관리자 구글 계정 로그인(lets-account)을 요구하는 **화면 잠금**이며, 데이터 파일을 막는 서버 인증은 아닙니다. 공개 데이터 파일은 그대로 공개입니다.
