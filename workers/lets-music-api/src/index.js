/* 렛츠뮤직 창작자 업로드 서버 (lets-music-api)
   올리기 → 비공개 대기 → 운영자 승인 → 공개. 설계: docs/CREATOR_UPLOAD.md
   - 로그인은 lets-account 가 맡고, 여기서는 토큰으로 사용자 id 만 확인한다.
   - R2 버킷에는 공개 주소가 없다. 재생할 때마다 D1 에서 상태를 확인한다.
   - 바인딩: DB(D1 lets-music) · BUCKET(R2 letsmusic-uploads) */
import { id3End, parseMp3 } from './mp3.js';
import { verifyAccess } from './access.js';
import { LIMITS, LICENSES, CONSENT } from './policy.js';

const MAX_JSON = 32 * 1024;
const HEAD_BYTES = 64 * 1024;
const ORIGINS = ['human', 'ai_assisted', 'ai'];

export default {
  async fetch(req, env) {
    const url = new URL(req.url);
    const cors = corsHeaders(req, env);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    let res;
    try {
      res = await route(req, env, url);
    } catch (e) {
      if (!e.public) console.error('lets-music-api', e && e.stack || e);
      res = json({ error: { code: e.public ? e.code : 'internal', message: e.public ? e.message : '서버 오류가 났습니다. 잠시 뒤 다시 시도해 주세요.' } }, e.public ? e.status : 500);
    }
    const h = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors)) h.set(k, v);
    h.set('X-Content-Type-Options', 'nosniff');
    if (!h.has('Cache-Control')) h.set('Cache-Control', 'private, no-store');
    return new Response(res.body, { status: res.status, headers: h });
  },
};

function corsHeaders(req, env) {
  const h = {
    'Access-Control-Allow-Methods': 'GET,HEAD,POST,PUT,PATCH,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Authorization,Content-Type,Range,X-Content-SHA256',
    'Access-Control-Expose-Headers': 'Accept-Ranges,Content-Length,Content-Range,ETag',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  const origin = req.headers.get('Origin') || '';
  if (origin && String(env.ALLOWED_ORIGINS || '').split(',').includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

async function route(req, env, url) {
  const p = url.pathname.replace(/\/+$/, '') || '/';
  const m = req.method;
  let x;
  if (p === '/' || p === '/health') return json({ ok: true, service: 'lets-music-api' });
  if (p.startsWith('/admin/')) return admin(req, env, url, p, m);

  if (p === '/policy' && m === 'GET') return json({ limits: LIMITS, licenses: LICENSES, consent: CONSENT });
  if (p === '/tracks' && m === 'GET') return listPublic(env, url);
  if ((x = p.match(/^\/creators\/([\w-]+)$/)) && m === 'GET') return creatorPage(env, url, x[1]);
  if ((x = p.match(/^\/(audio|cover)\/([\w-]+)$/)) && (m === 'GET' || m === 'HEAD')) return publicFile(env, req, x[1], x[2]);

  if (p === '/me' && m === 'GET') return myPage(env, await requireUser(env, req));
  if (p === '/creators' && m === 'POST') return createCreator(env, await requireUser(env, req), await body(req));
  if (p === '/creators' && m === 'PATCH') return updateCreator(env, await requireCreator(env, req), await body(req));
  if (p === '/tracks' && m === 'POST') return createTrack(env, await requireCreator(env, req, true), await body(req));
  if ((x = p.match(/^\/tracks\/([\w-]+)\/(audio|cover)$/)) && m === 'PUT') {
    const c = await requireCreator(env, req, true);
    const t = await ownTrack(env, c, x[1]);
    return x[2] === 'audio' ? putAudio(env, req, c, t) : putCover(env, req, c, t);
  }
  if ((x = p.match(/^\/tracks\/([\w-]+)\/consent$/)) && m === 'POST') {
    const t = await ownTrack(env, await requireCreator(env, req, true), x[1]);
    await (await consentStmt(env, t.id, t.origin, await body(req))).run();
    return json({ ok: true });
  }
  if ((x = p.match(/^\/tracks\/([\w-]+)$/))) {
    if (m === 'PATCH') return updateTrack(env, await ownTrack(env, await requireCreator(env, req), x[1]), await body(req));
    if (m === 'DELETE') return deleteTrack(env, await ownTrack(env, await requireCreator(env, req), x[1]));
  }
  fail(404, 'not_found', '없는 주소입니다.');
}

/* ---------------------------------------------------------------- 도우미 */
function json(o, status = 200, headers) {
  return new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...headers } });
}
function fail(status, code, message) {
  throw Object.assign(new Error(message), { status, code, public: true });
}
async function body(req) {
  if (Number(req.headers.get('content-length') || 0) > MAX_JSON) fail(413, 'too_large', '요청이 너무 큽니다.');
  const text = await req.text();
  if (text.length > MAX_JSON) fail(413, 'too_large', '요청이 너무 큽니다.');
  let o;
  try { o = JSON.parse(text || '{}'); } catch (e) { /* 아래에서 처리 */ }
  if (!o || typeof o !== 'object' || Array.isArray(o)) fail(400, 'bad_json', '요청 형식이 올바르지 않습니다.');
  return o;
}
const now = () => new Date().toISOString();
const kstDay = () => new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
const hex = (buf) => [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, '0')).join('');
const randomHex = (n) => hex(crypto.getRandomValues(new Uint8Array(n)));
const sha256 = async (s) => hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const audioKey = (sha) => `audio/${sha}.mp3`;
const coverKey = (sha) => `cover/${sha}.webp`;

