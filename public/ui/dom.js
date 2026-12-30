// Small helpers for the document: finding elements, options, messages and the side panel.
import { esc } from '../core.js';
import { ui } from './state.js';

export const $ = i => document.getElementById(i);

let toastTimer;

export const options = (list, v) =>
  list
    .map(
      ([k, n]) => `<option value="${esc(k)}" ${String(k) === String(v) ? 'selected' : ''}>${esc(n)}</option>`,
    )
    .join('');

export const toast = (m, u) => {
  ui.undo = u || null;
  $('toast').hidden = false;
  $('toast').firstElementChild.textContent = m;
  $('toast').lastElementChild.hidden = !u;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(
    () => {
      $('toast').hidden = true;
      ui.undo = null;
    },
    u ? 8000 : 5000,
  );
};

export const guard = async f => {
  try {
    return await f();
  } catch (e) {
    toast(e.message);
  }
};

export const ext = (u, t) => `<a href="${u}" target="_blank" rel="noopener noreferrer">${t}</a>`;

/** Text of a task as HTML: web links, and images and files kept by the hub. */
export const links = s =>
  esc(s).replace(
    /(!?)\[([^\]\n]*)\]\((\/api\/file\/[\w-]+)\)|\[([^\]\n]+)\]\((https?:&#47;&#47;|https?:\/\/)([^\s)]+)\)|(https?:\/\/[^\s<]+[^\s<.,;:!?)])/g,
    (m, img, name, file, n, a, b, u) =>
      ext(
        file || u || a + b,
        img ? `<img src="${file}" alt="${name}" loading="lazy">` : name || n || u || 'File',
      ),
  );

export const wide = () => matchMedia('(min-width:900px)').matches;

export const panel = html => {
  const p = $('panel');
  p.innerHTML = html;
  if (!p.open) p.showModal();
};
