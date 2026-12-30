// Requests to Google Calendar, signed in as the service account.
import { MINUTE } from '../../public/core.js';
import { kvGet, kvSet } from '../db.js';
import { base64url, jwtPart } from '../encoding.js';
import { UserError } from '../errors.js';

export function robot(env) {
  try {
    const k = JSON.parse(env.GOOGLE_SERVICE_ACCOUNT);
    return k.client_email && k.private_key ? k : null;
  } catch {
    return null;
  }
}

let cached = null;

async function token(env) {
  if (cached?.exp > Date.now() + MINUTE) return cached.token;
  const stored = JSON.parse((await kvGet(env, 'google_token')) || 'null');
  if (stored?.exp > Date.now() + MINUTE) return (cached = stored).token;
  const k = robot(env);
  if (!k) throw new UserError('Add the GOOGLE_SERVICE_ACCOUNT secret in Cloudflare first');
  const t = Math.floor(Date.now() / 1000),
    url = env.API_MOCK ? env.API_MOCK + '/token' : 'https://oauth2.googleapis.com/token';
  const body =
    jwtPart({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    jwtPart({
      iss: k.client_email,
      scope:
        'https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly',
      aud: 'https://oauth2.googleapis.com/token',
      iat: t,
      exp: t + 3600,
    });
  const key = await crypto.subtle.importKey(
    'pkcs8',
    Uint8Array.from(atob(k.private_key.replace(/-----[^-]+-----|\s/g, '')), c => c.charCodeAt(0)),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = base64url(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body)));
  const r = await fetch(url, {
    method: 'POST',
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: body + '.' + sig,
    }),
  });
  if (!r.ok) throw new Error('Google refused the robot account key (' + r.status + ')');
  const j = await r.json();
  cached = { token: j.access_token, exp: Date.now() + j.expires_in * 1000 };
  await kvSet(env, 'google_token', JSON.stringify(cached));
  return cached.token;
}

export async function api(env, method, path, body, etag) {
  const r = await fetch((env.API_MOCK || 'https://www.googleapis.com') + '/calendar/v3' + path, {
    method,
    headers: {
      authorization: 'Bearer ' + (await token(env)),
      ...(body ? { 'content-type': 'application/json' } : {}),
      ...(etag ? { 'if-match': etag } : {}),
    },
    body: body && JSON.stringify(body),
  });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  return {
    status: r.status,
    ok: r.ok,
    data,
    reason: data?.error?.errors?.[0]?.reason || '',
    message: data?.error?.message || '',
  };
}

export const P = (cal, id = '') =>
  `/calendars/${encodeURIComponent(cal)}/events${id ? '/' + encodeURIComponent(id) : ''}`;

export const temporary = r =>
  r.status >= 500 || r.status === 429 || r.status === 401 || /rateLimit|quota/i.test(r.reason);

export const fail = r =>
  new Error(`Google Calendar answered ${r.status}${r.message ? ': ' + r.message : ''}`);