/** 한 줄 글(줄바꿈은 multi 일 때만). 제어문자는 지우고 글자 수를 넘으면 거절한다 */
function text(v, label, max, { required = false, multi = false } = {}) {
  const s = String(v ?? '').replace(multi ? /[\u0000-\u0009\u000b-\u001f\u007f]/g : /[\u0000-\u001f\u007f]/g, ' ').trim();
  if (required && !s) fail(400, 'missing', `${label}을(를) 적어 주세요.`);
  if ([...s].length > max) fail(400, 'too_long', `${label}은(는) ${max}자까지 적을 수 있습니다.`);
  return s;
}

/* ---------------------------------------------------------------- 로그인 */
async function requireUser(env, req) {
  const auth = req.headers.get('Authorization') || '';
  if (!/^Bearer\s+\S+$/i.test(auth)) fail(401, 'no_token', '로그인이 필요합니다.');
  let r;
  try { r = await fetch(env.ACCOUNT_BASE + '/auth/me', { headers: { Authorization: auth } }); } catch (e) { /* 아래에서 처리 */ }
  if (r && r.status === 401) fail(401, 'bad_token', '로그인 정보가 만료되었습니다. 다시 로그인해 주세요.');
  const id = r && r.ok ? ((await r.json()).user || {}).id : '';
  if (!id) fail(503, 'account_down', '계정 서버에 연결하지 못했습니다. 잠시 뒤 다시 시도해 주세요.');
  return { id: String(id) };
}
async function requireCreator(env, req, uploading = false) {
  const u = await requireUser(env, req);
  const c = await env.DB.prepare('SELECT * FROM creators WHERE user_id=?').bind(u.id).first();
  if (!c) fail(403, 'not_creator', '먼저 창작자로 등록해 주세요.');
  if (uploading && c.upload_blocked) fail(403, 'upload_blocked', '새 업로드가 제한된 계정입니다.');
  return c;
}

/* ---------------------------------------------------------------- 창작자 */
function creatorFields(b, cur = {}) {
  const links = b.links === undefined ? JSON.parse(cur.links_json || '[]') : b.links;
  if (!Array.isArray(links) || links.length > 3) fail(400, 'bad_links', '링크는 3개까지 넣을 수 있습니다.');
  const urls = links.map((l) => {
    let u;
    try { u = new URL(String(l)); } catch (e) { /* 아래에서 처리 */ }
    if (!u || u.protocol !== 'https:' || u.username || u.password || u.href.length > 300) fail(400, 'bad_links', '링크는 https 로 시작하는 주소만 넣을 수 있습니다.');
    return u.href;
  });
  return {
    name: text(b.name ?? cur.name, '활동명', 40, { required: true }),
    bio: text(b.bio ?? cur.bio, '소개', 300, { multi: true }),
    links: JSON.stringify(urls),
  };
}
const creatorOut = (c) => ({ slug: c.slug, name: c.name, bio: c.bio, links: JSON.parse(c.links_json) });

