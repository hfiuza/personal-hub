// One-time import from Todoist. Runs in small steps because the free plan allows little work per request.
// Rows are only ever added, so running it again is safe and never undoes edits made in the hub.
import {
  DAY,
  HOUR,
  MINUTE,
  anchorRepeat,
  isTime,
  localDate,
  localTime,
  makeKey,
  parseRepeat,
  zonedToUtc,
} from '../public/core.js';
import { all, bump, kvGet, kvSet, one, run, timezone } from './db.js';
import { UserError } from './errors.js';
const STEPS = ['projects', 'archived', 'tasks', 'completed', 'comments', 'finish'];
async function api(env, path, form) {
  const r = await fetch(
    (env.API_MOCK ? env.API_MOCK + '/todoist' : 'https://api.todoist.com/api/v1') + path,
    {
      headers: { authorization: 'Bearer ' + env.TODOIST_TOKEN },
      ...(form ? { method: 'POST', body: new URLSearchParams(form) } : {}),
    },
  );
  if (r.status === 401 || (r.status === 403 && path === '/sync'))
    throw new UserError('Todoist did not accept the token. Check the TODOIST_TOKEN secret.');
  if (r.status === 429) throw new UserError('Todoist asked us to slow down. Wait a minute, then continue.');
  if (!r.ok) throw new UserError(`Todoist answered ${r.status}. Try continuing in a moment.`);
  return r.json();
}
const add = async (env, table, rows) => {
  if (!rows.length) return;
  const cols = Object.keys(rows[0]);
  await env.DB.prepare(
    `INSERT OR IGNORE INTO ${table}(${cols.join()}) SELECT ${cols.map(c => `json_extract(value,'$.${c}')`).join()} FROM json_each(?)`,
  )
    .bind(JSON.stringify(rows))
    .run();
};
const COLORS = {
  teal: 0,
  mint_green: 0,
  green: 0,
  lime_green: 0,
  olive_green: 0,
  orange: 1,
  yellow: 1,
  red: 1,
  berry_red: 1,
  salmon: 1,
  blue: 2,
  sky_blue: 2,
  light_blue: 2,
  taupe: 3,
  violet: 4,
  lavender: 4,
  grape: 4,
  magenta: 4,
};
async function saveProjects(env, s, list, archived) {
  const taken = (await all(env, 'SELECT key FROM projects')).map(x => x.key),
    have = new Set((await all(env, 'SELECT id FROM projects')).map(x => x.id)),
    by = Object.fromEntries(list.map(p => [p.id, p])),
    parents = new Set(list.map(p => p.parent_id).filter(Boolean));
  const root = p => {
    for (let i = 0; p.parent_id && by[p.parent_id] && i < 20; i++) p = by[p.parent_id];
    return p;
  };
  const rows = [],
    ini = [];
  list.forEach((p, i) => {
    if (p.inbox_project || p.is_inbox_project) {
      s.inbox = p.id;
      return;
    }
    s.seen.projects++;
    if (parents.has(p.id) && !p.parent_id)
      ini.push({ id: 'i' + p.id, name: p.name, color: COLORS[p.color] ?? 5, sort: i, status: 'active' });
    if (have.has('p' + p.id)) return;
    const key = makeKey(p.name, taken),
      r = root(p);
    taken.push(key);
    rows.push({
      id: 'p' + p.id,
      key,
      name: p.name,
      summary: p.description || '',
      color: COLORS[p.color] ?? 5,
      status: archived || p.is_archived ? 'archived' : 'active',
      initiative_id: parents.has(r.id) ? 'i' + r.id : '',
      sort: i,
    });
  });
  await add(env, 'initiatives', ini);
  await add(env, 'projects', rows);
}
function due(d, tz) {
  if (!d?.date) return { due_date: '', due_time: '' };
  const v = d.datetime || d.date;
  if (/Z$|[+-]\d\d:\d\d$/.test(v)) {
    const ms = Date.parse(v);
    return { due_date: localDate(tz, ms), due_time: localTime(tz, ms) };
  }
  const time = v.slice(11, 16);
  return { due_date: v.slice(0, 10), due_time: isTime(time) ? time : '' };
}
function task(t, s, tz) {
  const d = due(t.due, tz),
    rule = t.due?.is_recurring ? anchorRepeat(parseRepeat(t.due.string), d.due_date) : null,
    done = !!(t.checked || t.completed_at),
    before = s.reminders[t.id] ?? 0;
  const at = d.due_time && !done ? zonedToUtc(d.due_date, d.due_time, tz) - before * MINUTE : 0,
    dur = t.duration;
  return {
    id: 't' + t.id,
    project_id: !t.project_id || t.project_id === s.inbox ? 'inbox' : 'p' + t.project_id,
    parent_id: t.parent_id ? 't' + t.parent_id : '',
    title: t.content || '(No title)',
    notes: t.description || '',
    status: done ? 'done' : 'todo',
    priority: { 4: 1, 3: 2, 2: 3 }[t.priority] || 0,
    labels: JSON.stringify(t.labels || []),
    section: s.sections[t.section_id] || '',
    ...d,
    deadline: t.deadline?.date || '',
    duration: dur ? dur.amount * (dur.unit === 'day' ? 1440 : 1) : 0,
    repeat: rule ? JSON.stringify(rule) : '',
    repeat_text: t.due?.is_recurring && !rule ? t.due.string || 'repeats' : '',
    remind_before: before,
    remind_at: at,
    reminded_at: at && at < Date.now() ? Date.now() - HOUR : 0,
    sort: t.child_order || 0,
    created_at: Date.parse(t.added_at) || Date.now(),
    updated_at: Date.now(),
    done_at: done ? Date.parse(t.completed_at) || Date.now() : 0,
  };
}
const number = env =>
  env.DB.batch([
    // tasks get their HOME-12 style numbers in the order they were created
    env.DB.prepare(
      `UPDATE tasks SET num=x.n FROM (SELECT t.id, p.next_num-1+ROW_NUMBER() OVER (PARTITION BY t.project_id ORDER BY t.created_at, t.id) n FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.num=0) x WHERE tasks.id=x.id`,
    ),
    env.DB.prepare(
      `UPDATE projects SET next_num=MAX(next_num, 1+COALESCE((SELECT MAX(num) FROM tasks WHERE project_id=projects.id),0))`,
    ),
  ]);

