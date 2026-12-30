// Tools for tasks and comments.
import { isDate, isOpen, isTime, localDate, parseRepeat } from '../../public/core.js';
import { fileMark } from '../../public/md.js';
import { all, newId, timezone } from '../db.js';
import { uploadText } from '../drive/files.js';
import { bad } from '../errors.js';
import { TASKS, apply, cap, findInitiative, findProject, findTask } from './lookup.js';
import { showTask } from './show.js';

async function fields(env, a) {
  const f = {};
  for (const k of ['title', 'status', 'priority', 'labels', 'notes', 'section', 'deadline', 'remind_before'])
    if (a[k] !== undefined) f[k] = a[k];
  if (a.project) f.project_id = (await findProject(env, a.project)).id;
  if (a.parent !== undefined) f.parent_id = a.parent ? (await findTask(env, a.parent)).id : '';
  if (a.due !== undefined) {
    const [d, t = ''] = String(a.due).trim().split(/[ T]/);
    if ((d && !isDate(d)) || (t && !isTime(t.slice(0, 5))))
      bad(`"${a.due}" is not a date: use YYYY-MM-DD or YYYY-MM-DD HH:MM`);
    f.due_date = d;
    f.due_time = t.slice(0, 5);
  }
  if (a.repeat !== undefined) {
    f.repeat = a.repeat ? parseRepeat(a.repeat) || bad(`Can't read the repeat "${a.repeat}"`) : null;
  }
  return f;
}

export const taskTools = {
  async list_tasks(env, a, tz, at) {
    let sql = TASKS;
    const v = [],
      s = a.status || 'open';
    if (s === 'open') sql += ` AND t.status NOT IN ('done','canceled')`;
    else if (s !== 'all') {
      sql += ' AND t.status=?';
      v.push(s);
    }
    if (a.project) {
      sql += ' AND t.project_id=?';
      v.push((await findProject(env, a.project)).id);
    } else sql += ` AND (p.kind='tasks' OR t.deadline<>'')`;
    if (a.initiative) {
      sql += ' AND p.initiative_id=?';
      v.push((await findInitiative(env, a.initiative)).id);
    }
    if (a.label) {
      sql += ' AND EXISTS(SELECT 1 FROM json_each(t.labels) WHERE lower(value)=lower(?))';
      v.push(a.label);
    }
    if (a.due_by) {
      if (!isDate(a.due_by)) bad('due_by must be YYYY-MM-DD');
      sql += ` AND t.deadline<>'' AND t.deadline<=?`;
      v.push(a.due_by);
    }
    const limit = Math.min(200, Math.max(1, a.limit || 50)),
      r = await all(
        env,
        sql +
          ` ORDER BY t.deadline='', t.deadline, t.due_time='', t.due_time, t.priority=0, t.priority, t.sort LIMIT ?`,
        ...v,
        limit + 1,
      );
    return { tasks: r.slice(0, limit).map(t => showTask(t, at)), more: r.length > limit || undefined };
  },
  async get_task(env, a, tz, at) {
    const t = await findTask(env, a.id);
    return {
      ...showTask(t, at),
      notes: t.notes,
      subtasks: (await all(env, TASKS + ' AND t.parent_id=? ORDER BY t.sort', t.id)).map(t =>
        showTask(t, at),
      ),
      comments: (
        await all(
          env,
          'SELECT body, file_name, file_url, created_at FROM comments WHERE task_id=? ORDER BY created_at LIMIT 100',
          t.id,
        )
      ).map(c => ({
        text: c.body,
        file: c.file_url ? `${c.file_name}: ${c.file_url}` : undefined,
        at: new Date(c.created_at).toISOString(),
      })),
    };
  },
  async create_tasks(env, a, tz, at) {
    const ids = [],
      ops = [];
    for (const t of cap(a.tasks)) {
      const f = await fields(env, t);
      if (f.repeat && !f.due_date) f.due_date = localDate(await timezone(env));
      const id = newId();
      ids.push(id);
      ops.push({ op: 'task.save', task: id, set: f });
    }
    const problems = await apply(env, ops);
    return {
      created: (
        await all(env, TASKS + ' AND t.id IN (SELECT value FROM json_each(?))', JSON.stringify(ids))
      ).map(t => showTask(t, at)),
      problems: problems.length ? problems : undefined,
    };
  },
  async update_tasks(env, a, tz, at) {
    const ids = [],
      ops = [];
    for (const { id, ...t } of cap(a.tasks)) {
      const x = await findTask(env, id);
      ids.push(x.id);
      ops.push({ op: 'task.save', task: x.id, set: await fields(env, t) });
    }
    const problems = await apply(env, ops);
    return {
      updated: (
        await all(env, TASKS + ' AND t.id IN (SELECT value FROM json_each(?))', JSON.stringify(ids))
      ).map(t => showTask(t, at)),
      problems: problems.length ? problems : undefined,
    };
  },
  async skip_tasks(env, a, tz, at) {
    const ts = [];
    for (const id of cap(a.ids)) ts.push(await findTask(env, id));
    const once = ts.find(t => !t.repeat || !isOpen(t));
    if (once) bad(`${once.pkey}-${once.num} is not an open repeating task`);
    await apply(
      env,
      ts.map(t => ({ op: 'task.skip', task: t.id })),
    );
    return {
      skipped: (
        await all(
          env,
          TASKS + ' AND t.id IN (SELECT value FROM json_each(?))',
          JSON.stringify(ts.map(t => t.id)),
        )
      ).map(t => showTask(t, at)),
    };
  },
  async complete_tasks(env, a, tz, at) {
    const ts = [];
    for (const id of cap(a.ids)) ts.push(await findTask(env, id));
    await apply(
      env,
      ts.map(t => ({ op: 'task.complete', task: t.id })),
    );
    return {
      completed: (
        await all(
          env,
          TASKS + ' AND t.id IN (SELECT value FROM json_each(?))',
          JSON.stringify(ts.map(t => t.id)),
        )
      ).map(t =>
        isOpen(t) ? { ...showTask(t, at), note: 'repeats: moved to its next date' } : showTask(t, at),
      ),
    };
  },
  async delete_tasks(env, a) {
    const ts = [];
    for (const id of cap(a.ids)) ts.push(await findTask(env, id));
    await apply(
      env,
      ts.map(t => ({ op: 'task.delete', task: t.id })),
    );
    return { deleted: ts.map(t => ({ title: t.title, undo_token: 'task:' + t.id })) };
  },
  async restore(env, a) {
    const [k, id] = String(a.token).split(':');
    if (!['task', 'project', 'initiative', 'page'].includes(k) || !id) bad('Unknown token');
    await apply(env, [{ op: k + '.restore', [k]: id }]);
    return { restored: true };
  },
  async add_file(env, a) {
    const t = a.task ? await findTask(env, a.task) : null,
      f = await uploadText(env, a.name, a.content),
      markdown = fileMark(f);
    if (!t) return { markdown };
    const old = (await findTask(env, a.task)).notes, // read again: the upload took a moment
      problems = await apply(env, [
        {
          op: 'task.save',
          task: t.id,
          set: { notes: old.trimEnd() + (old.trim() ? '\n\n' : '') + markdown },
        },
      ]);
    return { added: !problems.length, markdown, problems: problems.length ? problems : undefined };
  },
  async add_comment(env, a) {
    const t = await findTask(env, a.id);
    await apply(env, [{ op: 'comment.save', task: t.id, comment: newId(), body: a.text }]);
    return { added: true };
  },
};
