/* 렛츠 통합 계정 허브 (lets-account) — v3 (2026-12-08)
   pyw31337.github.io/* 의 모든 서비스가 함께 쓰는 계정·개인화·활동 백엔드.

   - 이메일 회원가입·로그인·로그아웃, 프로필·비밀번호 변경, 계정 삭제
   - 구글·네이버·카카오 OAuth 2.0 (환경변수에 키가 있으면 자동 활성화)
   - 공통 환경설정(테마·글자 크기) 동기화
   - 좋아요/싫어요(반응) + 콘텐츠 메타데이터(제목·이미지·이동 URL)
   - 최근 본 기록(recent_views) · 댓글/메모(comments) · 북마크(bookmarks)
   - 알림(notifications) · 서비스별 알림 설정(notification_prefs) · 웹 푸시 구독(push_subscriptions)
   - 내 자산·부채 비공개 원장(user_assets · /me/assets) — 렛츠에셋 마이페이지
   - 통합 활동(내 기록 전체) · 내보내기(JSON) · 세션 관리
   - 나만의 플레이리스트·컬렉션 서버 저장

   세션은 Bearer 토큰(해시 저장). 교차 출처(pages.dev ↔ github.io)에서
   서드파티 쿠키가 막히는 브라우저에서도 동작하도록 쿠키를 쓰지 않는다.
   라우팅: route() 참고. D1 바인딩 이름은 DB.
*/
const JSONH = { 'content-type': 'application/json; charset=utf-8' };
const SES_DAYS = 90;
const MAX_BODY = 256 * 1024;

/* 서비스 키 — SDK 가 data-lets-app / 경로 첫 조각으로 보낸다 */
const APPS = [
  'lets', 'news', 'people', 'insu', 'law', 'asset', 'music', 'art', 'calendar',
  'cctv', 'culture', 'camp', 'meat', 'pick', 'hair', 'all', 'cart', 'metro',
];
const VIEWS_KEEP = 300;          // 사용자당 최근 본 보관 수
const COMMENTS_MAX = 2000;       // 댓글 길이
const NOTIFY_MAX = 10000;        // 사용자당 알림 보관 수

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const origin = req.headers.get('Origin') || '';
    const cors = corsHeaders(origin);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    try {
      const res = await route(req, env, url, ctx);
      const h = new Headers(res.headers);
      for (const [k, v] of Object.entries(cors)) h.set(k, v);
      h.set('Cache-Control', 'no-store');
      return new Response(res.body, { status: res.status, headers: h });
    } catch (e) {
      const status = e && e.status ? e.status : 500;
      const body = { error: { code: e && e.code ? e.code : 'internal', message: e && e.public ? e.message : '서버 오류가 났습니다. 잠시 뒤 다시 시도해 주세요.' } };
      if (status >= 500) console.error('lets-account', e && e.stack || e);
      return new Response(JSON.stringify(body), { status, headers: { ...JSONH, ...cors } });
    }
  },
};

/* ---------------------------------------------------------------- CORS */
function corsHeaders(origin) {
  const allowed = /^https:\/\/pyw31337\.github\.io$/.test(origin)
    || /^https:\/\/[a-z0-9-]+\.(lets-account\.)?pages\.dev$/.test(origin)
    || /^http:\/\/localhost(:\d+)?$/.test(origin)
    || /^http:\/\/127\.0\.0\.1(:\d+)?$/.test(origin);
  const h = {
    'Access-Control-Allow-Methods': 'GET,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type,If-None-Match,X-Lets-Key',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (allowed) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

/* ---------------------------------------------------------------- 라우팅 */
async function route(req, env, url, ctx) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const m = req.method;

  if (p === '/' || p === '/health') {
    return json({ ok: true, service: 'lets-account', version: 3, db: !!env.DB, time: new Date().toISOString() });
  }
  if (p === '/auth/providers' && m === 'GET') return providers(env);
  if (p === '/meta/apps' && m === 'GET') return json({ apps: APPS });

  /* OAuth 시작·콜백 */
  let mm = p.match(/^\/auth\/(google|naver|kakao)$/);
  if (mm && m === 'GET') return oauthStart(env, mm[1], url);
  mm = p.match(/^\/auth\/(google|naver|kakao)\/callback$/);
  if (mm && m === 'GET') return oauthCallback(env, mm[1], url, req);

  /* 로그인한 계정에 간편 로그인(구글·네이버·카카오) 연결: 토큰을 헤더로 받아 서명된 state 에 담아 돌려 준다. */
  mm = p.match(/^\/auth\/link\/(google|naver|kakao)$/);
  if (mm && m === 'POST') {
    const u = await requireUser(env, req);
    return oauthStart(env, mm[1], url, u.id);
  }

  /* 이메일 계정 */
  if (p === '/auth/signup' && m === 'POST') return signup(env, await body(req), req);
  if (p === '/auth/login' && m === 'POST') return login(env, await body(req), req);
  if (p === '/auth/logout' && m === 'POST') return logout(env, req);
  if (p === '/auth/me' && m === 'GET') {
    const u = await requireUser(env, req);
    return json({ user: publicUser(u), settings: await getSettings(env, u.id), providers: await linkedProviders(env, u.id), provider_emails: await linkedProviderEmails(env, u.id), apps: APPS });
  }
  if (p === '/auth/me' && m === 'PATCH') {
    const u = await requireUser(env, req);
    return updateProfile(env, u, await body(req));
  }
  if (p === '/auth/password' && m === 'POST') {
    const u = await requireUser(env, req);
    return changePassword(env, u, await body(req));
  }
  if (p === '/auth/forgot' && m === 'POST') return forgotPassword(env, await body(req));
  if (p === '/auth/reset' && m === 'POST') return resetPassword(env, await body(req), req);
  if (p === '/auth/me' && m === 'DELETE') {
    const u = await requireUser(env, req);
    return deleteAccount(env, u, await body(req));
  }

  /* 환경설정 */
  if (p === '/me/settings' && m === 'GET') {
    const u = await requireUser(env, req);
    return json({ settings: await getSettings(env, u.id) });
  }
  if (p === '/me/settings' && (m === 'PUT' || m === 'PATCH')) {
    const u = await requireUser(env, req);
    return putSettings(env, u, await body(req));
  }

  /* 좋아요(하트) — 마이페이지에 모으는 목록. 저장소는 bookmarks 테이블 */
  if ((p === '/me/likes' || p === '/me/bookmarks') && m === 'GET') {
    const u = await requireUser(env, req);
    return listBookmarks(env, u, url);
  }
  if ((p === '/me/likes' || p === '/me/bookmarks') && m === 'PUT') {
    const u = await requireUser(env, req);
    return putBookmark(env, u, await body(req));
  }
  if ((p === '/me/likes' || p === '/me/bookmarks') && m === 'DELETE') {
    const u = await requireUser(env, req);
    return deleteBookmark(env, u, url);
  }

  /* 취향 표시(추천해요·별로예요) — 맞춤 추천을 배우는 신호. 저장소는 reactions 테이블 */
  if ((p === '/me/preferences' || p === '/me/reactions') && m === 'GET') {
    const u = await requireUser(env, req);
    return listReactions(env, u, url);
  }
  if ((p === '/me/preferences' || p === '/me/reactions') && m === 'PUT') {
    const u = await requireUser(env, req);
    return putReaction(env, u, await body(req));
  }
  if ((p === '/me/preferences' || p === '/me/reactions') && m === 'POST') {
    const u = await requireUser(env, req);
    return bulkReactions(env, u, await body(req));
  }
  /* 취향 요약 — 태그별 가중치 */
  if (p === '/me/taste' && m === 'GET') {
    const u = await requireUser(env, req);
    return myTaste(env, u, url);
  }

  /* 내 자산·부채 — 로그인한 본인만 읽고 쓰는 비공개 표(user_assets).
     공개 페이지(정적 JS/JSON)에는 어떤 값도 두지 않는다 — 이 경로 뒤에만 있다. */
  if (p === '/me/assets' && m === 'GET') {
    const u = await requireUser(env, req);
    return listAssets(env, u, url);
  }
  if (p === '/me/assets' && m === 'POST') {
    const u = await requireUser(env, req);
    return createAsset(env, u, await body(req));
  }
  mm = p.match(/^\/me\/assets\/([\w-]{4,48})$/);
  if (mm) {
    const u = await requireUser(env, req);
    if (m === 'PUT' || m === 'PATCH') return updateAsset(env, u, mm[1], await body(req));
    if (m === 'DELETE') return deleteAsset(env, u, mm[1]);
    if (m === 'GET') return getAsset(env, u, mm[1]);
  }

  /* 최근 본 */
  if (p === '/me/views' && m === 'GET') {
    const u = await requireUser(env, req);
    return listViews(env, u, url);
  }
  if (p === '/me/views' && m === 'POST') {
    const u = await requireUser(env, req);
    return putView(env, u, await body(req));
  }
  if (p === '/me/views' && m === 'DELETE') {
    const u = await requireUser(env, req);
    return clearViews(env, u, url);
  }

  /* 댓글·메모 */
  if (p === '/me/comments' && m === 'GET') {
    const u = await requireUser(env, req);
    return listComments(env, u, url);
  }
  if (p === '/me/comments' && m === 'POST') {
    const u = await requireUser(env, req);
    return addComment(env, u, await body(req));
  }
  mm = p.match(/^\/me\/comments\/([\w-]{4,48})$/);
  if (mm) {
    const u = await requireUser(env, req);
    if (m === 'PATCH' || m === 'PUT') return editComment(env, u, mm[1], await body(req));
    if (m === 'DELETE') return deleteComment(env, u, mm[1]);
  }

  /* 북마크(나중에 보기) */
  if (p === '/me/bookmarks' && m === 'GET') {
    const u = await requireUser(env, req);
    return listBookmarks(env, u, url);
  }
  if (p === '/me/bookmarks' && m === 'PUT') {
    const u = await requireUser(env, req);
    return putBookmark(env, u, await body(req));
  }
  if (p === '/me/bookmarks' && m === 'DELETE') {
    const u = await requireUser(env, req);
    return deleteBookmark(env, u, url);
  }

  /* 알림 */
  if (p === '/me/notifications' && m === 'GET') {
    const u = await requireUser(env, req);
    return listNotifications(env, u, url);
  }
  if (p === '/me/notifications/unread' && m === 'GET') {
    const u = await requireUser(env, req);
    return unreadCount(env, u);
  }
  if (p === '/me/notifications/read' && m === 'POST') {
    const u = await requireUser(env, req);
    return markRead(env, u, await body(req));
  }
  if (p === '/me/notifications' && m === 'DELETE') {
    const u = await requireUser(env, req);
    return clearNotifications(env, u, url);
  }
  if (p === '/me/notify-prefs' && m === 'GET') {
    const u = await requireUser(env, req);
    return getNotifyPrefs(env, u);
  }
  if (p === '/me/notify-prefs' && (m === 'PUT' || m === 'PATCH')) {
    const u = await requireUser(env, req);
    return putNotifyPrefs(env, u, await body(req));
  }
  if (p === '/me/push' && (m === 'GET' || m === 'POST' || m === 'DELETE')) {
    const u = await requireUser(env, req);
    if (m === 'GET') return pushInfo(env, u);
    if (m === 'POST') return pushSubscribe(env, u, await body(req));
    return pushUnsubscribe(env, u, url, await body(req).catch(() => ({})));
  }

  /* 내보내기·세션·활동 */
  if (p === '/me/export' && m === 'GET') {
    const u = await requireUser(env, req);
    return exportData(env, u);
  }
  if (p === '/me/sessions' && m === 'GET') {
    const u = await requireUser(env, req);
    return listSessions(env, u);
  }
  if (p === '/me/sessions/revoke' && m === 'POST') {
    const u = await requireUser(env, req);
    return revokeSessions(env, u, await body(req));
  }
  if (p === '/me/activity' && m === 'GET') {
    const u = await requireUser(env, req);
    return activityFeed(env, u, url);
  }

  /* 플레이리스트·컬렉션 */
  if (p === '/me/playlists' && m === 'GET') {
    const u = await requireUser(env, req);
    return listPlaylists(env, u, url);
  }
  if (p === '/me/playlists' && m === 'POST') {
    const u = await requireUser(env, req);
    return createPlaylist(env, u, await body(req));
  }
  mm = p.match(/^\/me\/playlists\/([\w-]{4,40})$/);
  if (mm) {
    const u = await requireUser(env, req);
    if (m === 'GET') return getPlaylist(env, u, mm[1]);
    if (m === 'PATCH') return patchPlaylist(env, u, mm[1], await body(req));
    if (m === 'DELETE') return deletePlaylist(env, u, mm[1]);
  }
  mm = p.match(/^\/me\/playlists\/([\w-]{4,40})\/items$/);
  if (mm) {
    const u = await requireUser(env, req);
    if (m === 'POST') return addItem(env, u, mm[1], await body(req));
    if (m === 'PUT') return putItems(env, u, mm[1], await body(req));
  }
  mm = p.match(/^\/me\/playlists\/([\w-]{4,40})\/items\/(.+)$/);
  if (mm && m === 'DELETE') {
    const u = await requireUser(env, req);
    return removeItem(env, u, mm[1], decodeURIComponent(mm[2]));
  }

  /* 내 활동 요약 */
  if (p === '/me/stats' && m === 'GET') {
    const u = await requireUser(env, req);
    return myStats(env, u, url);
  }

  /* 렛츠뮤직 곡 신고 — 접수·내린 곡 목록은 공개, 관리는 허브 관리자만 */
  if (p === '/music/reports' && m === 'POST') return musicReport(env, req, await body(req));
  if (p === '/music/blocks' && m === 'GET') return musicBlocks(env);
  if (p === '/music/reports' && m === 'GET') {
    await requireOwner(env, req);
    return musicReportList(env);
  }
  if (p === '/music/blocks' && m === 'PATCH') {
    await requireOwner(env, req);
    return musicDecide(env, await body(req));
  }

  /* 다른 서비스·자동화가 알림을 넣는 내부 엔드포인트 */
  if (p === '/notify' && m === 'POST') return internalNotify(env, req);

  return error(404, 'not_found', '없는 주소입니다.');
}

/* ---------------------------------------------------------------- 도우미 */
function json(o, status = 200, extra) {
  return new Response(JSON.stringify(o), { status, headers: { ...JSONH, ...(extra || {}) } });
}
function error(status, code, message) {
  const e = new Error(message); e.status = status; e.code = code; e.public = true; throw e;
}
async function body(req) {
  const len = Number(req.headers.get('content-length') || 0);
  if (len > MAX_BODY) error(413, 'too_large', '요청이 너무 큽니다.');
  const text = await req.text();
  if (!text) return {};
  try { return JSON.parse(text); } catch (e) { error(400, 'bad_json', '요청 형식이 올바르지 않습니다.'); }
}
const now = () => new Date().toISOString();
const uid = (pfx) => pfx + btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(12)))).replace(/[+/=]/g, '').slice(0, 16);

