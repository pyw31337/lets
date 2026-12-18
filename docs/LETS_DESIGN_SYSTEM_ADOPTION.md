# Lets family adoption map

`LETS_DESIGN_SYSTEM.md`(표면), `DESIGN_SYSTEM.md`(위계·상호작용, v5.0.0), `tokens/lets-design-tokens.json`,
`css/lets-design-system.css`, `css/lds-hierarchy.css`, and
`js/lets-design-system.js` are the single source of truth for all Lets services.

Every service loads the hierarchy module once and maps its own classes to the tokens
(`--lds-space-section` 120 > `--lds-space-group` 48 > `--lds-space-item` 12 > `--lds-space-inner` 6,
and `--lds-fs-page` 34 > `--lds-fs-section` 21 > `--lds-fs-group` 17 > `--lds-fs-item` 15 > `--lds-fs-meta` 13).

    <link rel="stylesheet" href="https://pyw31337.github.io/lets/css/lds-hierarchy.css?v=5.0.0">

## Repository contract

| Service | Repository | Adoption status |
|---|---|---|
| Let's Hub Master | `pyw31337/lets` | main integrated; LDS v3.5.0 Disciplined Anti-Box / 320px Zero-Overflow |
| NewsBoard v2 | `pyw31337/news` | main integrated; Observability Gate & LDS v3.5 adoption |
| Lets Calendar | `pyw31337/calendar` | `design-system/lds-v3.5` target |
| Let's Insu (렛츠인슈) | `pyw31337/insu` | main integrated; LDS/PWA shell |
| Let's Law (렛츠로) | `pyw31337/law` | main integrated; LDS/PWA shell |
| Lets People | `pyw31337/people` | `design-system/lds-v3.5` target |
| Lets Asset | `pyw31337/asset` | `design-system/lds-v3.5` target |
| Lets Art | `pyw31337/art` | `design-system/lds-v3.5` target |

Each service keeps its domain data and business logic, but must consume the shared
tokens and primitives. Service-specific exceptions are documented locally before merge.

## Release checklist

Mobile work is based on 320px (LDS §31): design and implement at 320px first. Before a service merge, verify at 320, 375, 768, 1024, and 1440px: no page-level
horizontal overflow, 4→2→1 responsive stacking, keyboard focus, 44px minimum targets,
WCAG AA contrast, reduced-motion behavior, safe-area padding, manifest/service-worker,
notification settings, and OG/favicon/app icons. Run `git diff --check` and record the
commit hash in the service handoff document.

## Change ownership

Shared visual changes land in `pyw31337/lets` first. Feature repos pin a cache-busted
LDS version and never fork tokens locally. Data ingestion and analysis remain owned by
the feature repository; LDS only governs presentation and interaction behavior.
