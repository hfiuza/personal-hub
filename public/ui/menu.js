// The command menu (Ctrl K) and the list of shortcuts.
import { STATUS, esc, isOpen, norm } from '../core.js';
import * as PG from '../pages/index.js';
import { S, ask } from '../store.js';
import { $, panel } from './dom.js';
import { eventActions, openEvent } from './event-panel.js';
import { go } from './frame.js';
import { evDay, nice, plainTitle, project, ref, taskBy } from './lookup.js';
import { ui } from './state.js';
import { openThing } from './structure-panel.js';
import { complete, saveTask, skip } from './task-changes.js';
import { openTask } from './task-panel.js';

export const found = { options: [], at: 0, extra: [] };

export function openMenu() {
  $('menu').innerHTML =
    '<input id="mq" autocomplete="off" placeholder="Search or type a command" aria-label="Search or type a command"><div class="opts" role="listbox"></div>';
  found.extra = [];
  $('menu').showModal();
  fillMenu();
}

let doneTimer;

function fillMenu() {
  const q = norm($('mq').value).trim(),
    hit = s => q.split(' ').every(w => norm(s).includes(w)),
    t = taskBy(ui.selected);
  const cmds = [
    ...(t
      ? [
          [`Complete ${ref(t)}`, () => complete(t.id), 'E'],
          ...(t.repeat && isOpen(t) ? [[`Skip ${ref(t)} this time`, () => skip(t.id)]] : []),
          ...STATUS.filter(s => s[0] !== 'done').map(s => [
            `Set ${ref(t)} to ${s[1]}`,
            () => saveTask(t.id, { status: s[0] }, s[1]),
          ]),
        ]
      : []),
    [
      'New task',
      () => {
        $('q').focus();
      },
      'C',
    ],
    ['New event', () => openEvent()],
    ['New page', () => PG.actions.newpage({})],
    ['New project', () => openThing('project')],
    ['New initiative', () => openThing('initiative')],
    ...[
      ['today', 'Today', 'G T'],
      ['upcoming', 'Upcoming', 'G U'],
      ['tree', 'Overview', 'G O'],
      ['calendar', 'Calendar', 'G C'],
      ['journey', 'Journey', 'G J'],
      ['settings', 'Settings', 'G S'],
    ].map(([id, n, k]) => [`Go to ${n}`, () => go(id), k]),
    ['Sync Google Calendar', () => eventActions.sync()],
    ['Keyboard shortcuts', () => help(), '?'],
  ];
  found.options = cmds.filter(c => hit(c[0])).slice(0, q ? 6 : 14);
  if (q)
    found.options = [
      ...S.tasks
        .filter(t => hit(`${ref(t)} ${t.title} ${t.notes} ${t.labels.join(' ')}`))
        .sort((a, b) => isOpen(b) - isOpen(a) || hit2(b, q) - hit2(a, q))
        .slice(0, 20)
        .map(t => [plainTitle(t), () => openTask(t.id), isOpen(t) ? project(t.project_id).name : 'Done']),
      ...PG.search(q)
        .slice(0, 12)
        .map(p => [
          p.title,
          () => go('n-' + p.id),
          (w => w.project?.name || w.initiative?.name || 'Page')(PG.place(p)),
        ]),
      ...S.projects
        .filter(p => hit(p.name))
        .slice(0, 6)
        .map(p => [p.name, () => go('p-' + p.id), 'Project']),
      ...S.initiatives.filter(p => hit(p.name)).map(p => [p.name, () => go('i-' + p.id), 'Initiative']),
      ...S.events
        .filter(e => hit(e.title + ' ' + e.location))
        .slice(0, 8)
        .map(e => [e.title, () => openEvent(e.cal, e.id), nice(evDay(e))]),
      ...found.options,
      ...found.extra
        .filter(t => !taskBy(t.id))
        .map(t => [
          t.title,
          () => {
            S.tasks.push({ comments: 0, ...t });
            openTask(t.id);
          },
          'Done',
        ]),
    ];
  found.at = Math.min(found.at, Math.max(0, found.options.length - 1));
  paintMenu();
}

/** Searches as you type, and asks the server for older finished tasks after a short pause. */
export function onMenuInput(q) {
  found.at = 0;
  found.extra = [];
  fillMenu();
  clearTimeout(doneTimer);
  if (q.length < 3) return;
  doneTimer = setTimeout(async () => {
    try {
      const older = await ask('done?q=' + encodeURIComponent(q));
      if (!$('menu').open || $('mq').value.trim() !== q) return;
      found.extra = older;
      fillMenu();
    } catch {
      /* offline: what is on this device is already listed */
    }
  }, 300);
}

/** Better matches first: the task's own ID, then its title. */
const hit2 = (t, q) => norm(t.title).includes(q) + (norm(ref(t)) === q) * 2;

export const paintMenu = () => {
  document.querySelector('#menu .opts').innerHTML =
    found.options
      .map(
        (o, i) =>
          `<button role="option" data-opt="${i}" aria-selected="${i === found.at}"><span>${esc(o[0])}</span>${o[2] ? `<kbd>${esc(o[2])}</kbd>` : ''}</button>`,
      )
      .join('') || '<p class="empty">Nothing found.</p>';
  document.querySelector('#menu [aria-selected=true]')?.scrollIntoView({ block: 'nearest' });
};

export const choose = i => {
  const o = found.options[i];
  if (!o) return;
  $('menu').close();
  o[1]();
};

export const help = () =>
  panel(
    `<div class="top"><h2 style="margin:0">Keyboard shortcuts</h2><button data-a="close">Close</button></div>${[
      ['Ctrl K', 'Search and commands'],
      ['Ctrl \\', 'Show or hide the sidebar'],
      ['Alt ↑ / ↓', 'Move the focused sidebar item'],
      ['C', 'New task'],
      ['J / K', 'Next or previous task'],
      ['Enter', 'Open the task'],
      ['E', 'Complete'],
      ['1 to 4, 0', 'Priority'],
      ['S', 'Next status'],
      ['D', 'Due today'],
      ['Delete', 'Delete'],
      ['B', 'Board or list'],
      ['G then T, U, O, C, J, S', 'Go to Today, Upcoming, Overview, Calendar, Journey, Settings'],
      ['Ctrl Z', 'Undo, while the message shows'],
    ]
      .map(([k, d]) => `<p style="padding:8px 0"><kbd>${k}</kbd> ${d}</p>`)
      .join('')}`,
  );
