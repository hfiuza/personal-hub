// Applies one op to the app's own copy of the data, so the screen changes before the server answers.
// It mirrors src/ops/: a new field or rule needs both. Rules both sides share are in core.js.
import { anchorRepeat, isOpen, moveOn, syncDates } from './core.js';
import { cut, plain } from './md.js';

/** Changes the item with this id, or adds it on top of `defaults`. */
function put(s, list, id, defaults, fields) {
  const item = s[list].find(x => x.id === id);
  if (item) Object.assign(item, fields);
  else s[list].push({ id, ...defaults, ...fields });
  if ('sort' in fields) s[list].sort((a, b) => a.sort - b.sort);
}
const remove = (s, list, id) => {
  s[list] = s[list].filter(x => x.id !== id);
};

/** The items with these parents, and everything inside them. */
function withChildren(items, id) {
  const ids = new Set([id]);
  for (let n = 0; n !== ids.size;) {
    n = ids.size;
    for (const x of items) if (ids.has(x.parent_id)) ids.add(x.id);
  }
  return ids;
}
/** A page and all its subpages. */
export function family(s, id) {
  const ids = withChildren(s.pages, id);
  return s.pages.filter(p => ids.has(p.id));
}

const newTask = now => ({
  num: 0,
  project_id: 'inbox',
  parent_id: '',
  title: '',
  notes: '',
  status: 'todo',
  priority: 0,
  labels: [],
  section: '',
  due_date: '',
  due_time: '',
  deadline: '',
  duration: 0,
  repeat: null,
  repeat_text: '',
  remind_before: 0,
  sort: now,
  created_at: now,
  done_at: 0,
  comments: 0,
});
const newProject = now => ({
  key: '…',
  summary: '',
  color: 0,
  status: 'active',
  target_date: '',
  initiative_id: '',
  kind: 'tasks',
  sort: now,
});
const newInitiative = now => ({ summary: '', color: 0, status: 'active', target_date: '', sort: now });
const newPage = now => ({
  theme_id: '',
  parent_id: '',
  project_id: '',
  initiative_id: '',
  title: '',
  excerpt: '',
  tags: [],
  props: [],
  pinned: 0,
  sort: now,
  rev: 0,
  body_at: 0,
  created_at: now,
});

const taskOf = (s, op) => s.tasks.find(t => t.id === op.task);
function saveTask(s, op, now) {
  const old = taskOf(s, op);
  const f = { ...op.set, updated_at: now };
  if (old && f.project_id && f.project_id !== old.project_id) f.num = 0;
  if (f.status) f.done_at = isOpen(f) ? 0 : old?.done_at || now;
  put(s, 'tasks', op.task, newTask(now), f);
  const t = taskOf(s, op);
  syncDates(t, f);
  if (t.due_date) t.repeat = anchorRepeat(t.repeat, t.due_date);
  else Object.assign(t, { due_time: '', repeat: null });
  if ('repeat' in f) t.repeat_text = '';
}

function savePage(s, op, now) {
  const { body, ...f } = op.set;
  if (op.fresh && s.pages.some(p => p.id === op.page)) return; // an import never overwrites
  if (body !== undefined) f.excerpt = cut(plain(cut(body, 1500)), 160);
  // A page has one home: a parent page, else a project, else an initiative.
  if (f.parent_id) f.project_id = f.initiative_id = '';
  else if (f.project_id) f.initiative_id = '';
  else if (f.initiative_id) f.project_id = '';
  if (f.parent_id) f.theme_id = s.pages.find(p => p.id === f.parent_id)?.theme_id ?? '';
  put(s, 'pages', op.page, newPage(now), { ...f, updated_at: now });
  if ('theme_id' in f) for (const x of family(s, op.page)) x.theme_id = f.theme_id;
}

/** Puts back what was on screen before a deletion. The app sends it along as `back`. */
function restore(s, op) {
  for (const [list, x] of op.back || []) if (!s[list].some(y => y.id === x.id)) s[list].push(x);
}
const countComment = by => (s, op) => {
  const t = taskOf(s, op);
  if (t) t.comments += by;
};
const dropConflict = (s, op) => remove(s, 'conflicts', op.conflict);

const CHANGES = {
  'task.save': saveTask,
  'task.uncomplete': saveTask,
  'task.complete'(s, op, now) {
    const t = taskOf(s, op);
    if (!t || !isOpen(t)) return;
    Object.assign(t, t.repeat ? moveOn(t, op.today) : { status: 'done', done_at: now });
  },
  'task.skip'(s, op) {
    const t = taskOf(s, op);
    if (t?.repeat && isOpen(t)) Object.assign(t, moveOn(t, op.today));
  },
  'task.delete'(s, op) {
    const gone = withChildren(s.tasks, op.task);
    s.tasks = s.tasks.filter(t => !gone.has(t.id));
  },
  'task.restore': restore,
  'project.save': (s, op, now) => put(s, 'projects', op.project, newProject(now), op.set),
  'project.delete'(s, op) {
    remove(s, 'projects', op.project);
    s.tasks = s.tasks.filter(t => t.project_id !== op.project);
  },
  'project.restore': restore,
  'initiative.save': (s, op, now) => put(s, 'initiatives', op.initiative, newInitiative(now), op.set),
  'initiative.delete': (s, op) => remove(s, 'initiatives', op.initiative),
  'initiative.restore': restore,
  'theme.save': (s, op, now) => put(s, 'themes', op.theme, { color: 0, icon: 'folder', sort: now }, op.set),
  'theme.delete': (s, op) => remove(s, 'themes', op.theme),
  'theme.restore': restore,
  'page.save': savePage,
  'page.delete'(s, op) {
    const gone = withChildren(s.pages, op.page);
    s.pages = s.pages.filter(p => !gone.has(p.id));
  },
  'page.restore': restore,
  'event.save': (s, op) =>
    put(
      s,
      'events',
      op.event,
      { cal: op.cal, location: '', notes: '', series: '', guests: 0, locked: 0, link: '' },
      { ...op.set, pending: 'update' },
    ),
  'event.delete'(s, op) {
    s.events = s.events.filter(e => e.id !== op.event || e.cal !== op.cal);
  },
  'comment.save': countComment(1),
  'comment.delete': countComment(-1),
  'conflict.dismiss': dropConflict,
  'conflict.restore': dropConflict,
  'settings.save'(s, op) {
    s.tz = op.tz;
  },
};

/** Changes `s` in place. Ops this version doesn't know are left to the server. */
export function change(s, op) {
  CHANGES[op.op]?.(s, op, Date.now());
}
