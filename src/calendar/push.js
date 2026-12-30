// Hub → Google: sends pending edits and settles conflicts.
import { all, newId, run, upsert } from '../db.js';
import { COLS, fromGoogle, same, snapshot, toGoogle } from './convert.js';
import { P, api, fail, temporary } from './google.js';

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

export async function push(env, limit = 6) {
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
