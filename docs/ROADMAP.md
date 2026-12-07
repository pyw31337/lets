# 렛츠 통합 로그인(SSO) 로드맵 — 2026-12-08

`pyw31337.github.io/*` 의 모든 렛츠 서비스가 **하나의 계정·하나의 개인화 저장소**를 쓰기 위한 기반입니다.
이번 단계에서 허브(`lets-account`)와 렛츠뮤직·렛츠아트 적용을 끝냈고, 나머지 서비스는 같은 SDK를 붙이면 됩니다.

---

## 1. 구조

```
사용자 브라우저 (pyw31337.github.io)
 ├─ /music   ─ assets/lets-auth.js ─┐
 ├─ /art     ─ assets/app/lets-auth.js ─┤  같은 출처 → localStorage 토큰 공유 (한 번 로그인, 모든 서비스)
 ├─ /lets …  (다음 단계)             │
 │                                   │  Authorization: Bearer <세션토큰>
 └───────────────────────────────────▼
                         Cloudflare Worker  https://lets-account.pages.dev
                         (Pages 고급 모드 _worker.js = Workers 런타임)
                                    │
                              D1  lets-account
                        users · oauth_accounts · sessions
                        settings · reactions · playlists · playlist_items
```

- 정적 사이트는 그대로 GitHub Pages에 있고, **개인화만** 허브에 모읍니다.
- 비로그인 방문자는 지금처럼 음악·작품을 그대로 감상합니다. 로그인했을 때만 저장·동기화가 붙습니다.
- 교차 출처(pages.dev ↔ github.io)에서 서드파티 쿠키가 막히는 브라우저가 있어 **쿠키를 쓰지 않고 Bearer 토큰**을 씁니다.
  토큰은 localStorage(`lets.auth.token.v1`)에 있고, 세션 표에는 SHA-256 해시만 저장합니다.

### 왜 Workers 스크립트가 아니라 Pages `_worker.js` 인가
- 이 작업 환경의 Cloudflare API 토큰에 **Workers Scripts 편집 권한이 없고 Pages 권한만** 있습니다(실측: `PUT /workers/scripts/…` → "No access to the specified resource").
- Pages 프로젝트의 `_worker.js`(고급 모드)는 같은 Workers 런타임에서 돌고 D1 바인딩도 그대로 씁니다. 기존 `lets-control` 게이트웨이와 같은 방식입니다.
- Workers 스크립트로 옮기려면: `workers/lets-account/wrangler.toml` 그대로 `wrangler deploy` (Workers 권한이 있는 토큰 또는 `wrangler login` 필요). 주소만 `lets-account.<서브도메인>.workers.dev`로 바뀌고 코드는 동일합니다.

---

## 2. D1 스키마 (`lets-account`, id `e173e760-1e0a-4b94-8e76-f267e164e94b`)

| 표 | 용도 | 주요 열 |
|---|---|---|
| `users` | 계정 | `id`, `email`(UNIQUE), `pw_hash`(pbkdf2$100000$salt$hash, OAuth 전용은 NULL), `name`, `avatar` |
| `oauth_accounts` | 간편 로그인 연결 | `(provider, provider_uid)` PK, `user_id`, `email` |
| `sessions` | 로그인 세션 | `token_hash` PK(SHA-256), `user_id`, `expires_at`(90일) |
| `settings` | 공통 환경설정 | `theme`(light/dark/system), `font_scale`(sm/md/lg), `data`(JSON) |
| `reactions` | 좋아요·싫어요 | `(user_id, app, item_id)` PK, `value`(1/-1) |
| `playlists` | 나만의 플레이리스트·컬렉션 | `id`, `app`, `name`, `desc`, `cover` |
| `playlist_items` | 목록의 곡·작품 | `(playlist_id, item_id)` PK, `pos` |

원본: [`workers/lets-account/schema.sql`](../workers/lets-account/schema.sql)

---

## 3. API

