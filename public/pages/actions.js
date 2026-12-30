// Buttons and forms of pages and themes.
import { esc, norm, parseQuick } from '../core.js';
import { family } from '../local-changes.js';
import { S, ask, bodies, mutate } from '../store.js';
import { $ } from '../ui/dom.js';
import { app } from './context.js';
import { blockId, changed, editor, flush, focus, load, note, redraw, text, texty } from './editor.js';
import { IC } from './icons.js';
import { closeMenu, lineMenu, pick } from './line-menu.js';
import { code, page, pair, place, placeOptions } from './lookup.js';
import { groups } from './shelf.js';
import { side } from './view.js';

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

const themeList = () => [...S.themes.map(t => [t.id, t.name]), ['', 'Unsorted']];

const close = '<button type="button" data-a="close">Close</button>';

const box = (form, data, title, body, end = '<button class="btn main">Save</button>') => {
  app.panel(
    `<form data-form="${form}" ${data}><div class="top"><span>${title}</span>${close}</div><div class="f">${body}</div><div class="end">${end}</div></form>`,
  );
};

function themeBox(id) {
  const t = id && S.themes.find(x => x.id === id);
  box(
    'theme',
    `data-id="${id || ''}"`,
    t ? 'Edit theme' : 'New theme',
    `<label class="w">Name<input id="hn" required value="${esc(t?.name)}"></label><label>Icon<select id="hi">${app.options(
      Object.keys(IC).map(k => [k, k[0].toUpperCase() + k.slice(1)]),
      t?.icon || 'folder',
    )}</select></label><label>Colour<select id="hc">${app.options(
      app.COLORS.map((n, i) => [i, n]),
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
    const a = app.prefs.lib.shut,
      i = a.indexOf(d.id);
    i < 0 ? a.push(d.id) : a.splice(i, 1);
    app.keepPrefs();
    $('lg').innerHTML = groups();
  },
  deltheme: () => {
    const id = $('panel').querySelector('form').dataset.id,
      back = [['themes', S.themes.find(t => t.id === id)]];
    $('panel').close();
    mutate({ op: 'theme.delete', theme: id });
    app.go('pages');
    app.toast('Theme deleted. Its pages are now unsorted.', () =>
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
      `<label class="w">Title<input id="nn" required></label><label>Start from<select id="nt">${app.options([...Object.entries(TPL).map(([k, v]) => [k, v[0]]), ...S.pages.filter(p => p.tags.some(t => /^(template|modelo)$/i.test(t))).map(p => ['p:' + p.id, 'Template: ' + p.title])], par ? 'blank' : guess)}</select></label>${par ? '' : `<label>Belongs to<select id="nh">${placeOptions(where)}</select></label>`}`,
      '<button class="btn main">Create</button>',
    );
    $('nn').focus();
  },
  docend: () => {
    const l = editor.page.blocks.at(-1);
    if (l && texty(l) && !l.x) return focus(l.id);
    note(true);
    const n = { id: blockId(), k: 'p', x: '' };
    editor.page.blocks.push(n);
    redraw(n.id, 0);
  },
  linemenu: d => (editor.menu?.id === d.id ? closeMenu() : lineMenu(d.id)),
  linepick: d => pick(d.id),
  pin: () => {
    const p = page(editor.page.id);
    mutate({ op: 'page.save', page: p.id, set: { pinned: p.pinned ? 0 : 1 } });
    app.draw();
    app.redrawPage();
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
    const p = page(editor.page.id),
      mine = new Set(family(S, p.id).map(x => x.id));
    box(
      'organise',
      '',
      'Organise page',
      `<label>Belongs to<select id="oh">${placeOptions(code(p))}</select></label><label>Inside page<select id="oa">${app.options(
        [
          ['', 'None'],
          ...S.pages
            .filter(x => !mine.has(x.id))
            .sort((a, b) => a.title.localeCompare(b.title))
            .map(x => [x.id, x.title]),
        ],
        p.parent_id,
      )}</select></label><p class="w soft">A page inside another page moves with it, so “Belongs to” is then ignored.</p>${S.themes.length ? `<label class="w">Theme<select id="op">${app.options(themeList(), p.theme_id)}</select></label>` : ''}<label class="w">Tags, separated by commas<input id="ot" value="${esc(p.tags.join(', '))}"></label>${p.props.length ? `<p class="w soft">Fields: clear a name to remove the field.</p>${p.props.map((x, i) => `<label class="w"><input data-pname="${i}" value="${esc(x[0])}" aria-label="Field name"></label>`).join('')}` : ''}`,
    );
  },
  pagemore: () =>
    app.panel(
      `<div class="top"><span>${esc(page(editor.page.id).title)}</span>${close}</div><div class="end"><button class="btn" data-a="history">Earlier versions</button><button class="btn" data-a="dup">Duplicate</button><button class="btn" data-a="copypage">Copy as text</button><button class="btn danger" data-a="delpage">Delete page</button></div><div id="vers"></div>`,
    ),
  history: async () => {
    flush();
    $('vers').textContent = 'Loading…';
    try {
      const v = await ask('versions?page=' + editor.page.id);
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
      editor.page.blocks = load(v.body);
      $('panel').close();
      redraw();
      changed();
      flush();
      app.toast('Earlier version is back. The one you had is kept too.');
    } catch (e) {
      app.toast(e.message);
    }
  },
  dup: () => {
    flush();
    const p = page(editor.page.id),
      id = app.uid();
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
    app.go('n-' + id);
  },
  copypage: () =>
    navigator.clipboard.writeText(`# ${page(editor.page.id).title}\n\n${text()}`).then(
      () => {
        $('panel').close();
        app.toast('Copied');
      },
      () => app.toast('This browser blocked copying'),
    ),
  delpage: () => {
    const p = page(editor.page.id),
      back = family(S, p.id).map(x => ['pages', x]);
    $('panel').close();
    editor.page.dirty = false;
    editor.page = null;
    mutate({ op: 'page.delete', page: p.id });
    app.go(p.parent_id ? 'n-' + p.parent_id : 'pages');
    app.toast(back.length > 1 ? `Deleted with ${back.length - 1} subpages` : 'Page deleted', () => {
      mutate({ op: 'page.restore', page: p.id, back });
      app.go('n-' + p.id);
    });
  },
};

