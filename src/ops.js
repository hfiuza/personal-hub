// Every change to tasks, projects, comments and events goes through applyOp,
// whether it comes from the app or from Claude. Each op carries a unique id, so a retry is harmless.
import {
  anchorRepeat,
  isDate,
  isTime,
  isOpen,
  KIND,
  localDate,
  makeKey,
  nextDue,
  PRIORITY,
  PROJECT_STATUS,
  STATUS,
  zonedToUtc,
  syncDates,
} from '../public/core.js';
import { cut, plain } from '../public/md.js';
import { all, bump, forgetTimezone, kvSet, newId, one, run, timezone, UserError } from './db.js';

const bad = m => {
  throw new UserError(m);
};
const text = max => v => String(v ?? '').slice(0, max);
const pick = list => v =>
  list.some(x => x[0] === v) ? v : bad(`"${v}" is not one of: ${list.map(x => x[0]).join(', ')}`);
const date = v => (!v ? '' : isDate(v) ? v : bad(`"${v}" is not a date (YYYY-MM-DD)`));
const int = (a, b) => v => Math.min(b, Math.max(a, Math.round(+v || 0)));
const required = max => v => text(max)(v).trim() || bad('A title is needed');
const TASK = {
  project_id: text(64),
  parent_id: text(64),
  title: required(500),
  notes: text(50000),
  status: pick(STATUS),
  priority: v => pick(PRIORITY)(+v),
  labels: v => JSON.stringify((Array.isArray(v) ? v : []).map(x => String(x).slice(0, 60)).slice(0, 30)),
  section: text(120),
  due_date: date,
  due_time: v => (!v ? '' : isTime(v) ? v : bad(`"${v}" is not a time (HH:MM)`)),
  deadline: date,
  duration: int(0, 100000),
  repeat: v =>
    v
      ? JSON.stringify({
          f: 'dwmy'.includes(v.f) && v.f ? v.f : bad('Unknown repeat'),
          n: int(1, 999)(v.n || 1),
          ...(v.wd?.length ? { wd: v.wd.map(int(0, 6)) } : {}),
          ...(v.md ? { md: int(-1, 31)(v.md) } : {}),
          ...(v.after ? { after: true } : {}),
        })
      : '',
  repeat_text: text(200),
  remind_before: int(0, 40320),
  sort: v => +v || 0,
};
const PROJECT = {
  name: required(120),
  key: v =>
    text(6)(v)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') || bad('A project key needs letters'),
  summary: text(20000),
  color: int(0, 7),
  status: pick(PROJECT_STATUS),
  target_date: date,
  initiative_id: text(64),
  kind: pick(KIND),
  sort: v => +v || 0,
};
const { key: _k, initiative_id: _i, kind: _d, ...INITIATIVE } = PROJECT;
const EVENT = { title: required(1000), location: text(1000), notes: text(8000) };
const strings = (n, len) => v =>
  JSON.stringify(
    [...new Set((Array.isArray(v) ? v : []).map(x => String(x).trim().slice(0, len)).filter(Boolean))].slice(
      0,
      n,
    ),
  );
const PAGE = {
  title: required(300),
  body: v => {
    const s = String(v ?? '');
    return s.length > 9e5 ? bad('That page is too long: split it into subpages') : s;
  },
  theme_id: text(64),
  parent_id: text(64),
  project_id: text(64),
  initiative_id: text(64),
  tags: strings(30, 60),
  props: v =>
    JSON.stringify(
      (Array.isArray(v) ? v : [])
        .filter(x => Array.isArray(x) && String(x[0] ?? '').trim())
        .map(x => [String(x[0]).trim().slice(0, 80), String(x[1] ?? '').slice(0, 2000)])
        .slice(0, 40),
    ),
  pinned: int(0, 1),
  sort: v => +v || 0,
};
const THEME = { name: required(80), color: int(0, 7), icon: text(20), sort: v => +v || 0 };
const TREE = `WITH RECURSIVE x(id) AS (SELECT ?1 UNION SELECT p.id FROM pages p JOIN x ON p.parent_id=x.id)`;
const clean = (shape, set) =>
  Object.fromEntries(
    Object.entries(set || {})
      .filter(([k]) => shape[k])
      .map(([k, v]) => [k, shape[k](v)]),
  );
