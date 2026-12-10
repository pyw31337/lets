# lets-account — 렛츠 통합 계정 허브

렛츠의 모든 서비스(`pyw31337.github.io/*`)가 함께 쓰는 계정·개인화 백엔드입니다.
Cloudflare Workers 런타임 + D1(`lets-account`).

- 라이브: **https://lets-account.pages.dev** (Pages 프로젝트 `lets-account`, 고급 모드 `_worker.js`)
- 상태: `GET /health` → `{"ok":true,"db":true}`
- API·D1 스키마·확장 계획: [`../../docs/ROADMAP.md`](../../docs/ROADMAP.md)

## 파일

| 파일 | 설명 |
|---|---|
| `src/index.js` | 워커 본문 (라우팅·인증·OAuth·반응·목록·설정) |
| `pages/_worker.js` | Pages 배포본 (`src/index.js`와 같은 내용 — 배포 전 복사) |
| `schema.sql` | D1 스키마 |
| `wrangler.toml` | 나중에 Workers 스크립트로 올릴 때 쓰는 설정 |

## 배포 (지금 쓰는 방식 — Pages)

```bash
cp src/index.js pages/_worker.js
CLOUDFLARE_API_TOKEN=... CLOUDFLARE_ACCOUNT_ID=219da05ef86405073e2fa53d350a7716 \
  npx wrangler pages deploy pages --project-name lets-account --branch main
```

## 배포 (Workers 스크립트로 승격할 때)

```bash
cd workers/lets-account
npx wrangler deploy            # Workers Scripts 편집 권한이 있는 토큰/로그인 필요
npx wrangler secret put AUTH_SECRET
```

## 환경변수

| 이름 | 필수 | 설명 |
|---|---|---|
| `AUTH_SECRET` | ✅ | OAuth state HMAC 서명 키 |
| `PUBLIC_BASE` | ✅ | `https://lets-account.pages.dev` (콜백 주소 계산) |
| `GOOGLE_CLIENT_ID`·`GOOGLE_CLIENT_SECRET` | 선택 | 넣으면 구글 로그인 활성 |
| `NAVER_CLIENT_ID`·`NAVER_CLIENT_SECRET` | 선택 | 넣으면 네이버 로그인 활성 |
| `KAKAO_CLIENT_ID`·`KAKAO_CLIENT_SECRET` | 선택 | 넣으면 카카오 로그인 활성 |
| `MAIL_FROM` | 선택 | 비밀번호 찾기 메일 발신 주소. 없으면 메일을 보내지 않고 간편 로그인으로 비밀번호를 정하도록 안내한다. |
| `RESEND_API_KEY` | 선택 | 넣으면 MailChannels 대신 Resend로 메일을 보낸다. |
| `GITHUB_DISPATCH_TOKEN` | 선택 | 넣으면 Resend 다음으로 라임리 아침 메일과 같은 네이버 SMTP 경로로 재설정 코드를 보낸다. limery 저장소의 `lets-reset-mail` 워크플로를 깨우는 fine-grained PAT(Actions 읽기/쓰기, pyw31337/limery). |

## D1

- 데이터베이스 `lets-account` · id `e173e760-1e0a-4b94-8e76-f267e164e94b`
- 바인딩 이름 `DB` (Pages 프로젝트 deployment_configs.production.d1_databases)
- 스키마 적용: `schema.sql`을 D1 HTTP API(`/accounts/{acc}/d1/database/{db}/query`)로 실행
