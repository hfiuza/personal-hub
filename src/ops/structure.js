// Changes to projects, initiatives, themes and settings.
import { makeKey } from '../../public/core.js';
import { all, forgetTimezone, kvSet, one, run } from '../db.js';
import { bad } from '../errors.js';
import { INITIATIVE, PROJECT, THEME, clean, strings } from './fields.js';
import { insert, update } from './sql.js';

export const structureOps = {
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
