// How tasks, events and pages look in a reply. Empty fields are left out.
import { addDays, describeRepeat, localDate, localTime } from '../../public/core.js';
import { cut } from '../../public/md.js';

export const showTask = (t, at) => {
  const o = {
    id: `${t.pkey}-${t.num}`,
    title: t.title,
    project: t.project,
    status: t.status,
    priority: t.priority || undefined,
    due: [t.due_date, t.due_time].filter(Boolean).join(' ') || undefined,
    repeat:
      describeRepeat(t.repeat && JSON.parse(t.repeat)) ||
      (t.repeat_text ? `needs review: ${t.repeat_text}` : undefined),
    labels: t.labels === '[]' ? undefined : JSON.parse(t.labels),
    section: t.section || undefined,
    deadline: t.deadline || undefined,
    notes: t.notes ? cut(t.notes, 200) + (t.notes.length > 200 ? '…' : '') : undefined,
    link: `${at}/#task-${t.id}`, // opens the task in the app, even after it moves to another project
  };
  return o;
};

export const showEvent = (e, tz) => ({
  id: e.id,
  title: e.title,
  start: e.all_day ? e.start : `${localDate(tz, Date.parse(e.start))} ${localTime(tz, Date.parse(e.start))}`,
  end: e.all_day
    ? addDays(e.end, -1)
    : `${localDate(tz, Date.parse(e.end))} ${localTime(tz, Date.parse(e.end))}`,
  all_day: !!e.all_day || undefined,
  location: e.location || undefined,
  notes: e.notes ? cut(e.notes, 300) : undefined,
  repeats: !!e.series || undefined,
  waiting_to_sync: !!e.pending || undefined,
});

export const showPage = p => ({
  id: p.id,
  title: p.title,
  theme: p.theme || undefined,
  parent_id: p.parent_id || undefined,
  initiative: p.initiative || undefined,
  project: p.project || undefined,
  tags: p.tags === '[]' ? undefined : JSON.parse(p.tags),
  fields: p.props === '[]' ? undefined : Object.fromEntries(JSON.parse(p.props)),
  preview: p.excerpt || undefined,
});

export const linked = (p, at) => ({ ...showPage(p), link: `${at}/#n-${p.id}` }); // opens the page in the app
