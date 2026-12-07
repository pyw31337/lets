// Single-file build (Cloudflare dashboard Quick Edit에 붙여넣을 수 있음)
/**
 * 렛츠허브 원격 제어 게이트웨이 (Cloudflare Worker)
 *
 * 정적 GitHub Pages에는 어떤 토큰도 두지 않는다. 이 Worker만 GitHub 제어
 * 토큰(GH_CONTROL_TOKEN)을 갖고, 허브가 보낸 서비스 id를 서버 측 허용목록
 * (registry.js)과 대조한 뒤에만 workflow_dispatch / rerun-failed-jobs /
 * cancel 을 호출한다.
 *
 * 필요한 secret
 *   GH_CONTROL_TOKEN  : fine-grained PAT — 대상 저장소 Actions: Read and write, Contents: Read
 *   HUB_CONTROL_KEY   : 허브 화면에서 입력하는 제어 키(임의의 긴 문자열)
 * 선택 secret
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_CHAT_ID  또는 ALERT_WEBHOOK_URL
 *   CONTROL_LOG (KV namespace) — 제어 호출 이력 보관
 */
const SERVICES = {
  "news": {
    "repo": "pyw31337/news",
    "workflows": [
      "collect.yml",
      "pages.yml",
      "backup.yml"
    ],
    "primary": "collect.yml",
    "ref": "main"
  },
  "culture": {
    "repo": "pyw31337/culture",
    "workflows": [
      "daily-update.yml",
      "observability.yml",
      "deploy.yml"
    ],
    "primary": "daily-update.yml",
    "ref": "main"
  },
  "meat": {
    "repo": "pyw31337/meat",
    "workflows": [
      "megamart_monitor.yml",
      "health_monitor.yml",
      "pages.yml"
    ],
    "primary": "megamart_monitor.yml",
    "ref": "main"
  },
  "cart": {
    "repo": "pyw31337/cart",
    "workflows": [
      "observability.yml",
      "limery-feed.yml",
      "admin-status.yml"
    ],
    "primary": "observability.yml",
    "ref": "main"
  },
  "camp": {
    "repo": "pyw31337/camp",
    "workflows": [
      "data-sync.yml",
      "conditions-sync.yml",
      "observability.yml"
    ],
    "primary": "data-sync.yml",
    "ref": "main"
  },
  "cctv": {
    "repo": "pyw31337/cctv",
    "workflows": [
      "update_cctv.yml",
      "health-monitor.yml",
      "daily-quality-maintenance.yml"
    ],
    "primary": "update_cctv.yml",
    "ref": "main"
  },
  "calendar": {
    "repo": "pyw31337/calendar",
    "workflows": [
      "culture-sync-daily.yml",
      "observability.yml",
      "tag-maintenance-daily.yml"
    ],
    "primary": "culture-sync-daily.yml",
    "ref": "main"
  },
  "law": {
    "repo": "pyw31337/law",
    "workflows": [
      "daily_ingest.yml",
      "legal-archive.yml",
      "admin-status.yml"
    ],
    "primary": "daily_ingest.yml",
    "ref": "main"
  },
  "insu": {
    "repo": "pyw31337/insu",
    "workflows": [
      "daily_ingest.yml",
      "insu-archive.yml",
      "admin-status.yml"
    ],
    "primary": "daily_ingest.yml",
    "ref": "main"
  },
  "people": {
    "repo": "pyw31337/people",
    "workflows": [
      "daily_ingest.yml",
      "people-catalog.yml",
      "capital-holdings.yml"
    ],
    "primary": "daily_ingest.yml",
    "ref": "main"
  },
  "asset": {
    "repo": "pyw31337/asset",
    "workflows": [
      "collect.yml",
      "collect_rent.yml",
      "collect_market.yml"
    ],
    "primary": "collect.yml",
    "ref": "main"
  },
  "art": {
    "repo": "pyw31337/art",
    "workflows": [
      "daily_ingest.yml",
      "collect_now.yml",
      "pages_slim.yml"
    ],
    "primary": "daily_ingest.yml",
    "ref": "main"
  },
  "limery": {
    "repo": "pyw31337/limery",
    "workflows": [
      "calendar-caldav-cloud.yml",
      "daily-briefing.yml",
      "observability.yml",
      "work24-collect.yml"
    ],
    "primary": "calendar-caldav-cloud.yml",
    "ref": "main"
  },
  "cultureflow-ai-test": {
    "repo": "pyw31337/cultureflow-ai-test",
    "workflows": [
      "daily-update.yml",
      "deploy.yml"
    ],
    "primary": "daily-update.yml",
    "ref": "main"
  }
};


