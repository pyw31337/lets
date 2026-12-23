/* 렛츠뮤직 곡 신고 — 실제 스키마를 메모리 SQLite 에 올려 워커를 그대로 부른다. node --test (Node 22 이상) */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { DatabaseSync } from 'node:sqlite';

const src = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
const OWNER = src.match(/OWNER_ID = '([^']+)'/)[1];
let n = 0;

async function setup() {
  // 30초 기억(blocksMemo)이 시험끼리 섞이지 않게 모듈을 새로 읽는다
  const worker = (await import('data:text/javascript,' + encodeURIComponent(src + `\n//${n++}`))).default;
  const db = new DatabaseSync(':memory:');
  db.exec(readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const stmt = (sql, args = []) => ({
    bind: (...a) => stmt(sql, a),
    first: async () => db.prepare(sql).get(...args) || null,
    all: async () => ({ results: db.prepare(sql).all(...args) }),
    run: async () => db.prepare(sql).run(...args),
  });
  const env = { AUTH_SECRET: 's', DB: { prepare: (s) => stmt(s), batch: async (l) => { for (const x of l) await x.run(); } } };
  for (const id of [OWNER, 'u_other']) {
    db.prepare('INSERT INTO users (id,email,created_at,updated_at) VALUES (?,?,?,?)').run(id, id + '@example.test', 't', 't');
    db.prepare('INSERT INTO sessions (token_hash,user_id,created_at,expires_at) VALUES (?,?,?,?)')
      .run(createHash('sha256').update('tok-' + id).digest('hex'), id, 't', '2999');
  }
  const call = async (method, path, body, { ip = '1.1.1.1', as } = {}) => {
    const r = await worker.fetch(new Request('https://x.test' + path, {
      method, body: body && JSON.stringify(body),
      headers: { 'CF-Connecting-IP': ip, Origin: 'https://pyw31337.github.io', ...(as ? { Authorization: 'Bearer tok-' + as } : {}) },
    }), env, {});
    return { s: r.status, ...(await r.json()) };
  };
  const report = (track, o = {}, opt) => call('POST', '/music/reports', { track, title: 'T', artist: 'A', reason: 'rights', ...o }, opt);
  const down = async () => { const b = await call('GET', '/music/blocks'); return [...b.hidden, ...b.removed].sort(); };
  return { db, call, report, down };
}

test('신고하면 바로 내려가고 관리자에게 알린다', async () => {
  const { db, report, down } = await setup();
  assert.deepEqual(await down(), []);
  const r = await report('ia:abc');
  assert.equal(r.s, 201); assert.equal(r.hidden, true);
  assert.deepEqual(await down(), ['ia:abc']);
  const note = db.prepare('SELECT * FROM notifications').all();
  assert.equal(note.length, 1); assert.equal(note[0].user_id, OWNER);
  assert.ok(!JSON.stringify(db.prepare('SELECT * FROM music_reports').all()).includes('1.1.1.1'));
});

test('정보 오류 신고는 곡을 내리지 않는다', async () => {
  const { report, down } = await setup();
  assert.equal((await report('ia:abc', { reason: 'info' })).hidden, false);
  assert.deepEqual(await down(), []);
  assert.equal((await report('ia:abc', {}, { ip: '2.2.2.2' })).hidden, true);
});

test('잘못된 요청을 거른다', async () => {
  const { db, report } = await setup();
  assert.equal((await report('<script>')).s, 400);
  assert.equal((await report('ia:abc', { reason: 'toString' })).s, 400);
  assert.equal((await report('ia:abc', { reason: 'owner' })).s, 400);
  assert.equal((await report('ia:abc', { reason: 'owner', contact: 'a@example.test' })).hidden, true);
  assert.equal((await report('ia:bot', { website: 'x' }, { ip: '3.3.3.3' })).hidden, false);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM music_reports').get().c, 1);
});

test('한 사람은 하루 5곡까지만 내릴 수 있고 20건까지만 접수된다', async () => {
  const { report, down } = await setup();
  const out = [];
  for (let i = 0; i < 21; i++) out.push(await report('ia:t' + i));
  assert.equal(out.filter((x) => x.hidden).length, 5);
  assert.equal(out[20].s, 429);
  assert.equal((await down()).length, 5);
  assert.equal((await report('ia:t9', {}, { ip: '2.2.2.2' })).hidden, true);
});

test('여러 사람이 몰려도 하루 50곡에서 멈추고 확인 필요로 쌓인다', async () => {
  const { db, report, down } = await setup();
  for (let i = 0; i < 55; i++) await report('ia:t' + i, {}, { ip: '9.9.9.' + i });
  assert.equal((await down()).length, 50);
  assert.equal(db.prepare("SELECT COUNT(*) c FROM music_blocks WHERE status='pending'").get().c, 5);
});

test('같은 사람이 같은 곡을 또 신고해도 한 번만 센다', async () => {
  const { db, report } = await setup();
  await report('ia:abc');
  assert.equal((await report('ia:abc')).already, true);
  assert.equal(db.prepare('SELECT COUNT(*) c FROM music_reports').get().c, 1);
});

test('관리는 관리자 계정만 할 수 있다', async () => {
  const { call } = await setup();
  const body = { status: 'removed', tracks: [{ id: 'ia:abc' }] };
  assert.equal((await call('GET', '/music/reports')).s, 401);
  assert.equal((await call('GET', '/music/reports', null, { as: 'u_other' })).s, 403);
  assert.equal((await call('PATCH', '/music/blocks', body)).s, 401);
  assert.equal((await call('PATCH', '/music/blocks', body, { as: 'u_other' })).s, 403);
});

test('다시 공개한 곡은 새 신고로 자동으로 내려가지 않고 확인 필요가 된다', async () => {
  const { call, report, down } = await setup();
  await report('ia:abc');
  await call('PATCH', '/music/blocks', { status: 'kept', tracks: [{ id: 'ia:abc' }] }, { as: OWNER });
  assert.deepEqual(await down(), []);
  assert.equal((await report('ia:abc', {}, { ip: '2.2.2.2' })).hidden, false);
  assert.deepEqual(await down(), []);
  const { items } = await call('GET', '/music/reports', null, { as: OWNER });
  assert.equal(items[0].status, 'pending'); assert.equal(items[0].reports.length, 2); assert.equal(items[0].title, 'T');
});

test('완전히 내린 곡은 새 신고가 와도 그대로이고, 신고 없는 곡도 여러 곡 한꺼번에 내릴 수 있다', async () => {
  const { call, report, down } = await setup();
  const tracks = [{ id: 'ia:a' }, { id: 'ia:b' }];
  assert.equal((await call('PATCH', '/music/blocks', { status: 'removed', tracks }, { as: OWNER })).count, 2);
  assert.equal((await report('ia:a')).hidden, true);
  assert.deepEqual((await call('GET', '/music/blocks')).removed.sort(), ['ia:a', 'ia:b']);
  assert.deepEqual(await down(), ['ia:a', 'ia:b']);
});

test('180일 지난 연락처는 지운다', async () => {
  const { db, report } = await setup();
  await report('ia:old', { reason: 'owner', contact: 'a@example.test' });
  db.prepare("UPDATE music_reports SET created_at='2020-01-01'").run();
  await report('ia:new', { reason: 'owner', contact: 'b@example.test' });
  assert.deepEqual(db.prepare('SELECT contact FROM music_reports ORDER BY created_at').all().map((x) => x.contact), ['', 'b@example.test']);
});
