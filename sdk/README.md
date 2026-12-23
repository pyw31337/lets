# 렛츠 디자인시스템 (LDS v5.10.0 · sdk/)

모든 pyw31337 서비스가 공유하는 뼈대다. 타이포·간격·반경·터치·레이아웃 규칙은 전 서비스 동일하고, 액센트 색·세리프 제목·카드 반경 단계만 서비스 컨셉으로 바꾼다.

정본 문서: `docs/DESIGN_SYSTEM.md`(위계·상호작용·공통 SDK·§32 마이크로인터랙션) · `docs/LETS_DESIGN_SYSTEM.md`(표면) — 둘 다 **LDS v5.10.0**.

## 파일

| 파일 | 내용 |
|---|---|
| `lds-tokens.css` | 디자인 토큰 단일 원본. 타이포·간격·반경·색상·터치·모션(§32 포함) |
| `lds-base.css` | 컴포넌트 기본형. 버튼·칩·카드·배지·목록 행·(i) 히트 영역·입력·섹션 뼈대. `lds-common.css` 를 @import |
| `lds-common.css` | LDS §29 전 서비스 공통 CSS + **§32 마이크로인터랙션 10원칙 CSS**. `lets-auth.js` 가 자동 로드 |
| `lds-motion.js` | **§32 마이크로인터랙션 공용 SDK**(`window.LDSMotion`, 별칭 `LdsMotion`). 의존성 없음. `lets-auth.js` 가 자동 로드 |
| `lets-auth.js` / `lets-auth.css` | 통합 계정 SDK. 다크 스위치(`html[data-lets-theme="dark"]`)도 여기서 온다. 자동으로 `lds-common.css`·`lds-motion.js`·hscroll·date·controls·lets-design-system 을 싣는다 |
| `lets-mypage.js` / `lets-mypage.css` | 마이페이지 SDK |

(i) 정보 마크의 모양·동작 원본은 `../css/lds-info.css` + `../js/lds-info.js`다.

## 서비스 적용법

`<head>`에 토큰 → 기본형 순서로 링크한다. 버전 쿼리가 반영 시점을 통제하므로 쿼리를 빼지 않는다.

```html
<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-tokens.css?v=5.10.0">
<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-base.css?v=5.10.0">
```

그다음 서비스 CSS에서는 토큰만 쓴다. 서비스 정체성은 액센트 계열만 덮어쓴다.
통합 로그인을 쓰는 서비스는 `lets-auth.js?v=20261220a` 만 넣어도 `lds-common.css`·`lds-motion.js`·`lds-hscroll.js`·`lds-date.js`·`lds-controls.js`·`lets-design-system.js` 가 자동으로 실린다(서비스 HTML 에 따로 태그를 넣을 필요 없음).

폰트 파일은 토큰 파일이 불러오지 않는다. Pretendard Variable을 `<link>` 또는 자체 호스팅으로 서비스가 로드한다(CDN `@import` 금지 — 렌더 차단).

## 마이크로인터랙션 10원칙 (§32 · `LDSMotion`)

docs/DESIGN_SYSTEM.md §32 정본. CSS는 `sdk/lds-common.css` 의 `§32` 블록, JS는 `sdk/lds-motion.js` 에 있다. `prefers-reduced-motion: reduce` 에서는 전부 움직임을 끄고 최종 상태만 보여 준다.