export async function importStatus(env) {
  const s = JSON.parse((await kvGet(env, 'import')) || 'null');
  return {
    ready: !!env.TODOIST_TOKEN,
    step: s?.step || '',
    done: s?.step === 'done',
    seen: s?.seen,
    stored:
      s &&
      (await one(
        env,
        `SELECT (SELECT COUNT(*) FROM projects WHERE id GLOB 'p[0-9A-Za-z]*') projects, SUM(done_at=0) open, SUM(done_at>0) done, (SELECT COUNT(*) FROM comments WHERE id GLOB 'n*') comments, SUM(repeat_text<>'' AND repeat='' AND done_at=0) unclear FROM tasks WHERE id GLOB 't*'`,
      )),
  };
}
export async function importStep(env, restart) {
  if (!env.TODOIST_TOKEN) throw new UserError('Add the TODOIST_TOKEN secret in Cloudflare first');
  let s = restart ? null : JSON.parse((await kvGet(env, 'import')) || 'null');
  if (!s || s.step === 'done')
    s = {
      step: 'projects',
      cursor: '',
      until: Date.now(),
      inbox: '',
      sections: {},
      reminders: {},
      notes: [],
      ids: [],
      seen: { projects: 0, open: 0, done: 0, comments: 0 },
    };
  const tz = await timezone(env),
    next = () => {
      s.step = STEPS[STEPS.indexOf(s.step) + 1];
      s.cursor = '';
    },
    cur = s.cursor ? '&cursor=' + encodeURIComponent(s.cursor) : '';
  if (s.step === 'projects') {
    const d = await api(env, '/sync', {
      sync_token: '*',
      resource_types: JSON.stringify(['user', 'projects', 'sections', 'reminders']),
    });
    s.joined = Date.parse(d.user?.joined_at) || Date.now() - 15 * 365 * DAY;
    for (const x of d.sections || []) s.sections[x.id] = x.name;
    for (const x of d.reminders || [])
      if (x.type === 'relative' && x.minute_offset != null)
        s.reminders[x.item_id] = Math.max(s.reminders[x.item_id] || 0, x.minute_offset);
    await saveProjects(env, s, d.projects || []);
    next();
  } else if (s.step === 'archived') {
    const d = await api(env, '/projects/archived?limit=100' + cur);
    await saveProjects(env, s, d.results || [], true);
    (s.cursor = d.next_cursor || '') || next();
  } else if (s.step === 'tasks' || s.step === 'completed') {
    const open = s.step === 'tasks',
      since = Math.max(s.joined, s.until - 85 * DAY),
      iso = v => new Date(v).toISOString().slice(0, 19) + 'Z';
    const d = await api(
      env,
      open
        ? '/tasks?limit=100' + cur
        : `/tasks/completed/by_completion_date?limit=100&since=${iso(since)}&until=${iso(s.until)}` + cur,
    );
    const list = (open ? d.results : d.items) || [];
    await add(
      env,
      'tasks',
      list.map(t => task(t, s, tz)),
    );
    // A task whose project is gone lands in the Inbox instead of disappearing.
    if (list.length) {
      await run(
        env,
        `UPDATE tasks SET project_id='inbox', num=0 WHERE project_id NOT IN (SELECT id FROM projects)`,
      );
      await number(env);
    }
    s.seen[open ? 'open' : 'done'] += list.length;
    s.notes.push(...list.filter(t => t.note_count > 0).map(t => t.id));
    s.cursor = d.next_cursor || '';
    if (!s.cursor) {
      if (open) next();
      else {
        s.until = since;
        if (since <= s.joined) next();
      }
    }
  } else if (s.step === 'comments') {
    const batch = s.notes.splice(0, 6);
    for (const id of batch)
      for (let c = '', i = 0; i < 3; i++) {
        const d = await api(
            env,
            `/comments?limit=100&task_id=${encodeURIComponent(id)}` +
              (c ? '&cursor=' + encodeURIComponent(c) : ''),
          ),
          list = (d.results || []).filter(x => !x.is_deleted);
        await add(
          env,
          'comments',
          list.map(x => ({
            id: 'n' + x.id,
            task_id: 't' + id,
            body: x.content || '',
            file_name: x.file_attachment?.file_name || x.file_attachment?.title || '',
            file_url: x.file_attachment?.file_url || x.file_attachment?.url || '',
            created_at: Date.parse(x.posted_at) || Date.now(),
          })),
        );
        s.seen.comments += list.length;
        if (!(c = d.next_cursor)) break;
      }
    if (!s.notes.length) next();
  } else {
    await number(env);
    s.step = 'done';
    s.sections = {};
    s.reminders = {};
    await bump(env);
  }
  await kvSet(env, 'import', JSON.stringify(s));
  return importStatus(env);
}
