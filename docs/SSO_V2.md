# 렛츠 통합 계정·활동 v2 — 전 서비스 공통 적용 (2026-12-08)

`lets-account`(D1)와 공통 SDK(`sdk/lets-auth.js`)를 **모든 렛츠 서비스**에 붙인 결과와,
다른 저장소(렛츠카트 등)가 그대로 가져다 쓰는 방법을 정리합니다.
v1(로그인·좋아요·플레이리스트·설정)은 [`ROADMAP.md`](ROADMAP.md)에 있고, 이 문서는 v2 확장분입니다.

---

## 1. 한 줄로 붙이기

```html
<html lang="ko" data-lets-app="music">   <!-- 서비스 키 -->
<head>
  <script src="https://pyw31337.github.io/lets/sdk/lets-auth.js?v=sso3"></script>
```

- SDK가 `lets-auth.css`를 스스로 넣고, 머리말을 찾아 **통합 바**를 붙인다.
  (로그아웃: `로그인` · 로그인: `알림 벨` + `마이페이지`)
- 서비스 키를 생략하면 주소 첫 조각(`/news/…` → `news`)으로 판단한다.
- 같은 출처(`pyw31337.github.io`)라서 **한 번 로그인하면 모든 서비스가 이어진다**.
- `?v=` 는 SDK를 고칠 때마다 올린다(GitHub Pages CDN 캐시 회피).

## 2. SDK v2가 해 주는 일

| 기능 | 동작 |
|---|---|
| 상단 바 | 로그인/마이페이지 버튼 + 알림 벨(안 읽음 배지). 좁은 화면은 아바타 하나로 접힌다 |
| 마이페이지 패널 | 내 활동(최근 본·좋아요·댓글·나중에) · 알림 · 계정 · 설정 |
| 최근 본 | 페이지 이동·제목 변경(SPA)을 감지해 자동 기록. 같은 콘텐츠는 한 행으로 갱신 |
| 좋아요·나중에·메모 | "지금 이 화면" 카드 또는 `data-lets-like` / `data-lets-save` 요소 |
| 댓글(메모) | 패널에서 바로, 또는 `LetsAuth.mountComments(el,{item,title})` 로 페이지 안에 |
| 클릭 이동 | 좋아요·최근 본·댓글·나중에·알림의 모든 행이 `target_url`로 이동 |
| 다크 모드 | `html[data-theme]` + 서비스 디자인 토큰 오버라이드(SDK CSS). `.dark` 클래스 서비스와도 동기화 |
| 글자 크기 | `html[data-fs=sm|md|lg]` — `zoom` 기반(전 서비스 공통) |
| 알림 설정 | 서비스별 **앱 안 / 푸시** 수신 on·off |
| 데이터 | JSON 내보내기, 다른 기기 로그아웃 |
| 마이페이지 통일 | 개인 메뉴(내 취향·내 액자·내 허브·내 화면…)를 없애고 패널의 **서비스 내 화면** 링크로 |

### 서비스별 "내 화면" 링크
`SERVICE_LINKS`(SDK 안)에 서비스별로 적혀 있다. 예: 렛츠뮤직 취향 분석·플레이리스트,
렛츠아트 컬렉션·액자 설정, 렛츠카트 내 장바구니·가격 트래커, 렛츠에셋 내 화면(관심·스크리너).
메뉴를 정리할 때 개인 항목은 지우고, 그 화면은 여기로 이어 준다.

## 3. API (v2 추가분)

| 메서드 · 경로 | 설명 |
|---|---|
| `POST /me/views` | `{app,item,title,subtitle,image_url,target_url}` — 최근 본 기록(사용자당 300건 유지) |
| `GET /me/views?app=&scope=all&limit=` | 최근 본 |
| `DELETE /me/views?app=` | 기록 지우기(전체는 app 생략) |
| `GET·POST /me/comments` · `PATCH·DELETE /me/comments/:id` | 댓글(메모). `item`을 주면 콘텐츠별 |
| `GET·PUT·DELETE /me/bookmarks` | 나중에 보기 |
| `GET /me/notifications` · `GET /me/notifications/unread` · `POST /me/notifications/read` · `DELETE /me/notifications` | 인앱 알림 |
| `GET·PUT /me/notify-prefs` | 서비스별 알림 수신 설정(`app:'*'`는 기본값) |
| `GET·POST·DELETE /me/push` | 웹 푸시 구독(키는 `VAPID_PUBLIC_KEY` 환경변수) |
| `GET /me/activity` | 최근 본·좋아요·댓글·나중에를 시간순으로 합친 피드 |
| `GET /me/export` | 계정·설정·활동 전체 JSON |
| `GET /me/sessions` · `POST /me/sessions/revoke` | 로그인 기기 목록·다른 기기 로그아웃 |
| `POST /notify` | **내부 발송**(다른 자동화가 호출). 헤더 `X-Lets-Key: <AUTH_SECRET 또는 NOTIFY_SECRET>` |
| `PUT /me/reactions` | `title·subtitle·image_url·target_url` 메타를 함께 저장(클릭 이동용) |

