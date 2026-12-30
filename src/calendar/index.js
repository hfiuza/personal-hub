// Two-way Google Calendar sync.
//
// The hub signs in to Google as a service account (a "robot" address) that each calendar is shared with.
//   Google → hub: Google alerts /hooks/calendar when something changes; the hub fetches only the changes.
//                 A check every few minutes covers missed alerts.
//   Hub → Google: an edit is saved here first and marked `pending`, then sent. It stays pending until Google accepts it.
//   Both changed: every write names the version it was based on (etag). If Google has a newer one,
//                 the latest edit wins and the other version is kept in `conflicts`.
import { MINUTE } from '../../public/core.js';
import { all, bump, kvGet, one, run } from '../db.js';
import { robot } from './google.js';
import { pull, watch } from './pull.js';
import { push } from './push.js';

const STALE = 5 * MINUTE;

/** Runs one sync at a time. Returns {more} while a long first sync still has pages left. */
export async function sync(env, { force = false } = {}) {
  if (!robot(env)) return { more: false, off: true };
  const until = Date.now() + 9e4;
  if (
    !(await run(
      env,
      `INSERT INTO kv VALUES('sync_lock',?1) ON CONFLICT(key) DO UPDATE SET value=?1 WHERE CAST(value AS INTEGER)<?2`,
      String(until),
      Date.now(),
    ))
  )
    return { more: false, busy: true };
  let more = false,
    changed = false;
  try {
    const cals = await all(env, 'SELECT * FROM calendars');
    if (!cals.length) return { more: false };
    let trouble = '';
    try {
      if (await push(env)) changed = true;
    } catch (e) {
      trouble = e.message;
      console.error('push', e.message);
    }
    const origin = (await kvGet(env, 'origin')) || '';
    for (const c of await all(env, 'SELECT * FROM calendars ORDER BY synced_at LIMIT 5')) {
      if (!force && !c.dirty && !c.page_token && c.synced_at > Date.now() - STALE) continue;
      try {
        const r = await pull(env, c);
        more ||= r.more;
        changed ||= r.changed;
        if (!r.more) await watch(env, c, origin);
        if (trouble) await run(env, 'UPDATE calendars SET error=? WHERE id=?', trouble, c.id);
      } catch (e) {
        console.error('pull', e.message);
        changed = true;
        await run(
          env,
          'UPDATE calendars SET error=?, synced_at=? WHERE id=?',
          e.message.slice(0, 300),
          Date.now(),
          c.id,
        );
      }
    }
    more ||= !!(await one(env, `SELECT 1 x FROM events WHERE pending<>'' LIMIT 1`)) && !trouble;
  } finally {
    await run(env, `UPDATE kv SET value='0' WHERE key='sync_lock' AND value=?`, String(until));
    if (changed) await bump(env);
  }
  return { more };
}

export const needsSync = async env =>
  robot(env) &&
  !!(await one(
    env,
    `SELECT 1 x FROM calendars WHERE dirty=1 OR page_token<>'' OR synced_at<?1 UNION ALL SELECT 1 FROM events WHERE pending<>'' LIMIT 1`,
    Date.now() - STALE,
  ));

export async function hook(req, env, ctx) {
  const h = k => req.headers.get(k) || '',
    c =
      h('x-goog-channel-id') &&
      (await one(env, 'SELECT id, channel_token FROM calendars WHERE channel_id=?', h('x-goog-channel-id')));
  if (!c || !c.channel_token || c.channel_token !== h('x-goog-channel-token'))
    return new Response(null, { status: 404 });
  if (h('x-goog-resource-state') !== 'sync') {
    await run(env, 'UPDATE calendars SET dirty=1 WHERE id=?', c.id);
    ctx.waitUntil(sync(env));
  }
  return new Response(null, { status: 204 });
}