function b64url(buf) {
  return btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}
function unb64url(s) {
  s = s.replace(/-/g, '+').replace(/_/g, '/');
  while (s.length % 4) s += '=';
  return Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
}
async function sha256hex(s) {
  const d = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, '0')).join('');
}
async function pbkdf2(password, salt, iters) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(password), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: iters }, key, 256);
  return b64url(bits);
}
async function hashPassword(password) {
  const iters = 100000;
  const salt = crate(16);
  return `pbkdf2$${iters}$${b64url(salt)}$${await pbkdf2(password, salt, iters)}`;
}
function crate(n) { return crypto.getRandomValues(new Uint8Array(n)); }
async function verifyPassword(password, stored) {
  if (!stored) return false;
  const [scheme, iters, salt, hash] = String(stored).split('$');
  if (scheme !== 'pbkdf2' || !salt || !hash) return false;
  const got = await pbkdf2(password, unb64url(salt), Number(iters) || 100000);
  return timingSafeEqual(got, hash);
}
function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}
function publicUser(u) {
  return { id: u.id, email: u.email, name: u.name, avatar: u.avatar || '', created_at: u.created_at, has_password: !!u.pw_hash };
}

/* ---------------------------------------------------------------- 세션 */
async function newSession(env, userId, req) {
  const token = b64url(crate(32));
  const hash = await sha256hex(token);
  const exp = new Date(Date.now() + SES_DAYS * 864e5).toISOString();
  await env.DB.prepare('INSERT INTO sessions (token_hash,user_id,created_at,expires_at,ua) VALUES (?,?,?,?,?)')
    .bind(hash, userId, now(), exp, (req && req.headers ? req.headers.get('User-Agent') || '' : '').slice(0, 180)).run();
  return { token, expires_at: exp };
}
async function requireUser(env, req) {
  const h = req.headers.get('Authorization') || '';
  const token = h.replace(/^Bearer\s+/i, '').trim();
  if (!token) error(401, 'no_token', '로그인이 필요합니다.');
  const hash = await sha256hex(token);
  const row = await env.DB.prepare('SELECT u.* , s.expires_at AS ses_exp, s.token_hash AS ses_hash FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=?')
    .bind(hash).first();
  if (!row) error(401, 'bad_token', '로그인 정보가 만료되었습니다. 다시 로그인해 주세요.');
  if (row.ses_exp && row.ses_exp < now()) {
    await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(hash).run();
    error(401, 'expired', '로그인 정보가 만료되었습니다. 다시 로그인해 주세요.');
  }
  return row;
}

/* ---------------------------------------------------------------- 이메일 계정 */
function normEmail(v) {
  const e = String(v || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(e)) error(400, 'bad_email', '이메일 주소를 확인해 주세요.');
  return e;
}
async function signup(env, b, req) {
  const email = normEmail(b.email);
  const password = String(b.password || '');
  if (password.length < 8) error(400, 'weak_password', '비밀번호는 8자 이상으로 정해 주세요.');
  const name = String(b.name || '').trim().slice(0, 40) || email.split('@')[0];
  const dup = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(email).first();
  if (dup) error(409, 'email_taken', '이미 가입된 이메일입니다.');
  const id = uid('u_');
  const t = now();
  await env.DB.prepare('INSERT INTO users (id,email,pw_hash,name,created_at,updated_at) VALUES (?,?,?,?,?,?)')
    .bind(id, email, await hashPassword(password), name, t, t).run();
  await env.DB.prepare('INSERT INTO settings (user_id,theme,font_scale,updated_at) VALUES (?,?,?,?)')
    .bind(id, 'light', 'md', t).run();
  const ses = await newSession(env, id, req);
  const u = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(id).first();
  return json({ user: publicUser(u), ...ses, settings: { theme: 'light', font_scale: 'md' } }, 201);
}
async function login(env, b, req) {
  const email = normEmail(b.email);
  const password = String(b.password || '');
  const u = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  if (!u || !(await verifyPassword(password, u.pw_hash))) error(401, 'bad_credentials', '이메일 또는 비밀번호가 맞지 않습니다.');
  const ses = await newSession(env, u.id, req);
  return json({ user: publicUser(u), ...ses, settings: await getSettings(env, u.id) });
}
async function logout(env, req) {
  const h = req.headers.get('Authorization') || '';
  const token = h.replace(/^Bearer\s+/i, '').trim();
  if (token) await env.DB.prepare('DELETE FROM sessions WHERE token_hash=?').bind(await sha256hex(token)).run();
  return json({ ok: true });
}
async function updateProfile(env, u, b) {
  const name = String(b.name == null ? u.name : b.name).trim().slice(0, 40);
  if (!name) error(400, 'bad_name', '이름을 입력해 주세요.');
  const avatar = String(b.avatar == null ? (u.avatar || '') : b.avatar).slice(0, 500);
  await env.DB.prepare('UPDATE users SET name=?, avatar=?, updated_at=? WHERE id=?').bind(name, avatar, now(), u.id).run();
  const fresh = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(u.id).first();
  return json({ user: publicUser(fresh) });
}
async function changePassword(env, u, b) {
  const cur = String(b.current || '');
  const next = String(b.next || b.password || '');
  if (u.pw_hash && !(await verifyPassword(cur, u.pw_hash))) error(401, 'bad_password', '지금 비밀번호가 맞지 않습니다.');
  if (next.length < 8) error(400, 'weak_password', '새 비밀번호는 8자 이상으로 정해 주세요.');
  await env.DB.prepare('UPDATE users SET pw_hash=?, updated_at=? WHERE id=?').bind(await hashPassword(next), now(), u.id).run();
  // 다른 기기 세션은 끊고 지금 기기만 남긴다
  await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').bind(u.id, u.ses_hash || '').run();
  return json({ ok: true });
}
/* ---------------------------------------------------------------- 비밀번호 찾기(재설정 코드) */
const RESET_TTL_MS = 30 * 60 * 1000;    // 재설정 코드 유효 30분
const RESET_MAX_PER_HOUR = 5;           // 사용자당 시간당 5회까지 요청
const RESET_MAX_ATTEMPTS = 5;           // 코드 입력 5회 실패하면 폐기

