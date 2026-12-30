// Turns a knowledge project's tasks into pages.
import { isOpen } from '../core.js';
import { S, ask, mutate } from '../store.js';
import { app } from './context.js';
import { page } from './lookup.js';

export async function convert(pid, progress) {
  const all = S.tasks.filter(t => t.project_id === pid && isOpen(t)).sort((a, b) => a.sort - b.sort),
    ids = new Set(all.map(t => t.id)),
    made = [],
    gone = [],
    keep = [],
    notes = {};
  let n = 0;
  for (const t of all) if (t.comments) notes[t.id] = await ask('comments?task=' + encodeURIComponent(t.id)); // read everything first, so a lost connection changes nothing
  const put = (t, parent) => {
    const kids = all.filter(x => x.parent_id === t.id),
      small = kids.filter(
        k => !k.notes && !k.comments && !k.deadline && !all.some(x => x.parent_id === k.id),
      ),
      id = app.uid(),
      c = notes[t.id] || [];
    const body = [
      t.notes,
      ...small.map(k => '- ' + k.title),
      ...(c.length
        ? [
            '## Comments',
            ...c.map(
              x =>
                `- ${new Date(x.created_at).toISOString().slice(0, 10)}: ${x.body.replace(/\s*\n\s*/g, ' ')}${x.file_url ? ` [${x.file_name || 'Attachment'}](${x.file_url})` : ''}`,
            ),
          ]
        : []),
    ]
      .filter(Boolean)
      .join('\n');
    mutate({
      op: 'page.save',
      page: id,
      set: {
        title: t.title.replace(/[[\]|]/g, ' ').trim() || 'Untitled',
        body,
        tags: [...t.labels, ...(t.section ? [t.section] : [])],
        props: t.deadline ? [['Deadline', t.deadline]] : [],
        sort: n++,
        ...(parent ? { parent_id: parent } : { project_id: pid }),
      },
    });
    made.push(id);
    progress?.(made.length);
    (t.deadline ? keep : gone).push(t);
    small.forEach(k => gone.push(k));
    kids.filter(k => !small.includes(k)).forEach(k => put(k, id));
  };
  all.filter(t => !ids.has(t.parent_id)).forEach(t => put(t, ''));
  // Items with a date stay as they are too, so a birthday still shows on Today.
  const roots = gone.filter(
      t =>
        !keep.some(k => {
          for (let x = k; x; x = all.find(y => y.id === x.parent_id)) if (x.id === t.id) return true;
        }),
    ),
    back = roots.map(t => ['tasks', t]);
  for (const t of roots) if (S.tasks.some(x => x.id === t.id)) mutate({ op: 'task.delete', task: t.id });
  return {
    pages: made.length,
    kept: keep.length,
    undo: () => {
      for (const t of roots)
        mutate({ op: 'task.restore', task: t.id, back: back.filter(b => b[1].id === t.id) });
      for (const id of made) if (page(id)) mutate({ op: 'page.delete', page: id });
    },
  };
}
