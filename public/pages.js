// Pages: the library of themes and the page editor.
import { addDays, isOpen, norm, parseQuick } from './core.js';
import { deco, format, parse, plain } from './md.js';
import { S, ask, bodies, family, mutate, upload } from './store.js';
let C;
export const init = ctx => {
  C = ctx;
};
const $ = i => document.getElementById(i),
  uid = () => Math.random().toString(36).slice(2, 10);
const IC = {
  pencil: 'M4 20l1-4.500L16 4.500l3.500 3.500L8.500 19zM13.500 7l3.500 3.500',
  panel: 'M4 5h16v14H4zM9.500 5v14M16 10l-2 2 2 2',
  plane: 'M3 13l18-9-7 17-3-7z',
  people:
    'M9 11a3.500 3.500 0 1 0 0-7 3.500 3.500 0 0 0 0 7zM2 20c0-4 3-6 7-6s7 2 7 6M16 4.500a3.500 3.500 0 0 1 0 6.500M18 14.500c2.500.6 4 2.500 4 5.500',
  home: 'M3 11l9-7 9 7M6 9v11h12V9M10 20v-6h4v6',
  book: 'M4 5c3-1 6-1 8 1 2-2 5-2 8-1v14c-3-1-6-1-8 1-2-2-5-2-8-1zM12 6v14',
  heart: 'M12 20C5 15 3 12 3 8.500a4.500 4.500 0 0 1 9-1 4.500 4.500 0 0 1 9 1c0 3.500-2 6.500-9 11.500z',
  work: 'M3 8h18v12H3zM9 8V4h6v4M3 13h18',
  music: 'M9 18V5l11-2v13M9 18a3 3 0 1 1-6 0 3 3 0 0 1 6 0zM20 16a3 3 0 1 1-6 0 3 3 0 0 1 6 0z',
  star: 'M12 3l2.700 5.800 6.300.8-4.600 4.400 1.200 6.200L12 17.100 6.400 20.200l1.200-6.200L3 9.600l6.300-.8z',
  folder: 'M3 6h7l2 3h9v10H3z',
  money: 'M3 7h18v11H3zM3 11h18M7 15h4',
  page: 'M6 3h8l5 5v13H6zM14 3v5h5M9 13h7M9 17h5',
  today: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4M9 15l2 2 4-4',
  next: 'M4 12h14M13 6l6 6-6 6',
  tree: 'M5 4v14h5M5 10h5M13 7h6v6h-6zM13 15h6v6h-6z',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  search: 'M10.500 4a6.500 6.500 0 1 0 0 13 6.500 6.500 0 0 0 0-13zM15.500 15.500L21 21',
  gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM12 2v3M12 19v3M4.900 4.900l2.100 2.100M17 17l2.100 2.100M2 12h3M19 12h3M4.900 19.100L7 17M17 7l2.100-2.100',
  plus: 'M12 5v14M5 12h14',
};
export const icon = k =>
  `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true"><path d="${IC[k] || IC.folder}"/></svg>`;
const TPL = {
  blank: ['Blank page', [], ''],
  trip: [
    'Trip',
    ['Dates', 'Status', 'With', 'Budget'],
    '## Plan\n\n## Bookings\n- [ ] \n## Packing\n- [ ] \n## Ideas\n- ',
  ],
  person: [
    'Person',
    ['Birthday', 'Lives in', 'Last talked'],
    '## Things to remember\n- \n## Conversations\n\n## Gift ideas\n- ',
  ],
  topic: ['Topic to learn', ['Status', 'Source'], '## Key ideas\n- \n## Questions\n- '],
};
const esc = s => C.esc(s),
  page = id => S.pages.find(p => p.id === id),
  theme = id => S.themes.find(t => t.id === id) || { id: '', name: 'Unsorted', color: 5, icon: 'folder' };
const find = (title, id) =>
  (id && page(id) ? id : S.pages.find(p => norm(p.title) === norm(title))?.id) || '';
const haystack = p =>
  norm([p.title, ...p.tags, ...p.props.flat(), bodies.get(p.id)?.body || p.excerpt].join(' '));
export const search = q =>
  S.pages
    .filter(p => q.split(' ').every(w => haystack(p).includes(w)))
    .sort((a, b) => norm(b.title).includes(q) - norm(a.title).includes(q));

/* ---- where a page belongs: an initiative, or a project inside one ---- */
/** A subpage belongs where its topmost page belongs. */
export function place(p) {
  for (let i = 0; p?.parent_id && page(p.parent_id) && i < 12; i++) p = page(p.parent_id);
  const project = S.projects.find(x => x.id === p?.project_id) || null,
    initiative =
      S.initiatives.find(x => x.id === (project ? project.initiative_id : p?.initiative_id)) || null;
  return { project, initiative };
}
const pair = v => ({
    initiative_id: v[0] === 'i' ? v.slice(2) : '',
    project_id: v[0] === 'p' ? v.slice(2) : '',
  }),
  code = p => (p.project_id ? 'p-' + p.project_id : p.initiative_id ? 'i-' + p.initiative_id : '');
