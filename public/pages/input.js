// Typing, keys, pasting and dropping in the page editor.
import { deco } from '../md.js';
import { mutate } from '../store.js';
import { $ } from '../ui/dom.js';
import {
  addFiles,
  blockId,
  caret,
  changed,
  editor,
  flush,
  focus,
  idx,
  load,
  move,
  note,
  redraw,
  step,
  texty,
} from './editor.js';
import { closeMenu, lineMenu } from './line-menu.js';
import { find, page } from './lookup.js';

export function onInput(t) {
  if (t.id === 'pt') {
    clearTimeout(editor.page.tt);
    editor.page.tt = setTimeout(saveTitle, 1200);
    return true;
  }
  if (t.dataset.prop) {
    const p = page(editor.page.id),
      v = t.value,
      i = +t.dataset.prop;
    clearTimeout(editor.page.pt);
    editor.page.pt = setTimeout(
      () =>
        mutate({
          op: 'page.save',
          page: p.id,
          set: { props: page(p.id).props.map((x, j) => (j === i ? [x[0], v] : x)) },
        }),
      700,
    );
    return true;
  }
  if (t.dataset.cell) {
    note();
    const [id, r, c] = t.dataset.cell.split(',');
    editor.page.blocks[idx(id)].rows[r][c] = t.textContent.replace(/\n/g, ' ');
    changed();
    return true;
  }
  if (!t.dataset.b) return false;
  const b = editor.page.blocks[idx(t.dataset.b)];
  note();
  b.x = b.k === 'code' ? t.textContent : t.textContent.replace(/\u00a0/g, ' ').replace(/\n/g, ' ');
  changed();
  if (b.k !== 'code') {
    const m = b.x.match(/^(#{1,3} |- \[[ xX]?\] |\[[ xX]?\] |[-*] |1[.)] |> |```|---$)/);
    if (m && b.k === 'p') {
      const s = m[1].trim(),
        rest = b.x.slice(m[0].length);
      b.k =
        s[0] === '#'
          ? 'h' + s.length
          : /\[/.test(s)
            ? 'c'
            : s === '>'
              ? 'q'
              : s === '```'
                ? 'code'
                : s === '---'
                  ? 'hr'
                  : /^1/.test(s)
                    ? 'n'
                    : 'b';
      b.x = rest;
      if (b.k === 'hr') {
        const n = { id: blockId(), k: 'p', x: '' };
        editor.page.blocks.splice(idx(b.id) + 1, 0, n);
        return (redraw(n.id, 0), true);
      }
      redraw(b.id, 0);
      return true;
    }
  }
  if (/(^|\s)\/$/.test(b.x) && caret(t)[0] === b.x.length) lineMenu(b.id, true);
  else if (/\[\[$/.test(b.x.slice(0, caret(t)[0]))) lineMenu(b.id, true, true);
  else closeMenu();
  return true;
}

function saveTitle() {
  clearTimeout(editor.page?.tt);
  const p = editor.page && page(editor.page.id),
    n = $('pt');
  if (!p || !n) return;
  const v = n.textContent.replace(/[\s[\]|]+/g, ' ').trim();
  if (!v) {
    n.textContent = p.title;
    return;
  }
  if (v !== p.title) {
    flush();
    mutate({ op: 'page.save', page: p.id, set: { title: v } });
  }
}

export function onBlur(t) {
  if (t.id === 'pt') return saveTitle();
  if (t.dataset?.b && editor.page) {
    const b = editor.page.blocks[idx(t.dataset.b)];
    if (b && b.k !== 'code' && t.isConnected) t.innerHTML = deco(b.x, find);
  }
  if (t.dataset?.cell && editor.page) {
    const [id, r, c] = t.dataset.cell.split(','),
      b = editor.page.blocks[idx(id)];
    if (b && t.isConnected) t.innerHTML = deco(b.rows[r][c], find);
    editor.page.cell = [id, +r, +c];
  }
}

export function onCheck(t) {
  const b = editor.page.blocks[idx(t.dataset.chk)];
  note(true);
  b.on = t.checked;
  changed();
}

export function onKey(e) {
  const t = e.target,
    mod = e.ctrlKey || e.metaKey;
  if (e.isComposing) return false;
  if (t.id === 'pt') {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveTitle();
      editor.page.blocks[0] && focus(editor.page.blocks[0].id, 0);
    }
    return true;
  }
  if (!$('doc')?.contains(t)) return false;
  if (mod && e.key.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? step('redo', 'hist') : step('hist', 'redo');
    return true;
  }
  if (mod && e.key.toLowerCase() === 'y') {
    e.preventDefault();
    step('redo', 'hist');
    return true;
  }
  if (mod && 'bi'.includes(e.key.toLowerCase()) && t.isContentEditable) {
    e.preventDefault();
    const [a, z] = caret(t),
      s = e.key.toLowerCase() === 'b' ? '**' : '*';
    if (z > a) {
      const x = t.textContent;
      t.textContent = x.slice(0, a) + s + x.slice(a, z) + s + x.slice(z);
      onInput(t);
      if (t.dataset.b) focus(t.dataset.b, z + s.length * 2);
    }
    return true;
  }
  if (e.key === 'Escape') {
    closeMenu();
    return true;
  }
  if (t.dataset.cell) {
    const [id, r, c] = t.dataset.cell.split(',').map((x, i) => (i ? +x : x)),
      b = editor.page.blocks[idx(id)];
    if (e.key === 'Enter') {
      e.preventDefault();
      if (!b.rows[r + 1]) {
        note(true);
        b.rows.push(b.rows[0].map(() => ''));
        changed();
        redraw();
      }
      document.querySelector(`[data-cell="${id},${r + 1},${c}"]`)?.focus();
    }
    return true;
  }
  if (!t.dataset.b) return true;
  const i = idx(t.dataset.b),
    b = editor.page.blocks[i];
  if (!b) return true;
  const [a, z] = caret(t),
    prev = editor.page.blocks[i - 1],
    next = editor.page.blocks[i + 1];
  if (b.k === 'code') {
    if (e.key === 'Enter' && mod) {
      e.preventDefault();
      note(true);
      const n = { id: blockId(), k: 'p', x: '' };
      editor.page.blocks.splice(i + 1, 0, n);
      changed();
      redraw(n.id, 0);
    }
    if (e.key === 'Backspace' && !b.x) {
      e.preventDefault();
      note(true);
      b.k = 'p';
      changed();
      redraw(b.id, 0);
    }
    if (e.key === 'Tab') {
      e.preventDefault();
      document.execCommand('insertText', false, '  ');
    }
    return true;
  }
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    closeMenu();
    note(true);
    if (!b.x && 'bcnq'.includes(b.k)) {
      if (b.i) b.i--;
      else b.k = 'p';
      changed();
      return (redraw(b.id, 0), true);
    }
    const n = { id: blockId(), k: 'bcnq'.includes(b.k) ? b.k : 'p', x: b.x.slice(z), i: b.i || 0 };
    b.x = b.x.slice(0, a);
    editor.page.blocks.splice(i + 1, 0, n);
    changed();
    redraw(n.id, 0);
  } else if (e.key === 'Backspace' && a === 0 && z === 0) {
    e.preventDefault();
    note(true);
    if (b.i) b.i--;
    else if (b.k !== 'p') b.k = 'p';
    else if (prev?.k === 'hr') editor.page.blocks.splice(i - 1, 1);
    else if (texty(prev)) {
      const at = prev.x.length;
      prev.x += b.x;
      editor.page.blocks.splice(i, 1);
      changed();
      return (redraw(prev.id, at), true);
    } else if (!b.x && prev) {
      editor.page.blocks.splice(i, 1);
      changed();
      return (redraw(prev.id), true);
    }
    changed();
    redraw(b.id, 0);
  } else if (e.key === 'Delete' && a === b.x.length && a === z && texty(next)) {
    e.preventDefault();
    note(true);
    b.x += next.x;
    editor.page.blocks.splice(i + 1, 1);
    changed();
    redraw(b.id, a);
  } else if (e.key === 'Tab') {
    e.preventDefault();
    note(true);
    b.i = Math.max(
      0,
      Math.min(
        6,
        prev && !e.shiftKey ? Math.min((b.i || 0) + 1, (prev.i || 0) + 1) : (b.i || 0) - (e.shiftKey ? 1 : 0),
      ),
    );
    changed();
    redraw(b.id, a);
  } else if (e.altKey && (e.key === 'ArrowUp' || e.key === 'ArrowDown')) {
    e.preventDefault();
    move(i, e.key === 'ArrowUp' ? -1 : 1);
    redraw(b.id, a);
  } else if ((e.key === 'ArrowUp' || e.key === 'ArrowDown') && !e.shiftKey) {
    const s = getSelection(),
      box = t.getBoundingClientRect(),
      r = s.rangeCount && s.getRangeAt(0).getClientRects()[0],
      up = e.key === 'ArrowUp';
    if (!r || (up ? r.top - box.top < r.height * 0.8 : box.bottom - r.bottom < r.height * 0.8)) {
      for (let j = i + (up ? -1 : 1); editor.page.blocks[j]; j += up ? -1 : 1)
        if (editor.page.blocks[j].k !== 'hr') {
          e.preventDefault();
          focus(editor.page.blocks[j].id, Math.min(a, editor.page.blocks[j].x.length));
          break;
        }
    }
  }
  return true;
}

export function onPaste(e) {
  const t = e.target.closest?.('#doc [data-b]');
  if (!t) return;
  const files = [...e.clipboardData.files];
  if (files.length) {
    e.preventDefault();
    return addFiles(files, t.dataset.b);
  }
  const s = e.clipboardData.getData('text/plain'),
    b = editor.page.blocks[idx(t.dataset.b)];
  if (!/\n/.test(s) || b.k === 'code') return;
  e.preventDefault();
  note(true);
  const [a, z] = caret(t),
    rest = b.x.slice(z),
    add = load(s.replace(/\n+$/, '')).filter((x, i, l) => !i || x.x || x.k !== 'p' || l[i - 1].x === ''),
    first = add[0];
  b.x = b.x.slice(0, a);
  if (texty(first) && (first.k === 'p' || !b.x)) {
    if (!b.x && first.k !== 'p') Object.assign(b, { k: first.k, i: first.i, on: first.on });
    b.x += first.x;
    add.shift();
  }
  const last = add.at(-1);
  if (rest) texty(last) ? (last.x += rest) : add.push({ id: blockId(), k: 'p', x: rest });
  editor.page.blocks.splice(idx(b.id) + 1, 0, ...add);
  changed();
  const end = add.at(-1) || b;
  redraw(end.id, end.x.length - rest.length);
}

export function onDrop(e) {
  if (!e.dataTransfer?.files.length || !$('doc')) return;
  e.preventDefault();
  addFiles([...e.dataTransfer.files], e.target.closest?.('[data-k]')?.dataset.k);
}