응답은 항상 `{...}` JSON, 오류는 `{error:{code,message}}`(한국어).

### 자동화에서 알림 보내기

```bash
curl -sS https://lets-account.pages.dev/notify \
  -H "X-Lets-Key: $LETS_NOTIFY_KEY" -H "content-type: application/json" \
  -d '{"app":"cart","title":"목표가 도달 · 무선청소기","body":"89,000원 (목표 95,000원)",
       "url":"https://pyw31337.github.io/cart/","kind":"price",
       "dedupe_key":"cart-10938-89000"}'
```

- `user_id`·`email`·`all:true` 중 하나로 대상을 정한다. `all`은 최근 500명.
- `dedupe_key`가 같으면 다시 보내지 않는다(가격 알림 중복 방지).
- 응답의 `push[]`에 구독 정보가 실린다 → VAPID 발송 워커/워크플로가 그대로 쓰면 된다.
- 수신 설정이 꺼진 서비스는 `skipped`로 집계되고 알림이 쌓이지 않는다.

## 4. 렛츠카트 연계 (`pyw31337/cart`)

```html
<script src="https://pyw31337.github.io/lets/sdk/lets-auth.js?v=sso3"></script>
```
- `let’s-account` 의 `app: "cart"` 로 반응(찜)·최근 본·댓글·알림을 쓴다. D1 `letscart` 데이터와는 별개 표.
- 가격 알림은 위 `/notify`(`app:"cart"`, `kind:"price"`, `dedupe_key`)로 넣으면
  앱 안 알림 목록·배지에 바로 쌓이고, 클릭하면 `url`로 이동한다.
- 카트의 `my/`(내 장바구니·관심)와 `tracker/`는 SDK 패널의 **서비스 내 화면**에 연결돼 있다.

## 5. 서비스 적용 현황 (2026-12-08)

| 서비스 | 경로 | SDK | 비고 |
|---|---|---|---|
| 렛츠허브 | `/lets` | ✅ | `me.html` 통합 활동 페이지 |
| 뉴스보드 | `/news` | ✅ | |
| 렛츠피플 | `/people` | ✅ | 머리말에 슬롯 고정 |
| 렛츠인슈 | `/insu` | ✅ | `terms`·`claim` 공통 양식으로 재구성 |
| 렛츠로 | `/law` | ✅ | |
| 렛츠에셋 | `/asset` | ✅ | '내 화면' → 마이페이지 |
| 렛츠뮤직 | `/music` | ✅ | '내 취향' → 마이페이지 |
| 렛츠아트 | `/art` | ✅ | '내 액자' → 마이페이지(core.js 경유) |
| 렛츠캘린더 | `/calendar` | ✅ | Vite 진입점(`src/index.html`)에 연결 |
| 렛츠뷰 | `/cctv` | ✅ | 하단 플로팅 바 디자인이라 바 안에 붙는다 |
| 컬처플로우 | `/culture` | ✅ | Next 레이아웃, 하이드레이션 뒤 마운트 |
| 렛츠캠핑 | `/camp` | PR #1162 | 보호 브랜치 → 머지 후 적용 |
| 메가마트 | `/meat` | ✅ | React(Vite) |
| 픽 | `/pick` | ✅ | |
| 렛츠헤어 | `/hair` | ✅ | 상단 테넌트 바에 슬롯 고정 |
| 올 | `/all` | ✅ | |
| 렛츠카트 | `/cart` | ✅ | `hotdeal`·`hub`·`my` 포함 |

다크 모드는 디자인 토큰이 있는 서비스(허브·뉴스·피플·인슈·로·에셋·뮤직·아트·픽·헤어·올)에서
토큰을 어두운 값으로 바꾸는 방식이다. 색 반전 필터는 쓰지 않는다.
메가마트·캠핑·컬처·캘린더는 자체 색을 하드코딩해 두어 SDK UI와 패널만 다크로 바뀐다(추후 토큰화 과제).

## 6. 운영

- 스키마: `workers/lets-account/schema.sql`(새 DB) · `migrations/2026-12-08-v2.sql`(기존 DB)
- 적용: `python3 workers/lets-account/scripts/apply_schema.py`
- API e2e: `python3 workers/lets-account/scripts/e2e_test.py` (35항목, 테스트 계정은 끝에 삭제)
- 배포: `wrangler pages deploy pages --project-name lets-account` (아래 README 참고)