async function createCreator(env, u, b) {
  if (await env.DB.prepare('SELECT 1 FROM creators WHERE user_id=?').bind(u.id).first()) fail(409, 'already', '이미 등록한 창작자입니다.');
  const f = creatorFields(b);
  const code = await sha256(String(b.invite || '').trim().toLowerCase());
  const slug = 'c-' + randomHex(6);
  const t = now();
  /* 한 묶음(트랜잭션): 초대 코드가 살아 있을 때만 등록하고, 등록됐을 때만 횟수를 줄인다 */
  const [ins] = await env.DB.batch([
    env.DB.prepare(`INSERT OR IGNORE INTO creators (user_id,slug,name,bio,links_json,created_at)
      SELECT ?,?,?,?,?,? WHERE EXISTS (SELECT 1 FROM invites WHERE code_hash=? AND uses_left>0 AND expires_at>?)`)
      .bind(u.id, slug, f.name, f.bio, f.links, t, code, t),
    env.DB.prepare('UPDATE invites SET uses_left=uses_left-1 WHERE code_hash=? AND EXISTS (SELECT 1 FROM creators WHERE slug=?)').bind(code, slug),
  ]);
  if (!ins.meta.changes) fail(403, 'bad_invite', '초대 코드가 맞지 않거나 사용이 끝났습니다.');
  return json({ creator: { slug, name: f.name, bio: f.bio, links: JSON.parse(f.links) } }, 201);
}
async function updateCreator(env, c, b) {
  const f = creatorFields(b, c);
  await env.DB.prepare('UPDATE creators SET name=?,bio=?,links_json=? WHERE user_id=?').bind(f.name, f.bio, f.links, c.user_id).run();
  return json({ creator: { slug: c.slug, name: f.name, bio: f.bio, links: JSON.parse(f.links) } });
}
async function myPage(env, u) {
  const c = await env.DB.prepare('SELECT * FROM creators WHERE user_id=?').bind(u.id).first();
  if (!c) return json({ creator: null, tracks: [] });
  const r = await env.DB.prepare('SELECT * FROM tracks WHERE user_id=? AND deleted_at IS NULL ORDER BY created_at DESC').bind(u.id).all();
  return json({ creator: { ...creatorOut(c), upload_blocked: !!c.upload_blocked }, tracks: r.results.map(ownOut) });
}
const ownOut = (t) => ({
  id: t.id, status: t.status, rev: t.rev, title: t.title, ...JSON.parse(t.meta_json), origin: t.origin, ai_tool: t.ai_tool, ai_plan: t.ai_plan,
  license: t.license, duration: t.duration, audio_bytes: t.audio_bytes, has_audio: !!t.audio_sha, has_cover: !!t.cover_sha,
  review_note: t.review_note, created_at: t.created_at, published_at: t.published_at,
});

/* ---------------------------------------------------------------- 곡 */
function trackFields(b, cur) {
  const meta = cur ? JSON.parse(cur.meta_json) : {};
  const pick = (k) => (b[k] === undefined ? (cur ? cur[k] : undefined) : b[k]);
  const moods = b.moods === undefined ? meta.moods || [] : b.moods;
  if (!Array.isArray(moods) || moods.length > 2) fail(400, 'bad_moods', '분위기는 2개까지 고를 수 있습니다.');
  const origin = pick('origin');
  if (!ORIGINS.includes(origin)) fail(400, 'bad_origin', '만든 방법을 골라 주세요.');
  const license = pick('license') ?? 'LETS-ONLY';
  if (!Object.hasOwn(LICENSES, license)) fail(400, 'bad_license', '이용 조건을 골라 주세요.');
  const ai = origin !== 'human';
  return {
    title: text(pick('title'), '제목', 100, { required: true }),
    meta: JSON.stringify({
      genre: text(b.genre ?? meta.genre, '장르', 30, { required: true }),
      moods: moods.map((v) => text(v, '분위기', 20, { required: true })),
      note: text(b.note ?? meta.note, '곡 소개', 300, { multi: true }),
    }),
    origin,
    ai_tool: ai ? text(pick('ai_tool'), 'AI 도구', 40, { required: true }) : '',
    ai_plan: ai ? text(pick('ai_plan'), 'AI 요금제', 40, { required: true }) : '',
    license,
  };
}
async function consentStmt(env, trackId, origin, b) {
  const c = b.consent || {};
  const need = CONSENT.items.filter((i) => !i.ai || origin !== 'human');
  if (c.version !== CONSENT.version) fail(409, 'consent_changed', '동의 문구가 바뀌었습니다. 다시 확인해 주세요.');
  if (!Array.isArray(c.items) || !need.every((i) => c.items.includes(i.id))) fail(400, 'consent_missing', '확인 항목에 모두 동의해 주세요.');
  const ids = JSON.stringify(need.map((i) => i.id));
  return env.DB.prepare('INSERT OR REPLACE INTO consents (track_id,version,text_sha,items_json,agreed_at) VALUES (?,?,?,?,?)')
    .bind(trackId, CONSENT.version, await sha256(JSON.stringify(CONSENT.items)), ids, now());
}
/** 하루 한도. 조건과 기록을 한 문장으로 처리해 동시에 눌러도 넘지 않는다 */
async function spend(env, userId, kind, max, message) {
  const day = kstDay();
  const r = await env.DB.prepare('INSERT INTO attempts (user_id,day,kind) SELECT ?,?,? WHERE (SELECT COUNT(*) FROM attempts WHERE user_id=? AND day=? AND kind=?)<?')
    .bind(userId, day, kind, userId, day, kind, max).run();
  if (!r.meta.changes) fail(429, 'daily_limit', message);
}