async function sendResetMail(env, email, code) {
  // 발신 주소가 없으면 보내지 않는다. 보내는 경로는 순서대로:
  //  1) RESEND_API_KEY가 있으면 Resend(인증된 발신 도메인이 필요),
  //  2) GITHUB_DISPATCH_TOKEN이 있으면 라임리 아침 메일과 같은 네이버 SMTP 경로
  //     (GitHub Actions가 limery 저장소의 시크릿으로 보낸다. 메일 도착까지 1~2분 걸릴 수 있다),
  //  3) 그 외에는 MailChannels.
  // 발신 주소 기본값은 lets-account Pages 도메인. MAIL_FROM 환경변수로 바꿀 수 있다.
  const from = (env.MAIL_FROM || 'lets@lets-account.pages.dev').trim();
  if (!from) return false;
  const subject = '[렛츠] 비밀번호 재설정 코드';
  const text = '렛츠 비밀번호 재설정 코드입니다.\n\n' + code + '\n\n이 코드는 30분 동안만 쓸 수 있고, 한 번만 쓸 수 있습니다.\n본인이 요청한 게 아니라면 이 메일을 무시해 주세요.';
  const html = '<p>렛츠 비밀번호 재설정 코드입니다.</p><p style="font-size:28px;font-weight:800;letter-spacing:4px">' + code + '</p><p>이 코드는 30분 동안만 쓸 수 있고, 한 번만 쓸 수 있습니다.<br>본인이 요청한 게 아니라면 이 메일을 무시해 주세요.</p>';
  try {
    if (env.RESEND_API_KEY) {
      const r = await fetch('https://api.resend.com/emails', { method: 'POST',
        headers: { Authorization: 'Bearer ' + env.RESEND_API_KEY, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from, to: email, subject, text }) });
      return r.ok;
    }
    if (env.GITHUB_DISPATCH_TOKEN) {
      const d = await fetch('https://api.github.com/repos/pyw31337/limery/dispatches', { method: 'POST',
        headers: { Authorization: 'Bearer ' + env.GITHUB_DISPATCH_TOKEN, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'Content-Type': 'application/json', 'User-Agent': 'lets-account' },
        body: JSON.stringify({ event_type: 'lets-reset-mail', client_payload: { to: email, subject, text, html, code } }) });
      if (d.status === 204) return true;
    }
    const r = await fetch('https://api.mailchannels.net/tx/v1/send', { method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ personalizations: [{ to: [{ email }] }],
        from: { email: from, name: '렛츠' }, subject, content: [{ type: 'text/plain', value: text }] }) });
    return r.status === 202 || r.ok;
  } catch (e) { return false; }
}
async function forgotPassword(env, b) {
  const email = normEmail(b.email);
  const u = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(email).first();
  // 계정이 있는지, 메일을 보냈는지는 겉으로 드러내지 않는다(계정 존재 여부 추측 방지).
  const mailOn = !!(env.MAIL_FROM || '').trim();
  if (!u) return json({ ok: true, mail: mailOn });
  const hourAgo = new Date(Date.now() - 3600 * 1000).toISOString();
  const cnt = await env.DB.prepare('SELECT COUNT(*) AS n FROM password_resets WHERE user_id=? AND created_at>?').bind(u.id, hourAgo).first();
  if ((cnt && cnt.n || 0) >= RESET_MAX_PER_HOUR) return json({ ok: true, mail: mailOn });
  await env.DB.prepare('UPDATE password_resets SET used_at=? WHERE user_id=? AND used_at IS NULL').bind(now(), u.id).run();
  const raw = new Uint32Array(1); crypto.getRandomValues(raw);
  const code = String(100000 + (raw[0] % 900000));
  const exp = new Date(Date.now() + RESET_TTL_MS).toISOString();
  await env.DB.prepare('INSERT INTO password_resets (id,user_id,token_hash,expires_at,attempts,used_at,created_at) VALUES (?,?,?,?,0,NULL,?)')
    .bind(uid('pr_'), u.id, await sha256hex(code), exp, now()).run();
  const sent = await sendResetMail(env, email, code);
  return json({ ok: true, mail: sent });
}
async function resetPassword(env, b, req) {
  const email = normEmail(b.email);
  const code = String(b.code || '').replace(/\D/g, '');
  const password = String(b.password || b.next || '');
  if (code.length !== 6) error(400, 'bad_code', '재설정 코드 6자리를 입력해 주세요.');
  if (password.length < 8) error(400, 'weak_password', '새 비밀번호는 8자 이상으로 정해 주세요.');
  const u = await env.DB.prepare('SELECT * FROM users WHERE email=?').bind(email).first();
  if (!u) error(400, 'bad_code', '재설정 코드가 맞지 않거나 만료되었습니다.');
  const row = await env.DB.prepare('SELECT * FROM password_resets WHERE user_id=? AND used_at IS NULL ORDER BY created_at DESC LIMIT 1').bind(u.id).first();
  if (!row || row.expires_at < now()) error(400, 'bad_code', '재설정 코드가 맞지 않거나 만료되었습니다.');
  if (row.attempts >= RESET_MAX_ATTEMPTS) {
    await env.DB.prepare('UPDATE password_resets SET used_at=? WHERE id=?').bind(now(), row.id).run();
    error(400, 'bad_code', '재설정 코드가 맞지 않거나 만료되었습니다.');
  }
  if ((await sha256hex(code)) !== row.token_hash) {
    await env.DB.prepare('UPDATE password_resets SET attempts=attempts+1 WHERE id=?').bind(row.id).run();
    error(400, 'bad_code', '재설정 코드가 맞지 않거나 만료되었습니다.');
  }
  await env.DB.prepare('UPDATE password_resets SET used_at=? WHERE id=?').bind(now(), row.id).run();
  await env.DB.prepare('UPDATE users SET pw_hash=?, updated_at=? WHERE id=?').bind(await hashPassword(password), now(), u.id).run();
  // 다른 기기 세션은 전부 끊고, 지금 바꾼 기기로만 새로 로그인한다.
  await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id).run();
  const ses = await newSession(env, u.id, req);
  const fresh = await env.DB.prepare('SELECT * FROM users WHERE id=?').bind(u.id).first();
  return json({ user: publicUser(fresh), ...ses, settings: await getSettings(env, u.id) });
}
async function deleteAccount(env, u, b) {
  if (u.pw_hash) {
    const pw = String(b.password || '');
    if (!(await verifyPassword(pw, u.pw_hash))) error(401, 'bad_password', '비밀번호가 맞지 않습니다. 계정을 지우려면 비밀번호를 넣어 주세요.');
  }
  const tables = ['playlist_items WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id=?)', 'playlists WHERE user_id=?',
    'reactions WHERE user_id=?', 'recent_views WHERE user_id=?', 'comments WHERE user_id=?', 'bookmarks WHERE user_id=?',
    'user_assets WHERE user_id=?',
    'notifications WHERE user_id=?', 'notification_prefs WHERE user_id=?', 'push_subscriptions WHERE user_id=?',
    'settings WHERE user_id=?', 'oauth_accounts WHERE user_id=?', 'sessions WHERE user_id=?'];
  const stmts = tables.map((t) => env.DB.prepare('DELETE FROM ' + t).bind(u.id));
  stmts.push(env.DB.prepare('DELETE FROM users WHERE id=?').bind(u.id));
  await env.DB.batch(stmts);
  return json({ ok: true, deleted: true });
}

/* ---------------------------------------------------------------- 환경설정 */
const THEMES = ['light', 'dark', 'system'];
const FONT_SCALES = ['sm', 'md', 'lg'];
async function getSettings(env, userId) {
  const r = await env.DB.prepare('SELECT theme,font_scale,data,updated_at FROM settings WHERE user_id=?').bind(userId).first();
  if (!r) return { theme: 'light', font_scale: 'md' };
  let extra = {};
  try { extra = JSON.parse(r.data || '{}'); } catch (e) { /* 무시 */ }
  return { theme: r.theme || 'light', font_scale: r.font_scale || 'md', ...extra, updated_at: r.updated_at };
}
async function putSettings(env, u, b) {
  const cur = await getSettings(env, u.id);
  const theme = THEMES.includes(b.theme) ? b.theme : cur.theme;
  const font_scale = FONT_SCALES.includes(b.font_scale) ? b.font_scale : cur.font_scale;
  const extra = { ...cur };
  delete extra.theme; delete extra.font_scale; delete extra.updated_at;
  if (b.extra && typeof b.extra === 'object') Object.assign(extra, b.extra);
  await env.DB.prepare('INSERT INTO settings (user_id,theme,font_scale,data,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET theme=excluded.theme,font_scale=excluded.font_scale,data=excluded.data,updated_at=excluded.updated_at')
    .bind(u.id, theme, font_scale, JSON.stringify(extra), now()).run();
  return json({ settings: await getSettings(env, u.id) });
}

/* ---------------------------------------------------------------- 공통 정규화 */
function normApp(v, fallback) {
  const a = String(v || '').trim().toLowerCase();
  return APPS.includes(a) ? a : (fallback || 'music');
}
/** 콘텐츠 한 건의 메타데이터. URL 은 https/http 또는 같은 출처 경로만 */
function itemMeta(b, app) {
  const item = String(b.item || b.item_id || '').slice(0, 300);
  const rel = (v, n) => String(v == null ? '' : v).trim().slice(0, n);
  let target = rel(b.target_url || b.url, 900);
  if (target && !/^https?:\/\//.test(target)) {
    if (target.startsWith('/')) target = 'https://pyw31337.github.io' + target;
    else target = '';
  }
  return {
    app,
    item,
    title: rel(b.title || b.item_title, 200),
    subtitle: rel(b.subtitle || b.desc, 300),
    image: rel(b.image_url || b.image, 900),
    target,
  };
}

/* ---------------------------------------------------------------- 반응 */
async function listReactions(env, u, url) {
  const scopeAll = url.searchParams.get('scope') === 'all' || url.searchParams.get('app') === 'all';
  const app = normApp(url.searchParams.get('app'));
  const lim = Math.min(Number(url.searchParams.get('limit')) || 500, 2000);
  const rs = scopeAll
    ? await env.DB.prepare(`SELECT app,item_id,value,tags,title,subtitle,image_url,target_url,updated_at FROM reactions WHERE user_id=? ORDER BY updated_at DESC LIMIT ?`).bind(u.id, lim).all()
    : await env.DB.prepare(`SELECT app,item_id,value,tags,title,subtitle,image_url,target_url,updated_at FROM reactions WHERE user_id=? AND app=? ORDER BY updated_at DESC LIMIT ?`).bind(u.id, app, lim).all();
  return json({
    app: scopeAll ? 'all' : app,
    items: (rs.results || []).map((r) => ({
      app: r.app, item: r.item_id, value: r.value, tags: parseTags(r.tags), title: r.title || '', subtitle: r.subtitle || '',
      image: r.image_url || '', target_url: r.target_url || '', at: r.updated_at,
    })),
  });
}
/** 취향 태그 — 배열·쉼표 문자열 어느 쪽이든 받아 16개까지 JSON 으로 보관한다 */
function tagList(v) {
  let arr = [];
  if (Array.isArray(v)) arr = v;
  else if (typeof v === 'string' && v.trim()) arr = v.split(',');
  const out = [];
  for (const t of arr) {
    const s = String(t == null ? '' : t).trim().replace(/\s+/g, ' ').slice(0, 48);
    if (!s || out.indexOf(s) >= 0) continue;
    out.push(s);
    if (out.length >= 16) break;
  }
  return out;
}
function parseTags(v) {
  if (!v) return [];
  try { const a = JSON.parse(v); return Array.isArray(a) ? a : tagList(a); } catch (e) { return tagList(v); }
}
/** 취향 요약 — 선호(1)·비선호(-1) 태그를 합쳐 가중치를 낸다 */
async function myTaste(env, u, url) {
  const raw = url.searchParams.get('app');
  const scopeAll = url.searchParams.get('scope') === 'all' || raw === 'all' || !raw;
  const app = scopeAll ? 'all' : normApp(raw);
  const rows = scopeAll
    ? await env.DB.prepare('SELECT app,item_id,value,tags,title,target_url,updated_at FROM reactions WHERE user_id=? ORDER BY updated_at DESC LIMIT 2000').bind(u.id).all()
    : await env.DB.prepare('SELECT app,item_id,value,tags,title,target_url,updated_at FROM reactions WHERE user_id=? AND app=? ORDER BY updated_at DESC LIMIT 2000').bind(u.id, app).all();
  const items = rows.results || [];
  const acc = {};
  let up = 0, down = 0;
  for (const r of items) {
    const w = r.value === -1 ? -1.5 : 1;
    if (r.value === -1) down++; else up++;
    for (const tag of parseTags(r.tags)) {
      const a = acc[tag] || (acc[tag] = { tag, score: 0, up: 0, down: 0 });
      a.score += w;
      if (w > 0) a.up++; else a.down++;
    }
  }
  const tags = Object.values(acc).sort((a, b) => b.score - a.score);
  const maxPos = tags.reduce((m, x) => Math.max(m, x.score), 0) || 1;
  const maxNeg = tags.reduce((m, x) => Math.min(m, x.score), 0) || -1;
  const out = tags.map((x) => ({
    tag: x.tag, up: x.up, down: x.down,
    score: Math.round(x.score * 100) / 100,
    share: x.score > 0 ? Math.round((x.score / maxPos) * 1000) / 1000 : 0,
    avoid: x.score < 0 ? Math.round((x.score / maxNeg) * 1000) / 1000 : 0,
  }));
  return json({
    app, up, down, total: items.length,
    tags: out,
    updated_at: items[0] ? items[0].updated_at : null,
  });
}
async function putReaction(env, u, b) {
  const app = normApp(b.app);
  const meta = itemMeta(b, app);
  if (!meta.item) error(400, 'bad_item', '곡이나 작품을 찾을 수 없습니다.');
  const value = b.value === -1 ? -1 : b.value === 0 ? 0 : 1;
  if (value === 0) {
    await env.DB.prepare('DELETE FROM reactions WHERE user_id=? AND app=? AND item_id=?').bind(u.id, app, meta.item).run();
    return json({ ok: true, item: meta.item, value: 0 });
  }
  const tags = JSON.stringify(tagList(b.tags));
  await env.DB.prepare(`INSERT INTO reactions (user_id,app,item_id,value,tags,title,subtitle,image_url,target_url,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,app,item_id) DO UPDATE SET value=excluded.value,
        tags=CASE WHEN excluded.tags<>'[]' THEN excluded.tags ELSE reactions.tags END,
        title=CASE WHEN excluded.title<>'' THEN excluded.title ELSE reactions.title END,
        subtitle=CASE WHEN excluded.subtitle<>'' THEN excluded.subtitle ELSE reactions.subtitle END,
        image_url=CASE WHEN excluded.image_url<>'' THEN excluded.image_url ELSE reactions.image_url END,
        target_url=CASE WHEN excluded.target_url<>'' THEN excluded.target_url ELSE reactions.target_url END,
        updated_at=excluded.updated_at`)
    .bind(u.id, app, meta.item, value, tags, meta.title, meta.subtitle, meta.image, meta.target, now()).run();
  return json({ ok: true, item: meta.item, value, tags: tagList(b.tags) });
}
async function bulkReactions(env, u, b) {
  const app = normApp(b.app);
  const items = Array.isArray(b.items) ? b.items.slice(0, 3000) : [];
  if (!items.length) return json({ ok: true, merged: 0 });
  const stmts = items.filter((x) => x && (x.item || x.item_id)).map((x) => env.DB.prepare(
    `INSERT INTO reactions (user_id,app,item_id,value,tags,title,subtitle,image_url,target_url,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)
     ON CONFLICT(user_id,app,item_id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at`)
    .bind(u.id, app, String(x.item || x.item_id).slice(0, 300), x.value === -1 ? -1 : 1,
      JSON.stringify(tagList(x.tags)),
      String(x.title || '').slice(0, 200), String(x.subtitle || '').slice(0, 300),
      String(x.image || x.image_url || '').slice(0, 900), String(x.target_url || '').slice(0, 900), now()));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  return json({ ok: true, merged: stmts.length });
}

