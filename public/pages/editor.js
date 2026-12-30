// The text being edited: its blocks, cursor, undo and saving.
import { esc } from '../core.js';
import { deco, format, parse } from '../md.js';
import { S, mutate, upload } from '../store.js';
import { $ } from '../ui/dom.js';
import { app } from './context.js';
import { find, page } from './lookup.js';

export const blockId = () => Math.random().toString(36).slice(2, 10);

/** What is being edited: `page` is {id, blocks, hist, redo, dirty, seen} or null, `menu` the open line menu. */
export const editor = { page: null, timer: 0, menu: null };

export const isEditing = id => editor.page?.id === id && !!$('doc');

export const load = body => parse(body).map(b => ({ id: blockId(), ...b }));

export const text = () => format(editor.page.blocks);

const count = b => {
  let n = 1;
  for (let i = editor.page.blocks.indexOf(b) - 1; i >= 0; i--) {
    const x = editor.page.blocks[i];
    if ((x.i || 0) < (b.i || 0) || (x.k !== 'n' && (x.i || 0) === (b.i || 0))) break;
    if (x.k === 'n' && (x.i || 0) === (b.i || 0)) n++;
  }
  return n;
};

export const line = b =>
  `<div class="bk ${b.k}" data-k="${b.id}" style="--i:${b.i || 0}"><button class="grip" data-a="linemenu" data-id="${b.id}" aria-label="Line options" tabindex="-1">⋮</button>${b.k === 'c' ? `<input type="checkbox" data-chk="${b.id}" ${b.on ? 'checked' : ''} aria-label="Done">` : b.k === 'b' ? '<span class="dotm">•</span>' : b.k === 'n' ? `<span class="dotm">${count(b)}.</span>` : ''}${b.k === 'hr' ? '<hr>' : b.k === 'table' ? `<div class="scroll"><table>${b.rows.map((r, i) => `<tr>${r.map((c, j) => `<t${i ? 'd' : 'h'} contenteditable="plaintext-only" class="ln" data-cell="${b.id},${i},${j}">${deco(c, find)}</t${i ? 'd' : 'h'}>`).join('')}</tr>`).join('')}</table></div>` : `<div class="ln" contenteditable="plaintext-only" role="textbox" aria-label="Line" data-b="${b.id}">${b.k === 'code' ? esc(b.x) : deco(b.x, find)}</div>`}</div>`;

const el = id => document.querySelector(`#doc [data-b="${id}"]`);

export const idx = id => editor.page.blocks.findIndex(b => b.id === id);

/** Puts the cursor in a line at a text position (-1 = the end). */
export function focus(id, at = -1) {
  const n = el(id) || document.querySelector(`#doc [data-k="${id}"] [data-cell]`);
  if (!n) return;
  n.focus();
  const s = getSelection(),
    r = document.createRange(),
    w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  let left = at,
    t;
  if (at >= 0)
    while ((t = w.nextNode())) {
      if (left <= t.length) {
        r.setStart(t, left);
        r.collapse(true);
        s.removeAllRanges();
        s.addRange(r);
        return;
      }
      left -= t.length;
    }
  r.selectNodeContents(n);
  r.collapse(false);
  s.removeAllRanges();
  s.addRange(r);
}

export function caret(n) {
  const s = getSelection();
  if (!s.rangeCount || !n.contains(s.anchorNode)) return [0, 0];
  const r = s.getRangeAt(0),
    a = r.cloneRange();
  a.selectNodeContents(n);
  a.setEnd(r.startContainer, r.startOffset);
  const x = a.toString().length;
  return [x, x + r.toString().length];
}

export const redraw = (id, at) => {
  $('doc').innerHTML = editor.page.blocks.map(line).join('');
  if (id) focus(id, at);
};

export const note = force => {
  const t = Date.now();
  if (force || t - (editor.page.noted || 0) > 700) {
    editor.page.hist.push(text());
    if (editor.page.hist.length > 200) editor.page.hist.shift();
    editor.page.redo = [];
  }
  editor.page.noted = force ? 0 : t;
};

export function changed() {
  editor.page.dirty = true;
  clearTimeout(editor.timer);
  editor.timer = setTimeout(flush, 900);
}

export function flush() {
  clearTimeout(editor.timer);
  if (!editor.page?.dirty) return;
  editor.page.dirty = false;
  const b = text();
  if (!page(editor.page.id) || b === editor.page.seen) return;
  editor.page.seen = b;
  mutate({ op: 'page.save', page: editor.page.id, set: { body: b } });
}

export function step(from, to) {
  if (!editor.page[from].length) return;
  editor.page[to].push(text());
  const old = editor.page.blocks;
  editor.page.blocks = load(editor.page[from].pop());
  const i = editor.page.blocks.findIndex(
    (b, i) =>
      !old[i] ||
      b.x !== old[i].x ||
      b.k !== old[i].k ||
      JSON.stringify(b.rows) !== JSON.stringify(old[i].rows),
  );
  editor.page.noted = 0;
  redraw((editor.page.blocks[i < 0 ? 0 : i] || editor.page.blocks.at(-1)).id);
  changed();
}

export const texty = b => b && !['hr', 'table', 'code'].includes(b.k);

export const move = (i, d) => {
  if (!editor.page.blocks[i + d]) return;
  note(true);
  [editor.page.blocks[i], editor.page.blocks[i + d]] = [editor.page.blocks[i + d], editor.page.blocks[i]];
  changed();
};

export async function addFiles(files, id) {
  if (S.drive !== 'on') return app.toast('Connect Google Drive in Settings to add images and files');
  const pid = editor.page.id;
  for (const f of files) {
    app.toast(`Uploading ${f.name || 'image'}…`);
    try {
      const u = await upload(f, f.name, pid);
      if (editor.page?.id !== pid) return;
      note(true);
      const n = {
          id: blockId(),
          k: 'p',
          x: `${u.image ? '!' : ''}[${u.name.replace(/[[\]]/g, '')}](${u.url})`,
        },
        i = idx(id),
        b = editor.page.blocks[i];
      b && b.k === 'p' && !b.x
        ? (editor.page.blocks[i] = n)
        : editor.page.blocks.splice(i < 0 ? editor.page.blocks.length : i + 1, 0, n);
      id = n.id;
      changed();
      redraw();
      app.toast('Added');
    } catch (e) {
      return app.toast(e.message);
    }
  }
}
