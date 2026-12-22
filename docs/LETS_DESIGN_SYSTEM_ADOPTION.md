# Lets family adoption map — LDS v5.10.0

**LDS v5.10.0** 기준 문서다. `DESIGN_SYSTEM.md`(위계·상호작용·공통 SDK·마이크로인터랙션 정본),
`LETS_DESIGN_SYSTEM.md`(표면·브랜드), `tokens/lets-design-tokens.json`·`sdk/lds-tokens.css`(값),
`sdk/lds-base.css`·`sdk/lds-common.css`·`sdk/lds-motion.js`·`css/lds-hierarchy.css`(실행 코드)가
모든 렛츠 서비스의 단일 출처다.

Every service loads the shared SDK once (the easiest way is `sdk/lets-auth.js`, which auto-loads
the common CSS·JS including §29 and §32) and maps its own classes to the tokens
(`--lds-space-section` 120 > `--lds-space-group` 48 > `--lds-space-item` 12 > `--lds-space-inner` 6,
and `--lds-fs-page` 34 > `--lds-fs-section` 21 > `--lds-fs-group` 17 > `--lds-fs-item` 15 > `--lds-fs-meta` 13).

    <link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-tokens.css?v=5.10.0">
    <link rel="stylesheet" href="https://pyw31337.github.io/lets/sdk/lds-base.css?v=5.10.0">
    <!-- lds-base.css imports lds-common.css (§29 + §32 CSS) -->
    <script src="https://pyw31337.github.io/lets/sdk/lets-auth.js?v=20261220a" defer></script>
    <!-- lets-auth.js auto-loads css/lds-hierarchy.css, css/lds-hscroll.css, css/lds-controls.css,
         js/lets-design-system.js, js/lds-hscroll.js, js/lds-date.js, js/lds-controls.js, sdk/lds-motion.js -->

`lets-auth.js`를 쓰지 않는 정적 화면만 `sdk/lds-motion.js?v=5.10.0`(§32)과 `css/lds-hierarchy.css?v=5.10.0`를 직접 링크한다.

## Repository contract

| Service | Repository | Adoption status |
|---|---|---|
| Let's Hub Master | `pyw31337/lets` | main integrated; LDS v5.10.0 (정본·SDK·검수 도구) |
| NewsBoard v2 | `pyw31337/news` | sdk_autoload (`sdk/lets-auth.js`); LDS v5.10.0 적용 대상 |
| Lets Calendar | `pyw31337/calendar` | sdk_autoload (`sdk/lets-auth.js`) |
| Let's Insu (렛츠인슈) | `pyw31337/insu` | sdk_autoload; LDS/PWA shell |
| Let's Law (렛츠로) | `pyw31337/law` | sdk_autoload; LDS/PWA shell |
| Lets People | `pyw31337/people` | sdk_autoload (`sdk/lets-auth.js`) |
| Lets Asset | `pyw31337/asset` | sdk_autoload (`sdk/lets-auth.js`) |
| Lets Art | `pyw31337/art` | sdk_autoload (`sdk/lets-auth.js`) |

서비스별 적용·추적 상태의 기계 판독 원본은 `config/lds_common_rules.json` 이며,
`scripts/check_lds_common_contract.py` 와 `tests/test_lds_common_contract.py` 가 전 서비스 등록을 검증한다.
Each service keeps its domain data and business logic, but must consume the shared tokens and primitives.
Service-specific exceptions are documented locally before merge.

## Release checklist

Mobile work is based on 320px (LDS §31): design and implement at 320px first. Before a service merge, verify at
**320, 375, 768, 1024, and 1440px**: no page-level horizontal overflow, 4→2→1 responsive stacking, keyboard
focus, 44px minimum targets, WCAG AA contrast, reduced-motion behavior, safe-area padding,
manifest/service-worker, notification settings, and OG/favicon/app icons.
For LDS v5.10.0 also verify the **§32 micro-interaction 10 rules** (하트 터뜨리기·그 자리에서 펼치기·뒤를 어둡게·
흔들어 알리기·숫자 굴리기·뼈대 먼저 보이기·당기면 늘어나기·버튼 안 로딩·체크로 끝내기·흐림에서 선명하게):
10 items pass with `prefers-reduced-motion: reduce` and console errors 0. Run `git diff --check` and record the
commit hash in the service handoff document.

## Change ownership

Shared visual changes land in `pyw31337/lets` first. Feature repos pin a cache-busted
LDS version (v5.10.0) and never fork tokens locally. Data ingestion and analysis remain owned by
the feature repository; LDS only governs presentation and interaction behavior.