async function createTrack(env, c, b) {
  const f = trackFields(b);
  const id = 'cr-' + randomHex(8);
  const consent = await consentStmt(env, id, f.origin, b);
  await spend(env, c.user_id, 'track', LIMITS.newTracksPerDay, `새 곡은 하루 ${LIMITS.newTracksPerDay}곡까지 올릴 수 있습니다.`);
  const r = await env.DB.prepare(`INSERT INTO tracks (id,user_id,status,title,meta_json,origin,ai_tool,ai_plan,license,created_at)
    SELECT ?,?,'uploading',?,?,?,?,?,?,?
    WHERE (SELECT COUNT(*) FROM tracks WHERE user_id=? AND deleted_at IS NULL AND status IN ('uploading','pending'))<?
      AND (SELECT COUNT(*) FROM tracks WHERE user_id=? AND deleted_at IS NULL)<?`)
    .bind(id, c.user_id, f.title, f.meta, f.origin, f.ai_tool, f.ai_plan, f.license, now(),
      c.user_id, LIMITS.pendingPerUser, c.user_id, LIMITS.tracksPerUser).run();
  if (!r.meta.changes) fail(409, 'track_limit', `검토를 기다리는 곡은 ${LIMITS.pendingPerUser}곡, 전체는 ${LIMITS.tracksPerUser}곡까지입니다.`);
  await consent.run();
  return json({ track: ownOut(await getTrack(env, id)) }, 201);
}
const getTrack = (env, id) => env.DB.prepare('SELECT * FROM tracks WHERE id=? AND deleted_at IS NULL').bind(id).first();
async function ownTrack(env, c, id) {
  const t = await getTrack(env, id);
  if (!t || t.user_id !== c.user_id) fail(404, 'no_track', '없는 곡입니다.');
  return t;
}
function changed(r) {
  if (!r.meta.changes) fail(409, 'conflict', '그 사이 곡 상태가 바뀌었습니다. 새로 고친 뒤 다시 시도해 주세요.');
}

/** 정보 수정 · 내리기(status:withdrawn) · 다시 검토 요청(status:pending). 내용이 바뀌면 항상 다시 검토한다 */
async function updateTrack(env, t, b) {
  if (t.status === 'blocked') fail(403, 'blocked', '운영자가 내린 곡은 고칠 수 없습니다.');
  if (b.status !== undefined && !['withdrawn', 'pending'].includes(b.status)) fail(400, 'bad_status', '바꿀 수 없는 상태입니다.');
  if (b.status === 'withdrawn') {
    changed(await env.DB.prepare("UPDATE tracks SET status='withdrawn',rev=rev+1 WHERE id=? AND status!='blocked' AND deleted_at IS NULL").bind(t.id).run());
    return json({ track: ownOut(await getTrack(env, t.id)) });
  }
  const f = trackFields(b, t);
  if (t.origin === 'human' && f.origin !== 'human') await (await consentStmt(env, t.id, f.origin, b)).run();
  const same = f.title === t.title && f.meta === t.meta_json && f.origin === t.origin && f.ai_tool === t.ai_tool && f.ai_plan === t.ai_plan && f.license === t.license;
  let status = t.status;
  if (b.status === 'pending' && t.status !== 'public') status = 'pending';
  if (!same && t.status === 'public') status = 'pending';
  if (status === 'pending' && !t.audio_sha) fail(409, 'no_audio', '먼저 음원을 올려 주세요.');
  if (status === 'pending' && t.status !== 'pending') await pendingRoom(env, t);
  changed(await env.DB.prepare('UPDATE tracks SET status=?,rev=rev+1,title=?,meta_json=?,origin=?,ai_tool=?,ai_plan=?,license=? WHERE id=? AND rev=? AND deleted_at IS NULL')
    .bind(status, f.title, f.meta, f.origin, f.ai_tool, f.ai_plan, f.license, t.id, t.rev).run());
  return json({ track: ownOut(await getTrack(env, t.id)) });
}
async function pendingRoom(env, t) {
  const n = await env.DB.prepare("SELECT COUNT(*) AS n FROM tracks WHERE user_id=? AND id!=? AND deleted_at IS NULL AND status IN ('uploading','pending')").bind(t.user_id, t.id).first();
  if (n.n >= LIMITS.pendingPerUser) fail(409, 'track_limit', `검토를 기다리는 곡은 ${LIMITS.pendingPerUser}곡까지입니다.`);
}

