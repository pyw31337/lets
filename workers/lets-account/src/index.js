/* 렛츠 통합 계정 허브 (lets-account)
   pyw31337.github.io/* 의 모든 서비스가 함께 쓰는 계정·개인화 백엔드.

   - 이메일 회원가입·로그인·로그아웃, 프로필·비밀번호 변경, 계정 삭제
   - 구글·네이버·카카오 OAuth 2.0 (환경변수에 키가 있으면 자동 활성화)
   - 공통 환경설정(테마·글자 크기) 동기화
   - 좋아요/싫어요(반응), 나만의 플레이리스트·컬렉션 서버 저장
   - 세션은 Bearer 토큰(해시 저장). 교차 출처(pages.dev ↔ github.io)에서
     서드파티 쿠키가 막히는 브라우저에서도 동작하도록 쿠키를 쓰지 않는다.

   라우팅: src/app.js 의 route() 참고. D1 바인딩 이름은 DB.
*/
const JSONH = { 'content-type': 'application/json; charset=utf-8' };
const SES_DAYS = 90;
const MAX_BODY = 256 * 1024;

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
    'Access-Control-Allow-Headers': 'Authorization,Content-Type,If-None-Match',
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
    return json({ ok: true, service: 'lets-account', db: !!env.DB, time: new Date().toISOString() });
  }
  if (p === '/auth/providers' && m === 'GET') return providers(env);

  /* OAuth 시작·콜백 */
  let mm = p.match(/^\/auth\/(google|naver|kakao)$/);
  if (mm && m === 'GET') return oauthStart(env, mm[1], url);
  mm = p.match(/^\/auth\/(google|naver|kakao)\/callback$/);
  if (mm && m === 'GET') return oauthCallback(env, mm[1], url, req);

  /* 이메일 계정 */
  if (p === '/auth/signup' && m === 'POST') return signup(env, await body(req));
  if (p === '/auth/login' && m === 'POST') return login(env, await body(req), req);
  if (p === '/auth/logout' && m === 'POST') return logout(env, req);
  if (p === '/auth/me' && m === 'GET') {
    const u = await requireUser(env, req);
    return json({ user: publicUser(u), settings: await getSettings(env, u.id), providers: await linkedProviders(env, u.id) });
  }
  if (p === '/auth/me' && m === 'PATCH') {
    const u = await requireUser(env, req);
    return updateProfile(env, u, await body(req));
  }
  if (p === '/auth/password' && m === 'POST') {
    const u = await requireUser(env, req);
    return changePassword(env, u, await body(req));
  }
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

  /* 좋아요·싫어요 */
  if (p === '/me/reactions' && m === 'GET') {
    const u = await requireUser(env, req);
    return listReactions(env, u, url);
  }
  if (p === '/me/reactions' && m === 'PUT') {
    const u = await requireUser(env, req);
    return putReaction(env, u, await body(req));
  }
  if (p === '/me/reactions' && m === 'POST') {
    const u = await requireUser(env, req);
    return bulkReactions(env, u, await body(req));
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
    return myStats(env, u);
  }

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
    .bind(hash, userId, now(), exp, (req.headers.get('User-Agent') || '').slice(0, 180)).run();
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
async function signup(env, b) {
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
  const ses = await newSession(env, id, new Request('https://x/'));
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
async function deleteAccount(env, u, b) {
  if (u.pw_hash) {
    const pw = String(b.password || '');
    if (!(await verifyPassword(pw, u.pw_hash))) error(401, 'bad_password', '비밀번호가 맞지 않습니다. 계정을 지우려면 비밀번호를 넣어 주세요.');
  }
  const stmts = [
    ['DELETE FROM playlist_items WHERE playlist_id IN (SELECT id FROM playlists WHERE user_id=?)', u.id],
    ['DELETE FROM playlists WHERE user_id=?', u.id],
    ['DELETE FROM reactions WHERE user_id=?', u.id],
    ['DELETE FROM settings WHERE user_id=?', u.id],
    ['DELETE FROM oauth_accounts WHERE user_id=?', u.id],
    ['DELETE FROM sessions WHERE user_id=?', u.id],
    ['DELETE FROM users WHERE id=?', u.id],
  ].map(([sql, v]) => env.DB.prepare(sql).bind(v));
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

/* ---------------------------------------------------------------- 반응 */
const APPS = ['music', 'art'];
function normApp(v) { return APPS.includes(v) ? v : 'music'; }
async function listReactions(env, u, url) {
  const app = normApp(url.searchParams.get('app'));
  const rs = await env.DB.prepare('SELECT item_id,value,updated_at FROM reactions WHERE user_id=? AND app=? ORDER BY updated_at DESC')
    .bind(u.id, app).all();
  return json({ app, items: (rs.results || []).map((r) => ({ item: r.item_id, value: r.value, at: r.updated_at })) });
}
async function putReaction(env, u, b) {
  const app = normApp(b.app);
  const item = String(b.item || b.item_id || '').slice(0, 200);
  if (!item) error(400, 'bad_item', '곡이나 작품을 찾을 수 없습니다.');
  const value = b.value === -1 ? -1 : b.value === 0 ? 0 : 1;
  if (value === 0) {
    await env.DB.prepare('DELETE FROM reactions WHERE user_id=? AND app=? AND item_id=?').bind(u.id, app, item).run();
    return json({ ok: true, item, value: 0 });
  }
  await env.DB.prepare('INSERT INTO reactions (user_id,app,item_id,value,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,app,item_id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at')
    .bind(u.id, app, item, value, now()).run();
  return json({ ok: true, item, value });
}
async function bulkReactions(env, u, b) {
  const app = normApp(b.app);
  const items = Array.isArray(b.items) ? b.items.slice(0, 3000) : [];
  if (!items.length) return json({ ok: true, merged: 0 });
  const stmts = items.filter((x) => x && x.item).map((x) => env.DB.prepare(
    'INSERT INTO reactions (user_id,app,item_id,value,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,app,item_id) DO UPDATE SET value=excluded.value,updated_at=excluded.updated_at')
    .bind(u.id, app, String(x.item).slice(0, 200), x.value === -1 ? -1 : 1, now()));
  for (let i = 0; i < stmts.length; i += 40) await env.DB.batch(stmts.slice(i, i + 40));
  return json({ ok: true, merged: stmts.length });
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
async function myStats(env, u) {
  const r = await env.DB.prepare(`SELECT
      (SELECT COUNT(*) FROM reactions WHERE user_id=? AND value=1) AS likes,
      (SELECT COUNT(*) FROM reactions WHERE user_id=? AND value=-1) AS dislikes,
      (SELECT COUNT(*) FROM playlists WHERE user_id=?) AS playlists`).bind(u.id, u.id, u.id).first();
  return json({ stats: r });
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
function baseUrl(env, url) { return (env.PUBLIC_BASE || url.origin).replace(/\/$/, ''); }
function signState(env, payload) {
  const data = b64url(new TextEncoder().encode(JSON.stringify(payload)));
  const sig = hmac(env.AUTH_SECRET || 'dev-secret', data);
  return data + '.' + sig;
}
async function hmac(secret, data) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return b64url(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(data)));
}
async function readState(env, state) {
  const [data, sig] = String(state || '').split('.');
  if (!data || !sig) return null;
  const want = await hmac(env.AUTH_SECRET || 'dev-secret', data);
  if (!timingSafeEqual(want, sig)) return null;
  try { return JSON.parse(new TextDecoder().decode(unb64url(data))); } catch (e) { return null; }
}
function safeRedirect(v) {
  const d = String(v || '').trim();
  if (/^https:\/\/pyw31337\.github\.io(\/|$)/.test(d)) return d;
  if (/^https:\/\/[a-z0-9-]+\.pages\.dev(\/|$)/.test(d)) return d;
  if (/^http:\/\/localhost(:\d+)?(\/|$)/.test(d)) return d;
  return 'https://pyw31337.github.io/music/';
}
async function oauthStart(env, name, url) {
  const c = PROVIDERS[name];
  if (!(env[c.idEnv] && env[c.secretEnv])) {
    return json({ error: { code: 'provider_disabled', message: `${name} 로그인이 아직 설정되지 않았습니다.` } }, 409);
  }
  const redirect = safeRedirect(url.searchParams.get('redirect'));
  const state = signState(env, { p: name, r: redirect, n: b64url(crate(8)), t: Date.now() });
  const cb = `${baseUrl(env, url)}/auth/${name}/callback`;
  const q = new URLSearchParams({
    client_id: env[c.idEnv], redirect_uri: cb, response_type: 'code', state,
  });
  if (c.scope) q.set('scope', c.scope);
  return Response.redirect(c.auth + '?' + q.toString(), 302);
}
async function oauthCallback(env, name, url, req) {
  const c = PROVIDERS[name];
  const code = url.searchParams.get('code');
  const st = await readState(env, url.searchParams.get('state'));
  if (!code) return oauthDone(env, safeRedirect(st && st.r), { error: 'cancelled' });
  if (!st || st.p !== name) return oauthDone(env, 'https://pyw31337.github.io/music/', { error: 'state' });
  const cb = `${baseUrl(env, url)}/auth/${name}/callback`;
  const form = new URLSearchParams({
    grant_type: 'authorization_code', client_id: env[c.idEnv], client_secret: env[c.secretEnv],
    code, redirect_uri: cb, state: url.searchParams.get('state') || '',
  });
  const tr = await fetch(c.token, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', Accept: 'application/json' }, body: form });
  const tj = await tr.json().catch(() => ({}));
  const access = tj.access_token;
  if (!access) return oauthDone(env, safeRedirect(st.r), { error: 'token' });
  const ur = await fetch(c.userinfo, { headers: { Authorization: 'Bearer ' + access, Accept: 'application/json' } });
  const uj = await ur.json().catch(() => ({}));
  const prof = profileOf(name, uj);
  if (!prof.id) return oauthDone(env, safeRedirect(st.r), { error: 'profile' });

  let link = await env.DB.prepare('SELECT user_id FROM oauth_accounts WHERE provider=? AND provider_uid=?').bind(name, prof.id).first();
  let userId = link && link.user_id;
  if (!userId && prof.email) {
    const byEmail = await env.DB.prepare('SELECT id FROM users WHERE email=?').bind(prof.email.toLowerCase()).first();
    if (byEmail) userId = byEmail.id;
  }
  const t = now();
  if (!userId) {
    userId = uid('u_');
    const email = prof.email ? prof.email.toLowerCase() : `${name}_${prof.id}@users.lets`;
    await env.DB.prepare('INSERT INTO users (id,email,pw_hash,name,avatar,created_at,updated_at) VALUES (?,?,?,?,?,?,?)')
      .bind(userId, email, null, prof.name || name, prof.avatar || '', t, t).run();
    await env.DB.prepare('INSERT INTO settings (user_id,theme,font_scale,updated_at) VALUES (?,?,?,?)').bind(userId, 'light', 'md', t).run();
  }
  await env.DB.prepare('INSERT INTO oauth_accounts (provider,provider_uid,user_id,email,linked_at) VALUES (?,?,?,?,?) ON CONFLICT(provider,provider_uid) DO UPDATE SET user_id=excluded.user_id,email=excluded.email')
    .bind(name, prof.id, userId, prof.email || '', t).run();
  const ses = await newSession(env, userId, req);
  return oauthDone(env, safeRedirect(st.r), { token: ses.token, provider: name });
}
function oauthDone(env, redirect, params) {
  const u = new URL(redirect);
  const q = new URLSearchParams(params);
  u.hash = 'lets-auth?' + q.toString();
  return Response.redirect(u.toString(), 302);
}
function profileOf(name, j) {
  if (name === 'google') return { id: j.sub, email: j.email, name: j.name, avatar: j.picture };
  if (name === 'naver') {
    const r = j.response || {};
    return { id: r.id, email: r.email, name: r.nickname || r.name, avatar: r.profile_image };
  }
  const k = j.kakao_account || {};
  return { id: j.id ? String(j.id) : '', email: k.email, name: (k.profile || {}).nickname, avatar: (k.profile || {}).profile_image_url };
}