| # | 원칙 | 클래스 · API | 자동 훅 |
|---|---|---|---|
| 01 | 하트 터뜨리기 | `.lds-heart-burst` · `LDSMotion.heartBurst(el, {target, size, shape})` | `[data-lds-heart]` · `data-lds-burst="선택자"` · 별 버튼은 `data-lds-burst-shape="star"` |
| 02 | 그 자리에서 펼치기 | `LDSMotion.expandInPlace(src, updateFn, {target})` · `LDSMotion.flip` | — (호출) |
| 03 | 뒤를 어둡게 | `.lds-scrim` · `.lds-bd` · `--lds-scrim` · `LDSMotion.scrim(on)` | LdsControls 시트·다이얼로그의 `.lds-bd` |
| 04 | 흔들어 알리기 | `.lds-shake` · `LDSMotion.shake(el, {invalid})` | `invalid` 이벤트 자동 |
| 05 | 숫자 굴리기 | `.lds-roll` · `LDSMotion.rollNumber(el, to, {decimals, prefix, suffix, format})` | `[data-lds-roll]` 텍스트 변경 감지 |
| 06 | 뼈대 먼저 보이기 | `.lds-skeleton`(+`--title/--text/--avatar/--block/--img`) · `LDSMotion.skeleton(el, {rows})` · `LdsStates.skeleton` | `[data-lds-skeleton="행수"]` |
| 07 | 당기면 늘어나기 | `.lds-pull` · `LDSMotion.bindPull(el, {threshold, onRefresh})` | `[data-lds-pull="임계값"]` |
| 08 | 버튼 안 로딩 | `.lds-btn-loading` · `.lds-spinner` · `LDSMotion.setButtonLoading(btn, on)` | — (호출) |
| 09 | 체크로 끝내기 | `.lds-btn-done` · `.lds-btn-done__ic` · `LDSMotion.setButtonDone(btn, {resetAfter})` · `.reset(btn)` | — (호출) |
| 10 | 흐림에서 선명하게 | `img[data-lds-blur]` · `.lds-img-blur`(+`.is-loaded`) · `LDSMotion.blurImages(root)` | `img[data-lds-blur]`·`img.lds-img-blur` 자동 |

```html
<!-- 01 좋아요: 누르면 사진 위에서 하트가 터진다 -->
<button type="button" aria-pressed="false" data-lds-heart="#photo-1" data-lds-burst-size="112">♥ 좋아요</button>
<img id="photo-1" src="photo.webp" alt="" width="640" height="400" loading="lazy" data-lds-blur>

<!-- 05 숫자: textContent 만 바꾸면 굴러간다 -->
<b data-lds-roll>1,234</b>

<!-- 06 뼈대: 빈 [data-lds-skeleton] 는 초기화 시 행수만큼 뼈대를 채운다 -->
<div data-lds-skeleton="3" aria-busy="true"></div>

<!-- 07 당김: 맨 위에서 당겼다 놓으면 onRefresh() -->
<div class="feed" data-lds-pull="64">…</div>
```

```js
// 02 카드 → 상세 펼치기 (FLIP)
LDSMotion.expandInPlace(card, () => openSheet(item), { target: '#detail-sheet' });

// 04 폼 검증 실패
LDSMotion.shake(fieldEl);

// 05 숫자 직접 굴리기
LDSMotion.rollNumber(el, 1890, { suffix: '건' });

// 08 버튼 안 로딩 (폭 유지·연타 차단·aria-busy)
LDSMotion.setButtonLoading(btn, true);
try { await save(); } finally { LDSMotion.setButtonLoading(btn, false); }

// 09 체크로 끝내기
LDSMotion.setButtonDone(btn, { resetAfter: 1600 });

// 10 이미지 blur-up (src·data-lds-blur 만 주면 자동; 동적 추가 시 refresh)
LDSMotion.blurImages(card);
```

주의: 08·09 는 호출 전 버튼에 `type="button"`(또는 form submit 흐름)을 확인하고, 08 이 끝나면 반드시 `false` 로 되돌린다. 01 의 `[data-lds-heart]` 는 `aria-pressed` 를 쓰는 좋아요 토글에 붙인다(이미 켜진 상태를 끄는 클릭은 터뜨리지 않는다).

## 되돌리기 토스트

`LetsAuth.undoToast(message, onUndo, options?)`는 하단 토스트를 1개만 재사용한다. 기본 10초 동안 남은 초와 진행 바를 보이고, hover·포커스 중에는 카운트를 멈췄다가 벗어나면 남은 시간부터 재개한다. 새 토스트가 오면 이전 토스트를 교체한다.

```js
LetsAuth.undoToast('항목을 삭제했어요.', () => restoreItem(), {
  onExpire: () => commitDelete(),
});
```

- **되돌리기**를 누르면 `onUndo`가 한 번 호출된다.
- 만료·닫기·교체 시에는 `onExpire`가 한 번 호출되므로 확정 작업은 여기에 둔다.
- 반환 핸들의 `dismiss()`는 `onExpire` 없이 닫고, `pause()`·`resume()`·`remaining`·`paused`·`result`로 상태를 제어·확인할 수 있다.
- `options.duration`(ms)·`options.actionLabel`로 바꿀 수 있으나 기본값은 10초·`되돌리기`다. 별칭은 `LetsAuth.toastUndo`다.

## 규칙 요약