const VERSION = '1.0.0';
const DEFAULT_ORIGIN = 'https://pyw31337.github.io';

function cors(env, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = (env.ALLOWED_ORIGIN || DEFAULT_ORIGIN).split(',').map((s) => s.trim()).filter(Boolean);
  const local = /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(origin);
  const ok = origin && (allowed.includes(origin) || local);
  return {
    'Access-Control-Allow-Origin': ok ? origin : allowed[0],
    'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    'Access-Control-Allow-Headers': 'content-type,x-hub-key',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
}

function reply(body, status, env, request) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...cors(env, request) },
  });
}

async function safeEqual(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const enc = new TextEncoder();
  const [ha, hb] = await Promise.all([crypto.subtle.digest('SHA-256', enc.encode(a)), crypto.subtle.digest('SHA-256', enc.encode(b))]);
  const x = new Uint8Array(ha), y = new Uint8Array(hb);
  let diff = 0;
  for (let i = 0; i < x.length; i += 1) diff |= x[i] ^ y[i];
  return diff === 0;
}

async function authorized(env, request) {
  const key = request.headers.get('x-hub-key') || '';
  return env.HUB_CONTROL_KEY ? safeEqual(key, env.HUB_CONTROL_KEY) : false;
}

async function github(env, path, init = {}) {
  const res = await fetch('https://api.github.com' + path, {
    ...init,
    headers: {
      Accept: 'application/vnd.github+json',
      Authorization: 'Bearer ' + env.GH_CONTROL_TOKEN,
      'User-Agent': 'lets-control',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(init.headers || {}),
    },
  });
  let body = null;
  if (res.status !== 204) {
    body = await res.json().catch(() => null);
  }
  return { status: res.status, body, headers: res.headers };
}

async function appendLog(env, event) {
  if (!env.CONTROL_LOG) return;
  try {
    const raw = await env.CONTROL_LOG.get('events');
    let events = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(events)) events = [];
    events.push(event);
    if (events.length > 100) events = events.slice(-100);
    await env.CONTROL_LOG.put('events', JSON.stringify(events));
  } catch (_) {
    // 이력 저장 실패가 제어 결과를 바꾸지 않는다.
  }
}

async function readLog(env) {
  if (!env.CONTROL_LOG) return [];
  try {
    const raw = await env.CONTROL_LOG.get('events');
    const events = raw ? JSON.parse(raw) : [];
    return Array.isArray(events) ? events : [];
  } catch (_) {
    return [];
  }
}

function errorFromGithub(result) {
  if (result.status === 404) return { status: 404, error: 'run_not_found' };
  if (result.status === 403) return { status: 403, error: 'github_forbidden', message: result.body?.message || 'GitHub 권한이 없습니다.' };
  if (result.status === 429) return { status: 429, error: 'rate_limited' };
  return { status: 502, error: 'github_error', github_status: result.status, message: result.body?.message || 'GitHub 요청이 실패했습니다.' };
}

