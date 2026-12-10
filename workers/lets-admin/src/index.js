/* lets-admin — 통합 관리자 허브 (Cloudflare Access 뒤)
   - / : 허브 (art/law/insu 대시보드 링크)
   - /art/ /law/ /insu/ : 각 서비스 대시보드 셸 (Access로 보호됨)
   - /art/admin.js /art/admin.css 등: main 브랜치의 패치된 파일을 raw GitHub에서 가져와 서빙한다.
     대시보드 JS는 데이터(data/admin/status.json 등)를 https://pyw31337.github.io/<서비스>/ 에서 읽는다.
     기기별 화면 잠금(LAAuth/LPAuth)은 제거했다. 이 Worker의 소스는 lets 레포 workers/lets-admin/ 이다.
*/
const HUB_HTML = '<!doctype html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>렛츠 관리자 허브</title><style>body{font-family:system-ui,sans-serif;max-width:640px;margin:48px auto;padding:0 20px;line-height:1.7}h1{font-size:24px}a{display:block;padding:14px 16px;border:1px solid #ddd;border-radius:10px;margin:10px 0;text-decoration:none;color:#111}.note{color:#555;font-size:14px}</style></head><body><h1>렛츠 관리자 허브</h1><p class="note">이 허브는 Cloudflare Access로 보호됩니다. Google 로그인 한 번으로 30일간 유지됩니다. 이메일 인증코드는 쓰지 않습니다.</p><a href="/art/">렛츠아트 관리자</a><a href="/law/">렛츠로 관리자</a><a href="/insu/">렛츠인슈 관리자</a><a href="https://lets-control.pages.dev/health">렛츠 컨트롤 상태</a><p class="note">관리자 화면은 이제 이 허브 뒤에서만 열립니다. 예전 공개 주소(pyw31337.github.io/*/admin/)는 여기로 이동합니다. 화면에 보이는 수치는 공개 집계 자료이며, 비공개 등급 자료는 없습니다.</p></body></html>';
const SHELLS = {
  art: '<!DOCTYPE html>\n<html lang="ko">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n  <meta name="robots" content="noindex, nofollow, noarchive">\n  <meta name="theme-color" content="#F5F2EC">\n  <link rel="icon" type="image/png" sizes="32x32" href="https://pyw31337.github.io/art/assets/icons/favicon-32.png">\n  <title>관리 · 렛츠아트</title>\n  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n  <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">\n  <link rel="stylesheet" href="./admin.css">\n</head>\n<body>\n  <p style="margin:0;padding:10px 20px 0;font-size:12.5px;color:#666">Cloudflare Access(구글 로그인)로 보호되는 관리자 화면입니다. 로그아웃은 구글 계정에서 합니다.</p>\n\n  <div class="app" id="app">\n    <header class="top">\n      <a class="brand" href="#/overview"><span class="serif">렛츠아트</span><i>관리</i></a>\n      <div class="top-meta" id="topMeta"></div>\n      <div class="top-act">\n        <button class="link" id="btnRefresh" type="button">새로고침</button>\n        <a class="link" id="btnOut" href="/">허브로 돌아가기</a>\n      </div>\n    </header>\n    <div class="shell">\n      <nav class="rail" id="rail" aria-label="관리 메뉴"></nav>\n      <main class="main" id="main" tabindex="-1"><p class="loading">불러오는 중…</p></main>\n    </div>\n  </div>\n\n  \n  <script src="./admin.js"></script>\n</body>\n</html>\n',
  law: '<!DOCTYPE html>\n<html lang="ko">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n  <meta name="robots" content="noindex, nofollow, noarchive">\n  <meta name="theme-color" content="#f4f5f7">\n  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 32 32%27%3E%3Crect width=%2732%27 height=%2732%27 rx=%277%27 fill=%27%231d4ed8%27/%3E%3Cpath d=%27M9 22V10h3v9h6v3z%27 fill=%27%23fff%27/%3E%3C/svg%3E" type="image/svg+xml">\n  <title>관리 · 렛츠로</title>\n  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n  <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">\n  <link rel="stylesheet" href="./admin.css">\n</head>\n<body>\n  <p style="margin:0;padding:10px 20px 0;font-size:12.5px;color:#666">Cloudflare Access(구글 로그인)로 보호되는 관리자 화면입니다. 로그아웃은 구글 계정에서 합니다.</p>\n\n  <div class="app" id="app">\n    <header class="top">\n      <a class="brand" href="#/overview"><span class="logo">렛츠로</span><i>관리</i></a>\n      <div class="top-meta" id="topMeta"></div>\n      <div class="top-act">\n        <button class="link" id="btnRefresh" type="button">새로고침</button>\n        <a class="link" id="btnOut" href="/">허브로 돌아가기</a>\n      </div>\n    </header>\n    <div class="shell">\n      <nav class="rail" id="rail" aria-label="관리 메뉴"></nav>\n      <main class="main" id="main" tabindex="-1"><p class="loading">불러오는 중…</p></main>\n    </div>\n  </div>\n\n  \n  <script src="./admin.js"></script>\n</body>\n</html>\n',
  insu: '<!DOCTYPE html>\n<html lang="ko">\n<head>\n  <meta charset="UTF-8">\n  <meta name="viewport" content="width=device-width, initial-scale=1.0, viewport-fit=cover">\n  <meta name="robots" content="noindex, nofollow, noarchive">\n  <meta name="theme-color" content="#f4f5f7">\n  <link rel="icon" href="data:image/svg+xml,%3Csvg xmlns=%27http://www.w3.org/2000/svg%27 viewBox=%270 0 32 32%27%3E%3Crect width=%2732%27 height=%2732%27 rx=%277%27 fill=%27%231d4ed8%27/%3E%3Cpath d=%27M9 22V10h3v9h6v3z%27 fill=%27%23fff%27/%3E%3C/svg%3E" type="image/svg+xml">\n  <title>관리 · 렛츠인슈</title>\n  <link rel="preconnect" href="https://cdn.jsdelivr.net" crossorigin>\n  <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css">\n  <link rel="stylesheet" href="./admin.css">\n</head>\n<body>\n  <p style="margin:0;padding:10px 20px 0;font-size:12.5px;color:#666">Cloudflare Access(구글 로그인)로 보호되는 관리자 화면입니다. 로그아웃은 구글 계정에서 합니다.</p>\n\n  <div class="app" id="app">\n    <header class="top">\n      <a class="brand" href="#/overview"><span class="logo">렛츠인슈</span><i>관리</i></a>\n      <div class="top-meta" id="topMeta"></div>\n      <div class="top-act">\n        <button class="link" id="btnRefresh" type="button">새로고침</button>\n        <a class="link" id="btnOut" href="/">허브로 돌아가기</a>\n      </div>\n    </header>\n    <p style="margin:0;padding:10px 20px 0;font-size:12.5px;color:var(--mute, #666)">공개 운영 대시보드 — 읽기 전용 · 비밀번호나 서버 인증이 없습니다. 집계 수치만 보여줍니다.</p>\n    <div class="shell">\n      <nav class="rail" id="rail" aria-label="관리 메뉴"></nav>\n      <main class="main" id="main" tabindex="-1"><p class="loading">불러오는 중…</p></main>\n    </div>\n  </div>\n\n  \n  <script src="./admin.js"></script>\n</body>\n</html>\n',
};
const RAW_BASE = {
  art: 'https://raw.githubusercontent.com/pyw31337/art/main/admin/',
  law: 'https://raw.githubusercontent.com/pyw31337/law/main/admin/',
  insu: 'https://raw.githubusercontent.com/pyw31337/insu/main/admin/',
};
export default {
  async fetch(req) {
    const url = new URL(req.url);
    const p = url.pathname.replace(/\/+$/, '') || '/';
    if (p === '/' || p === '/health') {
      return new Response(p === '/health' ? JSON.stringify({ ok: true, service: 'lets-admin' }) : HUB_HTML,
        { headers: { 'content-type': p === '/health' ? 'application/json; charset=utf-8' : 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
    }
    const m = p.match(/^\/(art|law|insu)(\/(admin\.js|admin\.css))?$/);
    if (m) {
      const svc = m[1];
      if (!m[2]) return new Response(SHELLS[svc], { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
      const file = m[3];
      const r = await fetch(RAW_BASE[svc] + file, { cf: { cacheTtl: 300 } });
      if (!r.ok) return new Response('대시보드 파일을 불러오지 못했습니다.', { status: 502 });
      return new Response(await r.text(), { headers: {
        'content-type': file.endsWith('.css') ? 'text/css; charset=utf-8' : 'text/javascript; charset=utf-8',
        'cache-control': 'public, max-age=300' } });
    }
    return new Response('없는 주소입니다.', { status: 404 });
  },
};