export const forms = {
  theme: f => {
    const id = f.dataset.id || app.uid();
    $('panel').close();
    mutate({
      op: 'theme.save',
      theme: id,
      set: { name: $('hn').value.trim(), icon: $('hi').value, color: +$('hc').value },
    });
    app.go('t-' + id);
  },
  page: f => {
    const t = $('nt').value,
      src = t.startsWith('p:') && page(t.slice(2)),
      id = app.uid(),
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
    app.go('n-' + id);
    if (editor.page?.blocks[0]) focus(editor.page.blocks[0].id, 0);
  },
  prop: () => {
    const p = page(editor.page.id),
      n = $('fn').value.trim();
    if (p.props.some(x => norm(x[0]) === norm(n))) return app.toast('This page already has that field');
    mutate({ op: 'page.save', page: p.id, set: { props: [...p.props, [n, '']] } });
    $('panel').close();
    $('prop' + p.props.length)?.focus();
  },
  organise: () => {
    const p = page(editor.page.id),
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
    app.redrawPage();
  },
  ptask: () => {
    const p = page(editor.page.id),
      r = parseQuick($('ptq').value, app.today(), S.projects);
    if (!r.title) return $('ptq').focus();
    $('ptq').value = '';
    mutate({
      op: 'task.save',
      task: app.uid(),
      set: { ...r, project_id: r.project_id || place(p).project?.id },
    });
    $('pside').innerHTML = side(p);
    $('ptq').focus();
  },
};