/** Choices for a select: every initiative, with its projects under it. */
export function placeOptions(sel, first = [['', 'Not sorted yet']]) {
  const ps = S.projects.filter(x => x.status !== 'archived' && x.id !== 'inbox'),
    loose = ps.filter(x => !S.initiatives.some(i => i.id === x.initiative_id));
  return (
    C.options(first, sel) +
    S.initiatives
      .map(
        i =>
          `<optgroup label="${esc(i.name)}">${C.options([['i-' + i.id, `${i.name} (the initiative itself)`], ...ps.filter(x => x.initiative_id === i.id).map(x => ['p-' + x.id, x.name])], sel)}</optgroup>`,
      )
      .join('') +
    (loose.length
      ? `<optgroup label="Projects without an initiative">${C.options(
          loose.map(x => ['p-' + x.id, x.name]),
          sel,
        )}</optgroup>`
      : '')
  );
}
const inside = where =>
  S.pages
    .filter(p => !page(p.parent_id) && code(p) === where)
    .sort((a, b) => b.pinned - a.pinned || a.sort - b.sort || a.title.localeCompare(b.title));
/** The pages of one initiative or project, as cards, with a button to add one. */
export const shelf = where => {
  const a = inside(where);
  return `<section class="grp"><h2 class="hb">Pages <small>${a.length || ''}</small><button data-a="newpage" data-place="${where}">New page</button></h2>${a.length ? `<div class="pcs all">${a.map(card).join('')}</div>` : '<div class="list"><p class="empty">No pages here yet. Use them for links, plans and notes.</p></div>'}</section>`;
};

/* ---- library ---- */
const tags = t =>
  t.length ? `<span class="tags">${t.map(x => `<span class="tag">${esc(x)}</span>`).join('')}</span>` : '';
