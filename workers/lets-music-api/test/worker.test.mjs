/* 실제 workerd + 로컬 D1·R2(miniflare)로 돌린다. 운영 자원과 인터넷에는 닿지 않는다. */
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, generateKeyPairSync, createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Miniflare, Response as MfResponse, convertV4MiniflareOptions } from 'miniflare';
import { parseMp3, id3End } from '../src/mp3.js';

const dir = fileURLToPath(new URL('..', import.meta.url));
const SITE = 'https://pyw31337.github.io';
const API = 'https://api.test';
const TEAM = 'https://team.cloudflareaccess.com';
const { publicKey, privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const other = generateKeyPairSync('rsa', { modulusLength: 2048 });
let mf, db, bucket, accountUp = true, CONSENT;

const sha = (b) => createHash('sha256').update(b).digest('hex');
/** 무음 MP3: 128kbps 44.1kHz, 프레임당 417바이트 ≈ 26.1ms */
function mp3(seconds, salt = 0, id3 = 0) {
  const n = Math.ceil(seconds * 44100 / 1152);
  const b = Buffer.alloc(n * 417);
  for (let i = 0; i < n; i++) b.set([0xff, 0xfb, 0x90, 0x00], i * 417);
  b.writeUInt32BE(salt, 100);
  if (!id3) return b;
  const t = Buffer.alloc(10 + id3);
  t.set([0x49, 0x44, 0x33, 4, 0, 0, (id3 >> 21) & 127, (id3 >> 14) & 127, (id3 >> 7) & 127, id3 & 127]);
  return Buffer.concat([t, b]);
}
const webp = (salt = 0) => Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBPVP8 '), Buffer.from([salt])]);
function jwt(over = {}, key = privateKey, head = {}) {
  const e = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const t = Math.floor(Date.now() / 1000);
  const s = e({ alg: 'RS256', kid: 'k1', ...head }) + '.' + e({ iss: TEAM, aud: ['aud-1'], sub: 'admin-1', exp: t + 600, iat: t, ...over });
  return s + '.' + createSign('RSA-SHA256').update(s).sign(key).toString('base64url');
}
async function call(method, path, { user, admin, json, file, headers = {} } = {}) {
  const h = { Origin: SITE, ...headers };
  if (user) h.Authorization = 'Bearer ' + user;
  if (admin) { h['Cf-Access-Jwt-Assertion'] = admin === true ? jwt() : admin; if (!headers.Origin) h.Origin = API; }
  if (file) h['X-Content-SHA256'] ??= sha(file);
  const res = await mf.dispatchFetch(API + path, { method, headers: h, body: file || (json ? JSON.stringify(json) : undefined) });
  const buf = Buffer.from(await res.arrayBuffer());
  let data = null;
  try { data = JSON.parse(buf.toString()); } catch { /* 파일 */ }
  return { status: res.status, headers: res.headers, buf, data, code: data?.error?.code };
}
const consent = (skip) => ({ version: CONSENT.version, items: CONSENT.items.map((i) => i.id).filter((i) => i !== skip) });
const song = (o = {}) => ({ title: '첫 곡', genre: '인디', moods: ['밤'], note: '소개', origin: 'human', license: 'LETS-ONLY', consent: consent(), ...o });
async function creator(user) {
  const inv = await call('POST', '/admin/invites', { admin: true, json: { uses: 1 } });
  const r = await call('POST', '/creators', { user, json: { invite: inv.data.code, name: user, links: ['https://example.com/a'] } });
  assert.equal(r.status, 201);
  return r.data.creator;
}
async function pending(user, file, o) {
  const t = await call('POST', '/tracks', { user, json: song(o) });
  assert.equal(t.status, 201, JSON.stringify(t.data));
  const a = await call('PUT', `/tracks/${t.data.track.id}/audio`, { user, file });
  assert.equal(a.status, 200, JSON.stringify(a.data));
  return a.data.track;
}
async function publish(t) {
  const r = await call('POST', `/admin/tracks/${t.id}/approve`, { admin: true, json: { rev: t.rev } });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data.track;
}

before(async () => {
  mf = new Miniflare(convertV4MiniflareOptions({
    modules: ['index.js', 'mp3.js', 'access.js', 'policy.js'].map((f) => ({ type: 'ESModule', path: dir + 'src/' + f })),
    modulesRoot: dir + 'src', compatibilityDate: '2026-12-07', d1Databases: ['DB'], r2Buckets: ['BUCKET'],
    bindings: { ACCOUNT_BASE: 'https://account.test', ALLOWED_ORIGINS: SITE, ACCESS_TEAM_DOMAIN: TEAM, ACCESS_AUD: 'aud-1' },
    outboundService(req) {
      const u = new URL(req.url);
      if (u.origin === TEAM) return MfResponse.json({ keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'k1' }] });
      if (u.href === 'https://account.test/auth/me') {
        if (!accountUp) return new MfResponse('x', { status: 500 });
        const id = req.headers.get('Authorization').slice(7);
        return id === 'expired' ? new MfResponse('{}', { status: 401 }) : MfResponse.json({ user: { id, email: id + '@secret.test' } });
      }
      return new MfResponse('외부 요청 금지', { status: 599 });
    },
  }));
  db = await mf.getD1Database('DB');
  bucket = await mf.getR2Bucket('BUCKET');
  const sql = readFileSync(dir + 'schema.sql', 'utf8').replace(/--.*$/gm, '');
  for (const s of sql.split(';').map((v) => v.trim()).filter(Boolean)) await db.prepare(s).run();
  CONSENT = (await call('GET', '/policy')).data.consent;
});
after(() => mf.dispose());