async function deleteTrack(env, t) {
  /* 차단된 곡은 같은 파일이 다시 올라오지 않게 파일 해시만 남기고 내용을 지운다 */
  const r = t.status === 'blocked'
    ? await env.DB.prepare("UPDATE tracks SET deleted_at=?,rev=rev+1,title='',meta_json='{}',ai_tool='',ai_plan='',review_note='',cover_sha='',audio_bytes=0,cover_bytes=0 WHERE id=? AND rev=?").bind(now(), t.id, t.rev).run()
    : await env.DB.prepare('DELETE FROM tracks WHERE id=? AND rev=?').bind(t.id, t.rev).run();
  changed(r);
  if (t.status !== 'blocked') await env.DB.prepare('DELETE FROM consents WHERE track_id=?').bind(t.id).run();
  await dropFile(env, 'audio', t.audio_sha);
  await dropFile(env, 'cover', t.cover_sha);
  return json({ ok: true });
}
/** 같은 파일을 쓰는 다른 곡이 없을 때만 R2 에서 지운다 */
async function dropFile(env, kind, sha) {
  if (!sha) return;
  const used = await env.DB.prepare(`SELECT 1 FROM tracks WHERE ${kind}_sha=? AND deleted_at IS NULL LIMIT 1`).bind(sha).first();
  if (!used) await env.BUCKET.delete(kind === 'audio' ? audioKey(sha) : coverKey(sha));
}

/* ---------------------------------------------------------------- 파일 올리기 */
async function receive(env, req, kind, max) {
  const len = Number(req.headers.get('content-length'));
  const sha = (req.headers.get('X-Content-SHA256') || '').toLowerCase();
  if (!Number.isInteger(len) || len <= 0 || !req.body) fail(411, 'no_length', '파일 크기를 알 수 없습니다.');
  if (len > max) fail(413, 'too_large', `파일은 ${Math.floor(max / 1048576)}MB까지 올릴 수 있습니다.`);
  if (!/^[0-9a-f]{64}$/.test(sha)) fail(400, 'no_sha', '파일 확인값(SHA-256)이 필요합니다.');
  const used = await env.DB.prepare('SELECT COALESCE(SUM(audio_bytes+cover_bytes),0) AS n FROM tracks').first();
  if (used.n + len > LIMITS.bucketBytes) fail(507, 'full', '저장 공간이 가득 차 지금은 새 파일을 받을 수 없습니다.');
  const key = kind === 'audio' ? audioKey(sha) : coverKey(sha);
  try {
    /* 본문을 메모리에 올리지 않고 그대로 넘긴다. 해시가 다르면 R2 가 저장하지 않는다 */
    await env.BUCKET.put(key, req.body, { sha256: sha, httpMetadata: { contentType: kind === 'audio' ? 'audio/mpeg' : 'image/webp' } });
  } catch (e) {
    console.error('r2 put', e && e.message);
    fail(422, 'upload_failed', '파일이 온전히 도착하지 않았습니다. 다시 올려 주세요.');
  }
  return { sha, key, len };
}
async function readAt(env, key, offset, length) {
  const o = await env.BUCKET.get(key, { range: { offset, length } });
  return new Uint8Array(await o.arrayBuffer());
}

