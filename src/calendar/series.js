// Changes to a whole repeating event.
import { bump, one, run } from '../db.js';
import { UserError } from '../errors.js';
import { checkTimes } from '../ops/events.js';
import { P, api, fail } from './google.js';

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