async function handleControl(request, env, payload) {
  const service = SERVICES[payload.service];
  if (!service) return reply({ ok: false, error: 'service_not_allowed' }, 400, env, request);
  const action = payload.action;
  const event = { at: new Date().toISOString(), service: payload.service, action, ok: false, status: 0, result: '' };

  if (action === 'dispatch') {
    const workflow = payload.workflow || service.primary;
    if (!workflow || !service.workflows.includes(workflow)) return reply({ ok: false, error: 'workflow_not_found' }, 400, env, request);
    const result = await github(env, `/repos/${service.repo}/actions/workflows/${encodeURIComponent(workflow)}/dispatches`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ ref: service.ref || 'main' }),
    });
    if (result.status === 204) {
      Object.assign(event, { ok: true, status: 204, result: 'HTTP 204', workflow });
      await appendLog(env, event);
      return reply({ ok: true, service: payload.service, action, workflow, github_status: 204 }, 200, env, request);
    }
    Object.assign(event, { status: result.status, result: 'HTTP ' + result.status, workflow });
    await appendLog(env, event);
    if (result.status === 401) return reply({ ok: false, error: 'github_unauthorized' }, 502, env, request);
    if (result.status === 403) return reply({ ok: false, error: 'github_forbidden', message: '토큰에 Actions: Read and write 권한이 없습니다.' }, 502, env, request);
    if (result.status === 404) return reply({ ok: false, error: 'workflow_not_found' }, 404, env, request);
    return reply({ ok: false, error: 'github_error', github_status: result.status, message: result.body?.message || '' }, 502, env, request);
  }

  if (action === 'rerun' || action === 'cancel') {
    const runId = Number(payload.run_id);
    if (!Number.isInteger(runId) || runId <= 0) return reply({ ok: false, error: 'run_not_found' }, 400, env, request);
    const suffix = action === 'rerun' ? 'rerun-failed-jobs' : 'cancel';
    const result = await github(env, `/repos/${service.repo}/actions/runs/${runId}/${suffix}`, { method: 'POST' });
    event.run_id = runId;
    if (result.status === 201 || result.status === 202) {
      Object.assign(event, { ok: true, status: result.status, result: 'HTTP ' + result.status });
      await appendLog(env, event);
      return reply({ ok: true, service: payload.service, action, run_id: runId, github_status: result.status }, 200, env, request);
    }
    Object.assign(event, { status: result.status, result: 'HTTP ' + result.status });
    await appendLog(env, event);
    if (result.status === 403) return reply({ ok: false, error: 'github_forbidden', message: '토큰 권한 또는 실행 상태를 확인하세요.' }, 502, env, request);
    if (result.status === 409) return reply({ ok: false, error: action === 'rerun' ? 'nothing_to_rerun' : 'nothing_to_cancel' }, 409, env, request);
    return reply(errorFromGithub(result), 502, env, request);
  }

  return reply({ ok: false, error: 'unknown_action' }, 400, env, request);
}

async function handleAlert(request, env, payload) {
  const message = String(payload.message || '').slice(0, 3500);
  if (!message) return reply({ ok: false, error: 'message_required' }, 400, env, request);
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text: message, disable_web_page_preview: true }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok || body.ok === false) return reply({ ok: false, error: 'alert_send_failed', message: body.description || '텔레그램 전송 실패' }, 502, env, request);
    return reply({ ok: true, channel: 'telegram' }, 200, env, request);
  }
  if (env.ALERT_WEBHOOK_URL) {
    const res = await fetch(env.ALERT_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ content: message, text: message }),
    });
    if (!res.ok) return reply({ ok: false, error: 'alert_send_failed', message: '웹훅 HTTP ' + res.status }, 502, env, request);
    return reply({ ok: true, channel: 'webhook' }, 200, env, request);
  }
  return reply({ ok: false, error: 'alert_channel_missing' }, 503, env, request);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(env, request) });

    if (url.pathname === '/health' && request.method === 'GET') {
      return reply({
        ok: true,
        service: 'lets-control',
        version: VERSION,
        github_token_configured: Boolean(env.GH_CONTROL_TOKEN),
        control_key_configured: Boolean(env.HUB_CONTROL_KEY),
        alert_channel_configured: Boolean((env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) || env.ALERT_WEBHOOK_URL),
        log_store: Boolean(env.CONTROL_LOG),
      }, 200, env, request);
    }

    if (url.pathname === '/control' || url.pathname === '/control/log' || url.pathname === '/alert') {
      if (!env.HUB_CONTROL_KEY) return reply({ ok: false, error: 'control_key_not_configured' }, 503, env, request);
      if (!(await authorized(env, request))) return reply({ ok: false, error: 'unauthorized' }, 401, env, request);
    }

    if (url.pathname === '/control/log' && request.method === 'GET') {
      const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 20, 1), 100);
      const events = (await readLog(env)).slice(-limit).reverse();
      return reply({ ok: true, events }, 200, env, request);
    }

    if (url.pathname === '/control' && request.method === 'POST') {
      if (!env.GH_CONTROL_TOKEN) return reply({ ok: false, error: 'control_token_missing' }, 503, env, request);
      let payload;
      try { payload = await request.json(); } catch (_) { return reply({ ok: false, error: 'invalid_json' }, 400, env, request); }
      return handleControl(request, env, payload);
    }

    if (url.pathname === '/alert' && request.method === 'POST') {
      let payload;
      try { payload = await request.json(); } catch (_) { return reply({ ok: false, error: 'invalid_json' }, 400, env, request); }
      return handleAlert(request, env, payload);
    }

    return reply({ ok: false, error: 'not_found' }, 404, env, request);
  },
};
