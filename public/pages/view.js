// One page on screen: title, fields, text and what surrounds it.
import { esc, isOpen, norm } from '../core.js';
import { S, bodies } from '../store.js';
import { $ } from '../ui/dom.js';
import { app } from './context.js';
import { editor, flush, line, load } from './editor.js';
import { page, place, theme } from './lookup.js';
import { tags } from './shelf.js';

export function view(id) {
  const p = page(id);
  if (!p)
    return '<div class="head"><h1>Page not found</h1></div><p>It may have been deleted, or not loaded yet.</p>';
  if (editor.page?.id !== id) {
    flush();
    editor.page = {
      id,
      blocks: load(bodies.get(id)?.body ?? ''),
      hist: [],
      redo: [],
      dirty: false,
      seen: bodies.get(id)?.body,
    };
  }
  const w = place(p),
    t = theme(p.theme_id),
    up = [];
  for (let x = page(p.parent_id), i = 0; x && i < 10; i++) {
    up.unshift(x);
    x = page(x.parent_id);
  }
  return `<div class="crumb" style="--c:${w.initiative ? app.tone(w.initiative) : app.DARK[(w.project || t).color]}">${w.initiative ? `<button class="badge" data-a="go" data-id="i-${w.initiative.id}">${esc(w.initiative.name)}</button>` : w.project ? '' : '<button data-a="go" data-id="pages">Not sorted yet</button>'}${w.project ? `<button data-a="go" data-id="p-${w.project.id}">${esc(w.project.name)}</button>` : ''}${up.map(x => `<button data-a="go" data-id="n-${x.id}">${esc(x.title)}</button>`).join('')}<span class="gap"></span><button data-a="pin">${p.pinned ? 'Unpin' : 'Pin'}</button><button data-a="organise">Organise</button><button data-a="pagemore">More</button></div>
<h1 id="pt" contenteditable="plaintext-only" role="textbox" aria-label="Page title" spellcheck="false">${esc(p.title)}</h1><div id="pmeta">${meta(p)}</div>
<div class="pg"><section><div class="doc" id="doc">${bodies.has(id) ? editor.page.blocks.map(line).join('') : '<p class="soft">Loading the text…</p>'}</div><button id="docend" data-a="docend" aria-label="Write at the end"></button><p class="soft">Type “/” or press ⋮ on a line for headings, lists, tables, images and page links.</p></section><div class="side" id="pside">${side(p)}</div></div>`;
}

const meta = p =>
  `${tags(p.tags)}<div class="props">${p.props.map((x, i) => `<label>${esc(x[0])}<input id="prop${i}" data-prop="${i}" value="${esc(x[1])}" placeholder="Empty"></label>`).join('')}<button class="btn" data-a="newprop">Add field</button></div>`;

export function side(p) {
  const soon = place(p).project,
    tk = S.tasks.filter(t => soon && t.project_id === soon.id && !t.parent_id && isOpen(t)).sort(app.order),
    kids = S.pages.filter(x => x.parent_id === p.id).sort((a, b) => a.sort - b.sort),
    names = [`[[${norm(p.title)}]]`, `|${p.id}]]`],
    back = S.pages.filter(
      x => x.id !== p.id && names.some(n => norm(bodies.get(x.id)?.body || '').includes(n)),
    );
  const cols = [...new Set(kids.flatMap(k => k.props.filter(x => x[1]).map(x => x[0])))].slice(0, 3),
    ln = x =>
      `<div class="row"><button class="go" data-a="go" data-id="n-${x.id}"><span class="t">${esc(x.title)}</span></button></div>`;
  return `<section><h2>Subpages<button data-a="newpage" data-parent="${p.id}">Add</button></h2>${!kids.length ? '' : cols.length ? `<div class="list scroll"><table><tr><th>Name</th>${cols.map(c => `<th>${esc(c)}</th>`).join('')}</tr>${kids.map(k => `<tr><td><button data-a="go" data-id="n-${k.id}">${esc(k.title)}</button></td>${cols.map(c => `<td>${esc((k.props.find(x => x[0] === c) || [])[1])}</td>`).join('')}</tr>`).join('')}</table></div>` : `<div class="list">${kids.map(ln).join('')}</div>`}</section>${
    soon
      ? `<section><h2>Tasks in ${esc(soon.name)}</h2><div class="list">${
          tk
            .slice(0, 30)
            .map(t => app.row(t, { project: true }))
            .join('') || '<p class="empty">No open tasks.</p>'
        }</div><form data-form="ptask" class="inline"><input id="ptq" autocomplete="off" aria-label="Add a task" placeholder="Add a task"><button class="btn">Add</button></form></section>`
      : ''
  }${back.length ? `<section><h2>Mentioned in</h2><div class="list">${back.map(ln).join('')}</div></section>` : ''}`;
}

/** Called when data changes while a page is open: refreshes everything around the text, and the text only if you aren't in it. */
export function update() {
  const p = editor.page && page(editor.page.id);
  if (!p) return app.go('pages');
  const a = document.activeElement,
    b = bodies.get(editor.page.id)?.body;
  if (b !== undefined && b !== editor.page.seen && !editor.page.dirty && !(a && $('doc').contains(a))) {
    editor.page.blocks = load(b);
    editor.page.seen = b;
    editor.page.hist = [];
    $('doc').innerHTML = editor.page.blocks.map(line).join('');
  }
  if (a !== $('pt') && $('pt').textContent !== p.title) $('pt').textContent = p.title;
  if (!$('pmeta').contains(a)) $('pmeta').innerHTML = meta(p);
  if (!$('pside').contains(a)) $('pside').innerHTML = side(p);
}
