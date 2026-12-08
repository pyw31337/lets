# 렛츠 공통 검색 (2026-12-08)

모든 렛츠 서비스의 상단 헤더 우측 끝은 같은 순서로 선다.

    [🔍 검색]  [🔔 알림(로그인 시)]  [로그인 / 마이페이지]

- `sdk/lets-auth.js` 가 머리말 슬롯(`[data-lets-account]`)에 세 버튼을 함께 그린다.
- 검색 버튼은 어느 서비스에서나 같은 모양·같은 위치다. 모바일(≤560px)에서는 아이콘만 남는다.
- 검색 창도 하나다. SDK 가 `.lauth-modal` 안에 입력창과 결과 목록을 그린다.

## 결과는 어디서 오나

각 서비스 루트의 `search-index.json` 을 그 서비스의 실제 데이터에서 만든다.

```json
{ "app": "insu", "label": "보험 상품", "updated": "2026-12-08", "count": 2732,
  "items": [ { "t": "제목", "d": "설명·메타", "u": "product.html?k=…", "k": "보조 키워드" } ] }
```

- `u` 는 서비스 루트 기준 상대 주소(또는 절대 주소). 누르면 그 항목으로 간다.
- SDK 는 ① 제목 앞부분 → ② 제목 포함 → ③ 설명 포함 → ④ 보조 키워드 → ⑤ 초성 순으로 정렬해 30개를 보여 준다.
- 색인은 검색 창을 처음 열 때 한 번만 받는다(페이지 첫 로드에는 영향 없음).

## 서비스가 직접 검색을 열고 싶을 때

```html
<script>window.LETS_SEARCH = { index: '/app/search-index.json', placeholder: '…',
  url: 'search.html?q={q}' };  // 또는 trigger: '[data-search-open]'</script>
```

색인을 받지 못하면 SDK 는 `trigger`/`url` 로 서비스 자체 검색을 연다.

## 색인 만들기

`scripts/build-search-index.py` 가 서비스별 원본 데이터에서 `search-index.json` 을 만든다.
데이터 갱신 뒤 다시 돌리면 된다.