const card = p => {
  const kids = S.pages.filter(x => x.parent_id === p.id).sort((a, b) => a.sort - b.sort),
    f = p.props
      .filter(x => x[1])
      .slice(0, 3)
      .map(x => x[1])
      .join(' · ');
  return `<article class="pc"><button class="open" data-a="go" data-id="n-${p.id}"><b>${esc(p.title)}</b>${f ? `<small>${esc(f)}</small>` : ''}${p.excerpt ? `<span>${esc(p.excerpt.slice(0, 110))}</span>` : ''}</button>${kids
    .slice(0, 4)
    .map(k => `<button class="kid" data-a="go" data-id="n-${k.id}">${esc(k.title)}</button>`)
    .join(
      '',
    )}${kids.length > 4 ? `<small class="kid">and ${kids.length - 4} more</small>` : ''}${tags(p.tags)}</article>`;
};
export function library(only) {
  const L = (C.prefs.lib ||= { by: 'place', shut: [] }),
    th = only ? theme(only) : null;
  if (!L.v2) {
    L.v2 = 1;
    L.by = 'place';
  }
  return `<div class="head"><h1>${th ? esc(th.name) : 'Pages'}</h1><div class="tools">${th ? `<button class="btn" data-a="edittheme" data-id="${th.id}">Edit theme</button>` : ''}<button class="btn main" data-a="newpage" ${th ? `data-theme="${th.id}"` : ''}>New page</button></div></div><div class="ptools"><input id="lq" autocomplete="off" aria-label="Filter pages" placeholder="Filter by title, tag, field or text" value="${esc(C.libq || '')}">${th ? '' : `<select id="lby" aria-label="Group by">${C.options([['place', 'By initiative'], ...(S.themes.length ? [['theme', 'By theme']] : []), ['status', 'By status'], ['tag', 'By tag'], ['recent', 'Recently edited']], L.by)}</select>`}</div><div id="lg">${groups(only)}</div>`;
}
export function groups(only) {
  const L = C.prefs.lib,
    q = norm(C.libq || '').trim(),
    hit = q ? new Set(search(q)) : null,
    by = only ? 'theme' : L.by,
    all = S.pages
      .filter(p => (!hit || hit.has(p)) && (!only || p.theme_id === only))
      .sort((a, b) => a.sort - b.sort);
  let g = [];
  const top = q ? all : all.filter(p => !p.parent_id || !page(p.parent_id));
  if (by === 'recent')
    g = [
      {
        k: 'recent',
        t: 'Recently edited',
        c: 5,
        i: 'folder',
        a: [...all].sort((a, b) => b.updated_at - a.updated_at).slice(0, 60),
      },
    ];
  else if (by === 'place') {
    g = S.initiatives.map(i => {
      const mine = top.filter(p => place(p).initiative?.id === i.id),
        ps = S.projects.filter(x => x.initiative_id === i.id);
      return {
        k: 'i-' + i.id,
        go: 'i-' + i.id,
        add: 'i-' + i.id,
        t: i.name,
        c: i.color,
        i: 'folder',
        n: mine.length,
        parts: [
          ['', '', mine.filter(p => !place(p).project)],
          ...ps.map(x => [x.name, 'p-' + x.id, mine.filter(p => place(p).project?.id === x.id)]),
        ].filter(x => x[2].length),
      };
    });
    for (const x of S.projects)
      if (!S.initiatives.some(i => i.id === x.initiative_id)) {
        const a = top.filter(p => place(p).project?.id === x.id);
        if (a.length)
          g.push({
            k: 'p-' + x.id,
            go: 'p-' + x.id,
            add: 'p-' + x.id,
            t: x.name,
            c: x.color,
            i: 'folder',
            a,
          });
      }
    const loose = top.filter(p => {
      const w = place(p);
      return !w.project && !w.initiative;
    });
    if (loose.length) g.unshift({ k: 'loose', t: 'Not sorted yet', c: 5, i: 'folder', a: loose });
    g = g.filter(x => (x.n ?? x.a.length) || (!q && x.parts));
    const pin = all.filter(p => p.pinned);
    if (pin.length && !q) g.unshift({ k: 'pin', t: 'Pinned', c: 5, i: 'star', a: pin });
  } else if (by === 'theme') {
    g = [...S.themes, ...(only ? [] : [theme('')])]
      .filter(t => !only || t.id === only)
      .map(t => ({
        k: t.id || 'none',
        id: t.id,
        t: t.name,
        c: t.color,
        i: t.icon,
        a: top.filter(p => theme(p.theme_id).id === t.id),
      }))
      .filter(x => x.a.length || (x.id && !q));
    const pin = all.filter(p => p.pinned);
    if (pin.length && !q && !only) g.unshift({ k: 'pin', t: 'Pinned', c: 5, i: 'star', a: pin });
  } else {
    const m = new Map();
    for (const p of all)
      for (const k of by === 'tag'
        ? p.tags.length
          ? p.tags
          : ['No tag']
        : [p.props.find(x => /^(status|estado|situação)$/i.test(x[0]))?.[1] || 'No status'])
        m.set(k, [...(m.get(k) || []), p]);
    g = [...m]
      .sort((a, b) => a[0].startsWith('No ') - b[0].startsWith('No ') || a[0].localeCompare(b[0]))
      .map(([t, a]) => ({ k: by + t, t, c: 5, i: 'folder', a }));
  }
  return (
    g
      .map(x => {
        const shut = L.shut.includes(x.k) && !only && !q;
        return `<section class="th" style="--c:${C.DARK[x.c]}"><div class="thh ${shut ? 'shut' : ''}">${icon(x.i)}<h2><button data-a="fold" data-id="${esc(x.k)}" aria-expanded="${!shut}">${esc(x.t)} <small>${x.n ?? x.a.length}</small></button></h2>${x.go || (x.id && !only) ? `<button data-a="go" data-id="${x.go || 't-' + x.id}">Open</button>` : ''}${x.add ? `<button data-a="newpage" data-place="${x.add}" aria-label="New page in ${esc(x.t)}">Add</button>` : ''}${x.id ? `<button data-a="newpage" data-theme="${x.id}" aria-label="New page in ${esc(x.t)}">Add</button>` : ''}</div>${shut ? '' : x.parts ? x.parts.map(([n, to, a]) => `${n ? `<h3 class="sub"><button data-a="go" data-id="${to}">${esc(n)}</button></h3>` : ''}<div class="pcs">${a.map(card).join('')}</div>`).join('') || '<div class="pcs"><p class="empty">No pages here yet.</p></div>' : `<div class="pcs">${x.a.map(card).join('') || '<p class="empty">No pages here yet.</p>'}</div>`}</section>`;
      })
      .join('') ||
    `<div class="list"><p class="empty">${q ? 'No pages match.' : 'No pages yet. Create one, or bring your Notion pages in from Settings.'}</p></div>`
  );
}

/* ---- one page ---- */
let E = null,
  timer = 0; // E: the open editor {id, blocks, hist, redo, dirty}
export const isOpen_ = id => E?.id === id && !!$('doc');
const load = body => parse(body).map(b => ({ id: uid(), ...b })),
  text = () => format(E.blocks);