test('MP3 머리말로 길이를 읽고, 다른 형식은 거른다', () => {
  const b = mp3(60, 0, 5000);
  assert.equal(id3End(b), 5010);
  assert.ok(Math.abs(parseMp3(b.subarray(5010, 5010 + 65536), b.length - 5010).duration - 60) < 0.2);
  assert.equal(parseMp3(Buffer.from('<html>'.repeat(500)), 3000), null);
  assert.equal(parseMp3(Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0]), Buffer.alloc(2000)]), 2004), null);
});

test('승인 전에는 남이 들을 수 없고, 승인하면 들리고, 내리면 바로 410', async () => {
  const c = await creator('u1');
  const file = mp3(60, 1, 300);
  const t = await pending('u1', file);
  assert.equal(t.status, 'pending');
  assert.ok(Math.abs(t.duration - 60) < 0.2);
  assert.equal((await call('GET', `/audio/${t.id}`)).status, 404);
  assert.equal((await call('GET', `/audio/${t.id}`, { user: 'u2' })).status, 404);
  assert.equal((await call('GET', '/tracks')).data.tracks.length, 0);
  assert.equal((await call('GET', `/creators/${c.slug}`)).status, 404);
  assert.deepEqual((await call('GET', `/admin/tracks/${t.id}/audio`, { admin: true })).buf, file);

  await publish(t);
  const all = await call('GET', `/audio/${t.id}`);
  assert.equal(all.status, 200);
  assert.deepEqual(all.buf, file);
  assert.equal(all.headers.get('access-control-allow-origin'), SITE);
  assert.equal(all.headers.get('cache-control'), 'private, no-store');
  const part = await call('GET', `/audio/${t.id}`, { headers: { Range: 'bytes=100-199' } });
  assert.equal(part.status, 206);
  assert.equal(part.headers.get('content-range'), `bytes 100-199/${file.length}`);
  assert.deepEqual(part.buf, file.subarray(100, 200));
  const tail = await call('GET', `/audio/${t.id}`, { headers: { Range: 'bytes=-50' } });
  assert.equal(tail.headers.get('content-range'), `bytes ${file.length - 50}-${file.length - 1}/${file.length}`);
  const range = async (v) => (await call('GET', `/audio/${t.id}`, { headers: { Range: v } }));
  assert.equal((await range('bytes=99999999-')).status, 416);
  assert.equal((await range('bytes=0-')).headers.get('content-range'), `bytes 0-${file.length - 1}/${file.length}`);
  assert.equal((await range('bytes=0-1,5-6')).status, 200);
  const head = await call('HEAD', `/audio/${t.id}`);
  assert.deepEqual([head.status, head.buf.length], [200, 0]);
  const pub = (await call('GET', `/creators/${c.slug}`)).data.tracks[0];
  assert.equal(pub.stream, `${API}/audio/${t.id}`);
  assert.equal(pub.artist, 'u1');
  assert.equal(JSON.stringify(pub).includes('secret.test'), false);

  assert.equal((await call('PATCH', `/tracks/${t.id}`, { user: 'u1', json: { status: 'withdrawn' } })).status, 200);
  assert.equal((await call('GET', `/audio/${t.id}`)).status, 410);
  assert.equal((await call('GET', '/tracks')).data.tracks.length, 0);
  const again = await call('PATCH', `/tracks/${t.id}`, { user: 'u1', json: { status: 'pending' } });
  assert.equal(again.data.track.status, 'pending');
  assert.equal((await call('GET', `/audio/${t.id}`)).status, 404);

  assert.equal((await call('DELETE', `/tracks/${t.id}`, { user: 'u1' })).status, 200);
  assert.equal(await bucket.head(`audio/${sha(file)}.mp3`), null);
});