- **토큰만 쓴다.** font-size, margin/padding/gap, border-radius, 색상은 토큰 변수로만 선언한다. px 직접 기입은 1px 보더와 미디어쿼리 브레이크포인트만 허용.
- **12px가 바닥이다.** 캡션·배지도 12px 미만 금지.
- **터치 44px.** 버튼·칩·목록 행·(i) 히트 영역은 `--lds-hit` 이상.
- **입력 16px** 고정(iOS 자동 줌 방지).
- **간격 스케일** 4/8/12/16/20/24/32/40/48/64. 6/10/14px은 8/12/16으로 흡수한다.
- **반경 4단계** sm 6 / md 10 / lg 16 / xl 24 / full. 중간값 금지.
- **숫자**는 `tabular-nums` 기본.
- **(i) 규칙**: 타임스탬프·출처·설명 문구는 화면에 깔지 않고 제목·라벨 옆 인라인 (i) 뒤에 둔다. hover+click+touch로 열리고 바깥 클릭·Esc로 닫힌다.
- **공개 화면에 허브 링크 금지.** lets 허브는 관리자 전용이다.
- **국내 콘텐츠 지도는 네이버/카카오.** OpenStreetMap 금지(해외 포함 서비스 제외).

## 배리에이션 허용/금지

허용: 액센트 색 1계열 교체, 세리프 제목(600은 세리프에서만), 카드 반경 단계 선택(md/lg/xl 일관 적용), 배경 톤 교체, 데이터 밀집 화면의 보조 텍스트 13px 중심(12px 하한·44px 터치 불변).

금지: 토큰 외 font-size/간격/반경 값, 12px 미만 글자, 900 굵기, 색 이름 토큰 신규 생성, 컨테이너 폭·섹션 여백 임의값, lds 자산 로컬 복사본 신규 생성, 구 이름 토큰 신규 사용, §32 애니메이션 로컬 복제.

## 버전 올리는 법

1. 파일을 고치고 상단 버전 주석과 `--lds-version`을 함께 올린다. 값 변경 patch, 추가 minor, 이름 변경·삭제 major. 문서 버전(`docs/DESIGN_SYSTEM.md` 제목)과 `config/lds_common_rules.json` 의 `lds_version` 도 같은 값으로 올린다.
2. lets 저장소에 머지한다. 구버전 쿼리를 쓰는 서비스는 영향받지 않는다.
3. 각 서비스가 쿼리를 올려 반영한다. `lets-auth.js` 의 `V`(`?v=…`)를 올리면 자동 로드 자산의 쿼리도 함께 올라간다.
4. 이름 변경·삭제(major)는 별칭을 한 버전 동안 유지한 뒤 제거한다.

## 이행 순서

서비스당 한 PR: "토큰 링크 → 변수 매핑 → 리터럴 치환 → 라이브 시각 확인". 빠른 수렴(news·insu·people)부터, 무거운 곳(camp·calendar·cctv·culture·meat)은 마지막.

## 공통 UI 자동 적용 (2026-12-20)

`lets-auth.js` 가 `css/lds-hscroll.css`·`js/lds-hscroll.js`(LDS §26 가로 스크롤 줄)와 `js/lds-date.js`(§27 날짜 표기 `LdsDate`), `css/lds-controls.css`·`js/lds-controls.js`(§30), `sdk/lds-motion.js`(§32)를 자동으로 싣는다. 서비스 HTML 에 따로 태그를 넣을 필요가 없다(넣어도 중복 로드되지 않는다). 날짜는 화면 코드에서 `LdsDate.format()`·`dateOnly()`·`short()` 를 쓴다.

LDS §29도 `sdk/lds-common.css`·`js/lets-design-system.js`를 공통 자산으로 제공한다. `lds-base.css`는 §29·§32 CSS를 import하며(lds-common.css), `lets-auth.js`는 아직 로드되지 않은 자산을 버전 쿼리와 함께 자동으로 싣는다. 서비스별 적용 여부와 추적 중인 공백은 `config/lds_common_rules.json`에 빠짐없이 기록한다. Metro와 Yasu만 적용 대상에서 제외한다.

## 시스템 UI 금지 (LDS §30)
`lets-auth.js` 가 `lds-controls` 를 자동 로드합니다. `<select>`는 시트/팝오버로, 아이콘 토글 4개 이상은 버튼 하나로, `alert/confirm/prompt` 대신 `LdsControls.*` 를 쓰세요. 상세: docs/DESIGN_SYSTEM.md §30.
