// The frame around every screen: sidebar, tabs, quick add and moving between addresses.
import { lib } from '../app.js';
import { PRIORITY, addDays, describeRepeat, esc, isOpen, parseQuick } from '../core.js';
import * as PG from '../pages/index.js';
import * as SB from '../side.js';
import { S, net, refresh, waiting } from '../store.js';
import { $, options, wide } from './dom.js';
import { branches, day, live, nice, project, today } from './lookup.js';
import { ui } from './state.js';
import { openTask } from './task-panel.js';
import { initiativeNode } from './tree.js';
import { initiativeView, projectView, viewNamed } from './views.js';

export function draw() {
  const root = $('root');
  if (!S || net.signedOut) {
    root.innerHTML = `<main class="login"><h1>Hub</h1><p>${net.signedOut ? 'Your tasks, projects and calendar in one private place.' : net.online ? 'Loading…' : 'Connect to the internet to open the hub for the first time.'}</p>${net.signedOut ? `<a class="btn main" href="/auth/login?next=${encodeURIComponent('/' + location.hash)}">Sign in with Google</a>${waiting() ? `<p>${waiting()} changes are waiting and will be sent after you sign in.</p>` : ''}` : ''}</main>`;
    return;
  }
  if (!$('main'))
    root.innerHTML = `<nav id="side" aria-label="Sections"></nav>${SB.grab}<div id="main"><div id="add"><form data-form="quick"><button type="button" id="burger" data-a="nav" aria-label="Open sidebar">☰</button><input id="q" autocomplete="off" aria-label="Quick add"><select id="qp" aria-label="Project"></select><select id="qk" aria-label="Type"><option value="">Task</option><option value="e">Event</option></select><button class="btn main">Add</button></form><div id="hint"></div></div><main id="view"></main></div><nav id="tabs" aria-label="Main"></nav>`;
  const cur = id => (ui.route === id ? 'aria-current="page"' : ''),
    n = f => S.tasks.filter(t => isOpen(t) && f(t)).length,
    t0 = today();
  const soon = addDays(t0, 7),
    NAV = [
      ['today', 'Today', n(t => day(t) && day(t) <= t0), 'today'],
      ['upcoming', 'Upcoming', n(t => day(t) > t0 && day(t) <= soon), 'next'],
      ['tree', 'Overview', '', 'tree'],
      ['calendar', 'Calendar', '', 'calendar'],
    ];
  const top = $('side').scrollTop;
  SB.width();
  $('side').innerHTML =
    `<div class="sh"><button class="find" data-a="menu">${PG.icon('search')}<span>Search</span><kbd>Ctrl K</kbd></button><button class="fold" data-a="hideside" aria-label="Hide sidebar" title="Hide sidebar (Ctrl \\)">${PG.icon('panel')}</button></div><div class="nav">${NAV.map(([id, l, c, ic]) => `<button data-a="go" data-id="${id}" ${cur(id)}>${PG.icon(ic)}<span>${l}</span><small>${c || ''}</small></button>`).join('')}<button data-a="go" data-id="journey" ${cur('journey')}>${PG.icon('road')}<span>Journey</span></button></div><div class="map">${branches()
      .map(([i, ps]) => initiativeNode(i, ps, 's'))
      .join(
        '',
      )}</div><div class="nav foot"><button data-a="newinit">${PG.icon('plus')}<span>New initiative</span></button><button data-a="go" data-id="settings" ${cur('settings')}>${PG.icon('gear')}<span>Settings</span></button></div>`;
  $('side').scrollTop = top;
  $('tabs').innerHTML =
    NAV.map(
      ([id, l, , ic]) =>
        `<button data-a="go" data-id="${id}" ${cur(id)}>${PG.icon(ic)}<span>${l}</span></button>`,
    ).join('') + `<button data-a="menu">${PG.icon('search')}<span>Search</span></button>`;
  $('burger').hidden = wide() && !SB.hidden();
  const here = ui.route.startsWith('p-') ? project(ui.route.slice(2)) : null,
    pick = $('qp').dataset.for === ui.route ? $('qp').value : here?.id || 'inbox';
  $('q').placeholder =
    ui.route === 'calendar'
      ? 'Add an event, like “Dinner fri 20:00”'
      : here && here.id !== 'inbox'
        ? `Add a task to ${here.name}`
        : 'Add a task, like “Pay rent every 5th 18:00”';
  $('qp').innerHTML =
    options([['inbox', 'No project']], pick) +
    branches()
      .map(([i, ps]) => {
        const a = ps.filter(p => p.id !== 'inbox');
        return a.length
          ? `<optgroup label="${esc(i ? i.name : 'Not sorted yet')}">${options(
              a.map(p => [p.id, p.name]),
              pick,
            )}</optgroup>`
          : '';
      })
      .join('');
  // Every way of arriving at a screen, Back included, starts with the type that fits it.
  if ($('qp').dataset.for !== ui.route) $('qk').value = ui.route === 'calendar' ? 'e' : '';
  $('qp').dataset.for = ui.route;
  $('qp').hidden = ui.route === 'calendar';
  if (ui.route.startsWith('n-') && PG.isEditing(ui.route.slice(2))) {
    hint();
    return PG.update();
  }
  const a = document.activeElement,
    keep = a?.id && $('view').contains(a) ? [a.id, a.value] : null,
    scroll = $('main').scrollTop,
    inner = [...$('view').querySelectorAll('[data-keep]')].map(e => [e.dataset.keep, e.scrollTop, e.open]);
  $('view').innerHTML =
    `${net.problem && waiting() ? `<div class="bar"><span><b>${waiting()} change${waiting() === 1 ? '' : 's'} not saved to the server yet:</b> ${esc(net.problem)} They are kept on this device and the hub keeps trying.</span><button class="btn" data-a="retry">Try now</button></div>` : ''}${!net.online || (waiting() && !net.online) ? `<div class="bar"><span>Offline.${waiting() ? ` ${waiting()} change${waiting() === 1 ? '' : 's'} will be sent when you reconnect.` : ' You can keep working.'}</span></div>` : ''}${ui.route.startsWith('p-') ? projectView(ui.route.slice(2)) : ui.route.startsWith('i-') ? initiativeView(ui.route.slice(2)) : ui.route.startsWith('n-') ? PG.view(ui.route.slice(2)) : ui.route.startsWith('t-') ? PG.library(ui.route.slice(2)) : (viewNamed(ui.route) || viewNamed('today'))()}`;
  if (keep && $(keep[0])) {
    $(keep[0]).value = keep[1];
    $(keep[0]).focus();
  }
  $('main').scrollTop = scroll;
  // So does a list that scrolls by itself, and a group that was opened stays open, while they show the same thing.
  for (const [k, y, open] of inner) {
    const e = $('view').querySelector(`[data-keep="${k}"]`);
    if (!e) continue;
    if (open !== undefined) e.open = open;
    e.scrollTop = y;
  }
  hint();
}