async function putAudio(env, req, c, t) {
  if (t.status === 'blocked') fail(403, 'blocked', '운영자가 내린 곡은 고칠 수 없습니다.');
  if (!(await env.DB.prepare('SELECT 1 FROM consents WHERE track_id=? AND version=?').bind(t.id, CONSENT.version).first())) {
    fail(409, 'consent_changed', '동의 문구가 바뀌었습니다. 다시 확인해 주세요.');
  }
  if (t.status !== 'uploading' && t.status !== 'pending') await pendingRoom(env, t);
  await spend(env, c.user_id, 'audio', LIMITS.audioPerDay, '오늘 올릴 수 있는 횟수를 넘었습니다. 내일 다시 시도해 주세요.');
  const f = await receive(env, req, 'audio', LIMITS.audioBytes);
  try {
    if (await env.DB.prepare("SELECT 1 FROM tracks WHERE audio_sha=? AND status='blocked' LIMIT 1").bind(f.sha).first()) {
      fail(403, 'blocked_file', '운영자가 내린 파일이라 다시 올릴 수 없습니다.');
    }
    let head = await readAt(env, f.key, 0, Math.min(HEAD_BYTES, f.len));
    const start = id3End(head);
    if (start >= f.len) fail(415, 'not_mp3', 'MP3 파일만 올릴 수 있습니다.');
    if (start) head = await readAt(env, f.key, start, Math.min(HEAD_BYTES, f.len - start));
    const mp3 = parseMp3(head, f.len - start);
    if (!mp3) fail(415, 'not_mp3', 'MP3 파일만 올릴 수 있습니다.');
    if (mp3.duration < LIMITS.minSeconds || mp3.duration > LIMITS.maxSeconds) fail(422, 'bad_length', '45초에서 15분 사이의 곡만 올릴 수 있습니다.');
    changed(await env.DB.prepare("UPDATE tracks SET status='pending',rev=rev+1,audio_sha=?,audio_bytes=?,duration=?,review_note='' WHERE id=? AND rev=? AND deleted_at IS NULL")
      .bind(f.sha, f.len, mp3.duration, t.id, t.rev).run());
  } catch (e) {
    await dropFile(env, 'audio', f.sha);
    throw e;
  }
  if (t.audio_sha !== f.sha) await dropFile(env, 'audio', t.audio_sha);
  return json({ track: ownOut(await getTrack(env, t.id)) });
}
async function putCover(env, req, c, t) {
  if (t.status === 'blocked') fail(403, 'blocked', '운영자가 내린 곡은 고칠 수 없습니다.');
  if (t.status === 'public') await pendingRoom(env, t);
  await spend(env, c.user_id, 'cover', LIMITS.coverPerDay, '오늘 올릴 수 있는 횟수를 넘었습니다. 내일 다시 시도해 주세요.');
  const f = await receive(env, req, 'cover', LIMITS.coverBytes);
  try {
    const h = String.fromCharCode(...await readAt(env, f.key, 0, Math.min(12, f.len)));
    if (h.slice(0, 4) !== 'RIFF' || h.slice(8, 12) !== 'WEBP') fail(415, 'not_webp', '표지는 WebP 형식이어야 합니다.');
    changed(await env.DB.prepare("UPDATE tracks SET status=CASE status WHEN 'public' THEN 'pending' ELSE status END,rev=rev+1,cover_sha=?,cover_bytes=? WHERE id=? AND rev=? AND deleted_at IS NULL")
      .bind(f.sha, f.len, t.id, t.rev).run());
  } catch (e) {
    await dropFile(env, 'cover', f.sha);
    throw e;
  }
  if (t.cover_sha !== f.sha) await dropFile(env, 'cover', t.cover_sha);
  return json({ track: ownOut(await getTrack(env, t.id)) });
}

/* ---------------------------------------------------------------- 듣기 */
async function publicFile(env, req, kind, id) {
  const t = await env.DB.prepare('SELECT status,published_at,audio_sha,audio_bytes,cover_sha,cover_bytes FROM tracks WHERE id=? AND deleted_at IS NULL').bind(id).first();
  if (t && t.status !== 'public' && t.published_at && (t.status === 'withdrawn' || t.status === 'blocked')) fail(410, 'gone', '내려간 곡입니다.');
  if (!t || t.status !== 'public') fail(404, 'no_track', '없는 곡입니다.');
  return sendFile(env, req, kind, t);
}
/** Range 머리말 해석. 범위가 하나인 요청만 받고, 형식이 다르면 null(전체 전송), 파일을 벗어나면 'out' */
function parseRange(v, size) {
  const x = /^bytes=(\d*)-(\d*)$/.exec((v || '').trim());
  if (!x || (!x[1] && !x[2])) return null;
  const offset = x[1] ? Number(x[1]) : Math.max(0, size - Number(x[2]));
  const end = x[1] && x[2] ? Math.min(Number(x[2]), size - 1) : size - 1;
  if (x[1] && x[2] && Number(x[2]) < offset) return null;
  return offset >= size ? 'out' : { offset, length: end - offset + 1 };
}
async function sendFile(env, req, kind, t) {
  const sha = t[kind + '_sha'];
  const size = t[kind + '_bytes'];
  if (!sha) fail(404, 'no_file', '파일이 없습니다.');
  const key = kind === 'audio' ? audioKey(sha) : coverKey(sha);
  const headers = { 'content-type': kind === 'audio' ? 'audio/mpeg' : 'image/webp', 'accept-ranges': 'bytes', etag: `"${sha}"` };
  const range = req.headers.has('If-Range') ? null : parseRange(req.headers.get('Range'), size);
  if (range === 'out') return new Response(null, { status: 416, headers: { 'content-range': `bytes */${size}` } });
  headers['content-length'] = String(range ? range.length : size);
  if (range) headers['content-range'] = `bytes ${range.offset}-${range.offset + range.length - 1}/${size}`;
  const status = range ? 206 : 200;
  if (req.method === 'HEAD') return new Response(null, { status, headers });
  const o = await env.BUCKET.get(key, range ? { range } : undefined);
  if (!o) fail(404, 'no_file', '파일이 없습니다.');
  return new Response(o.body, { status, headers });
}