test('운영자가 들은 판과 다른 판은 승인되지 않고, 공개곡을 고치면 다시 검토한다', async () => {
  await creator('u3');
  const t = await pending('u3', mp3(60, 31));
  await call('PUT', `/tracks/${t.id}/audio`, { user: 'u3', file: mp3(61, 32) });
  const old = await call('POST', `/admin/tracks/${t.id}/approve`, { admin: true, json: { rev: t.rev } });
  assert.equal(old.code, 'conflict');
  assert.equal((await call('POST', `/admin/tracks/${t.id}/approve`, { admin: true, json: {} })).status, 409);
  const cur = (await call('GET', `/admin/tracks/${t.id}`, { admin: true })).data;
  assert.equal(cur.consents.length, 1);
  await publish(cur.track);
  assert.equal(await bucket.head(`audio/${sha(mp3(60, 31))}.mp3`), null);
  assert.equal((await call('PATCH', `/tracks/${t.id}`, { user: 'u3', json: { title: '바뀐 제목' } })).data.track.status, 'pending');
  assert.equal((await call('GET', `/audio/${t.id}`)).status, 404);
});

test('파일 검사: 해시·형식·길이·크기가 어긋나면 남기지 않는다', async () => {
  await creator('u4');
  const id = (await call('POST', '/tracks', { user: 'u4', json: song() })).data.track.id;
  const put = (file, headers) => call('PUT', `/tracks/${id}/audio`, { user: 'u4', file, headers });
  const bad = mp3(60, 41);
  assert.equal((await put(bad, { 'X-Content-SHA256': sha('다른 값') })).code, 'upload_failed');
  assert.equal((await put(Buffer.from('<script>'.repeat(9000)))).code, 'not_mp3');
  assert.equal((await put(mp3(20, 42))).code, 'bad_length');
  assert.equal((await put(mp3(1000, 43))).code, 'bad_length');
  /* 서버는 본문을 읽지 않고 거절한다. 보내는 쪽은 413 을 받거나 연결이 끊긴다 */
  const big = Buffer.alloc(20 * 1024 * 1024 + 1);
  assert.equal(await put(big).then((r) => r.code, () => 'too_large'), 'too_large');
  assert.equal(await bucket.head(`audio/${sha(big)}.mp3`), null);
  assert.equal((await call('PUT', `/tracks/${id}/cover`, { user: 'u4', file: Buffer.from('\x89PNG........') })).code, 'not_webp');
  assert.equal((await call('GET', '/me', { user: 'u4' })).data.tracks[0].status, 'uploading');
  for (const f of [bad, mp3(20, 42), mp3(1000, 43)]) assert.equal(await bucket.head(`audio/${sha(f)}.mp3`), null);
  assert.equal((await call('PUT', `/tracks/${id}/cover`, { user: 'u4', file: webp(4) })).status, 200);
});