| 메서드 · 경로 | 설명 |
|---|---|
| `GET /health` | 상태·D1 연결 확인 |
| `GET /auth/providers` | 이메일/구글/네이버/카카오 사용 가능 여부 |
| `POST /auth/signup` | `{email,password,name}` → `{user,token,settings}` |
| `POST /auth/login` | `{email,password}` |
| `POST /auth/logout` | 현재 토큰 폐기 |
| `GET /auth/me` | 사용자·설정·연결된 간편 로그인 |
| `PATCH /auth/me` | `{name,avatar}` |
| `POST /auth/password` | `{current,next}` (다른 기기 세션 종료) |
| `DELETE /auth/me` | `{password}` — 계정·좋아요·목록·설정 모두 삭제 |
| `GET · PUT /me/settings` | `{theme,font_scale,extra}` |
| `GET /me/reactions?app=` | 반응 목록 |
| `PUT /me/reactions` | `{app,item,value}` (0이면 삭제) |
| `POST /me/reactions` | `{app,items:[{item,value}]}` 최대 3,000건 병합 |
| `GET · POST /me/playlists` | 목록 조회·생성 |
| `GET · PATCH · DELETE /me/playlists/:id` | 상세·이름 변경·삭제 |
| `POST · PUT /me/playlists/:id/items` | 곡 추가·전체 교체(순서 포함) |
| `DELETE /me/playlists/:id/items/:item` | 곡 빼기 |
| `GET /me/stats` | 좋아요·싫어요·목록 수 |
| `GET /auth/{google,naver,kakao}` | OAuth 시작 (302) |
| `GET /auth/{provider}/callback` | 콜백 → `#lets-auth?token=…` 로 복귀 |

- 허용 출처(CORS): `https://pyw31337.github.io`, `https://*.pages.dev`, `http://localhost:*`.
- 오류는 `{error:{code,message}}` + 한국어 메시지.

---

## 4. 공통 SDK — `lets-auth.js`

각 서비스는 파일 하나와 스크립트 한 줄만 넣으면 됩니다.

```html
<link rel="stylesheet" href="assets/lets-auth.css">
<script src="assets/lets-auth.js"></script>
```

| 기능 | 호출 |
|---|---|
| 초기화(세션·설정 복원) | `LetsAuth.init()` — 머리말 계정 버튼은 자동 부착 |
| 로그인·가입·로그아웃 | `LetsAuth.login(email,pw)`, `signup(email,pw,name)`, `logout()` |
| 계정 관리 모달 | `LetsAuth.openPanel('login'|'account'|'settings')` |
| 환경설정 | `LetsAuth.setSettings({theme,font_scale})` — 즉시 적용 + 서버 저장 |
| 좋아요·싫어요 | `LetsAuth.like(item)`, `dislike(item)`, `reactionBar(item)` |
| 플레이리스트 | `myPlaylists()`, `createPlaylist()`, `renamePlaylist()`, `addToPlaylist()`, `playlistItems()` |
| 확인 상자(OS confirm 대신) | `LetsAuth.confirm(message,{title,ok,danger})` |

- 테마·글자 크기는 `html[data-theme]`·`html[data-fs]` 로 적용. 기본값은 **밝게**, 시스템 설정은 선택지 중 하나.
- 로그인 전 설정도 localStorage에 남아 즉시 적용되고, 로그인하면 서버 값과 이어집니다.
- 다른 탭·다른 서비스에서 바꾼 설정은 `storage` 이벤트로 즉시 따라갑니다.

---

## 5. 서비스별 적용 현황

| 서비스 | 계정 | 환경설정 | 좋아요 | 목록 | 비고 |
|---|---|---|---|---|---|
| 렛츠뮤직 `/music` | ✅ | ✅ | 👍/👎 (카드·플레이어·미니플레이어) | 나만의 플레이리스트 | 취향 분석·추천 `taste.html` |
| 렛츠아트 `/art` | ✅ | ✅ | ♥ (작품·액자) | 나만의 컬렉션(재생목록) | 기존 localStorage 설정과 병합 |
| 렛츠허브 `/lets` | 다음 | 다음 | — | — | 운영 대시보드 |
| 렛츠카트 `/cart` | 다음 | 자동 | 찜 | 장바구니 | D1 `letscart`와는 별도 표 |
| 렛츠피플·에셋·인슈·뮤직·뉴스 | 다음 | 자동 | 관심 인물/종목/약관 | 관심 목록

### 다음 서비스에 붙이는 순서
1. `<head>`에 `lets-auth.css`, 본문 끝에 `lets-auth.js` (core.js가 있으면 거기서 한 번만 주입해도 된다).
2. `LetsAuth.init()` 결과(`'ready'` 이벤트)로 로그인 UI를 그린다.
3. 서비스 고유의 "담기/관심"을 `app` 값만 바꿔 `LetsAuth.setReaction`·`myPlaylists`로 연결한다. (`app`: `music`·`art` → `cart`·`asset`·`people`… 로 확장)
4. 개인 데이터는 서버(허브)가 원본, 화면은 캐시. D1 읽기를 아끼려고 **로그인 시 1회 + 변경 시에만** 읽는다.

