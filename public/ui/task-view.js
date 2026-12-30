// Tasks as a grouped list or a board.
import { PRIORITY, STATUS, addDays, esc, isOpen } from '../core.js';
import { S } from '../store.js';
import { options } from './dom.js';
import { day, nest, order, project, today } from './lookup.js';
import { row } from './pieces.js';
import { prefs, ui } from './state.js';

export function taskView(title, all, key, inProject, extra = '') {
  const v = (prefs[key] ||= { by: inProject ? 'due' : 'project', board: false, done: false }),
    cols = STATUS.filter(s => v.done || !['done', 'canceled'].includes(s[0]) || (v.board && s[0] === 'done'));
  const shown = all.filter(t => v.done || isOpen(t) || (v.board && t.status === 'done')).sort(order);
  const tools = `<div class="tools"><select data-pref="by" data-key="${key}" aria-label="Group by">${options(
    [
      ['status', 'By status'],
      ['due', 'By deadline'],
      ['priority', 'By priority'],
      [inProject ? 'section' : 'project', inProject ? 'By section' : 'By project'],
      ['label', 'By label'],
    ],
    v.by,
  )}</select><button class="btn" data-a="board" data-id="${key}" aria-pressed="${v.board}">${v.board ? 'List' : 'Board'}</button><button class="btn" data-a="showdone" data-id="${key}">${v.done ? 'Hide done' : 'Show done'}</button>${extra}</div>`;
  let body;
  if (v.board)
    body = `<div class="board">${cols
      .map(([k, n]) => {
        const a = shown.filter(t => t.status === k),
          c = k === 'done' ? a.sort((x, y) => y.done_at - x.done_at).slice(0, 30) : a;
        return `<section class="col" data-col="${k}"><h2>${n} <small>${a.length}</small></h2>${c.map(t => `<div class="kard" draggable="true" data-drag="${t.id}">${row(t, { project: inProject })}</div>`).join('')}</section>`;
      })
      .join('')}</div>`;
  else {
    const g = new Map(),
      t0 = today(),
      put = (k, t) => g.set(k, [...(g.get(k) || []), t]);
    const heads = {
      status: cols.map(s => s[1]),
      priority: PRIORITY.map(p => p[1]),
      due: ['Overdue', 'Today', 'Next 7 days', 'Later', 'No deadline', 'Done'],
      project: S.projects.map(p => p.name),
    }[v.by];
    for (const t of shown)
      if (v.by === 'status') put(STATUS.find(s => s[0] === t.status)[1], t);
      else if (v.by === 'priority') put(PRIORITY.find(p => p[0] === t.priority)[1], t);
      else if (v.by === 'due')
        put(
          !isOpen(t)
            ? 'Done'
            : !day(t)
              ? 'No deadline'
              : day(t) < t0
                ? 'Overdue'
                : day(t) === t0
                  ? 'Today'
                  : day(t) <= addDays(t0, 7)
                    ? 'Next 7 days'
                    : 'Later',
          t,
        );
      else if (v.by === 'label') (t.labels.length ? t.labels : ['No label']).forEach(l => put(l, t));
      else put(v.by === 'project' ? project(t.project_id).name : t.section || 'No section', t);
    const keys = heads
      ? heads.filter((h, i) => g.has(h) && heads.indexOf(h) === i)
      : [...g.keys()].sort((a, b) => a.startsWith('No ') - b.startsWith('No ') || a.localeCompare(b));
    let left = ui.limits[key] || 300;
    const total = shown.length;
    body =
      keys
        .map(k => {
          const a = nest(g.get(k)).slice(0, left);
          left -= a.length;
          return a.length
            ? `<section class="grp"><h2>${esc(k)} <small>${g.get(k).length}</small></h2><div class="list">${a.map(([t, sub]) => row(t, { project: inProject, sub })).join('')}</div></section>`
            : '';
        })
        .join('') ||
      '<div class="list"><p class="empty">No open tasks. Add one in the box at the top.</p></div>';
    if (total > (ui.limits[key] || 300))
      body += `<button class="btn" data-a="more" data-id="${key}">Show more</button>`;
  }
  return `<div class="head"><h1>${title}</h1>${tools}</div>${body}`;
}