test('같은 파일을 두 사람이 올리면 검토함에 보이고, 한쪽을 지워도 다른 쪽은 남는다', async () => {
  await creator('u5'); await creator('u6');
  const file = mp3(60, 51);
  const a = await pending('u5', file);
  const b = await pending('u6', file);
  assert.equal((await call('GET', `/admin/tracks/${b.id}`, { admin: true })).data.same_file[0].id, a.id);
  await call('DELETE', `/tracks/${a.id}`, { user: 'u5' });
  await publish(b);
  assert.equal((await call('GET', `/audio/${b.id}`)).status, 200);
});

test('남의 곡은 고치거나 지울 수 없다', async () => {
  await creator('u7'); await creator('u8');
  const t = await pending('u7', mp3(60, 71));
  assert.equal((await call('PATCH', `/tracks/${t.id}`, { user: 'u8', json: { title: 'x' } })).status, 404);
  assert.equal((await call('DELETE', `/tracks/${t.id}`, { user: 'u8' })).status, 404);
  assert.equal((await call('PUT', `/tracks/${t.id}/audio`, { user: 'u8', file: mp3(60, 72) })).status, 404);
});

test('차단: 즉시 멈추고, 본인이 되살리거나 같은 파일을 다시 올릴 수 없다', async () => {
  const c = await creator('u9');
  const file = mp3(60, 91);
  const t = await publish(await pending('u9', file));
  assert.equal((await call('POST', `/admin/tracks/${t.id}/block`, { admin: true, json: {} })).code, 'missing');
  assert.equal((await call('POST', `/admin/tracks/${t.id}/block`, { admin: true, json: { note: '권리 신고' } })).status, 200);
  assert.equal((await call('GET', `/audio/${t.id}`)).status, 410);
  assert.equal((await call('PATCH', `/tracks/${t.id}`, { user: 'u9', json: { status: 'pending' } })).status, 403);
  assert.equal((await call('DELETE', `/tracks/${t.id}`, { user: 'u9' })).status, 200);
  assert.equal((await call('GET', '/me', { user: 'u9' })).data.tracks.length, 0);
  assert.equal(await bucket.head(`audio/${sha(file)}.mp3`), null);
  const n = (await call('POST', '/tracks', { user: 'u9', json: song() })).data.track;
  assert.equal((await call('PUT', `/tracks/${n.id}/audio`, { user: 'u9', file })).code, 'blocked_file');
  assert.equal(await bucket.head(`audio/${sha(file)}.mp3`), null);
  await call('PATCH', `/admin/creators/${c.slug}`, { admin: true, json: { upload_blocked: true } });
  assert.equal((await call('POST', '/tracks', { user: 'u9', json: song() })).code, 'upload_blocked');
});

test('동의가 빠지거나 문구가 바뀌면 받지 않는다', async () => {
  await creator('u10');
  assert.equal((await call('POST', '/tracks', { user: 'u10', json: song({ consent: consent('rights') }) })).code, 'consent_missing');
  assert.equal((await call('POST', '/tracks', { user: 'u10', json: song({ consent: { ...consent(), version: '옛날' } }) })).code, 'consent_changed');
  assert.equal((await call('POST', '/tracks', { user: 'u10', json: song({ origin: 'ai', ai_tool: 'Suno', ai_plan: 'Pro', consent: consent('ai_terms') }) })).code, 'consent_missing');
  assert.equal((await call('POST', '/tracks', { user: 'u10', json: song({ origin: 'ai' }) })).code, 'missing');
  assert.equal((await call('POST', '/tracks', { user: 'u10', json: song({ license: 'constructor' }) })).code, 'bad_license');
  const t = (await call('POST', '/tracks', { user: 'u10', json: song() })).data.track;
  await db.prepare("UPDATE consents SET version='옛날' WHERE track_id=?").bind(t.id).run();
  assert.equal((await call('PUT', `/tracks/${t.id}/audio`, { user: 'u10', file: mp3(60, 101) })).code, 'consent_changed');
  assert.equal((await call('POST', `/tracks/${t.id}/consent`, { user: 'u10', json: { consent: consent() } })).status, 200);
  assert.equal((await call('PUT', `/tracks/${t.id}/audio`, { user: 'u10', file: mp3(60, 101) })).status, 200);
});