export function view(id) {
  const p = page(id);
  if (!p)
    return '<div class="head"><h1>Page not found</h1></div><p>It may have been deleted, or not loaded yet.</p>';
  if (E?.id !== id) {
    flush();
    E = {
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
  return `<div class="crumb" style="--c:${w.initiative ? C.tone(w.initiative) : C.DARK[(w.project || t).color]}">${w.initiative ? `<button class="badge" data-a="go" data-id="i-${w.initiative.id}">${esc(w.initiative.name)}</button>` : w.project ? '' : '<button data-a="go" data-id="pages">Not sorted yet</button>'}${w.project ? `<button data-a="go" data-id="p-${w.project.id}">${esc(w.project.name)}</button>` : ''}${up.map(x => `<button data-a="go" data-id="n-${x.id}">${esc(x.title)}</button>`).join('')}<span class="gap"></span><button data-a="pin">${p.pinned ? 'Unpin' : 'Pin'}</button><button data-a="organise">Organise</button><button data-a="pagemore">More</button></div>
<h1 id="pt" contenteditable="plaintext-only" role="textbox" aria-label="Page title" spellcheck="false">${esc(p.title)}</h1><div id="pmeta">${meta(p)}</div>
<div class="pg"><section><div class="doc" id="doc">${bodies.has(id) ? E.blocks.map(line).join('') : '<p class="soft">Loading the text…</p>'}</div><button id="docend" data-a="docend" aria-label="Write at the end"></button><p class="soft">Type “/” or press ⋮ on a line for headings, lists, tables, images and page links.</p></section><div class="side" id="pside">${side(p)}</div></div>`;
}
const meta = p =>
  `${tags(p.tags)}<div class="props">${p.props.map((x, i) => `<label>${esc(x[0])}<input id="prop${i}" data-prop="${i}" value="${esc(x[1])}" placeholder="Empty"></label>`).join('')}<button class="btn" data-a="newprop">Add field</button></div>`;
function side(p) {
  const soon = place(p).project,
    tk = S.tasks.filter(t => soon && t.project_id === soon.id && !t.parent_id && isOpen(t)).sort(C.order),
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
            .map(t => C.row(t, { project: true }))
            .join('') || '<p class="empty">No open tasks.</p>'
        }</div><form data-form="ptask" class="inline"><input id="ptq" autocomplete="off" aria-label="Add a task" placeholder="Add a task"><button class="btn">Add</button></form></section>`
      : ''
  }${back.length ? `<section><h2>Mentioned in</h2><div class="list">${back.map(ln).join('')}</div></section>` : ''}`;
}
/** Called when data changes while a page is open: refreshes everything around the text, and the text only if you aren't in it. */
export function update() {
  const p = E && page(E.id);
  if (!p) return C.go('pages');
  const a = document.activeElement,
    b = bodies.get(E.id)?.body;
  if (b !== undefined && b !== E.seen && !E.dirty && !(a && $('doc').contains(a))) {
    E.blocks = load(b);
    E.seen = b;
    E.hist = [];
    $('doc').innerHTML = E.blocks.map(line).join('');
  }
  if (a !== $('pt') && $('pt').textContent !== p.title) $('pt').textContent = p.title;
  if (!$('pmeta').contains(a)) $('pmeta').innerHTML = meta(p);
  if (!$('pside').contains(a)) $('pside').innerHTML = side(p);
}
const count = b => {
  let n = 1;
  for (let i = E.blocks.indexOf(b) - 1; i >= 0; i--) {
    const x = E.blocks[i];
    if ((x.i || 0) < (b.i || 0) || (x.k !== 'n' && (x.i || 0) === (b.i || 0))) break;
    if (x.k === 'n' && (x.i || 0) === (b.i || 0)) n++;
  }
  return n;
};
const line = b =>
  `<div class="bk ${b.k}" data-k="${b.id}" style="--i:${b.i || 0}"><button class="grip" data-a="linemenu" data-id="${b.id}" aria-label="Line options" tabindex="-1">⋮</button>${b.k === 'c' ? `<input type="checkbox" data-chk="${b.id}" ${b.on ? 'checked' : ''} aria-label="Done">` : b.k === 'b' ? '<span class="dotm">•</span>' : b.k === 'n' ? `<span class="dotm">${count(b)}.</span>` : ''}${b.k === 'hr' ? '<hr>' : b.k === 'table' ? `<div class="scroll"><table>${b.rows.map((r, i) => `<tr>${r.map((c, j) => `<t${i ? 'd' : 'h'} contenteditable="plaintext-only" class="ln" data-cell="${b.id},${i},${j}">${deco(c, find)}</t${i ? 'd' : 'h'}>`).join('')}</tr>`).join('')}</table></div>` : `<div class="ln" contenteditable="plaintext-only" role="textbox" aria-label="Line" data-b="${b.id}">${b.k === 'code' ? esc(b.x) : deco(b.x, find)}</div>`}</div>`;
const el = id => document.querySelector(`#doc [data-b="${id}"]`),
  idx = id => E.blocks.findIndex(b => b.id === id);
/** Puts the cursor in a line at a text position (-1 = the end). */
function focus(id, at = -1) {
  const n = el(id) || document.querySelector(`#doc [data-k="${id}"] [data-cell]`);
  if (!n) return;
  n.focus();
  const s = getSelection(),
    r = document.createRange(),
    w = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
  let left = at,
    last = null,
    t;
  if (at >= 0)
    while ((t = w.nextNode())) {
      last = t;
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
function caret(n) {
  const s = getSelection();
  if (!s.rangeCount || !n.contains(s.anchorNode)) return [0, 0];
  const r = s.getRangeAt(0),
    a = r.cloneRange();
  a.selectNodeContents(n);
  a.setEnd(r.startContainer, r.startOffset);
  const x = a.toString().length;
  return [x, x + r.toString().length];
}
const redraw = (id, at) => {
  $('doc').innerHTML = E.blocks.map(line).join('');
  if (id) focus(id, at);
};
const note = force => {
  const t = Date.now();
  if (force || t - (E.noted || 0) > 700) {
    E.hist.push(text());
    if (E.hist.length > 200) E.hist.shift();
    E.redo = [];
  }
  E.noted = force ? 0 : t;
};
function changed() {
  E.dirty = true;
  clearTimeout(timer);
  timer = setTimeout(flush, 900);
}
export function flush() {
  clearTimeout(timer);
  if (!E?.dirty) return;
  E.dirty = false;
  const b = text();
  if (!page(E.id) || b === E.seen) return;
  E.seen = b;
  mutate({ op: 'page.save', page: E.id, set: { body: b } });
}
function step(from, to) {
  if (!E[from].length) return;
  E[to].push(text());
  const old = E.blocks;
  E.blocks = load(E[from].pop());
  const i = E.blocks.findIndex(
    (b, i) =>
      !old[i] ||
      b.x !== old[i].x ||
      b.k !== old[i].k ||
      JSON.stringify(b.rows) !== JSON.stringify(old[i].rows),
  );
  E.noted = 0;
  redraw((E.blocks[i < 0 ? 0 : i] || E.blocks.at(-1)).id);
  changed();
}

export function onInput(t) {
  if (t.id === 'pt') {
    clearTimeout(E.tt);
    E.tt = setTimeout(saveTitle, 1200);
    return true;
  }
  if (t.dataset.prop) {
    const p = page(E.id),
      v = t.value,
      i = +t.dataset.prop;
    clearTimeout(E.pt);
    E.pt = setTimeout(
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
    E.blocks[idx(id)].rows[r][c] = t.textContent.replace(/\n/g, ' ');
    changed();
    return true;
  }
  if (!t.dataset.b) return false;
  const b = E.blocks[idx(t.dataset.b)];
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
        const n = { id: uid(), k: 'p', x: '' };
        E.blocks.splice(idx(b.id) + 1, 0, n);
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
  clearTimeout(E?.tt);
  const p = E && page(E.id),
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
  if (t.dataset?.b && E) {
    const b = E.blocks[idx(t.dataset.b)];
    if (b && b.k !== 'code' && t.isConnected) t.innerHTML = deco(b.x, find);
  }
  if (t.dataset?.cell && E) {
    const [id, r, c] = t.dataset.cell.split(','),
      b = E.blocks[idx(id)];
    if (b && t.isConnected) t.innerHTML = deco(b.rows[r][c], find);
    E.cell = [id, +r, +c];
  }
}
export function onCheck(t) {
  const b = E.blocks[idx(t.dataset.chk)];
  note(true);
  b.on = t.checked;
  changed();
}
const texty = b => b && !['hr', 'table', 'code'].includes(b.k);
export function onKey(e) {
  const t = e.target,
    mod = e.ctrlKey || e.metaKey;
  if (e.isComposing) return false;
  if (t.id === 'pt') {
    if (e.key === 'Enter') {
      e.preventDefault();
      saveTitle();
      E.blocks[0] && focus(E.blocks[0].id, 0);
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
      b = E.blocks[idx(id)];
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
    b = E.blocks[i];
  if (!b) return true;
  const [a, z] = caret(t),
    prev = E.blocks[i - 1],
    next = E.blocks[i + 1];
  if (b.k === 'code') {
    if (e.key === 'Enter' && mod) {
      e.preventDefault();
      note(true);
      const n = { id: uid(), k: 'p', x: '' };
      E.blocks.splice(i + 1, 0, n);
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
    const n = { id: uid(), k: 'bcnq'.includes(b.k) ? b.k : 'p', x: b.x.slice(z), i: b.i || 0 };
    b.x = b.x.slice(0, a);
    E.blocks.splice(i + 1, 0, n);
    changed();
    redraw(n.id, 0);
  } else if (e.key === 'Backspace' && a === 0 && z === 0) {
    e.preventDefault();
    note(true);
    if (b.i) b.i--;
    else if (b.k !== 'p') b.k = 'p';
    else if (prev?.k === 'hr') E.blocks.splice(i - 1, 1);
    else if (texty(prev)) {
      const at = prev.x.length;
      prev.x += b.x;
      E.blocks.splice(i, 1);
      changed();
      return (redraw(prev.id, at), true);
    } else if (!b.x && prev) {
      E.blocks.splice(i, 1);
      changed();
      return (redraw(prev.id), true);
    }
    changed();
    redraw(b.id, 0);
  } else if (e.key === 'Delete' && a === b.x.length && a === z && texty(next)) {
    e.preventDefault();
    note(true);
    b.x += next.x;
    E.blocks.splice(i + 1, 1);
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
      for (let j = i + (up ? -1 : 1); E.blocks[j]; j += up ? -1 : 1)
        if (E.blocks[j].k !== 'hr') {
          e.preventDefault();
          focus(E.blocks[j].id, Math.min(a, E.blocks[j].x.length));
          break;
        }
    }
  }
  return true;
}
const move = (i, d) => {
  if (!E.blocks[i + d]) return;
  note(true);
  [E.blocks[i], E.blocks[i + d]] = [E.blocks[i + d], E.blocks[i]];
  changed();
};
async function addFiles(files, id) {
  if (S.drive !== 'on') return C.toast('Connect Google Drive in Settings to add images and files');
  const pid = E.id;
  for (const f of files) {
    C.toast(`Uploading ${f.name || 'image'}…`);
    try {
      const u = await upload(f, f.name, pid);
      if (E?.id !== pid) return;
      note(true);
      const n = { id: uid(), k: 'p', x: `${u.image ? '!' : ''}[${u.name.replace(/[[\]]/g, '')}](${u.url})` },
        i = idx(id),
        b = E.blocks[i];
      b && b.k === 'p' && !b.x ? (E.blocks[i] = n) : E.blocks.splice(i < 0 ? E.blocks.length : i + 1, 0, n);
      id = n.id;
      changed();
      redraw();
      C.toast('Added');
    } catch (e) {
      return C.toast(e.message);
    }
  }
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
    b = E.blocks[idx(t.dataset.b)];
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
  if (rest) texty(last) ? (last.x += rest) : add.push({ id: uid(), k: 'p', x: rest });
  E.blocks.splice(idx(b.id) + 1, 0, ...add);
  changed();
  const end = add.at(-1) || b;
  redraw(end.id, end.x.length - rest.length);
}
export function onDrop(e) {
  if (!e.dataTransfer?.files.length || !$('doc')) return;
  e.preventDefault();
  addFiles([...e.dataTransfer.files], e.target.closest?.('[data-k]')?.dataset.k);
}

/* ---- line menu ---- */
let M = null;
export const closeMenu = () => {
  if ($('lm')) $('lm').hidden = true;
  M = null;
};
function lineMenu(id, typed, linkOnly) {
  const b = E.blocks[idx(id)],
    n = document.querySelector(`#doc [data-k="${id}"]`).getBoundingClientRect(),
    m = $('lm');
  M = { id, typed, linkOnly };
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
          .filter(x => x.id !== E.id)
          .sort((a, b) => a.title.localeCompare(b.title))
          .map(x => `<option value="${x.id}">${esc(x.title)}</option>`)
          .join('')}</select>`);
  m.hidden = false;
  m.style.left = Math.max(8, Math.min(n.left + 20, innerWidth - 290)) + 'px';
  const h = m.offsetHeight;
  m.style.top = (n.bottom + h + 8 < innerHeight ? n.bottom + 4 : Math.max(8, n.top - h - 4)) + 'px';
}
const untype = b => {
  if (M?.typed && !M.linkOnly) b.x = b.x.replace(/\/$/, '');
};
export function linkPick(pid) {
  const x = page(pid),
    b = E.blocks[idx(M.id)];
  note(true);
  untype(b);
  const s = `[[${x.title}${S.pages.filter(p => norm(p.title) === norm(x.title)).length > 1 ? '|' + x.id : ''}]]`;
  const at = M.linkOnly ? b.x.lastIndexOf('[[') : -1;
  b.x = at >= 0 ? b.x.slice(0, at) + s + b.x.slice(at + 2) : b.x + (b.x && !/\s$/.test(b.x) ? ' ' : '') + s;
  closeMenu();
  changed();
  redraw(b.id);
}
function pick(k) {
  const id = M.id,
    i = idx(id),
    b = E.blocks[i],
    cell = E.cell?.[0] === id ? E.cell : [id, b.rows?.length - 1, (b.rows?.[0].length || 1) - 1];
  note(true);
  untype(b);
  closeMenu();
  let to = id;
  const w = () => b.rows[0].length;
  if (k === 'up' || k === 'down') {
    E.hist.pop();
    move(i, k === 'up' ? -1 : 1);
  } else if (k === 'del') {
    E.blocks.splice(i, 1);
    if (!E.blocks.length) E.blocks.push({ id: uid(), k: 'p', x: '' });
    to = (E.blocks[i] || E.blocks[i - 1]).id;
  } else if (k === 'copy') {
    navigator.clipboard?.writeText(format([b])).then(
      () => C.toast('Copied'),
      () => {},
    );
    return;
  } else if (k === 'task') {
    const t = plain(b.x);
    if (!t) return;
    const p = page(E.id),
      nid = C.uid();
    mutate({
      op: 'task.save',
      task: nid,
      set: {
        title: t.slice(0, 500),
        project_id: place(p).project?.id || 'inbox',
        notes: `From the page “${p.title}”`,
      },
    });
    C.toast('Task created', () => mutate({ op: 'task.delete', task: nid }));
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
        ? { id: uid(), k, x: '' }
        : {
            id: uid(),
            k,
            x: '',
            rows: [
              ['', ''],
              ['', ''],
              ['', ''],
            ],
          };
    !b.x && b.k === 'p' ? E.blocks.splice(i, 1, n) : E.blocks.splice(i + 1, 0, n);
    const j = idx(n.id);
    if (!E.blocks[j + 1]) E.blocks.push({ id: uid(), k: 'p', x: '' });
    to = k === 'hr' ? E.blocks[j + 1].id : n.id;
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
      E.blocks.splice(i + 1, 0, ...L.map(x => ({ id: uid(), k, x })));
    }
    b.k = k;
    if (k === 'c') b.on = false;
  }
  changed();
  redraw(to);
}

/* ---- buttons and forms ---- */
const themeList = () => [...S.themes.map(t => [t.id, t.name]), ['', 'Unsorted']],
  close = '<button type="button" data-a="close">Close</button>';
const box = (form, data, title, body, end = '<button class="btn main">Save</button>') => {
  C.panel(
    `<form data-form="${form}" ${data}><div class="top"><span>${title}</span>${close}</div><div class="f">${body}</div><div class="end">${end}</div></form>`,
  );
};
function themeBox(id) {
  const t = id && S.themes.find(x => x.id === id);
  box(
    'theme',
    `data-id="${id || ''}"`,
    t ? 'Edit theme' : 'New theme',
    `<label class="w">Name<input id="hn" required value="${esc(t?.name)}"></label><label>Icon<select id="hi">${C.options(
      Object.keys(IC).map(k => [k, k[0].toUpperCase() + k.slice(1)]),
      t?.icon || 'folder',
    )}</select></label><label>Colour<select id="hc">${C.options(
      C.COLORS.map((n, i) => [i, n]),
      t?.color ?? S.themes.length % 6,
    )}</select></label>`,
    `<button class="btn main">Save</button>${t ? '<button type="button" class="btn danger" data-a="deltheme">Delete</button>' : ''}`,
  );
  if (!t) $('hn').focus();
}
export const actions = {
  newtheme: () => themeBox(),
  edittheme: d => themeBox(d.id),
  fold: d => {
    const a = C.prefs.lib.shut,
      i = a.indexOf(d.id);
    i < 0 ? a.push(d.id) : a.splice(i, 1);
    C.keepPrefs();
    $('lg').innerHTML = groups();
  },
  deltheme: () => {
    const id = $('panel').querySelector('form').dataset.id,
      back = [['themes', S.themes.find(t => t.id === id)]];
    $('panel').close();
    mutate({ op: 'theme.delete', theme: id });
    C.go('pages');
    C.toast('Theme deleted. Its pages are now unsorted.', () =>
      mutate({ op: 'theme.restore', theme: id, back }),
    );
  },
  newpage: d => {
    const par = d.parent && page(d.parent),
      where = d.place || '',
      w =
        where[0] === 'i'
          ? S.initiatives.find(x => x.id === where.slice(2))
          : S.projects.find(x => x.id === where.slice(2)),
      n = norm(w?.name || ''),
      guess = /trip|travel|viage/.test(n)
        ? 'trip'
        : /people|pessoa|friend|amig|relac/.test(n)
          ? 'person'
          : 'blank';
    box(
      'page',
      `data-parent="${d.parent || ''}"`,
      par ? 'New subpage of ' + esc(par.title) : 'New page',
      `<label class="w">Title<input id="nn" required></label><label>Start from<select id="nt">${C.options([...Object.entries(TPL).map(([k, v]) => [k, v[0]]), ...S.pages.filter(p => p.tags.some(t => /^(template|modelo)$/i.test(t))).map(p => ['p:' + p.id, 'Template: ' + p.title])], par ? 'blank' : guess)}</select></label>${par ? '' : `<label>Belongs to<select id="nh">${placeOptions(where)}</select></label>`}`,
      '<button class="btn main">Create</button>',
    );
    $('nn').focus();
  },
  docend: () => {
    const l = E.blocks.at(-1);
    if (l && texty(l) && !l.x) return focus(l.id);
    note(true);
    const n = { id: uid(), k: 'p', x: '' };
    E.blocks.push(n);
    redraw(n.id, 0);
  },
  linemenu: d => (M?.id === d.id ? closeMenu() : lineMenu(d.id)),
  linepick: d => pick(d.id),
  pin: () => {
    const p = page(E.id);
    mutate({ op: 'page.save', page: p.id, set: { pinned: p.pinned ? 0 : 1 } });
    C.draw();
    C.redrawPage();
  },
  newprop: () =>
    box(
      'prop',
      '',
      'Add a field',
      '<label class="w">Name<input id="fn" required placeholder="Status, Address, Rating"></label>',
    ),
  openurl: d => window.open(d.id, '_blank', 'noopener,noreferrer'),
  openfile: d => window.open(d.id, '_blank', 'noopener'),
  organise: () => {
    const p = page(E.id),
      mine = new Set(family(S, p.id).map(x => x.id));
    box(
      'organise',
      '',
      'Organise page',
      `<label>Belongs to<select id="oh">${placeOptions(code(p))}</select></label><label>Inside page<select id="oa">${C.options(
        [
          ['', 'None'],
          ...S.pages
            .filter(x => !mine.has(x.id))
            .sort((a, b) => a.title.localeCompare(b.title))
            .map(x => [x.id, x.title]),
        ],
        p.parent_id,
      )}</select></label><p class="w soft">A page inside another page moves with it, so “Belongs to” is then ignored.</p>${S.themes.length ? `<label class="w">Theme<select id="op">${C.options(themeList(), p.theme_id)}</select></label>` : ''}<label class="w">Tags, separated by commas<input id="ot" value="${esc(p.tags.join(', '))}"></label>${p.props.length ? `<p class="w soft">Fields: clear a name to remove the field.</p>${p.props.map((x, i) => `<label class="w"><input data-pname="${i}" value="${esc(x[0])}" aria-label="Field name"></label>`).join('')}` : ''}`,
    );
  },
  pagemore: () =>
    C.panel(
      `<div class="top"><span>${esc(page(E.id).title)}</span>${close}</div><div class="end"><button class="btn" data-a="history">Earlier versions</button><button class="btn" data-a="dup">Duplicate</button><button class="btn" data-a="copypage">Copy as text</button><button class="btn danger" data-a="delpage">Delete page</button></div><div id="vers"></div>`,
    ),
  history: async () => {
    flush();
    $('vers').textContent = 'Loading…';
    try {
      const v = await ask('versions?page=' + E.id);
      $('vers').innerHTML =
        v
          .map(
            x =>
              `<div class="cm"><b>${new Date(x.at).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' })}</b> <small>${x.size} characters${x.reason ? ', ' + esc(x.reason) : ''}</small><br><button class="btn" data-a="usever" data-id="${x.id}">Use this version</button></div>`,
          )
          .join('') ||
        '<p class="soft" style="padding-top:14px">No earlier versions yet. They are kept as you edit.</p>';
    } catch (e) {
      $('vers').textContent = e.message;
    }
  },
  usever: async d => {
    try {
      const [v] = await ask('version?id=' + d.id);
      note(true);
      E.blocks = load(v.body);
      $('panel').close();
      redraw();
      changed();
      flush();
      C.toast('Earlier version is back. The one you had is kept too.');
    } catch (e) {
      C.toast(e.message);
    }
  },
  dup: () => {
    flush();
    const p = page(E.id),
      id = C.uid();
    $('panel').close();
    mutate({
      op: 'page.save',
      page: id,
      set: {
        title: p.title + ' (copy)',
        body: bodies.get(p.id)?.body || '',
        theme_id: p.theme_id,
        parent_id: p.parent_id,
        project_id: p.project_id,
        initiative_id: p.initiative_id,
        tags: p.tags,
        props: p.props,
      },
    });
    C.go('n-' + id);
  },
  copypage: () =>
    navigator.clipboard.writeText(`# ${page(E.id).title}\n\n${text()}`).then(
      () => {
        $('panel').close();
        C.toast('Copied');
      },
      () => C.toast('This browser blocked copying'),
    ),
  delpage: () => {
    const p = page(E.id),
      back = family(S, p.id).map(x => ['pages', x]);
    $('panel').close();
    E.dirty = false;
    E = null;
    mutate({ op: 'page.delete', page: p.id });
    C.go(p.parent_id ? 'n-' + p.parent_id : 'pages');
    C.toast(back.length > 1 ? `Deleted with ${back.length - 1} subpages` : 'Page deleted', () => {
      mutate({ op: 'page.restore', page: p.id, back });
      C.go('n-' + p.id);
    });
  },
};
export const forms = {
  theme: f => {
    const id = f.dataset.id || C.uid();
    $('panel').close();
    mutate({
      op: 'theme.save',
      theme: id,
      set: { name: $('hn').value.trim(), icon: $('hi').value, color: +$('hc').value },
    });
    C.go('t-' + id);
  },
  page: f => {
    const t = $('nt').value,
      src = t.startsWith('p:') && page(t.slice(2)),
      id = C.uid(),
      par = f.dataset.parent;
    mutate({
      op: 'page.save',
      page: id,
      set: {
        title:
          $('nn')
            .value.replace(/[[\]|]/g, ' ')
            .trim() || 'Untitled',
        body: src ? bodies.get(src.id)?.body || '' : TPL[t][2],
        props: src ? src.props.map(x => [x[0], '']) : TPL[t][1].map(x => [x, '']),
        ...(par ? { parent_id: par } : pair($('nh').value)),
      },
    });
    $('panel').close();
    C.go('n-' + id);
    if (E?.blocks[0]) focus(E.blocks[0].id, 0);
  },
  prop: () => {
    const p = page(E.id),
      n = $('fn').value.trim();
    if (p.props.some(x => norm(x[0]) === norm(n))) return C.toast('This page already has that field');
    mutate({ op: 'page.save', page: p.id, set: { props: [...p.props, [n, '']] } });
    $('panel').close();
    $('prop' + p.props.length)?.focus();
  },
  organise: () => {
    const p = page(E.id),
      names = [...document.querySelectorAll('[data-pname]')].map(x => x.value.trim());
    mutate({
      op: 'page.save',
      page: p.id,
      set: {
        ...($('oa').value
          ? { parent_id: $('oa').value }
          : { parent_id: '', ...($('op') ? { theme_id: $('op').value } : {}), ...pair($('oh').value) }),
        tags: [
          ...new Set(
            $('ot')
              .value.split(',')
              .map(x => x.trim())
              .filter(Boolean),
          ),
        ],
        ...(names.length ? { props: p.props.map((x, i) => [names[i], x[1]]).filter(x => x[0]) } : {}),
      },
    });
    $('panel').close();
    C.redrawPage();
  },
  ptask: () => {
    const p = page(E.id),
      r = parseQuick($('ptq').value, C.today(), S.projects);
    if (!r.title) return;
    $('ptq').value = '';
    mutate({
      op: 'task.save',
      task: C.uid(),
      set: { ...r, project_id: r.project_id || place(p).project?.id },
    });
    $('pside').innerHTML = side(p);
    $('ptq').focus();
  },
};

/* ---- knowledge project → pages ---- */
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
      id = C.uid(),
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
