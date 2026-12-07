import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../src/index.js';

const KEY = 'test-key-32-characters-long-000000';
const ENV = { HUB_CONTROL_KEY: KEY, GH_CONTROL_TOKEN: 'ghp_test', ALLOWED_ORIGIN: 'https://pyw31337.github.io' };

function req(path, { method = 'GET', body, key = KEY } = {}) {
  const headers = { Origin: 'https://pyw31337.github.io' };
  if (key) headers['x-hub-key'] = key;
  if (body) headers['content-type'] = 'application/json';
  return new Request('https://lets-control.example.workers.dev' + path, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
}

async function call(path, opts, env = ENV) {
  const res = await worker.fetch(req(path, opts), env);
  const json = await res.json();
  return { res, json };
}

test('health reports configuration without secrets', async () => {
  const { res, json } = await call('/health', {}, { HUB_CONTROL_KEY: KEY });
  assert.equal(res.status, 200);
  assert.equal(json.github_token_configured, false);
  assert.equal(json.control_key_configured, true);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://pyw31337.github.io');
});

test('control rejects a wrong key', async () => {
  const { res, json } = await call('/control', { method: 'POST', key: 'wrong', body: { service: 'news', action: 'dispatch' } });
  assert.equal(res.status, 401);
  assert.equal(json.error, 'unauthorized');
});

test('control fails closed when no key is configured', async () => {
  const { res, json } = await call('/control', { method: 'POST', body: { service: 'news', action: 'dispatch' } }, {});
  assert.equal(res.status, 503);
  assert.equal(json.error, 'control_key_not_configured');
});

test('control reports a missing GitHub token instead of pretending', async () => {
  const { res, json } = await call('/control', { method: 'POST', body: { service: 'news', action: 'dispatch' } }, { HUB_CONTROL_KEY: KEY });
  assert.equal(res.status, 503);
  assert.equal(json.error, 'control_token_missing');
});

test('dispatch calls exactly the allow-listed repository and workflow', async () => {
  const calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status: 204 });
  };
  const { res, json } = await call('/control', { method: 'POST', body: { service: 'news', action: 'dispatch', workflow: 'collect.yml' } });
  assert.equal(res.status, 200);
  assert.equal(json.github_status, 204);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, 'https://api.github.com/repos/pyw31337/news/actions/workflows/collect.yml/dispatches');
  assert.deepEqual(JSON.parse(calls[0].init.body), { ref: 'main' });
  assert.equal(calls[0].init.headers.Authorization, 'Bearer ghp_test');
});

test('a workflow outside the allow-list is refused before GitHub is called', async () => {
  let called = false;
  globalThis.fetch = async () => { called = true; return new Response(null, { status: 204 }); };
  const { res, json } = await call('/control', { method: 'POST', body: { service: 'news', action: 'dispatch', workflow: '../../evil.yml' } });
  assert.equal(res.status, 400);
  assert.equal(json.error, 'workflow_not_found');
  assert.equal(called, false);
});

test('rerun maps GitHub 409 to nothing_to_rerun', async () => {
  globalThis.fetch = async () => new Response(JSON.stringify({ message: 'no failed jobs' }), { status: 409 });
  const { res, json } = await call('/control', { method: 'POST', body: { service: 'people', action: 'rerun', run_id: 12345 } });
  assert.equal(res.status, 409);
  assert.equal(json.error, 'nothing_to_rerun');
});

test('cancel rejects a non-numeric run id', async () => {
  const { res, json } = await call('/control', { method: 'POST', body: { service: 'people', action: 'cancel', run_id: 'x' } });
  assert.equal(res.status, 400);
  assert.equal(json.error, 'run_not_found');
});

test('alert reports a missing channel', async () => {
  const { res, json } = await call('/alert', { method: 'POST', body: { message: 'test' } }, { HUB_CONTROL_KEY: KEY });
  assert.equal(res.status, 503);
  assert.equal(json.error, 'alert_channel_missing');
});

test('alert sends through Telegram when configured', async () => {
  let sent = null;
  globalThis.fetch = async (url, init) => {
    sent = { url, body: JSON.parse(init.body) };
    return new Response(JSON.stringify({ ok: true }), { status: 200 });
  };
  const { res, json } = await call('/alert', { method: 'POST', body: { message: 'hello' } }, { HUB_CONTROL_KEY: KEY, TELEGRAM_BOT_TOKEN: 't', TELEGRAM_CHAT_ID: '1' });
  assert.equal(res.status, 200);
  assert.equal(json.channel, 'telegram');
  assert.equal(sent.body.chat_id, '1');
  assert.equal(sent.body.text, 'hello');
});

test('preflight allows the hub origin', async () => {
  const res = await worker.fetch(new Request('https://lets-control.example.workers.dev/control', {
    method: 'OPTIONS',
    headers: { Origin: 'https://pyw31337.github.io' },
  }), ENV);
  assert.equal(res.status, 204);
  assert.equal(res.headers.get('access-control-allow-origin'), 'https://pyw31337.github.io');
});
