// Tools for calendar events.
import {
  DAY,
  HOUR,
  addDays,
  isDate,
  isTime,
  localDate,
  localTime,
  parseRepeat,
  toRRule,
  zonedToUtc,
} from '../../public/core.js';
import { sync } from '../calendar/index.js';
import { editSeries } from '../calendar/series.js';
import { all, newId, one } from '../db.js';
import { bad } from '../errors.js';
import { apply, match } from './lookup.js';
import { showEvent } from './show.js';

function times(a, tz, old) {
  if (a.start === undefined && a.end === undefined) return {};
  const cur =
      old &&
      (old.all_day
        ? [old.start, addDays(old.end, -1)]
        : [old.start, old.end].map(x => `${localDate(tz, Date.parse(x))} ${localTime(tz, Date.parse(x))}`)),
    len = old ? Date.parse(old.end) - Date.parse(old.start) : 0;
  const start = (a.start ?? cur[0]).replace('T', ' ').slice(0, 16),
    day = isDate(start),
    p = v => {
      const [d, t] = v.replace('T', ' ').slice(0, 16).split(' ');
      if (!isDate(d) || !isTime(t || '')) bad(`"${v}" is not "YYYY-MM-DD HH:MM"`);
      return zonedToUtc(d, t, tz);
    };
  if (day) {
    const last =
      a.end ??
      (old?.all_day && a.start ? addDays(start, Math.round(len / DAY) - 1) : a.start ? start : cur[1]);
    if (!isDate(last)) bad('An all-day event needs an end date without a time');
    return { all_day: true, start, end: addDays(last, 1) };
  }
  const s = p(start),
    e = a.end ? p(a.end) : s + (old && !old.all_day ? len : HOUR);
  return { all_day: false, start: new Date(s).toISOString(), end: new Date(e).toISOString(), tz };
}

export const eventsBetween = (env, from, to, tz) =>
  all(
    env,
    `SELECT * FROM events WHERE pending<>'delete' AND ((all_day=1 AND start<=?2 AND end>?1) OR (all_day=0 AND start<?4 AND end>?3)) ORDER BY start LIMIT 200`,
    from,
    to,
    new Date(zonedToUtc(from, '00:00', tz)).toISOString(),
    new Date(zonedToUtc(addDays(to, 1), '00:00', tz)).toISOString(),
  );

export const eventTools = {
  async list_events(env, a, tz) {
    const from = a.from || localDate(tz),
      to = a.to || addDays(from, 7);
    if (!isDate(from) || !isDate(to)) bad('Dates must be YYYY-MM-DD');
    return { events: (await eventsBetween(env, from, to, tz)).map(e => showEvent(e, tz)) };
  },
  async save_event(env, a, tz) {
    const old = a.id
        ? (await one(env, 'SELECT * FROM events WHERE id=?', a.id)) || bad('No event with that id')
        : null,
      set = { ...times(a, tz, old) };
    for (const k of ['title', 'location', 'notes']) if (a[k] !== undefined) set[k] = a[k];
    let id = old?.id,
      cal = old?.cal;
    if (old && a.whole_series) await editSeries(env, { cal, event: id, set });
    else {
      if (!old) {
        const cs = await all(env, 'SELECT * FROM calendars ORDER BY rowid');
        if (!cs.length) bad('No calendar is connected yet');
        cal = a.calendar ? match(cs, a.calendar, 'calendar').id : cs[0].id;
        id = 'h' + newId();
        if (!a.start) bad('Give a start');
        if (a.repeat)
          set.rrule = toRRule(parseRepeat(a.repeat) || bad(`Can't read the repeat "${a.repeat}"`));
      }
      await apply(env, [{ op: 'event.save', cal, event: id, set }]);
    }
    await sync(env).catch(() => {});
    const e = await one(env, 'SELECT * FROM events WHERE cal=? AND id=?', cal, id);
    return {
      saved: e
        ? showEvent(e, tz)
        : { title: a.title || old?.title, note: 'Repeating event saved; use list_events to see its dates' },
    };
  },
  async delete_event(env, a) {
    const e = (await one(env, 'SELECT * FROM events WHERE id=?', a.id)) || bad('No event with that id');
    if (a.whole_series) await editSeries(env, { cal: e.cal, event: e.id, remove: true });
    else await apply(env, [{ op: 'event.delete', cal: e.cal, event: e.id }]);
    await sync(env).catch(() => {});
    return { deleted: e.title };
  },
};
