// Changes to pages, their hierarchy, versions and links.
import { MINUTE } from '../../public/core.js';
import { cut, plain } from '../../public/md.js';
import { newId, one, run } from '../db.js';
import { bad } from '../errors.js';
import { PAGE, clean } from './fields.js';
import { insert, update } from './sql.js';

const TREE = `WITH RECURSIVE x(id) AS (SELECT ?1 UNION SELECT p.id FROM pages p JOIN x ON p.parent_id=x.id)`;

export const pageOps = {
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
      if (
        clash ||
        old.by !== f.by ||
        (last.at || 0) < now - 10 * MINUTE ||
        f.body.length < old.body.length / 2
      ) {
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
};
