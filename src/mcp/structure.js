// Tools for projects and initiatives.
import { norm } from '../../public/core.js';
import { newId, one } from '../db.js';
import { bad } from '../errors.js';
import { apply, findInitiative, findProject, match, projects } from './lookup.js';

export const structureTools = {
  async save_project(env, a) {
    const { id, initiative, ...set } = a,
      old = id ? await findProject(env, id) : null,
      pid = old?.id || newId();
    if (initiative !== undefined)
      set.initiative_id = initiative ? (await findInitiative(env, initiative)).id : '';
    if (!old && (await projects(env)).some(p => norm(p.name) === norm(set.name)))
      bad(`There is already a project called "${set.name}"`);
    await apply(env, [{ op: 'project.save', project: pid, set }]);
    const p = (await projects(env)).find(x => x.id === pid);
    return {
      saved: {
        key: p.key,
        name: p.name,
        status: p.status,
        initiative: p.initiative || undefined,
        target_date: p.target_date || undefined,
      },
    };
  },
  async save_initiative(env, a) {
    const { id, project_order: given, ...set } = a,
      names =
        typeof given === 'string'
          ? given
              .replace(/[[\]"]/g, '')
              .split(',')
              .map(x => x.trim())
              .filter(Boolean)
          : given,
      iid = id ? (await findInitiative(env, id)).id : newId(),
      ops = !id || Object.keys(set).length ? [{ op: 'initiative.save', initiative: iid, set }] : [];
    if (names?.length) {
      const mine = (await projects(env)).filter(p => p.initiative_id === iid),
        first = names.map(n => match(mine, n, 'project'));
      ops.push({ op: 'project.order', projects: [...new Set([...first, ...mine])].map(p => p.id) });
    }
    if (ops.length) await apply(env, ops);
    return { saved: await one(env, 'SELECT name, status, target_date FROM initiatives WHERE id=?', iid) };
  },
  async delete_project(env, a) {
    const p = await findProject(env, a.id);
    await apply(env, [{ op: 'project.delete', project: p.id }]);
    return { deleted: p.name, undo_token: 'project:' + p.id };
  },
  async delete_initiative(env, a) {
    const i = await findInitiative(env, a.id);
    await apply(env, [{ op: 'initiative.delete', initiative: i.id }]);
    return { deleted: i.name, undo_token: 'initiative:' + i.id };
  },
};
