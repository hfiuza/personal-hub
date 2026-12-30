// Sign in with Google. Exactly one address is let in: the ALLOWED_EMAIL secret.
import { one, run } from './db.js';
import { saveGrant } from './drive.js';
const b64 = b =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
export const random = (n = 32) => b64(crypto.getRandomValues(new Uint8Array(n)));
export const sha = async s => b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)));
const cookie = (req, name) =>
  (req.headers.get('cookie') || '')
    .split(/;\s*/)
    .find(c => c.startsWith(name + '='))
    ?.slice(name.length + 1);
const set = (name, v, age) => `${name}=${v}; Path=/; Max-Age=${age}; HttpOnly; Secure; SameSite=Lax`;
const DAYS60 = 60 * 86400;
const page = (msg, status) =>
  new Response(
    `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Hub</title><link rel="stylesheet" href="/app.css"><main class="login"><h1>Hub</h1><p>${msg}</p><a class="btn main" href="/">Back</a></main>`,
    { status, headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } },
  );
export const googleOAuth = env =>
  env.API_MOCK
    ? { auth: env.API_MOCK + '/auth', token: env.API_MOCK + '/token' }
    : { auth: 'https://accounts.google.com/o/oauth2/v2/auth', token: 'https://oauth2.googleapis.com/token' };

export async function signedIn(req, env) {
  const t = cookie(req, '__Host-hub');
  return (
    !!t &&
    !!(await one(env, 'SELECT 1 x FROM sessions WHERE hash=? AND expires_at>?', await sha(t), Date.now()))
  );
}
/** Only the hub's own pages may change data. */
export const sameOrigin = req => req.headers.get('origin') === new URL(req.url).origin;

/** `drive` asks for one extra permission: files the hub creates in Google Drive. */
export async function login(req, env, drive) {
  const url = new URL(req.url),
    missing = ['ALLOWED_EMAIL', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET'].filter(k => !env[k]);
  if (missing.length)
    return page(`Setup isn't finished. Add these secrets in Cloudflare: ${missing.join(', ')}.`, 503);
  const next = url.searchParams.get('next') || '/',
    state = random(),
    nonce = random(),
    verifier = random(48);
  const q = new URLSearchParams({
    client_id: env.GOOGLE_CLIENT_ID,
    redirect_uri: url.origin + '/auth/callback',
    response_type: 'code',
    scope: 'openid email' + (drive ? ' https://www.googleapis.com/auth/drive.file' : ''),
    state,
    nonce,
    code_challenge: await sha(verifier),
    code_challenge_method: 'S256',
    ...(drive
      ? { prompt: 'consent', access_type: 'offline', login_hint: env.ALLOWED_EMAIL }
      : { prompt: 'select_account' }),
  });
  return new Response(null, {
    status: 302,
    headers: {
      location: `${googleOAuth(env).auth}?${q}`,
      'set-cookie': set(
        '__Host-login',
        b64(
          new TextEncoder().encode(
            JSON.stringify({
              state,
              nonce,
              verifier,
              drive: !!drive,
              next: /^\/(authorize\?|$|#[\w-]+$)/.test(next) ? next : '/',
            }),
          ),
        ),
        600,
      ),
      'cache-control': 'no-store',
    },
  });
}
export async function callback(req, env) {
  const url = new URL(req.url);
  let c;
  try {
    c = JSON.parse(atob(cookie(req, '__Host-login').replace(/-/g, '+').replace(/_/g, '/')));
  } catch {
    return page('That sign-in expired. Please try again.', 400);
  }
  if (!url.searchParams.get('code') || url.searchParams.get('state') !== c.state)
    return page('Sign-in was cancelled or expired. Please try again.', 400);
  const r = await fetch(googleOAuth(env).token, {
    method: 'POST',
    body: new URLSearchParams({
      code: url.searchParams.get('code'),
      client_id: env.GOOGLE_CLIENT_ID,
      client_secret: env.GOOGLE_CLIENT_SECRET,
      redirect_uri: url.origin + '/auth/callback',
      grant_type: 'authorization_code',
      code_verifier: c.verifier,
    }),
  });
  if (!r.ok) {
    console.error('google token', r.status);
    return page('Google did not accept the sign-in. Check the client ID, secret and redirect address.', 502);
  }
  // The token comes straight from Google over TLS, so its claims can be read without checking the signature (OpenID Connect Core 3.1.3.7).
  let id, tok;
  try {
    tok = await r.json();
    id = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(tok.id_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')), x =>
          x.charCodeAt(0),
        ),
      ),
    );
  } catch {
    return page('Google sent an answer the hub could not read.', 502);
  }
  const ok =
    ['https://accounts.google.com', 'accounts.google.com'].includes(id.iss) &&
    id.aud === env.GOOGLE_CLIENT_ID &&
    id.nonce === c.nonce &&
    id.exp * 1000 > Date.now() &&
    id.email_verified === true &&
    id.email.toLowerCase() === env.ALLOWED_EMAIL.trim().toLowerCase();
  if (!ok) return page('This hub is private, and that Google account is not its owner.', 403);
  if (c.drive) {
    if (!(await signedIn(req, env))) return page('Please sign in to the hub first.', 401);
    if (!/drive\.file/.test(tok.scope || '') || !tok.refresh_token)
      return page(
        'Google Drive was not connected, because the Drive permission was not ticked. Go back to Settings and try again.',
        400,
      );
    await saveGrant(env, tok.refresh_token);
    return new Response(null, {
      status: 302,
      headers: { location: '/#settings', 'set-cookie': set('__Host-login', '', 0) },
    });
  }
  const token = random();
  await run(env, 'INSERT INTO sessions VALUES(?,?)', await sha(token), Date.now() + DAYS60 * 1000);
  const h = new Headers({ location: c.next, 'cache-control': 'no-store' });
  h.append('set-cookie', set('__Host-hub', token, DAYS60));
  h.append('set-cookie', set('__Host-login', '', 0));
  return new Response(null, { status: 302, headers: h });
}
export async function logout(req, env, everywhere) {
  if (everywhere) await run(env, 'DELETE FROM sessions');
  else await run(env, 'DELETE FROM sessions WHERE hash=?', await sha(cookie(req, '__Host-hub') || ''));
  return new Response(null, { status: 204, headers: { 'set-cookie': set('__Host-hub', '', 0) } });
}
