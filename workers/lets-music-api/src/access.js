/* Cloudflare Access 토큰 직접 검증. 설정이 비어 있거나 하나라도 어긋나면 null(거절). */
let keyCache = { team: '', at: 0, keys: [] };

const unb64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const parse = (s) => JSON.parse(new TextDecoder().decode(unb64(s)));

async function findKey(team, kid) {
  const age = Date.now() - keyCache.at;
  const hit = keyCache.team === team && keyCache.keys.find((k) => k.kid === kid);
  if (hit && age < 3600e3) return hit;
  if (!hit && keyCache.team === team && age < 60e3) return null; // 모르는 kid 로 공개키 주소를 두드리지 못하게
  const r = await fetch(team + '/cdn-cgi/access/certs');
  if (!r.ok) return null;
  keyCache = { team, at: Date.now(), keys: (await r.json()).keys || [] };
  return keyCache.keys.find((k) => k.kid === kid) || null;
}

export async function verifyAccess(env, req) {
  const team = String(env.ACCESS_TEAM_DOMAIN || '').replace(/\/$/, '');
  const token = req.headers.get('Cf-Access-Jwt-Assertion') || '';
  if (!team.startsWith('https://') || !env.ACCESS_AUD || !token) return null;
  try {
    const [h, p, s] = token.split('.');
    const head = parse(h);
    if (head.alg !== 'RS256') return null;
    const jwk = await findKey(team, head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', { kty: jwk.kty, n: jwk.n, e: jwk.e },
      { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, unb64(s), new TextEncoder().encode(h + '.' + p)))) return null;
    const c = parse(p);
    const t = Date.now() / 1000;
    if (c.iss !== team || ![].concat(c.aud).includes(env.ACCESS_AUD) || typeof c.sub !== 'string' || !c.sub) return null;
    if (typeof c.exp !== 'number' || c.exp < t || (c.nbf && c.nbf > t + 60)) return null;
    return { sub: c.sub };
  } catch (e) {
    return null;
  }
}
