// What people do to tasks, each with its message and Undo.
import { DAY, HOUR, addDays, isOpen, parseQuick, toRRule, zonedToUtc } from '../core.js';
import { S, mutate, uid } from '../store.js';
import { $, toast } from './dom.js';
import { day, live, nice, project, taskBy, today, tz } from './lookup.js';
import { ui } from './state.js';

const FIELDS = [
  'project_id',
  'parent_id',
  'title',
  'notes',
  'status',
  'priority',
  'labels',
  'section',
  'due_date',
  'due_time',
  'deadline',
  'duration',
  'repeat',
  'remind_before',
  'sort',
];

const copyOf = t => Object.fromEntries(FIELDS.map(k => [k, structuredClone(t[k])]));

export const saveTask = (id, set, msg) => {
  const t = taskBy(id),
    old = Object.fromEntries(Object.keys(set).map(k => [k, structuredClone(t[k])]));
  mutate({ op: 'task.save', task: id, set });
  if (msg) toast(msg, () => mutate({ op: 'task.save', task: id, set: old }));
};

export function complete(id) {
  const t = taskBy(id);
  if (!t) return;
  if (!isOpen(t)) return saveTask(id, { status: 'todo' }, 'Reopened');
  const old = copyOf(t),
    [op] = mutate({ op: 'task.complete', task: id }),
    n = taskBy(id);
  toast(t.repeat || old.repeat ? `Done. Next: ${nice(day(n))}` : 'Done', () =>
    mutate({ op: 'task.uncomplete', task: id, completion: op.id, set: old }),
  );
}

export function skip(id) {
  const t = taskBy(id);
  if (!t?.repeat) return;
  const old = copyOf(t);
  mutate({ op: 'task.skip', task: id });
  toast(`Skipped. Next: ${nice(day(taskBy(id)))}`, () => mutate({ op: 'task.save', task: id, set: old }));
}

export function removeTask(id) {
  const t = taskBy(id);
  if (!t) return;
  const gone = S.tasks
    .filter(x => {
      for (let p = x, i = 0; p && i < 20; i++) {
        if (p.id === id) return true;
        p = taskBy(p.parent_id);
      }
    })
    .map(x => ['tasks', x]);
  $('panel').close();
  mutate({ op: 'task.delete', task: id });
  toast('Deleted', () => mutate({ op: 'task.restore', task: id, back: gone }));
}

/** Adds what was typed as a task or an event. Returns whether it was added, so the text is kept if not. */
export function quick(text, event) {
  const cur = ui.route.startsWith('p-') ? ui.route.slice(2) : 'inbox',
    r = parseQuick(text, today(), live());
  if (!r.title) {
    toast(text ? 'Add a title too' : 'Write it in the box first, then press Add');
    return false;
  }
  if (event) {
    const cal = S.calendars.find(c => ['owner', 'writer'].includes(c.role)) || S.calendars[0];
    if (!cal) {
      toast('Connect a calendar in Settings first, or choose Task');
      return false;
    }
    const d = r.due_date || today(),
      set = { title: r.title, ...span(d, r.due_time, '', d) };
    if (r.repeat) set.rrule = toRRule(r.repeat);
    const id = 'h' + uid();
    mutate({ op: 'event.save', cal: cal.id, event: id, set });
    toast(
      `Event added: ${nice(d)}${r.due_time ? ' ' + r.due_time : ''}`,
      r.repeat ? null : () => mutate({ op: 'event.delete', cal: cal.id, event: id }),
    );
    return true;
  }
  const id = uid(),
    { due_date, due_time, repeat, ...rest } = r,
    d = due_date || (ui.route === 'today' ? today() : '');
  mutate({
    op: 'task.save',
    task: id,
    set: {
      ...rest,
      project_id: r.project_id || $('qp')?.value || cur,
      ...(d ? { deadline: d } : {}),
      ...(due_time || repeat ? { due_date: d || today(), due_time, repeat } : {}),
    },
  });
  toast(`Added to ${project(taskBy(id).project_id).name}`, () => mutate({ op: 'task.delete', task: id }));
  return true;
}

/** Date and times from the form → stored event times. No start time means all day. */
export function span(d, t, endT, endD) {
  if (!t) return { all_day: true, start: d, end: addDays(endD && endD > d ? endD : d, 1) };
  const s = zonedToUtc(d, t, tz()),
    e = endT ? zonedToUtc(endD || d, endT, tz()) : s + HOUR;
  return {
    all_day: false,
    start: new Date(s).toISOString(),
    end: new Date(e <= s ? e + DAY : e).toISOString(),
    tz: tz(),
  };
}
