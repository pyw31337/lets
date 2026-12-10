# lets-admin — 통합 관리자 허브

Cloudflare Access 뒤의 관리자 허브입니다. Worker `lets-admin`
(https://lets-admin.pyw213.workers.dev/)로 배포합니다.

- `/` 허브, `/health` 상태
- `/art/` `/law/` `/insu/` 각 서비스 대시보드 (Access 앱 `lets-admin`이
  이 도메인 전체를 보호합니다. Google IdP만, 세션 730h, 가족 3명 허용)
- `/art/admin.js` 등: 각 레포 main 브랜치의 패치된 `admin/` 파일을
  raw GitHub에서 가져와 서빙합니다. 대시보드 JS는 데이터를
  `https://pyw31337.github.io/<서비스>/`에서 읽습니다.

예전 공개 관리자 주소(`pyw31337.github.io/*/admin/`)는 각 레포의
`admin/index.html`이 이 허브로 리다이렉트합니다. 기기별 화면 잠금
(`admin/auth.js`, LAAuth/LPAuth)은 제거했습니다.

## 배포

```bash
cd workers/lets-admin
npx wrangler deploy   # 또는 Cloudflare API로 스크립트 업로드
```