/** 기존 카탈로그(playable_catalog)와 같은 모양 */
function publicOut(t, base) {
  const meta = JSON.parse(t.meta_json);
  const lic = LICENSES[t.license];
  const o = {
    id: t.id, title: t.title, artist: t.creator_name, creators: [t.creator_name], creatorSlug: t.creator_slug,
    year: Number(t.published_at.slice(0, 4)), dur: t.duration, genreKo: meta.genre, moods: meta.moods, note: meta.note,
    lic: t.license, licKo: lic.ko, licUrl: lic.url, origin: t.origin, ai_model: t.ai_tool,
    source_type: t.origin === 'ai' ? 'ai' : 'creator', collector: 'creator', source: '렛츠뮤직 창작자',
    stream: `${base}/audio/${t.id}`, img: t.cover_sha ? `${base}/cover/${t.id}?v=${t.cover_sha.slice(0, 8)}` : '', added: t.published_at.slice(0, 10),
  };
  if (lic.nc) o.nc = true;
  if (lic.nd) o.nd = true;
  return o;
}
const PUBLIC_SQL = "SELECT t.*,c.name AS creator_name,c.slug AS creator_slug FROM tracks t JOIN creators c ON c.user_id=t.user_id WHERE t.status='public'";
const LIST_CACHE = { 'cache-control': 'public, max-age=60' };
async function listPublic(env, url) {
  const r = await env.DB.prepare(PUBLIC_SQL + ' ORDER BY t.published_at DESC LIMIT 2000').all();
  return json({ tracks: r.results.map((t) => publicOut(t, url.origin)) }, 200, LIST_CACHE);
}
async function creatorPage(env, url, slug) {
  const c = await env.DB.prepare('SELECT * FROM creators WHERE slug=?').bind(slug).first();
  const r = c && await env.DB.prepare(PUBLIC_SQL + ' AND t.user_id=? ORDER BY t.published_at DESC').bind(c.user_id).all();
  /* 공개한 곡이 없으면 소개 글도 보이지 않는다(검토받지 않은 글만 있는 페이지 방지) */
  if (!r || !r.results.length) fail(404, 'no_creator', '없는 창작자입니다.');
  return json({ creator: creatorOut(c), tracks: r.results.map((t) => publicOut(t, url.origin)) }, 200, LIST_CACHE);
}

