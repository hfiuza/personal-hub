// Tools for pages.
import { norm } from '../../public/core.js';
import { tidy } from '../../public/md.js';
import { all, newId, one } from '../db.js';
import { bad } from '../errors.js';
import { PAGES, apply, cap, findInitiative, findPage, findProject, findTask, match } from './lookup.js';
import { linked, showPage } from './show.js';

export const pageTools = {
  async list_pages(env, a) {
    let sql = PAGES;
    const v = [];
    if (a.theme) {
      sql += ' AND p.theme_id=?';
      v.push(match(await all(env, 'SELECT * FROM themes WHERE deleted_at=0'), a.theme, 'theme').id);
    }
    if (a.project) {
      sql += ' AND p.project_id=?';
      v.push((await findProject(env, a.project)).id);
    }
    if (a.initiative) {
      const i = (await findInitiative(env, a.initiative)).id;
      sql += ' AND (p.initiative_id=? OR j.initiative_id=?)';
      v.push(i, i);
    }
    if (a.unplaced) sql += ` AND p.parent_id='' AND j.id IS NULL AND i.id IS NULL`;
    if (a.tag) {
      sql += ' AND EXISTS(SELECT 1 FROM json_each(p.tags) WHERE lower(value)=lower(?))';
      v.push(a.tag);
    }
    if (a.parent) {
      sql += ' AND p.parent_id=?';
      v.push((await findPage(env, a.parent)).id);
    }
    const r = await all(env, sql + ' ORDER BY t.sort, p.title LIMIT 301', ...v);
    return { pages: r.slice(0, 300).map(showPage), more: r.length > 300 || undefined };
  },
  async get_page(env, a, tz, at) {
    const p = await findPage(env, a.id);
    return {
      ...linked(p, at),
      body: p.body,
      subpages: (await all(env, PAGES + ' AND p.parent_id=? ORDER BY p.sort', p.id)).map(x => ({
        id: x.id,
        title: x.title,
      })),
      linked_from: await all(
        env,
        'SELECT id,title FROM pages WHERE deleted_at=0 AND (instr(body,?1)>0 OR instr(body,?2)>0) LIMIT 50',
        `[[${p.title}]]`,
        `|${p.id}]]`,
      ),
    };
  },
  async save_page(env, a, tz, at) {
    const old = a.id ? await findPage(env, a.id) : null,
      id = old?.id || newId(),
      ops = [],
      set = {};
    for (const k of ['title', 'tags']) if (a[k] !== undefined) set[k] = a[k];
    if (a.pinned !== undefined) set.pinned = +a.pinned;
    if (a.parent !== undefined) set.parent_id = a.parent ? (await findPage(env, a.parent)).id : '';
    if (a.project !== undefined) set.project_id = a.project ? (await findProject(env, a.project)).id : '';
    if (a.initiative !== undefined && !a.project)
      set.initiative_id = a.initiative ? (await findInitiative(env, a.initiative)).id : '';
    if (a.theme !== undefined) {
      const t =
        a.theme &&
        (await all(env, 'SELECT * FROM themes WHERE deleted_at=0')).find(t => norm(t.name) === norm(a.theme));
      set.theme_id = !a.theme ? '' : t?.id || newId();
      if (a.theme && !t)
        ops.push({ op: 'theme.save', theme: set.theme_id, set: { name: a.theme, color: 5 } });
    }
    if (a.fields) {
      const m = new Map(old ? JSON.parse(old.props) : []);
      for (const [k, v] of Object.entries(a.fields)) v === '' ? m.delete(k) : m.set(k, String(v));
      set.props = [...m];
    }
    if (a.find !== undefined) {
      const n = (old || bad('Say which page')).body.split(a.find).length - 1;
      if (!a.find || n !== 1)
        bad(n ? `That text occurs ${n} times: give a longer piece` : 'That text is not in the page');
      set.body = old.body.replace(a.find, () => a.replace_with ?? '');
    } else if (a.body !== undefined) set.body = tidy(a.body);
    if (a.append !== undefined) {
      const b = set.body ?? old?.body ?? '';
      set.body = b + (b ? '\n' : '') + tidy(a.append);
    }
    if (ops.length) await apply(env, ops);
    await apply(env, [{ op: 'page.save', page: id, set, base: old?.rev, by: 'claude' }]);
    return { saved: linked(await findPage(env, id), at) };
  },
  async turn_into_pages(env, a, tz, at) {
    const where = a.parent
        ? { parent_id: (await findPage(env, a.parent)).id }
        : a.project
          ? { project_id: (await findProject(env, a.project)).id }
          : {
              initiative_id: (
                await findInitiative(env, a.initiative || bad('Say which initiative, project or page'))
              ).id,
            },
      ts = [];
    for (const id of cap(a.ids, 4)) {
      const t = await findTask(env, id);
      if (t.deadline) bad(`${id} has a due date: keep it as a task, or clear the date first`);
      ts.push(t);
    }
    const ids = JSON.stringify(ts.map(t => t.id)),
      kids = await all(
        env,
        'SELECT id,parent_id,title,notes,status,deadline FROM tasks WHERE deleted_at=0 AND parent_id IN (SELECT value FROM json_each(?)) ORDER BY sort',
        ids,
      ),
      notes = await all(
        env,
        'SELECT * FROM comments WHERE task_id IN (SELECT value FROM json_each(?)) ORDER BY created_at',
        JSON.stringify([...ts, ...kids].map(t => t.id)),
      );
    if (kids.some(k => k.deadline && !['done', 'canceled'].includes(k.status)))
      bad('An open subtask has a due date: move it out first');
    if (
      kids.length &&
      (await one(
        env,
        'SELECT 1 x FROM tasks WHERE deleted_at=0 AND parent_id IN (SELECT value FROM json_each(?))',
        JSON.stringify(kids.map(k => k.id)),
      ))
    )
      bad('These items have several levels of subtasks: move the inner ones first');
    const made = [],
      ops = [],
      said = t =>
        notes
          .filter(c => c.task_id === t.id)
          .map(
            c =>
              `- ${new Date(c.created_at).toISOString().slice(0, 10)}: ${c.body.replace(/\s*\n\s*/g, ' ')}${c.file_url ? ` [${c.file_name || 'Attachment'}](${c.file_url})` : ''}`,
          );
    for (const t of ts) {
      const c = said(t),
        body = [
          t.notes,
          ...kids
            .filter(k => k.parent_id === t.id)
            .flatMap(k => [
              `- ${k.status === 'done' ? '[x] ' : ''}${k.title}${k.deadline ? ` (${k.deadline})` : ''}`,
              ...k.notes
                .split('\n')
                .filter(l => l.trim())
                .map(l => '    ' + l),
              ...said(k).map(l => '    ' + l),
            ]),
          ...(c.length ? ['## Comments', ...c] : []),
        ]
          .filter(Boolean)
          .join('\n'),
        id = newId();
      made.push(id);
      ops.push({
        op: 'page.save',
        page: id,
        by: 'claude',
        set: {
          title:
            t.title
              .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
              .replace(/[[\]|]/g, ' ')
              .trim() || 'Untitled',
          body: tidy(/\]\(https?:/.test(t.title) ? t.title + '\n' + body : body),
          tags: JSON.parse(t.labels),
          ...where,
        },
      });
    }
    const wrong = await apply(env, ops);
    if (wrong.length) bad(wrong.join('; ')); // nothing is deleted unless every page was saved
    await apply(
      env,
      ts.map(t => ({ op: 'task.delete', task: t.id })),
    );
    return {
      pages: (
        await all(env, PAGES + ' AND p.id IN (SELECT value FROM json_each(?))', JSON.stringify(made))
      ).map(p => linked(p, at)),
      undo_tokens: ts.map(t => 'task:' + t.id),
    };
  },
  async delete_page(env, a) {
    const p = await findPage(env, a.id);
    await apply(env, [{ op: 'page.delete', page: p.id }]);
    return { deleted: p.title, undo_token: 'page:' + p.id };
  },
};
