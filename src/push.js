// Task reminders as phone and desktop notifications. The push itself is empty: the device wakes up
// and asks the hub what is due, so no task text passes through Google's or Mozilla's push servers.
import { all, kvGet, run, UserError } from './db.js';
const b64 = b =>
  btoa(String.fromCharCode(...new Uint8Array(b)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
const EC = { name: 'ECDSA', namedCurve: 'P-256' };
async function keys(env) {
  const k = await kvGet(env, 'vapid');
  if (k) return JSON.parse(k);
  const p = await crypto.subtle.generateKey(EC, true, ['sign', 'verify']);
  await run(
    env,
    `INSERT OR IGNORE INTO kv VALUES('vapid',?)`,
    JSON.stringify({
      priv: await crypto.subtle.exportKey('jwk', p.privateKey),
      pub: b64(await crypto.subtle.exportKey('raw', p.publicKey)),
    }),
  );
  return JSON.parse(await kvGet(env, 'vapid'));
}
export const publicKey = async env => (await keys(env)).pub;
export async function subscribe(env, endpoint) {
  let u;
  try {
    u = new URL(endpoint);
  } catch {}
  if (u?.protocol !== 'https:') throw new UserError('This browser gave no valid notification address');
  await run(env, 'INSERT OR IGNORE INTO push_subs VALUES(?,?)', endpoint, Date.now());
}
export const unsubscribe = (env, endpoint) => run(env, 'DELETE FROM push_subs WHERE endpoint=?', endpoint);
export async function send(env) {
  const subs = await all(env, 'SELECT endpoint FROM push_subs LIMIT 10');
  if (!subs.length) return;
  const k = await keys(env),
    key = await crypto.subtle.importKey('jwk', k.priv, EC, false, ['sign']),
    enc = o => b64(new TextEncoder().encode(JSON.stringify(o)));
  await Promise.all(
    subs.map(async s => {
      const body =
        enc({ typ: 'JWT', alg: 'ES256' }) +
        '.' +
        enc({
          aud: new URL(s.endpoint).origin,
          exp: Math.floor(Date.now() / 1000) + 43200,
          sub: (await kvGet(env, 'origin')) || 'https://example.com',
        });
      const sig = b64(
        await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, key, new TextEncoder().encode(body)),
      );
      const r = await fetch(s.endpoint, {
        method: 'POST',
        headers: { ttl: '3600', urgency: 'high', authorization: `vapid t=${body}.${sig}, k=${k.pub}` },
      }).catch(() => null);
      if (r && (r.status === 404 || r.status === 410)) await unsubscribe(env, s.endpoint);
    }),
  );
}
/** Runs every minute. A reminder up to an hour late is still sent. */
export async function remind(env) {
  const now = Date.now(),
    n = await run(
      env,
      `UPDATE tasks SET reminded_at=?1 WHERE remind_at>?1-3600000 AND remind_at<=?1 AND remind_at>0 AND reminded_at=0 AND deleted_at=0 AND status NOT IN ('done','canceled')`,
      now,
    );
  if (n) await send(env);
}
export const recent = env =>
  all(
    env,
    `SELECT t.id, t.title, t.due_time, p.name project FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.reminded_at>? AND t.remind_at>? AND t.deleted_at=0 AND t.status NOT IN ('done','canceled') LIMIT 5`,
    Date.now() - 3e5,
    Date.now() - 42e5,
  );