/* ---------------------------------------------------------------- 운영자 (Cloudflare Access) */
async function admin(req, env, url, p, m) {
  const who = await verifyAccess(env, req);
  if (!who) fail(403, 'forbidden', '운영자만 볼 수 있습니다.');
  /* Access 는 쿠키로 통과하므로 다른 사이트가 대신 누르는 요청을 막는다 */
  const origin = req.headers.get('Origin');
  if (m !== 'GET' && m !== 'HEAD' && origin !== url.origin) fail(403, 'bad_origin', '허용되지 않은 곳에서 온 요청입니다.');
  let x;
  if (p === '/admin/tracks' && m === 'GET') {
    const r = await env.DB.prepare('SELECT t.*,c.name AS creator_name,c.slug AS creator_slug FROM tracks t JOIN creators c ON c.user_id=t.user_id WHERE t.status=? AND t.deleted_at IS NULL ORDER BY t.created_at LIMIT 100')
      .bind(url.searchParams.get('status') || 'pending').all();
    return json({ tracks: r.results.map(adminOut) });
  }
  if ((x = p.match(/^\/admin\/tracks\/([\w-]+)(?:\/(audio|cover|approve|reject|block))?$/))) {
    const t = await env.DB.prepare('SELECT t.*,c.name AS creator_name,c.slug AS creator_slug FROM tracks t JOIN creators c ON c.user_id=t.user_id WHERE t.id=? AND t.deleted_at IS NULL').bind(x[1]).first();
    if (!t) fail(404, 'no_track', '없는 곡입니다.');
    if (!x[2] && m === 'GET') return adminDetail(env, t);
    if ((x[2] === 'audio' || x[2] === 'cover') && (m === 'GET' || m === 'HEAD')) return sendFile(env, req, x[2], t);
    if (['approve', 'reject', 'block'].includes(x[2]) && m === 'POST') return decide(env, who, t, x[2], await body(req));
  }
  if ((x = p.match(/^\/admin\/creators\/([\w-]+)$/)) && m === 'PATCH') {
    const b = await body(req);
    if (typeof b.upload_blocked !== 'boolean') fail(400, 'bad_value', 'upload_blocked 는 true 또는 false 여야 합니다.');
    changed(await env.DB.prepare('UPDATE creators SET upload_blocked=? WHERE slug=?').bind(b.upload_blocked ? 1 : 0, x[1]).run());
    return json({ ok: true });
  }
  if (p === '/admin/invites' && m === 'POST') {
    const b = await body(req);
    const uses = Number(b.uses ?? 1);
    const days = Number(b.days ?? 30);
    if (!Number.isInteger(uses) || uses < 1 || uses > 50 || !Number.isInteger(days) || days < 1 || days > 90) fail(400, 'bad_value', '횟수는 1~50, 기간은 1~90일입니다.');
    const code = randomHex(10);
    const expires = new Date(Date.now() + days * 864e5).toISOString();
    await env.DB.prepare('INSERT INTO invites (code_hash,uses_left,expires_at) VALUES (?,?,?)').bind(await sha256(code), uses, expires).run();
    return json({ code, uses, expires_at: expires }, 201); // 코드는 이때 한 번만 보인다
  }
  fail(404, 'not_found', '없는 주소입니다.');
}
const adminOut = (t) => ({ ...ownOut(t), creator: { name: t.creator_name, slug: t.creator_slug } });
async function adminDetail(env, t) {
  const [consents, reviews, same] = await env.DB.batch([
    env.DB.prepare('SELECT version,text_sha,items_json,agreed_at FROM consents WHERE track_id=? ORDER BY agreed_at').bind(t.id),
    env.DB.prepare('SELECT rev,action,note,at FROM reviews WHERE track_id=? ORDER BY id').bind(t.id),
    env.DB.prepare("SELECT id,title,status FROM tracks WHERE audio_sha=? AND audio_sha!='' AND id!=? AND deleted_at IS NULL").bind(t.audio_sha, t.id),
  ]);
  return json({ track: adminOut(t), consents: consents.results, reviews: reviews.results, same_file: same.results });
}
async function decide(env, who, t, action, b) {
  const note = text(b.note, '사유', 300, { required: action !== 'approve', multi: true });
  const at = now();
  let sql;
  if (action === 'approve') {
    if (!t.audio_sha || !(await env.BUCKET.head(audioKey(t.audio_sha)))) fail(409, 'no_audio', '음원 파일이 없어 공개할 수 없습니다.');
    sql = ["UPDATE tracks SET status='public',rev=rev+1,review_note='',published_at=COALESCE(published_at,?) WHERE id=? AND status='pending' AND rev=?", at];
  } else if (action === 'reject') sql = ["UPDATE tracks SET status='rejected',rev=rev+1,review_note=? WHERE id=? AND status='pending' AND rev=?", note];
  /* 차단은 급한 조치라 판(rev)이 달라도 듣는다 */
  else sql = ["UPDATE tracks SET status='blocked',rev=rev+1,review_note=? WHERE id=? AND deleted_at IS NULL", note];
  const args = action === 'block' ? [sql[1], t.id] : [sql[1], t.id, Number(b.rev) || 0];
  changed(await env.DB.prepare(sql[0]).bind(...args).run());
  await env.DB.prepare('INSERT INTO reviews (track_id,rev,action,note,admin_sub,at) VALUES (?,?,?,?,?,?)')
    .bind(t.id, action === 'block' ? t.rev : Number(b.rev), action, note, who.sub, at).run();
  return json({ track: ownOut(await getTrack(env, t.id)) });
}