/* ---------------------------------------------------------------- 내 자산·부채
   비공개 표 user_assets. 로그인 본인(user_id) 범위로만 읽고 쓴다.
   - category: stock | etf | realestate | cash | debt | pension | other(차량 등 기타)
   - 주식·ETF: quantity·avg_price(원화 환산 평단)를 두고, 평가금액은 화면이 실시간 시세로 계산한다.
   - 부동산·현금·연금·부채: manual_value_krw(원)를 두고, meta 에 동호수·금리·월 상환액·기준일을 담는다.
   값은 서버에서 합산하지 않는다 — 화면과 같은 계산(시세 결합)을 할 수 없기 때문에 원장만 보관한다. */
const ASSET_CATEGORIES = ['stock', 'etf', 'realestate', 'cash', 'debt', 'pension', 'other'];
const ASSETS_MAX = 200;
const ASSET_META_MAX = 8192;

function numOrNull(v) {
  if (v === null || v === undefined || v === '') return null;
  const x = Number(v);
  if (!Number.isFinite(x) || x < 0 || x > 1e15) return null;
  return Math.round(x * 1e4) / 1e4;
}
function assetMeta(v) {
  if (v === null || v === undefined || v === '') return {};
  let o = v;
  if (typeof o === 'string') {
    if (o.length > ASSET_META_MAX) error(400, 'meta_too_large', '메타 정보가 너무 큽니다.');
    try { o = JSON.parse(o); } catch (e) { error(400, 'bad_meta', '메타 정보 형식이 올바르지 않습니다.'); }
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
  const s = JSON.stringify(o);
  if (s.length > ASSET_META_MAX) error(400, 'meta_too_large', '메타 정보가 너무 큽니다.');
  return o;
}
function parseMeta(v) {
  if (!v) return {};
  try { const o = JSON.parse(v); return o && typeof o === 'object' && !Array.isArray(o) ? o : {}; } catch (e) { return {}; }
}
function assetOut(r) {
  return {
    id: r.id, category: r.category, symbol_or_code: r.symbol_or_code || '', name: r.name || '',
    quantity: r.quantity === null || r.quantity === undefined ? null : Number(r.quantity),
    avg_price: r.avg_price === null || r.avg_price === undefined ? null : Number(r.avg_price),
    currency: r.currency || 'KRW',
    manual_value_krw: r.manual_value_krw === null || r.manual_value_krw === undefined ? null : Number(r.manual_value_krw),
    meta: parseMeta(r.meta_json),
    created_at: r.created_at, updated_at: r.updated_at,
  };
}
/** 요청 본문 → 저장할 값. 기존 행이 있으면 빠진 항목은 그대로 둔다. */
function assetFields(b, cur) {
  const cat = String(b.category == null ? (cur ? cur.category : '') : b.category).trim().toLowerCase();
  if (!ASSET_CATEGORIES.includes(cat)) error(400, 'bad_category', '자산 종류를 확인해 주세요.');
  const name = String(b.name == null ? (cur ? cur.name : '') : b.name).trim().slice(0, 120);
  if (!name) error(400, 'bad_name', '이름을 입력해 주세요.');
  const symbol = String(b.symbol_or_code == null ? (cur ? cur.symbol_or_code : '') : b.symbol_or_code).trim().toUpperCase().slice(0, 40);
  const currency = String(b.currency == null ? (cur ? cur.currency : 'KRW') : b.currency).trim().toUpperCase() === 'USD' ? 'USD' : 'KRW';
  const qty = b.quantity === undefined && cur ? cur.quantity : numOrNull(b.quantity);
  const avg = b.avg_price === undefined && cur ? cur.avg_price : numOrNull(b.avg_price);
  const mv = b.manual_value_krw === undefined && cur ? cur.manual_value_krw : numOrNull(b.manual_value_krw);
  const meta = b.meta === undefined && cur ? parseMeta(cur.meta_json) : assetMeta(b.meta);
  return { cat, name, symbol, currency, qty, avg, mv, meta };
}
async function listAssets(env, u, url) {
  const cat = String(url.searchParams.get('category') || '').trim().toLowerCase();
  const rs = cat && ASSET_CATEGORIES.includes(cat)
    ? await env.DB.prepare('SELECT * FROM user_assets WHERE user_id=? AND category=? ORDER BY category, created_at').bind(u.id, cat).all()
    : await env.DB.prepare('SELECT * FROM user_assets WHERE user_id=? ORDER BY category, created_at').bind(u.id).all();
  const items = (rs.results || []).map(assetOut);
  return json({ items, count: items.length });
}
async function getAsset(env, u, id) {
  const r = await env.DB.prepare('SELECT * FROM user_assets WHERE id=? AND user_id=?').bind(id, u.id).first();
  if (!r) error(404, 'not_found', '자산을 찾을 수 없습니다.');
  return json({ item: assetOut(r) });
}
async function createAsset(env, u, b) {
  const f = assetFields(b, null);
  const c = await env.DB.prepare('SELECT COUNT(*) AS c FROM user_assets WHERE user_id=?').bind(u.id).first();
  if (c && c.c >= ASSETS_MAX) error(400, 'too_many_assets', `자산은 ${ASSETS_MAX}개까지만 두울 수 있습니다.`);
  const id = uid('as_');
  const t = now();
  await env.DB.prepare(`INSERT INTO user_assets (id,user_id,category,symbol_or_code,name,quantity,avg_price,currency,manual_value_krw,meta_json,created_at,updated_at)
      VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`)
    .bind(id, u.id, f.cat, f.symbol, f.name, f.qty, f.avg, f.currency, f.mv, JSON.stringify(f.meta), t, t).run();
  const r = await env.DB.prepare('SELECT * FROM user_assets WHERE id=? AND user_id=?').bind(id, u.id).first();
  return json({ item: assetOut(r) }, 201);
}
async function updateAsset(env, u, id, b) {
  const cur = await env.DB.prepare('SELECT * FROM user_assets WHERE id=? AND user_id=?').bind(id, u.id).first();
  if (!cur) error(404, 'not_found', '자산을 찾을 수 없습니다.');
  const f = assetFields(b, cur);
  await env.DB.prepare(`UPDATE user_assets SET category=?,symbol_or_code=?,name=?,quantity=?,avg_price=?,currency=?,manual_value_krw=?,meta_json=?,updated_at=?
      WHERE id=? AND user_id=?`)
    .bind(f.cat, f.symbol, f.name, f.qty, f.avg, f.currency, f.mv, JSON.stringify(f.meta), now(), id, u.id).run();
  const r = await env.DB.prepare('SELECT * FROM user_assets WHERE id=? AND user_id=?').bind(id, u.id).first();
  return json({ item: assetOut(r) });
}
async function deleteAsset(env, u, id) {
  const r = await env.DB.prepare('DELETE FROM user_assets WHERE id=? AND user_id=?').bind(id, u.id).run();
  return json({ ok: true, removed: (r.meta && r.meta.changes) || 0 });
}

/* ---------------------------------------------------------------- 최근 본 */
async function putView(env, u, b) {
  const app = normApp(b.app);
  const meta = itemMeta(b, app);
  if (!meta.item) error(400, 'bad_item', '무엇을 보았는지 알 수 없습니다.');
  const t = now();
  await env.DB.prepare(`INSERT INTO recent_views (user_id,app,item_id,title,subtitle,image_url,target_url,viewed_at)
      VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,app,item_id) DO UPDATE SET title=CASE WHEN excluded.title<>'' THEN excluded.title ELSE recent_views.title END,
        subtitle=CASE WHEN excluded.subtitle<>'' THEN excluded.subtitle ELSE recent_views.subtitle END,
        image_url=CASE WHEN excluded.image_url<>'' THEN excluded.image_url ELSE recent_views.image_url END,
        target_url=CASE WHEN excluded.target_url<>'' THEN excluded.target_url ELSE recent_views.target_url END,
        viewed_at=excluded.viewed_at`)
    .bind(u.id, app, meta.item, meta.title, meta.subtitle, meta.image, meta.target, t).run();
  // 오래된 기록은 사용자당 VIEWS_KEEP 건만 남긴다
  const n = await env.DB.prepare('SELECT COUNT(*) AS c FROM recent_views WHERE user_id=?').bind(u.id).first();
  if (n && n.c > VIEWS_KEEP) {
    await env.DB.prepare(`DELETE FROM recent_views WHERE user_id=? AND item_id IN (
        SELECT item_id FROM recent_views WHERE user_id=? AND app=? ORDER BY viewed_at ASC LIMIT ?)`)
      .bind(u.id, u.id, app, Math.max(0, n.c - VIEWS_KEEP)).run();
  }
  return json({ ok: true, viewed_at: t });
}
async function listViews(env, u, url) {
  const scopeAll = url.searchParams.get('scope') === 'all' || url.searchParams.get('app') === 'all';
  const app = normApp(url.searchParams.get('app'));
  const lim = Math.min(Number(url.searchParams.get('limit')) || 50, 500);
  const rs = scopeAll
    ? await env.DB.prepare('SELECT * FROM recent_views WHERE user_id=? ORDER BY viewed_at DESC LIMIT ?').bind(u.id, lim).all()
    : await env.DB.prepare('SELECT * FROM recent_views WHERE user_id=? AND app=? ORDER BY viewed_at DESC LIMIT ?').bind(u.id, app, lim).all();
  return json({ items: (rs.results || []).map(viewOut) });
}
function viewOut(r) {
  return { app: r.app, item: r.item_id, title: r.title || '', subtitle: r.subtitle || '', image: r.image_url || '', target_url: r.target_url || '', at: r.viewed_at };
}
async function clearViews(env, u, url) {
  const app = url.searchParams.get('app');
  if (app && app !== 'all') {
    await env.DB.prepare('DELETE FROM recent_views WHERE user_id=? AND app=?').bind(u.id, normApp(app)).run();
  } else {
    await env.DB.prepare('DELETE FROM recent_views WHERE user_id=?').bind(u.id).run();
  }
  return json({ ok: true });
}

/* ---------------------------------------------------------------- 댓글·메모 */
async function listComments(env, u, url) {
  const item = url.searchParams.get('item');
  const lim = Math.min(Number(url.searchParams.get('limit')) || 50, 500);
  let rs;
  if (item) {
    rs = await env.DB.prepare('SELECT * FROM comments WHERE user_id=? AND app=? AND item_id=? ORDER BY created_at DESC LIMIT ?')
      .bind(u.id, normApp(url.searchParams.get('app')), String(item).slice(0, 300), lim).all();
  } else if (url.searchParams.get('scope') === 'all' || url.searchParams.get('app') === 'all') {
    rs = await env.DB.prepare('SELECT * FROM comments WHERE user_id=? ORDER BY created_at DESC LIMIT ?').bind(u.id, lim).all();
  } else {
    rs = await env.DB.prepare('SELECT * FROM comments WHERE user_id=? AND app=? ORDER BY created_at DESC LIMIT ?')
      .bind(u.id, normApp(url.searchParams.get('app')), lim).all();
  }
  return json({ items: (rs.results || []).map(commentOut) });
}
function commentOut(r) {
  return {
    id: r.id, app: r.app, item: r.item_id, title: r.item_title || '', target_url: r.target_url || '',
    body: r.body, created_at: r.created_at, updated_at: r.updated_at,
  };
}
async function addComment(env, u, b) {
  const app = normApp(b.app);
  const meta = itemMeta(b, app);
  const text = String(b.body || '').trim().slice(0, COMMENTS_MAX);
  if (!meta.item) error(400, 'bad_item', '어느 콘텐츠에 남길지 알 수 없습니다.');
  if (!text) error(400, 'empty', '내용을 입력해 주세요.');
  const id = uid('c_');
  const t = now();
  await env.DB.prepare('INSERT INTO comments (id,user_id,app,item_id,item_title,target_url,body,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .bind(id, u.id, app, meta.item, meta.title, meta.target, text, t, t).run();
  const row = await env.DB.prepare('SELECT * FROM comments WHERE id=?').bind(id).first();
  return json({ comment: commentOut(row) }, 201);
}
async function ownComment(env, u, id) {
  const row = await env.DB.prepare('SELECT * FROM comments WHERE id=? AND user_id=?').bind(id, u.id).first();
  if (!row) error(404, 'no_comment', '댓글을 찾을 수 없습니다.');
  return row;
}
async function editComment(env, u, id, b) {
  const row = await ownComment(env, u, id);
  const text = String(b.body == null ? row.body : b.body).trim().slice(0, COMMENTS_MAX);
  if (!text) error(400, 'empty', '내용을 입력해 주세요.');
  await env.DB.prepare('UPDATE comments SET body=?, updated_at=? WHERE id=?').bind(text, now(), id).run();
  return json({ comment: { ...commentOut(row), body: text, updated_at: now() } });
}
async function deleteComment(env, u, id) {
  await ownComment(env, u, id);
  await env.DB.prepare('DELETE FROM comments WHERE id=?').bind(id).run();
  return json({ ok: true });
}

/* ---------------------------------------------------------------- 북마크 */
async function listBookmarks(env, u, url) {
  const scopeAll = url.searchParams.get('scope') === 'all' || url.searchParams.get('app') === 'all';
  const lim = Math.min(Number(url.searchParams.get('limit')) || 100, 500);
  const rs = scopeAll
    ? await env.DB.prepare('SELECT * FROM bookmarks WHERE user_id=? ORDER BY created_at DESC LIMIT ?').bind(u.id, lim).all()
    : await env.DB.prepare('SELECT * FROM bookmarks WHERE user_id=? AND app=? ORDER BY created_at DESC LIMIT ?').bind(u.id, normApp(url.searchParams.get('app')), lim).all();
  return json({ items: (rs.results || []).map((r) => ({
    app: r.app, item: r.item_id, title: r.title || '', subtitle: r.subtitle || '',
    image: r.image_url || '', target_url: r.target_url || '', at: r.created_at,
  })) });
}
async function putBookmark(env, u, b) {
  const app = normApp(b.app);
  const meta = itemMeta(b, app);
  if (!meta.item) error(400, 'bad_item', '무엇을 담을지 알 수 없습니다.');
  const value = b.value === 0 || b.value === false ? 0 : 1;
  if (!value) {
    await env.DB.prepare('DELETE FROM bookmarks WHERE user_id=? AND app=? AND item_id=?').bind(u.id, app, meta.item).run();
    return json({ ok: true, item: meta.item, value: 0 });
  }
  await env.DB.prepare(`INSERT INTO bookmarks (user_id,app,item_id,title,subtitle,image_url,target_url,created_at) VALUES (?,?,?,?,?,?,?,?)
      ON CONFLICT(user_id,app,item_id) DO UPDATE SET title=CASE WHEN excluded.title<>'' THEN excluded.title ELSE bookmarks.title END,
        subtitle=CASE WHEN excluded.subtitle<>'' THEN excluded.subtitle ELSE bookmarks.subtitle END,
        image_url=CASE WHEN excluded.image_url<>'' THEN excluded.image_url ELSE bookmarks.image_url END,
        target_url=CASE WHEN excluded.target_url<>'' THEN excluded.target_url ELSE bookmarks.target_url END`)
    .bind(u.id, app, meta.item, meta.title, meta.subtitle, meta.image, meta.target, now()).run();
  return json({ ok: true, item: meta.item, value: 1 });
}
async function deleteBookmark(env, u, url) {
  const item = url.searchParams.get('item');
  if (item) {
    await env.DB.prepare('DELETE FROM bookmarks WHERE user_id=? AND app=? AND item_id=?').bind(u.id, normApp(url.searchParams.get('app')), String(item).slice(0, 300)).run();
  } else {
    await env.DB.prepare('DELETE FROM bookmarks WHERE user_id=?').bind(u.id).run();
  }
  return json({ ok: true });
}

/* ---------------------------------------------------------------- 알림 */
async function listNotifications(env, u, url) {
  const lim = Math.min(Number(url.searchParams.get('limit')) || 30, 200);
  const unreadOnly = url.searchParams.get('unread') === '1';
  const app = url.searchParams.get('app');
  const cond = ['user_id=?'];
  const args = [u.id];
  if (unreadOnly) cond.push('read_at IS NULL');
  if (app && app !== 'all') { cond.push('app=?'); args.push(normApp(app)); }
  args.push(lim);
  const rs = await env.DB.prepare(`SELECT * FROM notifications WHERE ${cond.join(' AND ')} ORDER BY created_at DESC LIMIT ?`).bind(...args).all();
  return json({ items: (rs.results || []).map(notifOut) });
}
function notifOut(r) {
  return {
    id: r.id, app: r.app, kind: r.kind || '', title: r.title || '', body: r.body || '',
    target_url: r.target_url || '', image: r.image_url || '', read: !!r.read_at, created_at: r.created_at,
  };
}
async function unreadCount(env, u) {
  const r = await env.DB.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id=? AND read_at IS NULL').bind(u.id).first();
  const byApp = await env.DB.prepare('SELECT app, COUNT(*) AS c FROM notifications WHERE user_id=? AND read_at IS NULL GROUP BY app').bind(u.id).all();
  return json({ unread: (r && r.c) || 0, by_app: (byApp.results || []) });
}
async function markRead(env, u, b) {
  if (b && b.all) {
    await env.DB.prepare('UPDATE notifications SET read_at=? WHERE user_id=? AND read_at IS NULL').bind(now(), u.id).run();
    return json({ ok: true, all: true });
  }
  const ids = Array.isArray(b && b.ids) ? b.ids.slice(0, 300).map(String) : [];
  if (!ids.length) return json({ ok: true, updated: 0 });
  const stmts = ids.map((id) => env.DB.prepare('UPDATE notifications SET read_at=? WHERE id=? AND user_id=?').bind(now(), id, u.id));
  await env.DB.batch(stmts);
  return json({ ok: true, updated: stmts.length });
}
async function clearNotifications(env, u, url) {
  const id = url.searchParams.get('id');
  if (id) await env.DB.prepare('DELETE FROM notifications WHERE id=? AND user_id=?').bind(id, u.id).run();
  else await env.DB.prepare('DELETE FROM notifications WHERE user_id=?').bind(u.id).run();
  return json({ ok: true });
}

const PREF_DEFAULT = { inapp: true, email: false, push: false };
async function getNotifyPrefs(env, u) {
  const rs = await env.DB.prepare('SELECT app,inapp,email,push,updated_at FROM notification_prefs WHERE user_id=?').bind(u.id).all();
  const apps = {};
  for (const a of APPS) apps[a] = { ...PREF_DEFAULT };
  for (const r of rs.results || []) apps[r.app] = { inapp: !!r.inapp, email: !!r.email, push: !!r.push, updated_at: r.updated_at };
  return json({ defaults: PREF_DEFAULT, apps });
}
async function putNotifyPrefs(env, u, b) {
  const app = normApp(b.app, '*');
  const cur = (await env.DB.prepare('SELECT inapp,email,push FROM notification_prefs WHERE user_id=? AND app=?').bind(u.id, app).first()) || PREF_DEFAULT;
  const pick = (v, d) => (v === undefined || v === null ? (d ? 1 : 0) : (v ? 1 : 0));
  const inapp = pick(b.inapp, cur.inapp), email = pick(b.email, cur.email), push = pick(b.push, cur.push);
  await env.DB.prepare(`INSERT INTO notification_prefs (user_id,app,inapp,email,push,updated_at) VALUES (?,?,?,?,?,?)
      ON CONFLICT(user_id,app) DO UPDATE SET inapp=excluded.inapp,email=excluded.email,push=excluded.push,updated_at=excluded.updated_at`)
    .bind(u.id, app, inapp, email, push, now()).run();
  return getNotifyPrefs(env, u);
}

/* 웹 푸시 구독 — 실제 발송은 서버 키(VAPID)와 발송 워커가 맡는다 */
const VAPID_PUBLIC = (env) => env.VAPID_PUBLIC_KEY || '';
async function pushInfo(env, u) {
  const rs = await env.DB.prepare('SELECT id,endpoint,ua,created_at,last_ok_at FROM push_subscriptions WHERE user_id=? ORDER BY created_at DESC LIMIT 20').bind(u.id).all();
  return json({
    enabled: !!VAPID_PUBLIC(env),
    key: VAPID_PUBLIC(env),
    items: (rs.results || []).map((r) => ({ id: r.id, host: hostOf(r.endpoint), created_at: r.created_at, last_ok_at: r.last_ok_at })),
  });
}
function hostOf(endpoint) { try { return new URL(endpoint).host; } catch (e) { return ''; } }
async function pushSubscribe(env, u, b) {
  const s = b.subscription || b;
  const endpoint = String((s && s.endpoint) || '').slice(0, 900);
  const keys = (s && s.keys) || {};
  const p256dh = String(keys.p256dh || s.p256dh || '').slice(0, 300);
  const auth = String(keys.auth || s.auth || '').slice(0, 200);
  if (!/^https:\/\//.test(endpoint) || !p256dh || !auth) error(400, 'bad_subscription', '푸시 구독 정보가 올바르지 않습니다.');
  await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint=?').bind(endpoint).run();
  await env.DB.prepare('INSERT INTO push_subscriptions (id,user_id,endpoint,p256dh,auth,ua,created_at) VALUES (?,?,?,?,?,?,?)')
    .bind(uid('ps_'), u.id, endpoint, p256dh, auth, String(b.ua || '').slice(0, 200), now()).run();
  return json({ ok: true });
}
async function pushUnsubscribe(env, u, url, b) {
  const endpoint = String((b && b.endpoint) || url.searchParams.get('endpoint') || '').slice(0, 900);
  if (endpoint) await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=? AND endpoint=?').bind(u.id, endpoint).run();
  else await env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=?').bind(u.id).run();
  return json({ ok: true });
}

/* ---------------------------------------------------------------- 렛츠뮤직 곡 신고
   신고가 들어오면 곡을 먼저 내리고(hidden) 관리자가 나중에 판단한다.
   장난 신고 대비: 한 사람이 하루에 내릴 수 있는 곡과 하루 전체 자동 내림 수에 한도가 있고,
   넘으면 곡은 그대로 두고 '확인 필요'(pending)로만 쌓는다. 관리자가 다시 공개한 곡은 자동으로 다시 내리지 않는다. */
const OWNER_ID = 'u_lGhM8EzC4sMfOL';   // js/hub-gate.js 와 같은 관리자 계정(구글 로그인 전용)
const REPORT_HIDES = { owner: true, rights: true, content: true, info: false };
const REPORTS_PER_IP = 20;       // 한 사람 하루 접수
const HIDES_PER_IP = 5;          // 한 사람 하루 자동 내림
const HIDES_PER_DAY = 50;        // 전체 하루 자동 내림
const TRACK_ID = /^[\w.:~()'!,+@-]{3,200}$/;
const BLOCKS_TTL = 30 * 1000;
let blocksMemo = null;           // D1 읽기 한도 보호 — 인스턴스마다 30초 동안 다시 읽지 않는다

async function requireOwner(env, req) {
  const u = await requireUser(env, req);
  if (u.id !== OWNER_ID) error(403, 'not_owner', '관리자만 볼 수 있습니다.');
  return u;
}
function reportText(v, max) { return String(v == null ? '' : v).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max); }
function trackId(v) {
  const id = String(v || '');
  if (!TRACK_ID.test(id)) error(400, 'bad_track', '곡 정보를 확인할 수 없습니다.');
  return id;
}

/* 신고자 연락처는 180일 뒤 지운다 — 새 신고가 오거나 관리 화면을 열 때마다 확인한다 */
const purgeContacts = (env) => env.DB.prepare("UPDATE music_reports SET contact='' WHERE created_at<? AND contact<>''").bind(new Date(Date.now() - 180 * 864e5).toISOString());

async function musicReport(env, req, b) {
  const id = trackId(b.track);
  const reason = String(b.reason || '');
  if (!Object.prototype.hasOwnProperty.call(REPORT_HIDES, reason)) error(400, 'bad_reason', '신고 이유를 골라 주세요.');
  const contact = reportText(b.contact, 120);
  if (reason === 'owner' && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(contact)) error(400, 'need_contact', '권리자 신고는 답변 받을 이메일이 필요합니다.');
  if (b.website) return json({ ok: true, hidden: false });   // 사람에게 안 보이는 칸을 채운 자동 프로그램

  const t = now(), day = t.slice(0, 10), since = day + 'T00:00:00.000Z';
  const ip = req.headers.get('CF-Connecting-IP') || '';
  const ipHash = (await sha256hex(`${day}|${ip}|${env.AUTH_SECRET || ''}`)).slice(0, 24);
  const today = await env.DB.prepare('SELECT COUNT(*) AS hides, SUM(ip_hash=?1) AS my_hides FROM music_reports WHERE created_at>=?2 AND hid=1').bind(ipHash, since).first();
  const mine = await env.DB.prepare('SELECT COUNT(*) AS n, SUM(track_id=?1) AS same FROM music_reports WHERE created_at>=?2 AND ip_hash=?3').bind(id, since, ipHash).first();
  if (mine.n >= REPORTS_PER_IP) error(429, 'too_many', '오늘 접수할 수 있는 신고 수를 넘었습니다. 내일 다시 신고해 주세요.');

  const cur = await env.DB.prepare('SELECT status,reviewed FROM music_blocks WHERE track_id=?').bind(id).first();
  const down = !!cur && (cur.status === 'hidden' || cur.status === 'removed');
  if (mine.same) return json({ ok: true, hidden: down, already: true });

  const hide = !down && REPORT_HIDES[reason] && !(cur && cur.reviewed)
    && (today.hides || 0) < HIDES_PER_DAY && (today.my_hides || 0) < HIDES_PER_IP;
  const status = down ? cur.status : hide ? 'hidden' : 'pending';
  const title = reportText(b.title, 200), artist = reportText(b.artist, 200);
  await env.DB.batch([
    env.DB.prepare('INSERT INTO music_reports (id,track_id,reason,detail,contact,ip_hash,hid,created_at) VALUES (?,?,?,?,?,?,?,?)')
      .bind(uid('r_'), id, reason, reportText(b.detail, 1000), contact, ipHash, hide ? 1 : 0, t),
    env.DB.prepare('INSERT INTO music_blocks (track_id,status,title,artist,created_at,updated_at) VALUES (?,?,?,?,?,?) ON CONFLICT(track_id) DO UPDATE SET status=excluded.status,updated_at=excluded.updated_at')
      .bind(id, status, title, artist, t, t),
    purgeContacts(env),
    env.DB.prepare('INSERT INTO notifications (id,user_id,app,kind,title,body,target_url,created_at) SELECT ?,id,?,?,?,?,?,? FROM users WHERE id=?')
      .bind(uid('n_'), 'music', 'report', hide ? '신고로 곡을 내렸습니다' : '곡 신고가 들어왔습니다',
        [title, artist].filter(Boolean).join(' · ') || id, 'https://pyw31337.github.io/lets/music-reports.html', t, OWNER_ID),
  ]);
  blocksMemo = null;
  return json({ ok: true, hidden: hide || down }, 201);
}

/** 사이트에서 빼야 할 곡 id. removed 는 수집 때 카탈로그에서도 지운다. */
async function musicBlocks(env) {
  if (!blocksMemo || Date.now() - blocksMemo.at > BLOCKS_TTL) {
    const r = await env.DB.prepare("SELECT track_id,status FROM music_blocks WHERE status IN ('hidden','removed')").all();
    const pick = (s) => (r.results || []).filter((x) => x.status === s).map((x) => x.track_id);
    blocksMemo = { at: Date.now(), body: { hidden: pick('hidden'), removed: pick('removed') } };
  }
  return json(blocksMemo.body);
}

async function musicReportList(env) {
  await purgeContacts(env).run();
  const items = (await env.DB.prepare("SELECT track_id,status,title,artist,note,created_at,updated_at FROM music_blocks ORDER BY (status='pending') DESC,(status='hidden') DESC,updated_at DESC LIMIT 500").all()).results || [];
  const reps = (await env.DB.prepare('SELECT track_id,reason,detail,contact,created_at FROM music_reports ORDER BY created_at DESC LIMIT 2000').all()).results || [];
  const by = {};
  for (const { track_id: k, ...r } of reps) (by[k] = by[k] || []).push(r);
  return json({ items: items.map((x) => ({ ...x, reports: by[x.track_id] || [] })) });
}

async function musicDecide(env, b) {
  const status = String(b.status || '');
  if (!['hidden', 'kept', 'removed'].includes(status)) error(400, 'bad_status', '처리 방법을 골라 주세요.');
  const list = (Array.isArray(b.tracks) ? b.tracks : []).slice(0, 100);
  if (!list.length) error(400, 'no_tracks', '곡을 골라 주세요.');
  const t = now(), note = reportText(b.note, 300);
  await env.DB.batch(list.map((x) => env.DB.prepare(
    'INSERT INTO music_blocks (track_id,status,reviewed,title,artist,note,created_at,updated_at) VALUES (?,?,1,?,?,?,?,?) ON CONFLICT(track_id) DO UPDATE SET status=excluded.status,reviewed=1,note=excluded.note,updated_at=excluded.updated_at')
    .bind(trackId(x.id), status, reportText(x.title, 200), reportText(x.artist, 200), note, t, t)));
  blocksMemo = null;
  return json({ ok: true, count: list.length });
}

/** 내부 알림 발송 — 다른 자동화(워크플로·스케줄러)가 X-Lets-Key 로 호출한다.
    body: { app, title, body, url, image, kind, user_id|email|all, force, dedupe_key }
    → { created, skipped, push:[{endpoint,p256dh,auth,payload}] } */
async function internalNotify(env, req) {
  const key = req.headers.get('X-Lets-Key') || '';
  const want = env.NOTIFY_SECRET || env.AUTH_SECRET || '';
  if (!want || key !== want) error(401, 'bad_key', '알림 발송 키가 맞지 않습니다.');
  const b = await body(req);
  const app = normApp(b.app);
  const title = String(b.title || '').slice(0, 200);
  if (!title) error(400, 'bad_title', '알림 제목이 필요합니다.');
  const text = String(b.body || '').slice(0, 1000);
  const target = String(b.url || b.target_url || '').slice(0, 900);
  const image = String(b.image || b.image_url || '').slice(0, 900);
  const kind = String(b.kind || 'info').slice(0, 40);
  const dedupe = String(b.dedupe_key || '').slice(0, 200);
  const t = now();

  let users = [];
  if (b.user_id) users = [{ id: String(b.user_id) }];
  else if (b.email) {
    const r = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(String(b.email).toLowerCase()).first();
    users = r ? [{ id: r.id }] : [];
  } else if (b.all) {
    const r = await env.DB.prepare('SELECT id FROM users ORDER BY created_at DESC LIMIT 500').all();
    users = r.results || [];
  } else error(400, 'no_target', '받을 사람(user_id·email·all)을 정해 주세요.');
  if (!users.length) return json({ ok: true, created: 0, skipped: 0, push: [] });

  const prefs = {};
  const prefRows = await env.DB.prepare('SELECT user_id,app,inapp,email,push FROM notification_prefs WHERE app=?').bind(app).all();
  for (const r of prefRows.results || []) prefs[r.user_id] = r;

  const push = [];
  let created = 0, skipped = 0;
  const stmts = [];
  for (const uu of users) {
    const pref = prefs[uu.id] || PREF_DEFAULT;
    if (!pref.inapp && !b.force) { skipped++; continue; }
    if (dedupe) {
      const dup = await env.DB.prepare('SELECT id FROM notifications WHERE user_id=? AND dedupe_key=?').bind(uu.id, dedupe).first();
      if (dup) { skipped++; continue; }
    }
    stmts.push(env.DB.prepare('INSERT INTO notifications (id,user_id,app,kind,title,body,target_url,image_url,dedupe_key,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
      .bind(uid('n_'), uu.id, app, kind, title, text, target, image, dedupe, t));
    created++;
    if (pref.push) {
      const subs = await env.DB.prepare('SELECT endpoint,p256dh,auth FROM push_subscriptions WHERE user_id=?').bind(uu.id).all();
      for (const s of subs.results || []) push.push({ endpoint: s.endpoint, p256dh: s.p256dh, auth: s.auth, payload: { title, body: text, url: target, image, app, kind } });
    }
  }
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));

  // 보관 상한
  const n = await env.DB.prepare('SELECT COUNT(*) AS c FROM notifications WHERE user_id IN (SELECT id FROM users ORDER BY created_at DESC LIMIT 500)').first().catch(() => null);
  if (n && n.c > NOTIFY_MAX * 100) { /* 안전장치 — 실제 정리는 사용자 단위 */ }
  return json({ ok: true, created, skipped, push });
}

/* ---------------------------------------------------------------- 내보내기·세션·활동 */
async function exportData(env, u) {
  const [reactions, views, comments, bookmarks, notifications, playlists, assets, settings] = await Promise.all([
    env.DB.prepare('SELECT * FROM reactions WHERE user_id=?').bind(u.id).all(),
    env.DB.prepare('SELECT * FROM recent_views WHERE user_id=? ORDER BY viewed_at DESC').bind(u.id).all(),
    env.DB.prepare('SELECT * FROM comments WHERE user_id=? ORDER BY created_at DESC').bind(u.id).all(),
    env.DB.prepare('SELECT * FROM bookmarks WHERE user_id=? ORDER BY created_at DESC').bind(u.id).all(),
    env.DB.prepare('SELECT * FROM notifications WHERE user_id=? ORDER BY created_at DESC LIMIT 2000').bind(u.id).all(),
    env.DB.prepare('SELECT id,app,name,desc,created_at,updated_at FROM playlists WHERE user_id=?').bind(u.id).all(),
    env.DB.prepare('SELECT * FROM user_assets WHERE user_id=? ORDER BY category,created_at').bind(u.id).all(),
    getSettings(env, u.id),
  ]);
  return json({
    exported_at: now(),
    user: publicUser(u),
    settings,
    assets: (assets.results || []).map(assetOut),
    likes: bookmarks.results || [],
    preferences: reactions.results || [],
    reactions: reactions.results || [],
    views: views.results || [],
    comments: comments.results || [],
    bookmarks: bookmarks.results || [],
    notifications: notifications.results || [],
    playlists: playlists.results || [],
  });
}
async function listSessions(env, u) {
  const rs = await env.DB.prepare('SELECT token_hash,created_at,expires_at,ua FROM sessions WHERE user_id=? ORDER BY created_at DESC LIMIT 50').bind(u.id).all();
  return json({ items: (rs.results || []).map((r) => ({
    id: String(r.token_hash).slice(0, 12),
    current: r.token_hash === u.ses_hash,
    ua: r.ua || '', created_at: r.created_at, expires_at: r.expires_at,
  })) });
}
async function revokeSessions(env, u, b) {
  if (b && b.all_others) {
    const r = await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND token_hash<>?').bind(u.id, u.ses_hash || '').run();
    return json({ ok: true, removed: (r.meta && r.meta.changes) || 0 });
  }
  if (b && b.all) {
    await env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(u.id).run();
    return json({ ok: true, removed: 'all' });
  }
  const id = String((b && b.id) || '').slice(0, 12);
  if (!id) error(400, 'bad_id', '세션을 찾을 수 없습니다.');
  await env.DB.prepare('DELETE FROM sessions WHERE user_id=? AND substr(token_hash,1,12)=?').bind(u.id, id).run();
  return json({ ok: true });
}
async function activityFeed(env, u, url) {
  const lim = Math.min(Number(url.searchParams.get('limit')) || 60, 300);
  const [v, r, c, bm] = await Promise.all([
    env.DB.prepare('SELECT * FROM recent_views WHERE user_id=? ORDER BY viewed_at DESC LIMIT ?').bind(u.id, lim).all(),
    env.DB.prepare('SELECT * FROM reactions WHERE user_id=? ORDER BY updated_at DESC LIMIT ?').bind(u.id, lim).all(),
    env.DB.prepare('SELECT * FROM comments WHERE user_id=? ORDER BY created_at DESC LIMIT ?').bind(u.id, lim).all(),
    env.DB.prepare('SELECT * FROM bookmarks WHERE user_id=? ORDER BY created_at DESC LIMIT ?').bind(u.id, lim).all(),
  ]);
  const feed = [
    ...(v.results || []).map((x) => ({ kind: 'view', app: x.app, item: x.item_id, title: x.title, subtitle: x.subtitle, image: x.image_url, target_url: x.target_url, at: x.viewed_at })),
    ...(r.results || []).map((x) => ({ kind: x.value === -1 ? 'pref_down' : 'pref_up', app: x.app, item: x.item_id, title: x.title, subtitle: x.subtitle, image: x.image_url, target_url: x.target_url, tags: parseTags(x.tags), at: x.updated_at })),
    ...(c.results || []).map((x) => ({ kind: 'comment', app: x.app, item: x.item_id, title: x.item_title, subtitle: x.body, image: '', target_url: x.target_url, at: x.created_at, id: x.id })),
    ...(bm.results || []).map((x) => ({ kind: 'like', app: x.app, item: x.item_id, title: x.title, subtitle: x.subtitle, image: x.image_url, target_url: x.target_url, at: x.created_at })),
  ].sort((a, b2) => String(b2.at).localeCompare(String(a.at))).slice(0, lim);
  return json({ items: feed });
}

/* ---------------------------------------------------------------- 플레이리스트 */
async function listPlaylists(env, u, url) {
  const app = normApp(url.searchParams.get('app'));
  const rows = await env.DB.prepare(`SELECT p.id,p.name,p.desc,p.cover,p.created_at,p.updated_at,
      (SELECT COUNT(*) FROM playlist_items i WHERE i.playlist_id=p.id) AS count
    FROM playlists p WHERE p.user_id=? AND p.app=? ORDER BY p.updated_at DESC`).bind(u.id, app).all();
  return json({ app, playlists: rows.results || [] });
}
async function createPlaylist(env, u, b) {
  const app = normApp(b.app);
  const name = String(b.name || '').trim().slice(0, 60);
  if (!name) error(400, 'bad_name', '이름을 입력해 주세요.');
  const id = uid('pl_');
  const t = now();
  await env.DB.prepare('INSERT INTO playlists (id,user_id,app,name,desc,cover,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(id, u.id, app, name, String(b.desc || '').slice(0, 200), String(b.cover || '').slice(0, 500), t, t).run();
  const row = await env.DB.prepare('SELECT * FROM playlists WHERE id=?').bind(id).first();
  return json({ playlist: { ...row, count: 0 } }, 201);
}
async function ownPlaylist(env, u, id) {
  const row = await env.DB.prepare('SELECT * FROM playlists WHERE id=? AND user_id=?').bind(id, u.id).first();
  if (!row) error(404, 'no_playlist', '플레이리스트를 찾을 수 없습니다.');
  return row;
}
async function getPlaylist(env, u, id) {
  const row = await ownPlaylist(env, u, id);
  const items = await env.DB.prepare('SELECT item_id,pos,added_at FROM playlist_items WHERE playlist_id=? ORDER BY pos ASC, added_at ASC').bind(id).all();
  return json({ playlist: { ...row, count: (items.results || []).length }, items: (items.results || []).map((x) => x.item_id) });
}
async function patchPlaylist(env, u, id, b) {
  const row = await ownPlaylist(env, u, id);
  const name = b.name == null ? row.name : String(b.name).trim().slice(0, 60);
  if (!name) error(400, 'bad_name', '이름을 입력해 주세요.');
  const desc = b.desc == null ? row.desc : String(b.desc).slice(0, 200);
  const cover = b.cover == null ? row.cover : String(b.cover).slice(0, 500);
  await env.DB.prepare('UPDATE playlists SET name=?,desc=?,cover=?,updated_at=? WHERE id=?').bind(name, desc, cover, now(), id).run();
  return json({ playlist: { ...row, name, desc, cover, updated_at: now() } });
}
async function deletePlaylist(env, u, id) {
  await ownPlaylist(env, u, id);
  await env.DB.batch([
    env.DB.prepare('DELETE FROM playlist_items WHERE playlist_id=?').bind(id),
    env.DB.prepare('DELETE FROM playlists WHERE id=?').bind(id),
  ]);
  return json({ ok: true });
}
async function addItem(env, u, id, b) {
  const row = await ownPlaylist(env, u, id);
  const item = String(b.item || b.item_id || '').slice(0, 200);
  if (!item) error(400, 'bad_item', '곡을 찾을 수 없습니다.');
  const max = await env.DB.prepare('SELECT COALESCE(MAX(pos),0) AS m FROM playlist_items WHERE playlist_id=?').bind(id).first();
  await env.DB.prepare('INSERT OR IGNORE INTO playlist_items (playlist_id,item_id,pos,added_at) VALUES (?,?,?,?)').bind(id, item, (max.m || 0) + 1, now()).run();
  await env.DB.prepare('UPDATE playlists SET updated_at=? WHERE id=?').bind(now(), row.id).run();
  return json({ ok: true, item });
}
async function putItems(env, u, id, b) {
  await ownPlaylist(env, u, id);
  const items = Array.isArray(b.items) ? b.items.slice(0, 3000).map((x) => String(x).slice(0, 200)) : [];
  const t = now();
  const stmts = [env.DB.prepare('DELETE FROM playlist_items WHERE playlist_id=?').bind(id)];
  items.forEach((item, i) => stmts.push(env.DB.prepare('INSERT OR IGNORE INTO playlist_items (playlist_id,item_id,pos,added_at) VALUES (?,?,?,?)').bind(id, item, i + 1, t)));
  stmts.push(env.DB.prepare('UPDATE playlists SET updated_at=? WHERE id=?').bind(t, id));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  return json({ ok: true, count: items.length });
}
async function removeItem(env, u, id, item) {
  await ownPlaylist(env, u, id);
  await env.DB.prepare('DELETE FROM playlist_items WHERE playlist_id=? AND item_id=?').bind(id, item).run();
  await env.DB.prepare('UPDATE playlists SET updated_at=? WHERE id=?').bind(now(), id).run();
  return json({ ok: true });
}
async function myStats(env, u, url) {
  const app = normApp(url && url.searchParams.get('app'));
  // likes = 좋아요(하트, bookmarks) · prefs_up/prefs_down = 취향 표시(추천해요/별로예요, reactions)
  const r = await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM bookmarks WHERE user_id=?) AS likes,
      (SELECT COUNT(*) FROM bookmarks WHERE user_id=? AND app=?) AS likes_here,
      (SELECT COUNT(*) FROM reactions WHERE user_id=? AND value=1) AS prefs_up,
      (SELECT COUNT(*) FROM reactions WHERE user_id=? AND value=-1) AS prefs_down,
      (SELECT COUNT(*) FROM reactions WHERE user_id=? AND value=1 AND app=?) AS prefs_up_here,
      (SELECT COUNT(*) FROM playlists WHERE user_id=?) AS playlists,
      (SELECT COUNT(*) FROM recent_views WHERE user_id=?) AS views,
      (SELECT COUNT(*) FROM comments WHERE user_id=?) AS comments,
      (SELECT COUNT(*) FROM notifications WHERE user_id=? AND read_at IS NULL) AS unread,
      (SELECT COUNT(*) FROM recent_views WHERE user_id=? AND app=?) AS views_here,
      (SELECT COUNT(*) FROM comments WHERE user_id=? AND app=?) AS comments_here`)
    .bind(u.id, u.id, app, u.id, u.id, u.id, app, u.id, u.id, u.id, u.id, u.id, app, u.id, app).first();
  // 옛 이름으로 읽는 화면(서비스)도 깨지지 않게 같은 값을 한 번 더 둘다
  r.bookmarks = r.likes;
  r.dislikes = r.prefs_down;
  return json({ app, stats: r });
}

/* ---------------------------------------------------------------- OAuth */
const PROVIDERS = {
  google: {
    auth: 'https://accounts.google.com/o/oauth2/v2/auth',
    token: 'https://oauth2.googleapis.com/token',
    userinfo: 'https://openidconnect.googleapis.com/v1/userinfo',
    scope: 'openid email profile',
    idEnv: 'GOOGLE_CLIENT_ID', secretEnv: 'GOOGLE_CLIENT_SECRET',
  },
  naver: {
    auth: 'https://nid.naver.com/oauth2.0/authorize',
    token: 'https://nid.naver.com/oauth2.0/token',
    userinfo: 'https://openapi.naver.com/v1/nid/me',
    scope: '',
    idEnv: 'NAVER_CLIENT_ID', secretEnv: 'NAVER_CLIENT_SECRET',
  },
  kakao: {
    auth: 'https://kauth.kakao.com/oauth/authorize',
    token: 'https://kauth.kakao.com/oauth/token',
    userinfo: 'https://kapi.kakao.com/v2/user/me',
    scope: 'profile_nickname account_email',
    idEnv: 'KAKAO_CLIENT_ID', secretEnv: 'KAKAO_CLIENT_SECRET',
  },
};
function providers(env) {
  const out = { email: true };
  for (const [k, c] of Object.entries(PROVIDERS)) {
    out[k] = { enabled: !!(env[c.idEnv] && env[c.secretEnv]), client_id: env[c.idEnv] || '' };
  }
  out.redirect_base = env.PUBLIC_BASE || '';
  return json(out);
}
async function linkedProviders(env, userId) {
  const r = await env.DB.prepare('SELECT provider FROM oauth_accounts WHERE user_id=?').bind(userId).all();
  return (r.results || []).map((x) => x.provider);
}
/* 연결된 간편 로그인의 이메일(본인에게만 보인다). 비공개 API 같은 다른 서비스가 ‘구글로 확인된 이메일’을 볼 때 쓴다. */
async function linkedProviderEmails(env, userId) {
  const r = await env.DB.prepare('SELECT provider, email FROM oauth_accounts WHERE user_id=?').bind(userId).all();
  const out = {};
  for (const x of (r.results || [])) if (x.email) out[x.provider] = x.email;
  return out;
}
function baseUrl(env, url) { return (env.PUBLIC_BASE || url.origin).replace(/\/$/, ''); }
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}
async function makeState(env, payload) {
  const data = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  return data + '.' + await hmac(env.AUTH_SECRET || 'dev-secret', data);
}
async function readState(env, state) {
  const [data, sig] = String(state || '').split('.');
  if (!data || !sig) return null;
  const want = await hmac(env.AUTH_SECRET || 'dev-secret', data);
  if (!timingSafeEqual(want, sig)) return null;
  try { return JSON.parse(new TextDecoder().decode(unb64url(data))); } catch (e) { return null; }
}
/* 로그인 토큰을 실어 보내므로, 돌아갈 주소는 우리 것만 허용한다. 새 pages.dev 사이트는 여기에 이름을 추가한다. */
const REDIRECT_HOSTS = /^(pyw31337\.github\.io|([a-z0-9-]+\.)?(lets-account|lets-control|letscart)\.pages\.dev)$/;
function safeRedirect(v) {
  const home = 'https://pyw31337.github.io/lets/';
  let u;
  try { u = new URL(String(v || '').trim()); } catch (e) { return home; }
  if (u.username || u.password) return home;
  if (u.protocol === 'https:' && REDIRECT_HOSTS.test(u.host)) return u.href;
  if (u.protocol === 'http:' && (u.hostname === 'localhost' || u.hostname === '127.0.0.1')) return u.href;
  return home;
}
async function oauthStart(env, name, url, linkUserId) {
  const c = PROVIDERS[name];
  if (!(env[c.idEnv] && env[c.secretEnv])) {
    return json({ error: { code: 'provider_disabled', message: `${name} 로그인이 아직 설정되지 않았습니다.` } }, 409);
  }
  const redirect = safeRedirect(url.searchParams.get('redirect'));
  const payload = { p: name, r: redirect, n: b64url(crate(8)), t: Date.now() };
  if (linkUserId) payload.l = linkUserId;
  const state = await makeState(env, payload);
  const cb = `${baseUrl(env, url)}/auth/${name}/callback`;
  const q = new URLSearchParams({ client_id: env[c.idEnv], redirect_uri: cb, response_type: 'code', state });
  if (c.scope) q.set('scope', c.scope);
  if (linkUserId) return json({ url: c.auth + '?' + q.toString() });
  return Response.redirect(c.auth + '?' + q.toString(), 302);
}
async function oauthCallback(env, name, url, req) {
  const c = PROVIDERS[name];
  const code = url.searchParams.get('code');
  const st = await readState(env, url.searchParams.get('state'));
  if (!code) return oauthDone(safeRedirect(st && st.r), { error: 'cancelled' });
  if (!st || st.p !== name) return oauthDone('https://pyw31337.github.io/lets/', { error: 'state' });
  const cb = `${baseUrl(env, url)}/auth/${name}/callback`;
  const form = new URLSearchParams({
    grant_type: 'authorization_code', client_id: env[c.idEnv], client_secret: env[c.secretEnv],
    code, redirect_uri: cb, state: url.searchParams.get('state') || '',
  });
  const tr = await fetch(c.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
  const tj = await tr.json().catch(() => ({}));
  const access = tj.access_token;
  if (!access) return oauthDone(safeRedirect(st.r), { error: 'token' });
  const ur = await fetch(c.userinfo, { headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' } });
  const uj = await ur.json().catch(() => ({}));
  const prof = profileOf(name, uj);
  if (!prof.id) return oauthDone(safeRedirect(st.r), { error: 'profile' });

  /* 연결 모드: 이미 로그인한 계정에 붙인다. 새 계정·새 세션을 만들지 않고, 다른 계정에 이미 붙은 소셜 계정은 가져오지 않는다. */
  if (st.l) {
    if (!(Date.now() - Number(st.t || 0) < 10 * 60 * 1000)) return oauthDone(safeRedirect(st.r), { error: 'expired' });
    if (name === 'google' && !prof.verified) return oauthDone(safeRedirect(st.r), { error: 'unverified' });
    const owner = await env.DB.prepare('SELECT user_id FROM oauth_accounts WHERE provider=? AND provider_uid=?').bind(name, prof.id).first();
    if (owner && owner.user_id !== st.l) return oauthDone(safeRedirect(st.r), { error: 'taken' });
    const exists = await env.DB.prepare('SELECT id FROM users WHERE id=?').bind(st.l).first();
    if (!exists) return oauthDone(safeRedirect(st.r), { error: 'state' });
    await env.DB.prepare('INSERT INTO oauth_accounts (provider,provider_uid,user_id,email,linked_at) VALUES (?,?,?,?,?) ON CONFLICT(provider,provider_uid) DO UPDATE SET email=excluded.email')
      .bind(name, prof.id, st.l, prof.email || '', now()).run();
    return oauthDone(safeRedirect(st.r), { linked: name });
  }

  let link = await env.DB.prepare('SELECT user_id FROM oauth_accounts WHERE provider=? AND provider_uid=?').bind(name, prof.id).first();
  let userId = link && link.user_id;
  // 이메일이 같다고 기존 계정에 합치는 것은, 제공자가 그 이메일을 확인해 준 경우에만.
  let taken = false;
  if (!userId && prof.email) {
    const byEmail = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(prof.email.toLowerCase()).first();
    if (byEmail && prof.verified) { userId = byEmail.id; await dropUnproven(env, userId, prof.email); }
    else if (byEmail) taken = true;
  }
  const t = now();
  if (!userId) {
    userId = uid('u_');
    const email = prof.email && !taken ? prof.email.toLowerCase() : `${name}_${prof.id}@users.lets`;
    await env.DB.prepare('INSERT INTO users (id,email,pw_hash,name,avatar,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
      .bind(userId, email, null, prof.name || name, prof.avatar || '', t, t).run();
    await env.DB.prepare('INSERT INTO settings (user_id,theme,font_scale,updated_at) VALUES (?,?,?,?)').bind(userId, 'light', 'md', t).run();
  }
  await env.DB.prepare('INSERT INTO oauth_accounts (provider,provider_uid,user_id,email,linked_at) VALUES (?,?,?,?,?) ON CONFLICT(provider,provider_uid) DO UPDATE SET user_id=excluded.user_id,email=excluded.email')
    .bind(name, prof.id, userId, prof.email || '', t).run();
  const ses = await newSession(env, userId, req);
  return oauthDone(safeRedirect(st.r), { token: ses.token, provider: name });
}
/* 이메일 가입은 본인 확인이 없다. 확인된 소셜 로그인이 그 주소의 계정에 처음 붙을 때,
   먼저 만들어 둔 사람이 남겼을 수 있는 비밀번호·세션·알림 구독·다른 연결을 버린다. */
async function dropUnproven(env, userId, email) {
  const proven = await env.DB.prepare("SELECT 1 AS ok FROM oauth_accounts WHERE user_id=? AND provider IN ('google','kakao') AND lower(email)=?")
    .bind(userId, email.toLowerCase()).first();
  if (proven) return;
  await env.DB.batch([
    env.DB.prepare('UPDATE users SET pw_hash=NULL, updated_at=? WHERE id=?').bind(now(), userId),
    env.DB.prepare('DELETE FROM sessions WHERE user_id=?').bind(userId),
    env.DB.prepare('DELETE FROM password_resets WHERE user_id=?').bind(userId),
    env.DB.prepare('DELETE FROM push_subscriptions WHERE user_id=?').bind(userId),
    env.DB.prepare('DELETE FROM oauth_accounts WHERE user_id=?').bind(userId),
  ]);
}
function oauthDone(redirect, params) {
  const u = new URL(redirect);
  u.hash = 'lets-auth?' + new URLSearchParams(params).toString();
  return Response.redirect(u.toString(), 302);
}
function profileOf(name, j) {
  if (name === 'google') return { id: j.sub, email: j.email, verified: j.email_verified === true || j.email_verified === 'true', name: j.name, avatar: j.picture };
  if (name === 'naver') {
    const r = j.response || {};
    return { id: r.id, email: r.email, name: r.nickname || r.name, avatar: r.profile_image };
  }
  const k = j.kakao_account || {};
  return { id: j.id ? String(j.id) : '', email: k.email, verified: k.is_email_valid === true && k.is_email_verified === true, name: (k.profile || {}).nickname, avatar: (k.profile || {}).profile_image_url };
}
