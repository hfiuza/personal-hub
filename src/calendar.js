// Two-way Google Calendar sync.
//
// The hub signs in to Google as a service account (a "robot" address) that each calendar is shared with.
//   Google → hub: Google alerts /hooks/calendar when something changes; the hub fetches only the changes.
//                 A check every few minutes covers missed alerts.
//   Hub → Google: an edit is saved here first and marked `pending`, then sent. It stays pending until Google accepts it.
//   Both changed: every write names the version it was based on (etag). If Google has a newer one,
//                 the latest edit wins and the other version is kept in `conflicts`.
import { all, bump, kvGet, kvSet, newId, one, run, upsert, UserError } from './db.js';
import { checkTimes } from './ops.js';
const DAY = 864e5,
  STALE = 5 * 6e4;
const enc = o =>
  btoa(typeof o === 'string' ? o : JSON.stringify(o))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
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
  if (cached?.exp > Date.now() + 6e4) return cached.token;
  const stored = JSON.parse((await kvGet(env, 'google_token')) || 'null');
  if (stored?.exp > Date.now() + 6e4) return (cached = stored).token;
  const k = robot(env);
  if (!k) throw new UserError('Add the GOOGLE_SERVICE_ACCOUNT secret in Cloudflare first');
  const t = Math.floor(Date.now() / 1000),
    url = env.API_MOCK ? env.API_MOCK + '/token' : 'https://oauth2.googleapis.com/token';
  const body =
    enc({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    enc({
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
  const sig = enc(
    String.fromCharCode(
      ...new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(body))),
    ),
  );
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
async function api(env, method, path, body, etag) {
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
const P = (cal, id = '') =>
  `/calendars/${encodeURIComponent(cal)}/events${id ? '/' + encodeURIComponent(id) : ''}`;
const temporary = r =>
  r.status >= 500 || r.status === 429 || r.status === 401 || /rateLimit|quota/i.test(r.reason);
const fail = r => new Error(`Google Calendar answered ${r.status}${r.message ? ': ' + r.message : ''}`);

const COLS = [
  'cal',
  'id',
  'etag',
  'title',
  'start',
  'end',
  'all_day',
  'tz',
  'location',
  'notes',
  'series',
  'guests',
  'locked',
  'link',
  'gen',
  'edited_at',
  'rrule',
  'pending',
];
export const fromGoogle = (e, cal, gen) => {
  const day = !!e.start?.date;
  return {
    cal,
    id: e.id,
    etag: e.etag,
    title: e.summary || '(No title)',
    start: day ? e.start.date : new Date(e.start.dateTime).toISOString(),
    end: day ? e.end.date : new Date(e.end.dateTime).toISOString(),
    all_day: +day,
    tz: e.start.timeZone || '',
    location: e.location || '',
    notes: e.description || '',
    series: e.recurringEventId || '',
    guests: e.attendees?.length || 0,
    locked: +(e.organizer?.self !== true && !!e.organizer && !e.guestsCanModify),
    link: e.htmlLink || '',
    gen,
    edited_at: Date.parse(e.updated) || 0,
    rrule: '',
    pending: '',
  };
};
const when = (v, all_day, tz) =>
  all_day
    ? { date: v, dateTime: null, timeZone: null }
    : { date: null, dateTime: v, ...(tz ? { timeZone: tz } : {}) };
const toGoogle = e => ({
  summary: e.title,
  location: e.location,
  description: e.notes,
  start: when(e.start, e.all_day, e.tz),
  end: when(e.end, e.all_day, e.tz),
});
const snapshot = e => ({
  title: e.title,
  start: e.start,
  end: e.end,
  all_day: e.all_day,
  tz: e.tz,
  location: e.location,
  notes: e.notes,
});
const same = (a, b) => JSON.stringify(snapshot(a)) === JSON.stringify(snapshot(b));
const keep = (env, e, reason) =>
  run(
    env,
    'INSERT INTO conflicts VALUES(?,?,?,?,?,?)',
    newId(),
    e.cal,
    e.id,
    reason,
    JSON.stringify(snapshot(e)),
    Date.now(),
  );

/* ---- hub → Google ---- */
async function push(env, limit = 6) {
  const rows = await all(env, `SELECT * FROM events WHERE pending<>'' ORDER BY edited_at LIMIT ?`, limit);
  for (const e of rows) await pushOne(env, e);
  return rows.length;
}
// If the row was edited again while the request was in flight, keep it pending on top of the new version.
const accept = (env, e, g) =>
  run(
    env,
    `UPDATE events SET etag=?, link=?, pending=CASE WHEN rev=? THEN '' WHEN pending='create' THEN 'update' ELSE pending END WHERE cal=? AND id=?`,
    g.etag,
    g.htmlLink || '',
    e.rev,
    e.cal,
    e.id,
  );
const drop = (env, e) => run(env, 'DELETE FROM events WHERE cal=? AND id=? AND rev=?', e.cal, e.id, e.rev);
const takeRemote = async (env, e, g) => {
  await run(env, `UPDATE events SET pending='' WHERE cal=? AND id=?`, e.cal, e.id);
  await upsert(env, 'events', COLS, [fromGoogle(g, e.cal, e.gen)], 'cal,id').run();
};
async function pushOne(env, e) {
  const del = e.pending === 'delete';
  let r;
  if (e.pending === 'create') {
    r = await api(env, 'POST', P(e.cal), {
      id: e.id,
      ...toGoogle(e),
      ...(e.rrule ? { recurrence: [e.rrule] } : {}),
    });
    if (r.status === 409) r = await api(env, 'GET', P(e.cal, e.id)); // an earlier try did get through
    if (r.ok) {
      if (e.rrule) {
        await drop(env, e);
        await run(env, 'UPDATE calendars SET dirty=1 WHERE id=?', e.cal);
      } else await accept(env, e, r.data);
      return;
    }
  } else {
    if (del && !e.etag) return drop(env, e);
    r = await api(env, del ? 'DELETE' : 'PATCH', P(e.cal, e.id), del ? null : toGoogle(e), e.etag);
    if (r.status === 412) {
      const g = await api(env, 'GET', P(e.cal, e.id));
      if (temporary(g)) throw fail(g);
      if (g.ok) {
        const gone = g.data.status === 'cancelled',
          theirs = gone ? null : fromGoogle(g.data, e.cal, e.gen);
        if (gone && del) return drop(env, e);
        if (e.edited_at < (Date.parse(g.data.updated) || 0)) {
          // Google's edit is newer
          if (gone) {
            await keep(env, e, 'deleted_in_google');
            return drop(env, e);
          }
          if (!del && !same(e, theirs)) await keep(env, e, 'newer_in_google');
          return takeRemote(env, e, g.data);
        }
        if (theirs && !same(e, theirs)) await keep(env, theirs, 'newer_in_hub');
        r = await api(
          env,
          del ? 'DELETE' : 'PATCH',
          P(e.cal, e.id),
          del ? null : { ...toGoogle(e), ...(gone ? { status: 'confirmed' } : {}) },
          g.data.etag,
        );
      } else r = g;
    }
    if (del && (r.ok || r.status === 404 || r.status === 410)) return drop(env, e);
    if (r.ok) return accept(env, e, r.data);
  }
  if (temporary(r) || r.status === 412) throw fail(r);
  // Google said no for good: keep the hub's version aside and show what Google really has.
  if (!del) await keep(env, e, 'refused: ' + (r.message || r.status).toString().slice(0, 200));
  const g = await api(env, 'GET', P(e.cal, e.id));
  g.ok && g.data.status !== 'cancelled' ? await takeRemote(env, e, g.data) : await drop(env, e);
}

/* ---- Google → hub ---- */
async function pull(env, c, pages = 3) {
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
async function watch(env, c, origin) {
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
    await run(env, 'UPDATE calendars SET channel_exp=? WHERE id=?', Date.now() + DAY + 36e5, c.id);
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
export async function connect(env, id) {
  id = String(id || '').trim();
  if (!id || id.length > 300) throw new UserError('Paste the calendar ID from Google Calendar settings');
  const r = await api(env, 'GET', P(id) + '?maxResults=1');
  if (r.status === 404 || r.status === 403)
    throw new UserError(
      r.reason === 'accessNotConfigured'
        ? 'The Google Calendar API is still off. Turn it on in Google Cloud (APIs & Services → Library → Google Calendar API), wait a minute and press Connect again.'
        : `Google won't let the hub open that calendar yet. Check that it is shared with ${robot(env).client_email} (step 2) and that the ID is complete (step 3). If you shared it just now, wait a minute and press Connect again.`,
    );
  if (!r.ok) throw fail(r);
  await run(
    env,
    'INSERT INTO calendars(id,name,role,tz) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET role=?3, dirty=1',
    id,
    r.data.summary || id,
    r.data.accessRole || '',
    r.data.timeZone || '',
  );
  await bump(env);
  return { name: r.data.summary, writable: ['owner', 'writer'].includes(r.data.accessRole) };
}
export async function disconnect(env, id) {
  const c = await one(env, 'SELECT * FROM calendars WHERE id=?', id);
  if (!c) return;
  if (await one(env, `SELECT 1 x FROM events WHERE cal=? AND pending<>''`, id))
    throw new UserError('Some changes have not reached Google yet. Sync first.');
  if (c.channel_id)
    await api(env, 'POST', '/channels/stop', { id: c.channel_id, resourceId: c.resource_id }).catch(() => {});
  await env.DB.batch(
    ['events WHERE cal', 'conflicts WHERE cal', 'calendars WHERE id'].map(t =>
      env.DB.prepare(`DELETE FROM ${t}=?`).bind(id),
    ),
  );
  await bump(env);
}
/** Changes or deletes a whole repeating event. Needs Google, so it isn't queued. */
export async function editSeries(env, { cal, event, set, remove }) {
  const e = await one(env, 'SELECT * FROM events WHERE cal=? AND id=?', cal, event);
  if (!e?.series) throw new UserError('That is not a repeating event');
  if (e.locked) throw new UserError('Only the organiser can change this event');
  const g = await api(env, 'GET', P(cal, e.series));
  if (!g.ok) throw fail(g);
  const m = g.data;
  let body = null;
  if (!remove) {
    body = {};
    if (set.title) body.summary = set.title;
    if ('location' in set) body.location = set.location;
    if ('notes' in set) body.description = set.notes;
    if (set.start) {
      const t = checkTimes(set);
      if (t.all_day !== e.all_day)
        throw new UserError('To switch a whole series between all-day and timed, use Google Calendar');
      const ds = Date.parse(t.start) - Date.parse(e.start),
        de = Date.parse(t.end) - Date.parse(e.end);
      if (ds || de) {
        const local = v =>
          new Date(v).toLocaleDateString('en-CA', {
            timeZone: e.all_day ? 'UTC' : m.start.timeZone || 'UTC',
          });
        if (local(e.start) !== local(t.start))
          throw new UserError(
            'Moving a whole series to another day has to be done in Google Calendar. You can change its time here.',
          );
        const mv = (x, d) =>
          e.all_day
            ? { date: new Date(Date.parse(x.date) + d).toISOString().slice(0, 10) }
            : {
                dateTime: new Date(Date.parse(x.dateTime) + d).toISOString(),
                timeZone: x.timeZone || m.start.timeZone,
              };
        body.start = mv(m.start, ds);
        body.end = mv(m.end, de);
      }
    }
  }
  const r = await api(env, remove ? 'DELETE' : 'PATCH', P(cal, e.series), body, m.etag);
  if (r.status === 412) throw new UserError('This event just changed in Google. Sync and try again.');
  if (!r.ok && r.status !== 410) throw fail(r);
  if (remove) await run(env, `DELETE FROM events WHERE cal=? AND series=?`, cal, e.series);
  await run(env, 'UPDATE calendars SET dirty=1 WHERE id=?', cal);
  await bump(env);
}
