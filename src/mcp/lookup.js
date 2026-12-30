// Finding things by the names and IDs Claude uses, and applying changes for it.
import { norm } from '../../public/core.js';
import { all, newId, one } from '../db.js';
import { bad } from '../errors.js';
import { applyOps } from '../ops/index.js';

export const projects = env =>
  all(
    env,
    `SELECT p.*, COALESCE(i.name,'') initiative FROM projects p LEFT JOIN initiatives i ON i.id=p.initiative_id AND i.deleted_at=0 WHERE p.deleted_at=0 ORDER BY p.sort`,
  );

export const match = (list, q, what) => {
  const n = norm(q).trim();
  const hit = list.filter(x => norm(x.key) === n || norm(x.name) === n);
  const some = hit.length ? hit : list.filter(x => norm(x.name).includes(n));
  if (some.length === 1) return some[0];
  bad(
    some.length
      ? `"${q}" matches several ${what}s: ${some.map(x => x.name).join(', ')}`
      : `No ${what} called "${q}". There are: ${list.map(x => x.name).join(', ') || 'none yet'}`,
  );
};

export const findProject = async (env, q) => match(await projects(env), q, 'project');

export const findInitiative = async (env, q) =>
  match(await all(env, 'SELECT * FROM initiatives WHERE deleted_at=0'), q, 'initiative');

export async function findTask(env, ref) {
  const m = String(ref)
    .trim()
    .toUpperCase()
    .match(/^([A-Z0-9]+)-(\d+)$/);
  return (
    (m &&
      (await one(
        env,
        'SELECT t.*, p.key pkey, p.name project FROM tasks t JOIN projects p ON p.id=t.project_id WHERE p.key=? AND t.num=? AND t.deleted_at=0',
        m[1],
        +m[2],
      ))) ||
    bad(`No task with ID "${ref}"`)
  );
}

export const TASKS =
  'SELECT t.*, p.key pkey, p.name project FROM tasks t JOIN projects p ON p.id=t.project_id WHERE t.deleted_at=0';

export const apply = async (env, ops) => {
  const r = await applyOps(
    env,
    ops.map(o => ({ id: newId(), ...o })),
  );
  const e = r.filter(x => x.error);
  if (e.length === ops.length) bad(e[0].error);
  return e.map(x => x.error);
};

export const cap = (list, n = 8) => {
  if (!Array.isArray(list) || !list.length) bad('Give at least one');
  if (list.length > n) bad(`At most ${n} at a time: split it into several calls`);
  return list;
};

export const PAGES = `SELECT p.*, COALESCE(t.name,'') theme, COALESCE(j.name,'') project, COALESCE(i.name,k.name,'') initiative FROM pages p LEFT JOIN themes t ON t.id=p.theme_id AND t.deleted_at=0 LEFT JOIN projects j ON j.id=p.project_id AND j.deleted_at=0 LEFT JOIN initiatives i ON i.id=p.initiative_id AND i.deleted_at=0 LEFT JOIN initiatives k ON k.id=j.initiative_id AND k.deleted_at=0 WHERE p.deleted_at=0`;

export async function findPage(env, q) {
  const r = await all(env, PAGES + ' AND (p.id=?1 OR p.title=?1 COLLATE NOCASE) LIMIT 5', String(q));
  const e = r.find(p => p.id === q);
  return (
    e ||
    (r.length === 1
      ? r[0]
      : bad(
          r.length
            ? `Several pages are called "${q}": use the id. ${r.map(p => p.id).join(', ')}`
            : `No page called "${q}". Use search or list_pages to find it.`,
        ))
  );
}
