# 렛츠 디자인시스템 (sdk/)

모든 pyw31337 서비스가 공유하는 뼈대다. 타이포·간격·반경·터치·레이아웃 규칙은 전 서비스 동일하고, 액센트 색·세리프 제목·카드 반경 단계만 서비스 컨셉으로 바꾼다.

## 파일

| 파일 | 내용 |
|---|---|
| `lds-tokens.css` | 디자인 토큰 단일 원본. 타이포·간격·반경·색상·터치 |
| `lds-base.css` | 컴포넌트 기본형. 버튼·칩·카드·배지·목록 행·(i) 히트 영역·입력·섹션 뼈대 |
| `lets-auth.js` / `lets-auth.css` | 통합 계정 SDK. 다크 스위치(`html[data-lets-theme="dark"]`)도 여기서 온다 |
| `lets-mypage.js` / `lets-mypage.css` | 마이페이지 SDK |

(i) 정보 마크의 모양·동작 원본은 `../css/lds-info.css` + `../js/lds-info.js`다.

## 서비스 적용법

`<head>`에 토큰 → 기본형 순서로 링크한다. 버전 쿼리가 반영 시점을 통제하므로 쿼리를 빼지 않는다.

```html
<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-tokens.css?v=1.0.0">
<link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-base.css?v=1.0.0">
```

그다음 서비스 CSS에서는 토큰만 쓴다. 서비스 정체성은 액센트 계열만 덮어쓴다.

폰트 파일은 토큰 파일이 불러오지 않는다. Pretendard Variable을 `<link>` 또는 자체 호스팅으로 서비스가 로드한다(CDN `@import` 금지 — 렌더 차단).

## 규칙 요약

- **토큰만 쓴다.** font-size, margin/padding/gap, border-radius, 색상은 토큰 변수로만 선언한다. px 직접 기입은 1px 보더와 미디어쿼리 브레이크포인트만 허용.
- **12px가 바닥이다.** 캡션·배지도 12px 미만 금지.
- **터치 44px.** 버튼·칩·목록 행·(i) 히트 영역은 `--lds-hit` 이상.
- **입력 16px** 고정(iOS 자동 줌 방지).
- **간격 스케일** 4/8/12/16/20/24/32/40/48/64. 6/10/14px는 8/12/16으로 흡수한다.
- **반경 4단계** sm 6 / md 10 / lg 16 / xl 24 / full. 중간값 금지.
- **숫자**는 `tabular-nums` 기본.
- **(i) 규칙**: 타임스탬프·출처·설명 문구는 화면에 깔지 않고 제목·라벨 옆 인라인 (i) 뒤에 둔다. hover+click+touch로 열리고 바깥 클릭·Esc로 닫힌다.
- **공개 화면에 허브 링크 금지.** lets 허브는 관리자 전용이다.
- **국내 콘텐츠 지도는 네이버/카카오.** OpenStreetMap 금지(해외 포함 서비스 제외).

## 배리에이션 허용/금지

허용: 액센트 색 1계열 교체, 세리프 제목(600은 세리프에서만), 카드 반경 단계 선택(md/lg/xl 일관 적용), 배경 톤 교체, 데이터 밀집 화면의 보조 텍스트 13px 중심(12px 하한·44px 터치 불변).

금지: 토큰 외 font-size/간격/반경 값, 12px 미만 글자, 900 굵기, 색 이름 토큰 신규 생성, 컨테이너 폭·섹션 여백 임의값, lds 자산 로컬 복사본 신규 생성, 구 이름 토큰 신규 사용.

## 버전 올리는 법

1. 파일을 고치고 상단 버전 주석과 `--lds-version`을 함께 올린다. 값 변경 patch, 추가 minor, 이름 변경·삭제 major.
2. lets 저장소에 머지한다. 구버전 쿼리를 쓰는 서비스는 영향받지 않는다.
3. 각 서비스가 쿼리를 올려 반영한다.
4. 이름 변경·삭제(major)는 별칭을 한 버전 동안 유지한 뒤 제거한다.

## 이행 순서

서비스당 한 PR: "토큰 링크 → 변수 매핑 → 리터럴 치환 → 라이브 시각 확인". 빠른 수렴(news·insu·people)부터, 무거운 곳(camp·calendar·cctv·culture·meat)은 마지막.

## 공통 UI 자동 적용 (2026-12-16)
`lets-auth.js` 가 `css/lds-hscroll.css`·`js/lds-hscroll.js`(LDS §26 가로 스크롤 줄)와 `js/lds-date.js`(§27 날짜 표기 `LdsDate`)를 자동으로 싣는다. 서비스 HTML 에 따로 태그를 넣을 필요가 없다(넣어도 중복 로드되지 않는다). 날짜는 화면 코드에서 `LdsDate.format()`·`dateOnly()`·`short()` 를 쓴다.

