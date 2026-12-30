// Questions about the data that several screens ask.
import { addDays, isOpen, localDate, localTime } from '../core.js';
import * as PG from '../pages/index.js';
import { S } from '../store.js';

export const tz = () => S?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone;

export const today = () => localDate(tz());

export const fmt = (d, o) => new Date(d + 'T12:00:00').toLocaleDateString('en-GB', o);

export const nice = d =>
  !d
    ? ''
    : d === today()
      ? 'Today'
      : d === addDays(today(), 1)
        ? 'Tomorrow'
        : d === addDays(today(), -1)
          ? 'Yesterday'
          : fmt(d, {
              weekday: 'short',
              day: 'numeric',
              month: 'short',
              ...(d.slice(0, 4) !== today().slice(0, 4) ? { year: 'numeric' } : {}),
            });

export const project = id =>
  S.projects.find(p => p.id === id) || { id: '', key: '?', name: 'Unknown', color: 5, kind: 'tasks' };

export const taskBy = id => S.tasks.find(t => t.id === id);

export const eventBy = (cal, id) => S.events.find(e => e.id === id && e.cal === cal);

export const ref = t => (t.num ? `${project(t.project_id).key}-${t.num}` : project(t.project_id).key);

/** The task an address means: its lasting id, or its number such as HOME-12. */
export const taskNamed = name => taskBy(name) || S.tasks.find(t => t.num && ref(t) === name.toUpperCase());

export const day = t => t.deadline || t.due_date; // the deadline leads; a date is always the same day

export const plainTitle = t => t.title.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1');

export const home = p => S.initiatives.find(i => i.id === p.initiative_id && i.status !== 'archived');

export const isWork = t =>
  project(t.project_id).kind !== 'knowledge' && project(t.project_id).status !== 'archived';

export const order = (a, b) =>
  (day(a) || '9').localeCompare(day(b) || '9') ||
  (a.due_time || '99').localeCompare(b.due_time || '99') ||
  (a.priority || 9) - (b.priority || 9) ||
  a.sort - b.sort;

export const live = () => S.projects.filter(p => p.status !== 'archived');

export const evDay = e => (e.all_day ? e.start : localDate(tz(), Date.parse(e.start)));

export const evTime = v => localTime(tz(), Date.parse(v));

export const openIn = p => S.tasks.filter(t => t.project_id === p.id && isOpen(t));

export const pagesIn = p =>
  S.pages
    .filter(x => x.project_id === p.id && !S.pages.some(y => y.id === x.parent_id))
    .sort((a, b) => b.pinned - a.pinned || a.sort - b.sort);

export const nameOf = p => (p.id === 'inbox' ? 'Quick notes' : p.name);

export const count = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export const branches = () => {
  const act = live();
  return [
    ...S.initiatives
      .filter(i => i.status !== 'archived')
      .map(i => [i, act.filter(p => p.initiative_id === i.id)]),
    [null, act.filter(p => !home(p) && (p.id !== 'inbox' || openIn(p).length))],
  ];
};

export const loosePages = () =>
  S.pages.filter(p => {
    if (S.pages.some(x => x.id === p.parent_id)) return false;
    const w = PG.place(p);
    return !w.project && !w.initiative;
  });

/** Subtasks sit right under their parent when both are in the same list. */
export function nest(a) {
  const ids = new Set(a.map(t => t.id)),
    out = [],
    put = (t, sub) => {
      out.push([t, sub]);
      a.filter(x => x.parent_id === t.id).forEach(x => put(x, true));
    };
  a.filter(t => !ids.has(t.parent_id)).forEach(t => put(t, false));
  return out;
}

export const eventsOn = d =>
  S.events
    .filter(e =>
      e.all_day ? e.start <= d && e.end > d : evDay(e) <= d && localDate(tz(), Date.parse(e.end) - 1) >= d,
    )
    .sort((a, b) => b.all_day - a.all_day || a.start.localeCompare(b.start));

export const dated = f =>
  S.tasks
    .filter(t => isOpen(t) && day(t) && f(day(t)) && project(t.project_id).status !== 'archived')
    .sort(order);