test('한도: 동시에 눌러도 하루 3곡을 넘지 않고, 지워도 횟수가 돌아오지 않는다', async () => {
  await creator('u11');
  const r = await Promise.all(Array.from({ length: 6 }, () => call('POST', '/tracks', { user: 'u11', json: song() })));
  assert.equal(r.filter((x) => x.status === 201).length, 3);
  for (const x of r.filter((v) => v.status === 201)) await call('DELETE', `/tracks/${x.data.track.id}`, { user: 'u11' });
  assert.equal((await call('POST', '/tracks', { user: 'u11', json: song() })).code, 'daily_limit');
});

test('저장 상한을 넘으면 새 파일을 받지 않는다', async () => {
  await creator('u12');
  const t = (await call('POST', '/tracks', { user: 'u12', json: song() })).data.track;
  await db.prepare('UPDATE tracks SET audio_bytes=9999999999 WHERE id=?').bind(t.id).run();
  assert.equal((await call('PUT', `/tracks/${t.id}/audio`, { user: 'u12', file: mp3(60, 121) })).status, 507);
  await db.prepare('UPDATE tracks SET audio_bytes=0 WHERE id=?').bind(t.id).run();
});

test('초대 코드는 정해진 횟수만 쓰이고, 링크는 https 만 받는다', async () => {
  const { code } = (await call('POST', '/admin/invites', { admin: true, json: { uses: 1 } })).data;
  const reg = (user, o = {}) => call('POST', '/creators', { user, json: { invite: code, name: user, ...o } });
  assert.equal((await reg('v1', { links: ['javascript:alert(1)'] })).code, 'bad_links');
  assert.equal((await reg('v1', { invite: '없는코드' })).code, 'bad_invite');
  const r = await Promise.all(['v1', 'v2', 'v3'].map((u) => reg(u)));
  assert.equal(r.filter((x) => x.status === 201).length, 1);
  assert.equal((await call('POST', '/tracks', { user: 'nobody', json: song() })).code, 'not_creator');
  assert.equal((await call('GET', '/me')).code, 'no_token');
  assert.equal((await call('GET', '/me', { user: 'expired' })).code, 'bad_token');
  accountUp = false;
  assert.equal((await call('GET', '/me', { user: 'v1' })).status, 503);
  accountUp = true;
});

test('운영자 주소는 올바른 Access 토큰만 통과한다', async () => {
  const past = Math.floor(Date.now() / 1000) - 10;
  const none = Buffer.from('{"alg":"none","kid":"k1"}').toString('base64url') + '.' + jwt().split('.')[1] + '.';
  for (const bad of [undefined, 'x.y.z', none, jwt({ aud: ['다른 앱'] }), jwt({ iss: 'https://evil.test' }), jwt({ exp: past }), jwt({}, other.privateKey), jwt({}, privateKey, { kid: 'k2' })]) {
    assert.equal((await call('GET', '/admin/tracks', { admin: bad })).status, 403);
  }
  assert.equal((await call('GET', '/admin/tracks', { user: 'u1' })).status, 403);
  assert.equal((await call('GET', '/admin/tracks', { admin: true })).status, 200);
  assert.equal((await call('POST', '/admin/invites', { admin: true, json: {}, headers: { Origin: 'https://evil.test' } })).code, 'bad_origin');
});

test('허용하지 않은 사이트에는 CORS 를 열지 않는다', async () => {
  const r = await call('GET', '/tracks', { headers: { Origin: 'https://other.pages.dev' } });
  assert.equal(r.headers.get('access-control-allow-origin'), null);
});