const update = (env, table, id, f) =>
  env.DB.prepare(
    `UPDATE ${table} SET ${Object.keys(f)
      .map(k => k + '=?')
      .join()} WHERE id=?`,
  ).bind(...Object.values(f), id);
const insert = (env, table, f) =>
  env.DB.prepare(
    `INSERT INTO ${table}(${Object.keys(f).join()}) VALUES(${Object.keys(f)
      .map(() => '?')
      .join()})`,
  ).bind(...Object.values(f));
const takeNum = async (env, pid) =>
  (
    await one(
      env,
      'UPDATE projects SET next_num=next_num+1 WHERE id=? AND deleted_at=0 RETURNING next_num-1 n',
      pid,
    )
  )?.n ?? bad('That project does not exist');
const remindAt = (t, tz) =>
  t.due_date && t.due_time && isOpen(t)
    ? zonedToUtc(t.due_date, t.due_time, tz) - (t.remind_before || 0) * 6e4
    : 0;

const OPS = {
  async 'task.save'(env, op, now) {
    const old = await one(env, 'SELECT * FROM tasks WHERE id=?', op.task),
      f = clean(TASK, op.set),
      tz = await timezone(env);
    if (!old && !f.title) bad('A new task needs a title');
    if (old?.deleted_at) bad('That task was deleted');
    if (f.parent_id) {
      if (f.parent_id === op.task) bad('A task cannot be inside itself');
      for (let p = f.parent_id, i = 0; p && i < 20; i++) {
        const r = await one(env, 'SELECT parent_id p, project_id FROM tasks WHERE id=?', p);
        if (!r) bad('The parent task does not exist');
        if (r.p === op.task) bad('That would put the task inside itself');
        if (!i) f.project_id ??= old ? old.project_id : r.project_id;
        p = r.p;
      }
    }
    const t = {
      id: op.task,
      project_id: 'inbox',
      status: 'todo',
      due_date: '',
      deadline: '',
      due_time: '',
      repeat: '',
      remind_before: 0,
      created_at: now,
      ...old,
      ...f,
      updated_at: now,
    };
    syncDates(t, f);
    if (!t.due_date) Object.assign(t, { due_time: '', repeat: '', repeat_text: '' });
    else if (t.repeat) t.repeat = JSON.stringify(anchorRepeat(JSON.parse(t.repeat), t.due_date));
    if ('repeat' in f) t.repeat_text = '';
    if (!old || old.project_id !== t.project_id) t.num = await takeNum(env, t.project_id);
    t.done_at = isOpen(t) ? 0 : old?.done_at || now;
    t.remind_at = remindAt(t, tz);
    if (t.remind_at !== old?.remind_at)
      t.reminded_at = t.remind_at && t.remind_at < now - 6e4 ? now - 36e5 : 0;
    if (!old) t.sort = f.sort ?? now;
    await (old ? update(env, 'tasks', op.task, t) : insert(env, 'tasks', t)).run();
    if (old && old.project_id !== t.project_id)
      for (const c of await all(
        env,
        'SELECT id FROM tasks WHERE parent_id=? AND deleted_at=0 LIMIT 8',
        op.task,
      ))
        await OPS['task.save'](env, { task: c.id, set: { project_id: t.project_id } }, now);
  },
  async 'task.complete'(env, op, now) {
    const t =
      (await one(env, 'SELECT * FROM tasks WHERE id=? AND deleted_at=0', op.task)) ||
      bad('That task does not exist');
    if (!isOpen(t)) return;
    const f = { updated_at: now },
      tz = await timezone(env);
    if (t.repeat) {
      f.deadline = f.due_date = nextDue(
        JSON.parse(t.repeat),
        t.due_date,
        isDate(op.today) ? op.today : localDate(tz),
      );
      if (t.status === 'doing') f.status = 'todo';
      f.remind_at = remindAt({ ...t, ...f }, tz);
      f.reminded_at = 0;
    } else Object.assign(f, { status: 'done', done_at: now, remind_at: 0 });
    // One transaction: a repeating task can't jump two dates on a retry.
    await env.DB.batch([
      env.DB.prepare('INSERT INTO completions VALUES(?,?,?,?)').bind(op.id, t.id, t.due_date, now),
      update(env, 'tasks', t.id, f),
    ]);
  },
  // Moves a repeating task on without doing it: same rule for the next date, but no completion is recorded.
  async 'task.skip'(env, op, now) {
    const t =
      (await one(env, 'SELECT * FROM tasks WHERE id=? AND deleted_at=0', op.task)) ||
      bad('That task does not exist');
    if (!isOpen(t)) return;
    if (!t.repeat) bad('Only a repeating task can be skipped');
    const tz = await timezone(env),
      next = nextDue(JSON.parse(t.repeat), t.due_date, isDate(op.today) ? op.today : localDate(tz)),
      f = { deadline: next, due_date: next, updated_at: now, reminded_at: 0 };
    if (t.status === 'doing') f.status = 'todo';
    f.remind_at = remindAt({ ...t, ...f }, tz);
    await update(env, 'tasks', t.id, f).run();
  },
  async 'task.uncomplete'(env, op, now) {
    await run(env, 'DELETE FROM completions WHERE id=?', op.completion || '');
    await OPS['task.save'](env, { task: op.task, set: op.set }, now);
  },
  async 'task.delete'(env, op, now) {
    await run(
      env,
      `WITH RECURSIVE x(id) AS (SELECT ?1 UNION SELECT t.id FROM tasks t JOIN x ON t.parent_id=x.id) UPDATE tasks SET deleted_at=?2, updated_at=?2 WHERE deleted_at=0 AND id IN (SELECT id FROM x)`,
      op.task,
      now,
    );
  },
  async 'task.restore'(env, op, now) {
    await run(
      env,
      `UPDATE tasks SET deleted_at=0, updated_at=?2 WHERE deleted_at>0 AND deleted_at=(SELECT deleted_at FROM tasks WHERE id=?1)`,
      op.task,
      now,
    );
  },
  async 'project.save'(env, op, now) {
    const old = await one(env, 'SELECT * FROM projects WHERE id=?', op.project),
      f = clean(PROJECT, op.set);
    if (!old && !f.name) bad('A new project needs a name');
    if (
      f.initiative_id &&
      !(await one(env, 'SELECT 1 x FROM initiatives WHERE id=? AND deleted_at=0', f.initiative_id))
    )
      bad('That initiative does not exist');
    if (op.project === 'inbox' && f.status && f.status !== 'active') bad('The Inbox is always active');
    const taken = (await all(env, 'SELECT key FROM projects WHERE id<>?', op.project)).map(x => x.key);
    if (f.key && taken.includes(f.key)) bad(`The key ${f.key} is already used`);
    if (!old) f.key ??= makeKey(f.name, taken);
    f.updated_at = now;
    await (
      old
        ? update(env, 'projects', op.project, f)
        : insert(env, 'projects', { sort: now, ...f, id: op.project })
    ).run();
  },
  // One query however many projects there are: the free plan limits queries per request.
  async 'project.order'(env, op, now) {
    await run(
      env,
      'UPDATE projects SET sort=(j.key+1)*1000, updated_at=?2 FROM json_each(?1) j WHERE projects.id=j.value',
      strings(500, 64)(op.projects),
      now,
    );
  },
  async 'project.delete'(env, op, now) {
    if (op.project === 'inbox') bad('The Inbox cannot be deleted');
    await env.DB.batch([
      env.DB.prepare('UPDATE projects SET deleted_at=?2 WHERE id=?1 AND deleted_at=0').bind(op.project, now),
      env.DB.prepare('UPDATE tasks SET deleted_at=?2 WHERE project_id=?1 AND deleted_at=0').bind(
        op.project,
        now,
      ),
    ]);
  },
  async 'project.restore'(env, op) {
    await env.DB.batch([
      env.DB.prepare(
        'UPDATE tasks SET deleted_at=0 WHERE project_id=?1 AND deleted_at>0 AND deleted_at=(SELECT deleted_at FROM projects WHERE id=?1)',
      ).bind(op.project),
      env.DB.prepare('UPDATE projects SET deleted_at=0 WHERE id=?').bind(op.project),
    ]);
  },
  async 'initiative.save'(env, op, now) {
    const old = await one(env, 'SELECT id FROM initiatives WHERE id=?', op.initiative),
      f = { ...clean(INITIATIVE, op.set), updated_at: now };
    if (!old && !f.name) bad('A new initiative needs a name');
    await (
      old
        ? update(env, 'initiatives', op.initiative, f)
        : insert(env, 'initiatives', { sort: now, ...f, id: op.initiative })
    ).run();
  },
  // Its projects stay, just without an initiative (the app hides links to deleted ones), so restoring brings them back.
  async 'initiative.delete'(env, op, now) {
    await run(env, 'UPDATE initiatives SET deleted_at=? WHERE id=?', now, op.initiative);
  },
  async 'initiative.restore'(env, op) {
    await run(env, 'UPDATE initiatives SET deleted_at=0 WHERE id=?', op.initiative);
  },
  async 'comment.save'(env, op, now) {
    const body = text(20000)(op.body).trim() || bad('Write something first');
    await run(
      env,
      `INSERT INTO comments(id,task_id,body,created_at) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET body=?3`,
      op.comment,
      op.task,
      body,
      now,
    );
    await run(env, 'UPDATE tasks SET updated_at=? WHERE id=?', now, op.task);
  },
  async 'comment.delete'(env, op) {
    await run(env, 'DELETE FROM comments WHERE id=?', op.comment);
  },
  async 'theme.save'(env, op, now) {
    const old = await one(env, 'SELECT id FROM themes WHERE id=?', op.theme),
      f = clean(THEME, op.set);
    if (!old && !f.name) bad('A new theme needs a name');
    if (old && !Object.keys(f).length) return;
    await (
      old ? update(env, 'themes', op.theme, f) : insert(env, 'themes', { sort: now, ...f, id: op.theme })
    ).run();
  },
  async 'theme.delete'(env, op, now) {
    await run(env, 'UPDATE themes SET deleted_at=? WHERE id=?', now, op.theme);
  },
  async 'theme.restore'(env, op) {
    await run(env, 'UPDATE themes SET deleted_at=0 WHERE id=?', op.theme);
  },
  // `base` is the revision the edit started from, `by` the device. An overwritten text is always kept in page_versions.
  async 'page.save'(env, op, now) {
    const old = await one(env, 'SELECT * FROM pages WHERE id=?', op.page),
      f = clean(PAGE, op.set);
    if (old && op.fresh) return; // an import never overwrites
    if (!old && !f.title) bad('A new page needs a title');
    if (old?.deleted_at) bad('That page was deleted');
    if (f.theme_id && !(await one(env, 'SELECT 1 x FROM themes WHERE id=? AND deleted_at=0', f.theme_id)))
      bad('That theme does not exist');
    if (f.parent_id) {
      const p =
        (await one(env, 'SELECT theme_id FROM pages WHERE id=? AND deleted_at=0', f.parent_id)) ||
        bad('The parent page does not exist');
      if (old && (await one(env, TREE + ' SELECT 1 y FROM x WHERE id=?2', op.page, f.parent_id)))
        bad('A page cannot be inside itself');
      f.theme_id = p.theme_id;
      f.project_id = f.initiative_id = ''; // a subpage lives where its parent lives
    }
    if (f.project_id) {
      if (!(await one(env, 'SELECT 1 x FROM projects WHERE id=? AND deleted_at=0', f.project_id)))
        bad('That project does not exist');
      f.initiative_id = '';
    } else if (f.initiative_id) {
      if (!(await one(env, 'SELECT 1 x FROM initiatives WHERE id=? AND deleted_at=0', f.initiative_id)))
        bad('That initiative does not exist');
      f.project_id = '';
    }
    f.updated_at = now;
    const text = 'body' in f && f.body !== old?.body,
      rename = old && f.title && f.title !== old.title;
    if (text || !old) {
      f.excerpt = cut(plain(cut(f.body, 1500)), 160);
      f.body_at = now;
      f.rev = (old?.rev || 0) + 1;
      f.by = String(op.by || '').slice(0, 40);
    }
    if (!old) {
      await insert(env, 'pages', { sort: now, created_at: now, ...f, id: op.page }).run();
      return;
    }
    if (text && old.body) {
      const clash = op.base != null && op.base < old.rev && old.by !== f.by,
        last = clash ? null : await one(env, 'SELECT MAX(at) at FROM page_versions WHERE page_id=?', op.page);
      if (clash || old.by !== f.by || (last.at || 0) < now - 6e5 || f.body.length < old.body.length / 2) {
        await insert(env, 'page_versions', {
          id: newId(),
          page_id: op.page,
          title: old.title,
          body: old.body,
          reason: clash ? 'edited in two places' : '',
          at: now,
        }).run();
        await run(
          env,
          'DELETE FROM page_versions WHERE page_id=?1 AND id NOT IN (SELECT id FROM page_versions WHERE page_id=?1 ORDER BY at DESC LIMIT 40)',
          op.page,
        );
      }
    }
    await update(env, 'pages', op.page, f).run();
    if ('theme_id' in f && f.theme_id !== old.theme_id)
      await run(
        env,
        TREE + ' UPDATE pages SET theme_id=?2, updated_at=?3 WHERE id IN (SELECT id FROM x)',
        op.page,
        f.theme_id,
        now,
      );
    if (rename) {
      // links in other pages follow the new title
      const alone = !(await one(
        env,
        'SELECT 1 x FROM pages WHERE title=? AND id<>? AND deleted_at=0',
        old.title,
        op.page,
      ));
      for (const [a, b] of [
        [`[[${old.title}|${op.page}]]`, `[[${f.title}|${op.page}]]`],
        ...(alone ? [[`[[${old.title}]]`, `[[${f.title}]]`]] : []),
      ])
        await run(
          env,
          'UPDATE pages SET body=replace(body,?1,?2), rev=rev+1, body_at=?3 WHERE instr(body,?1)>0',
          a,
          b,
          now,
        );
    }
  },
  async 'page.delete'(env, op, now) {
    await run(
      env,
      TREE + ' UPDATE pages SET deleted_at=?2 WHERE deleted_at=0 AND id IN (SELECT id FROM x)',
      op.page,
      now,
    );
  },
  async 'page.restore'(env, op, now) {
    await run(
      env,
      'UPDATE pages SET deleted_at=0, body_at=?2 WHERE deleted_at>0 AND deleted_at=(SELECT deleted_at FROM pages WHERE id=?1)',
      op.page,
      now,
    );
  },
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
    await OPS['event.save'](
      env,
      { cal: c.cal, event: live ? c.event_id : 'h' + newId(), set: { ...d, all_day: !!d.all_day } },
      now,
    );
    await run(env, 'DELETE FROM conflicts WHERE id=?', c.id);
  },
  async 'settings.save'(env, op) {
    try {
      new Intl.DateTimeFormat('en', { timeZone: op.tz });
    } catch {
      bad('Unknown time zone');
    }
    await kvSet(env, 'tz', op.tz);
    forgetTimezone();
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
/** Applies ops in order. Returns [{id, error?}]; one bad op doesn't stop the rest. */
export async function applyOps(env, ops) {
  const out = [],
    fine = []; // few queries per change: the free plan limits them per request
  const seen = new Set(
    (
      await all(
        env,
        'SELECT id FROM op_log WHERE id IN (SELECT value FROM json_each(?))',
        JSON.stringify(ops.map(o => String(o?.id))),
      )
    ).map(x => x.id),
  );
  try {
    for (const op of ops) {
      if (!OPS[op?.op] || typeof op.id !== 'string' || !op.id) {
        out.push({ id: op?.id, error: 'Unknown change' });
        continue;
      }
      if (!seen.has(op.id))
        try {
          await OPS[op.op](env, op, Date.now());
          seen.add(op.id);
          fine.push(op.id);
        } catch (e) {
          if (!(e instanceof UserError)) throw e;
          out.push({ id: op.id, error: e.message });
          continue;
        }
      out.push({ id: op.id });
    }
  } finally {
    if (fine.length)
      await run(
        env,
        'INSERT OR IGNORE INTO op_log SELECT value, ?2 FROM json_each(?1)',
        JSON.stringify(fine),
        Date.now(),
      );
  }
  await bump(env);
  return out;
}
