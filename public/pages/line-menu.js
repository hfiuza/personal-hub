// The menu of one line: kinds of line, tables, links and moving.
import { esc, norm } from '../core.js';
import { format, plain } from '../md.js';
import { S, mutate } from '../store.js';
import { $ } from '../ui/dom.js';
import { app } from './context.js';
import { addFiles, blockId, changed, editor, idx, move, note, redraw } from './editor.js';
import { page, place } from './lookup.js';

export const closeMenu = () => {
  if ($('lm')) $('lm').hidden = true;
  editor.menu = null;
};

export function lineMenu(id, typed, linkOnly) {
  const b = editor.page.blocks[idx(id)],
    n = document.querySelector(`#doc [data-k="${id}"]`).getBoundingClientRect(),
    m = $('lm');
  editor.menu = { id, typed, linkOnly };
  const kinds = [
      ['p', 'Text'],
      ['h1', 'Big heading'],
      ['h2', 'Heading'],
      ['h3', 'Small heading'],
      ['b', 'Bullet'],
      ['c', 'Checkbox'],
      ['n', 'Numbered'],
      ['q', 'Quote'],
      ['code', 'Code'],
      ['hr', 'Divider'],
      ['table', 'Table'],
      ['file', 'Image or file'],
    ],
    more = [
      ['task', 'Make task'],
      ['up', 'Move up'],
      ['down', 'Move down'],
      ['copy', 'Copy'],
      ['del', 'Delete'],
    ],
    tbl = [
      ['row', 'Add row'],
      ['col', 'Add column'],
      ['delrow', 'Delete row'],
      ['delcol', 'Delete column'],
    ];
  m.innerHTML =
    (linkOnly
      ? ''
      : (b.k === 'table' ? tbl : kinds)
          .concat(typed ? [] : more)
          .map(([k, l]) => `<button data-a="linepick" data-id="${k}">${l}</button>`)
          .join('')) +
    (b.k === 'table'
      ? ''
      : `<select id="llink" aria-label="Link to a page"><option value="">Link to a page…</option>${S.pages
          .filter(x => x.id !== editor.page.id)
          .sort((a, b) => a.title.localeCompare(b.title))
          .map(x => `<option value="${x.id}">${esc(x.title)}</option>`)
          .join('')}</select>`);
  m.hidden = false;
  m.style.left = Math.max(8, Math.min(n.left + 20, innerWidth - 290)) + 'px';
  const h = m.offsetHeight;
  m.style.top = (n.bottom + h + 8 < innerHeight ? n.bottom + 4 : Math.max(8, n.top - h - 4)) + 'px';
}

const untype = b => {
  if (editor.menu?.typed && !editor.menu.linkOnly) b.x = b.x.replace(/\/$/, '');
};

export function linkPick(pid) {
  const x = page(pid),
    b = editor.page.blocks[idx(editor.menu.id)];
  note(true);
  untype(b);
  const s = `[[${x.title}${S.pages.filter(p => norm(p.title) === norm(x.title)).length > 1 ? '|' + x.id : ''}]]`;
  const at = editor.menu.linkOnly ? b.x.lastIndexOf('[[') : -1;
  b.x = at >= 0 ? b.x.slice(0, at) + s + b.x.slice(at + 2) : b.x + (b.x && !/\s$/.test(b.x) ? ' ' : '') + s;
  closeMenu();
  changed();
  redraw(b.id);
}

export function pick(k) {
  const id = editor.menu.id,
    i = idx(id),
    b = editor.page.blocks[i],
    cell =
      editor.page.cell?.[0] === id
        ? editor.page.cell
        : [id, b.rows?.length - 1, (b.rows?.[0].length || 1) - 1];
  note(true);
  untype(b);
  closeMenu();
  let to = id;
  const w = () => b.rows[0].length;
  if (k === 'up' || k === 'down') {
    editor.page.hist.pop();
    move(i, k === 'up' ? -1 : 1);
  } else if (k === 'del') {
    editor.page.blocks.splice(i, 1);
    if (!editor.page.blocks.length) editor.page.blocks.push({ id: blockId(), k: 'p', x: '' });
    to = (editor.page.blocks[i] || editor.page.blocks[i - 1]).id;
  } else if (k === 'copy') {
    navigator.clipboard?.writeText(format([b])).then(
      () => app.toast('Copied'),
      () => {},
    );
    return;
  } else if (k === 'task') {
    const t = plain(b.x);
    if (!t) return;
    const p = page(editor.page.id),
      nid = app.uid();
    mutate({
      op: 'task.save',
      task: nid,
      set: {
        title: t.slice(0, 500),
        project_id: place(p).project?.id || 'inbox',
        notes: `From the page “${p.title}”`,
      },
    });
    app.toast('Task created', () => mutate({ op: 'task.delete', task: nid }));
    return;
  } else if (k === 'file') {
    changed();
    redraw();
    const f = document.createElement('input');
    f.type = 'file';
    f.multiple = true;
    f.onchange = () => addFiles([...f.files], id);
    f.click();
    return;
  } else if (k === 'hr' || k === 'table') {
    const n =
      k === 'hr'
        ? { id: blockId(), k, x: '' }
        : {
            id: blockId(),
            k,
            x: '',
            rows: [
              ['', ''],
              ['', ''],
              ['', ''],
            ],
          };
    !b.x && b.k === 'p' ? editor.page.blocks.splice(i, 1, n) : editor.page.blocks.splice(i + 1, 0, n);
    const j = idx(n.id);
    if (!editor.page.blocks[j + 1]) editor.page.blocks.push({ id: blockId(), k: 'p', x: '' });
    to = k === 'hr' ? editor.page.blocks[j + 1].id : n.id;
  } else if (k === 'row') b.rows.splice(cell[1] + 1, 0, Array(w()).fill(''));
  else if (k === 'col') b.rows.forEach(r => r.splice(cell[2] + 1, 0, ''));
  else if (k === 'delrow') {
    if (b.rows.length > 1) b.rows.splice(cell[1], 1);
  } else if (k === 'delcol') {
    if (w() > 1) b.rows.forEach(r => r.splice(cell[2], 1));
  } else {
    if (b.k === 'code' && k !== 'code' && b.x.includes('\n')) {
      const L = b.x.split('\n');
      b.x = L.shift();
      editor.page.blocks.splice(i + 1, 0, ...L.map(x => ({ id: blockId(), k, x })));
    }
    b.k = k;
    if (k === 'c') b.on = false;
  }
  changed();
  redraw(to);
}
