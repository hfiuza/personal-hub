// Changes to tasks and their comments.
import {
  HOUR,
  MINUTE,
  anchorRepeat,
  isDate,
  isOpen,
  localDate,
  moveOn,
  syncDates,
  zonedToUtc,
} from '../../public/core.js';
import { all, one, run, timezone } from '../db.js';
import { bad } from '../errors.js';
import { TASK, clean, text } from './fields.js';
import { insert, update } from './sql.js';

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
    ? zonedToUtc(t.due_date, t.due_time, tz) - (t.remind_before || 0) * MINUTE
    : 0;

async function nextOccurrence(env, t, op, now) {
  const tz = await timezone(env);
  const today = isDate(op.today) ? op.today : localDate(tz);
  const f = moveOn({ ...t, repeat: JSON.parse(t.repeat) }, today);
  return { ...f, updated_at: now, reminded_at: 0, remind_at: remindAt({ ...t, ...f }, tz) };
}

export const taskOps = {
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
      t.reminded_at = t.remind_at && t.remind_at < now - MINUTE ? now - HOUR : 0;
    if (!old) t.sort = f.sort ?? now;
    await (old ? update(env, 'tasks', op.task, t) : insert(env, 'tasks', t)).run();
    if (old && old.project_id !== t.project_id)
      for (const c of await all(
        env,
        'SELECT id FROM tasks WHERE parent_id=? AND deleted_at=0 LIMIT 8',
        op.task,
      ))
        await taskOps['task.save'](env, { task: c.id, set: { project_id: t.project_id } }, now);
  },
  async 'task.complete'(env, op, now) {
    const t =
      (await one(env, 'SELECT * FROM tasks WHERE id=? AND deleted_at=0', op.task)) ||
      bad('That task does not exist');
    if (!isOpen(t)) return;
    const f = t.repeat
      ? await nextOccurrence(env, t, op, now)
      : { status: 'done', done_at: now, remind_at: 0, updated_at: now };
    // One transaction: a repeating task can't jump two dates on a retry.
    await env.DB.batch([
      insert(env, 'completions', {
        id: op.id,
        task_id: t.id,
        due_date: t.due_date,
        at: now,
        repeated: t.repeat ? 1 : 0,
      }),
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
    await update(env, 'tasks', t.id, await nextOccurrence(env, t, op, now)).run();
  },
  async 'task.uncomplete'(env, op, now) {
    await run(env, 'DELETE FROM completions WHERE id=?', op.completion || '');
    await taskOps['task.save'](env, { task: op.task, set: op.set }, now);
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
};
