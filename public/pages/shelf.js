// Lists of pages: shelves and the older library of themes.
import { esc, norm } from '../core.js';
import { S } from '../store.js';
import { app } from './context.js';
import { icon } from './icons.js';
import { inside, page, place, search, theme } from './lookup.js';

/** The pages of one initiative or project, as cards, with a button to add one. */
export const shelf = where => {
  const a = inside(where);
  return `<section class="grp"><h2 class="hb">Pages <small>${a.length || ''}</small><button data-a="newpage" data-place="${where}">New page</button></h2>${a.length ? `<div class="pcs all">${a.map(card).join('')}</div>` : '<div class="list"><p class="empty">No pages here yet. Use them for links, plans and notes.</p></div>'}</section>`;
};

export const tags = t =>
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
  const L = (app.prefs.lib ||= { by: 'place', shut: [] }),
    th = only ? theme(only) : null;
  if (!L.v2) {
    L.v2 = 1;
    L.by = 'place';
  }
  return `<div class="head"><h1>${th ? esc(th.name) : 'Pages'}</h1><div class="tools">${th ? `<button class="btn" data-a="edittheme" data-id="${th.id}">Edit theme</button>` : ''}<button class="btn main" data-a="newpage" ${th ? `data-theme="${th.id}"` : ''}>New page</button></div></div><div class="ptools"><input id="lq" autocomplete="off" aria-label="Filter pages" placeholder="Filter by title, tag, field or text" value="${esc(app.libq || '')}">${th ? '' : `<select id="lby" aria-label="Group by">${app.options([['place', 'By initiative'], ...(S.themes.length ? [['theme', 'By theme']] : []), ['status', 'By status'], ['tag', 'By tag'], ['recent', 'Recently edited']], L.by)}</select>`}</div><div id="lg">${groups(only)}</div>`;
}

export function groups(only) {
  const L = app.prefs.lib,
    q = norm(app.libq || '').trim(),
    hit = q ? new Set(search(q)) : null,
    by = only ? 'theme' : L.by,
    all = S.pages
      .filter(p => (!hit || hit.has(p)) && (!only || p.theme_id === only))
      .sort((a, b) => a.sort - b.sort);
  let g;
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
        return `<section class="th" style="--c:${app.DARK[x.c]}"><div class="thh ${shut ? 'shut' : ''}">${icon(x.i)}<h2><button data-a="fold" data-id="${esc(x.k)}" aria-expanded="${!shut}">${esc(x.t)} <small>${x.n ?? x.a.length}</small></button></h2>${x.go || (x.id && !only) ? `<button data-a="go" data-id="${x.go || 't-' + x.id}">Open</button>` : ''}${x.add ? `<button data-a="newpage" data-place="${x.add}" aria-label="New page in ${esc(x.t)}">Add</button>` : ''}${x.id ? `<button data-a="newpage" data-theme="${x.id}" aria-label="New page in ${esc(x.t)}">Add</button>` : ''}</div>${shut ? '' : x.parts ? x.parts.map(([n, to, a]) => `${n ? `<h3 class="sub"><button data-a="go" data-id="${to}">${esc(n)}</button></h3>` : ''}<div class="pcs">${a.map(card).join('')}</div>`).join('') || '<div class="pcs"><p class="empty">No pages here yet.</p></div>' : `<div class="pcs">${x.a.map(card).join('') || '<p class="empty">No pages here yet.</p>'}</div>`}</section>`;
      })
      .join('') ||
    `<div class="list"><p class="empty">${q ? 'No pages match.' : 'No pages yet. Create one, or bring your Notion pages in from Settings.'}</p></div>`
  );
}
