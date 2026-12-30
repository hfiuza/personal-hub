// Google → hub: fetches changes, and asks Google to announce them.
import { DAY, HOUR } from '../../public/core.js';
import { kvGet, kvSet, newId, run, upsert } from '../db.js';
import { COLS, fromGoogle } from './convert.js';
import { P, api, fail } from './google.js';

export async function pull(env, c, pages = 3) {
  await run(env, 'UPDATE calendars SET dirty=0 WHERE id=?', c.id);
  // Repeating events arrive as separate dates, about 13 months ahead. A weekly full pass moves that window forward.
  if (c.sync_token && !c.page_token && c.full_at < Date.now() - 7 * DAY) c.sync_token = '';
  let changed = false;
  for (let i = 0; i < pages; i++) {
    const full = !c.sync_token;
    if (full && !c.page_token) {
      c.gen++;
      await run(env, `UPDATE calendars SET gen=?, sync_token='' WHERE id=?`, c.gen, c.id);
    }
    const q = new URLSearchParams({ singleEvents: 'true', maxResults: '100' });
    if (full) {
      const d = Math.floor(Date.now() / DAY) * DAY;
      const w = c.window || (c.window = JSON.parse((await kvGet(env, 'window:' + c.id)) || 'null'));
      const win =
        c.page_token && w ? w : [new Date(d - 90 * DAY).toISOString(), new Date(d + 400 * DAY).toISOString()];
      if (!c.page_token) {
        c.window = win;
        await kvSet(env, 'window:' + c.id, JSON.stringify(win));
      }
      q.set('timeMin', win[0]);
      q.set('timeMax', win[1]);
    } else q.set('syncToken', c.sync_token);
    if (c.page_token) q.set('pageToken', c.page_token);
    const r = await api(env, 'GET', P(c.id) + '?' + q);
    if (r.status === 410 || (r.status === 400 && (c.page_token || c.sync_token))) {
      c.sync_token = c.page_token = '';
      await run(env, `UPDATE calendars SET sync_token='', page_token='' WHERE id=?`, c.id);
      continue;
    }
    if (!r.ok) throw fail(r);
    const items = r.data.items || [],
      live = items.filter(e => e.status !== 'cancelled' && e.start),
      gone = items.filter(e => e.status === 'cancelled').map(e => e.id);
    if (live.length)
      await upsert(
        env,
        'events',
        COLS,
        live.map(e => fromGoogle(e, c.id, c.gen)),
        'cal,id',
        `WHERE events.pending=''`,
      ).run();
    if (gone.length)
      await run(
        env,
        `DELETE FROM events WHERE cal=?1 AND pending='' AND (id IN (SELECT value FROM json_each(?2)) OR series IN (SELECT value FROM json_each(?2)))`,
        c.id,
        JSON.stringify(gone),
      );
    changed ||= items.length > 0;
    c.page_token = r.data.nextPageToken || '';
    const done = !c.page_token;
    if (done && full) {
      await run(env, `DELETE FROM events WHERE cal=? AND gen<? AND pending=''`, c.id, c.gen);
      c.full_at = Date.now();
      changed = true;
    }
    if (done) c.sync_token = r.data.nextSyncToken || '';
    await run(
      env,
      `UPDATE calendars SET sync_token=?, page_token=?, full_at=?, synced_at=?, name=?, tz=?, role=?, error='' WHERE id=?`,
      c.sync_token,
      c.page_token,
      c.full_at,
      done ? Date.now() : c.synced_at,
      r.data.summary || c.name,
      r.data.timeZone || c.tz,
      r.data.accessRole || c.role,
      c.id,
    );
    if (done) return { changed, more: false };
  }
  return { changed, more: true };
}

export async function watch(env, c, origin) {
  if (!origin.startsWith('https://') || c.channel_exp > Date.now() + DAY) return;
  const id = crypto.randomUUID(),
    secret = newId() + newId();
  // Saved before asking, so Google's first alert finds a match. A failure is retried in an hour.
  const r = await api(env, 'POST', P(c.id) + '/watch', {
    id,
    type: 'web_hook',
    address: origin + '/hooks/calendar',
    token: secret,
    params: { ttl: '604800' },
  });
  if (!r.ok) {
    console.error('watch', r.status, r.message);
    await run(env, 'UPDATE calendars SET channel_exp=? WHERE id=?', Date.now() + DAY + HOUR, c.id);
    return;
  }
  await run(
    env,
    'UPDATE calendars SET channel_id=?, channel_token=?, resource_id=?, channel_exp=?, dirty=1 WHERE id=?',
    id,
    secret,
    r.data.resourceId,
    +r.data.expiration || Date.now() + 7 * DAY,
    c.id,
  );
  if (c.channel_id) await api(env, 'POST', '/channels/stop', { id: c.channel_id, resourceId: c.resource_id });
}