---

## 6. 비용 원칙

- 반응 저장은 사용자가 누를 때 1행, 목록 조회는 로그인 직후 1회. 폴링 없음.
- 취향 분석·추천 계산은 **브라우저**에서 한다 (곡별 분석 `data/analysis.json.gz` 6,148곡 ≈ 160KB gz). D1은 반응만 보관.
- Workers Paid($5/월) 안에서 D1 일일 한도의 0.1% 수준. 무료 한도(읽기 500만/일)에서도 여유가 큼.

---

## 7. 간편 로그인(구글·네이버·카카오) 등록 체크리스트

코드는 완성되어 있고, 아래 키를 넣으면 `/auth/providers`가 `enabled:true`로 바뀌며 버튼이 살아납니다.

공통: Cloudflare Pages → `lets-account` → Settings → Environment variables(Production·Preview 모두)
- `AUTH_SECRET`(이미 등록됨) · `PUBLIC_BASE=https://lets-account.pages.dev`(등록됨)

| 제공자 | 발급처 | Redirect URI | 넣을 값 |
|---|---|---|---|
| 구글 | console.cloud.google.com → API 및 서비스 → 사용자 인증 정보 → OAuth 클라이언트 ID(웹) | `https://lets-account.pages.dev/auth/google/callback` | `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` |
| 네이버 | developers.naver.com → 애플리케이션 등록 (로그인 오픈 API) | `https://lets-account.pages.dev/auth/naver/callback` | `NAVER_CLIENT_ID`, `NAVER_CLIENT_SECRET` |
| 카카오 | developers.kakao.com → 내 애플리케이션 → 카카오 로그인 (동의항목: 닉네임, 이메일) | `https://lets-account.pages.dev/auth/kakao/callback` | `KAKAO_CLIENT_ID`(REST API 키), `KAKAO_CLIENT_SECRET` |

- 구글은 OAuth 동의 화면의 **게시 상태**를 '프로덕션'으로 올려야 본인 외 계정도 로그인할 수 있습니다(테스트 사용자 등록으로 먼저 확인 가능).
- 네이버는 검수 전에도 '개발 중' 상태에서 등록한 테스트 계정으로 동작합니다.
- 키를 넣은 뒤 `curl https://lets-account.pages.dev/auth/providers` 로 `enabled`를 확인하고, 렛츠뮤직·렛츠아트 로그인 상자에서 버튼을 눌러 왕복을 확인합니다.

---

## 8. 보안·개인정보

- 비밀번호는 PBKDF2-SHA256 10만 회(Workers 상한) + 16바이트 salt. 원문 저장 없음.
- 세션 토큰은 32바이트 난수, 표에는 SHA-256 해시만. 90일 만료, 로그아웃·비밀번호 변경 시 폐기.
- 계정 삭제는 비밀번호 확인 후 사용자 행과 반응·목록·설정·세션을 한 번에 지웁니다(되돌릴 수 없음).
- OAuth `state`는 서버 저장 없이 HMAC 서명으로 위조를 막고, 복귀 주소는 `pyw31337.github.io`·`*.pages.dev`·localhost만 허용합니다.
- 허브는 사용자의 실명·주소를 받지 않습니다. 이메일·표시 이름·좋아요·목록만 저장합니다.

---

## 9. 남은 일

1. 구글·네이버·카카오 앱 등록과 키 입력(위 체크리스트) — 사용자 콘솔 작업.
2. `letscart`·`asset`·`people`·`insu`에 SDK 적용 (각 서비스의 "관심" 개념을 반응으로).
3. 허브 `/lets`에 "내 계정" 카드 — 모든 서비스의 좋아요·목록을 한 화면에서.
4. 취향 분석을 서버로 옮길지 결정 — 지금은 브라우저 계산(비용 0에 가깝다). 곡이 수만 개로 늘면 D1에 facet 표를 두고 서버 계산으로.
5. Workers 스크립트로 승격(선택) — Workers 권한 토큰이 생기면 `wrangler deploy` 한 번.


---

## 10. v2 확장(2026-12-08) — 전 서비스 공통

최근 본·댓글·북마크·알림·알림 설정·내보내기·세션 관리와 **마이페이지 통일**을 더하고 16개 서비스에 적용했습니다.
자세한 API·서비스 표·렛츠카트 연계는 [`SSO_V2.md`](SSO_V2.md)를 보세요.
