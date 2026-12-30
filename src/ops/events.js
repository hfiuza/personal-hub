// Changes to calendar events. They wait as `pending` until the calendar sync sends them to Google.
import { isDate } from '../../public/core.js';
import { newId, one, run } from '../db.js';
import { bad } from '../errors.js';
import { EVENT, clean } from './fields.js';
import { insert } from './sql.js';

export const eventOps = {
  async 'event.save'(env, op, now) {
    const old = await one(env, 'SELECT * FROM events WHERE cal=? AND id=?', op.cal, op.event),
      f = clean(EVENT, op.set),
      s = op.set || {};
    if (old?.locked) bad('Only the organiser can change this event');
    if ('start' in s) Object.assign(f, checkTimes(s));
    if (!old) {
      if (!/^[a-v0-9]{5,200}$/.test(op.event)) bad('Bad event id');
      const c =
        (await one(env, 'SELECT * FROM calendars WHERE id=?', op.cal)) || bad('Choose a connected calendar');
      if (c.role && !['owner', 'writer'].includes(c.role)) bad('That calendar is read-only for the hub');
      if (!f.title || !f.start) bad('An event needs a title and a time');
      await insert(env, 'events', {
        ...f,
        cal: op.cal,
        id: op.event,
        rrule: /^RRULE:[A-Z0-9=;,+-]+$/.test(s.rrule || '') ? s.rrule : '',
        pending: 'create',
        rev: 1,
        edited_at: now,
      }).run();
    } else {
      const k = Object.keys(f);
      if (!k.length) return;
      await run(
        env,
        `UPDATE events SET ${k.map(x => x + '=?').join()}, pending=CASE pending WHEN 'create' THEN 'create' ELSE 'update' END, rev=rev+1, edited_at=? WHERE cal=? AND id=?`,
        ...Object.values(f),
        now,
        op.cal,
        op.event,
      );
    }
  },
  async 'event.delete'(env, op, now) {
    await run(
      env,
      `UPDATE events SET pending='delete', rev=rev+1, edited_at=? WHERE cal=? AND id=?`,
      now,
      op.cal,
      op.event,
    );
  },
  async 'conflict.dismiss'(env, op) {
    await run(env, 'DELETE FROM conflicts WHERE id=?', op.conflict);
  },
  async 'conflict.restore'(env, op, now) {
    const c = await one(env, 'SELECT * FROM conflicts WHERE id=?', op.conflict);
    if (!c) return;
    const d = JSON.parse(c.data),
      live = await one(env, 'SELECT id FROM events WHERE cal=? AND id=?', c.cal, c.event_id);
    // If the event is gone, bring it back as a new one: Google never reuses an id.
    await eventOps['event.save'](
      env,
      { cal: c.cal, event: live ? c.event_id : 'h' + newId(), set: { ...d, all_day: !!d.all_day } },
      now,
    );
    await run(env, 'DELETE FROM conflicts WHERE id=?', c.id);
  },
};

export function checkTimes(s) {
  const all_day = s.all_day ? 1 : 0;
  if (all_day ? !isDate(s.start) || !isDate(s.end) : isNaN(Date.parse(s.start)) || isNaN(Date.parse(s.end)))
    bad('The event dates are not valid');
  const [start, end] = all_day ? [s.start, s.end] : [s.start, s.end].map(x => new Date(x).toISOString());
  if (end <= start) bad('The event must end after it starts');
  return { start, end, all_day, tz: String(s.tz || '').slice(0, 60) };
}