export function hint() {
  const v = $('q')?.value.trim();
  if (!$('hint')) return;
  if (!v) {
    $('hint').textContent = '';
    return;
  }
  const r = parseQuick(v, today(), live()),
    ev = $('qk').value;
  $('hint').textContent = [
    r.title || '…',
    (r.due_date || ev || ui.route === 'today') && (ev ? '' : 'Deadline ') + (nice(r.due_date) || 'Today'),
    r.due_time || (ev ? 'all day' : ''),
    describeRepeat(r.repeat),
    !ev && r.project_id && project(r.project_id).name,
    !ev && r.priority && PRIORITY.find(p => p[0] === r.priority)[1],
    !ev && r.labels.map(l => '@' + l).join(' '),
  ]
    .filter(Boolean)
    .join(' · ');
}

const MOVED = { tasks: 'tree', projects: 'tree', pages: 'tree' }; // screens that became part of the overview

export function go(to, replace) {
  to = MOVED[to] || to;
  PG.flush();
  PG.closeMenu();
  if (to !== ui.route) lib.libq = '';
  ui.route = to;
  ui.selected = '';
  $('root').classList.remove('nav');
  if (location.hash.slice(1) !== to) history[replace ? 'replaceState' : 'pushState'](null, '', '#' + to);
  if (to === 'settings') ui.setup = null;
  draw();
  if ($('main')) $('main').scrollTop = 0;
}

export function fromHash() {
  PG.flush();
  PG.closeMenu();
  const h = decodeURIComponent(location.hash.slice(1));
  // These open something on top of a screen, so they wait for the first data (see the end of app.js).
  if (!S && (h.startsWith('task-') || h === 'new')) return draw();
  if (h.startsWith('task-')) {
    go('today', true);
    return openTask(h.slice(5));
  }
  if (h === 'new') {
    go('today', true);
    return $('q')?.focus();
  }
  ui.route = MOVED[h] || (viewNamed(h) || /^[pint]-/.test(h) ? h : 'today');
  draw();
  if (S && h.startsWith('n-') && !S.pages.some(p => p.id === h.slice(2))) refresh();
}
