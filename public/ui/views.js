// The screens. Each returns its HTML.
import { addDays, esc, isOpen } from '../core.js';
import { map, scene } from '../map.js';
import * as PG from '../pages/index.js';
import { S } from '../store.js';
import { wide } from './dom.js';
import { hasRoad, journeyStrip, journeyView } from './journey.js';
import { colour, kindOf } from './look.js';
import {
  branches,
  count,
  dated,
  day,
  evDay,
  evTime,
  eventsOn,
  fmt,
  home,
  isWork,
  live,
  nameOf,
  nest,
  nice,
  openIn,
  order,
  today,
} from './lookup.js';
import { about, evRow, list, row, section, trail } from './pieces.js';
import { settingsView } from './settings.js';
import { prefs } from './state.js';
import { taskView } from './task-view.js';
import { initiativeNode, isShut, projectNode } from './tree.js';

const mainViews = {
  journey: () => journeyView(),
  today() {
    const t0 = today(),
      late = dated(d => d < t0),
      now = dated(d => d === t0),
      doing = S.tasks
        .filter(t => t.status === 'doing' && isWork(t) && !late.includes(t) && !now.includes(t))
        .sort(order),
      ev = eventsOn(t0);
    return `<div class="head"><h1>Today</h1><p class="when0">${fmt(t0, { weekday: 'long', day: 'numeric', month: 'long' })}</p>${scene('home')}</div>${journeyStrip()}<div class="two"><div>${section('Due today', list(now, { day: t0 }, late.length ? 'Nothing else is due today.' : 'All clear for today.'), { n: now.length })}${late.length ? section('Overdue', list(late), { n: late.length, cls: 'lateg' }) : ''}${doing.length ? section('In progress', list(doing), { n: doing.length }) : ''}</div><div>${section('Events', `<div class="list">${ev.map(evRow).join('') || `<p class="empty">${S.calendars.length ? 'No events today.' : 'Connect Google Calendar in Settings to see events here.'}</p>`}</div>`)}</div></div>`;
  },
  upcoming() {
    const t0 = today(),
      days = [1, 2, 3, 4, 5, 6, 7].map(n => addDays(t0, n)),
      n = dated(d => d > t0 && d <= days[6]).length;
    return `<div class="head"><h1>Upcoming</h1><p class="when0">${n ? count(n, 'task') : 'No tasks'} due in the next 7 days</p>${scene('work')}</div><div class="week">${days
      .map((d, i) => {
        const a = dated(x => x === d),
          ev = eventsOn(d);
        return `<section class="day ${a.length || ev.length ? '' : 'free'}"><h2><b>${+d.slice(8)}</b><span>${i ? fmt(d, { weekday: 'long' }) : 'Tomorrow'}<small>${fmt(d, { month: 'long' })}</small></span></h2><div class="list">${ev.map(evRow).join('')}${a.map(t => row(t, { day: d })).join('')}${a.length || ev.length ? '' : '<p class="empty">Free</p>'}</div></section>`;
      })
      .join('')}</div>`;
  },
  tree() {
    const b = branches(),
      all = S.projects.filter(p => p.status === 'archived'),
      anyOpen = S.projects.some(p => !isShut('m' + p.id, true));
    const chart = prefs.chart ?? wide(),
      soon = addDays(today(), 7),
      lands = b
        .filter(([i, ps]) => i || ps.length)
        .map(([i, ps]) => ({
          id: i?.id || '',
          name: i ? i.name : 'Not sorted yet',
          kind: i ? kindOf(i) : 'star',
          places: ps.map(p => {
            const d = openIn(p).map(day).filter(Boolean).sort()[0];
            return {
              id: p.id,
              name: nameOf(p),
              ...(d && d <= soon
                ? {
                    due: Date.parse(d),
                    when:
                      d < today()
                        ? 'overdue'
                        : nice(d)
                            .toLowerCase()
                            .replace(/^(mon|tue|wed|thu|fri|sat|sun) .*/, '$1'),
                  }
                : {}),
            };
          }),
        }));
    return `<div class="head"><h1>Overview</h1><div class="tools"><button class="btn" data-a="chart">${chart ? 'Hide map' : 'Show map'}</button><button class="btn" data-a="twistall" data-id="${anyOpen ? 'shut' : 'open'}">${anyOpen ? 'Close all projects' : 'Open all projects'}</button><button class="btn main" data-a="newinit">New initiative</button></div></div>${
      chart && lands.length
        ? `<p class="lead0">${count(lands.filter(l => l.id).length, 'land')}, ${count(
            lands.reduce((n, l) => n + l.places.length, 0),
            'place',
          )}. The dotted road joins what is overdue or due in the next 7 days.</p><div class="chartbox" tabindex="-1">${map(lands, esc)}</div>`
        : ''
    }<div class="map">${b.map(([i, ps]) => initiativeNode(i, ps, 'm')).join('')}</div>${all.length ? `<details><summary>Archived projects (${all.length})</summary><div class="tools">${all.map(p => `<button class="btn" data-a="go" data-id="p-${p.id}">${esc(p.name)}</button>`).join('')}</div></details>` : ''}`;
  },
  calendar() {
    const from = prefs.calFrom && prefs.calFrom >= addDays(today(), -31) ? prefs.calFrom : today(),
      days = [...Array(28)].map((_, i) => addDays(from, i)).filter(d => d === today() || eventsOn(d).length);
    return `<div class="head"><h1>Calendar</h1><div class="tools"><button class="btn" data-a="calmove" data-n="-28">Earlier</button><button class="btn" data-a="calmove" data-n="0">Today</button><button class="btn" data-a="calmove" data-n="28">Later</button><button class="btn main" data-a="newevent">New event</button></div></div>${S.calendars
      .filter(c => c.error)
      .map(
        c =>
          `<div class="bar"><span><b>${esc(c.name)}</b> isn't syncing: ${esc(c.error)}</span><button class="btn" data-a="sync">Try again</button></div>`,
      )
      .join(
        '',
      )}${S.conflicts.map(c => `<div class="bar"><span>${{ newer_in_google: 'Google had a newer edit, so your version was set aside', newer_in_hub: 'Your edit was newer, so Google’s version was set aside', deleted_in_google: 'This event was deleted in Google after you edited it' }[c.reason] || 'Google ' + esc(c.reason)}: <b>${esc(c.data.title)}</b>, ${nice(evDay(c.data))}${c.data.all_day ? '' : ' ' + evTime(c.data.start)}</span><span class="tools"><button class="btn" data-a="restore" data-id="${c.id}">Use this version</button><button class="btn" data-a="dismiss" data-id="${c.id}">Dismiss</button></span></div>`).join('')}${days.map(d => `<section class="grp"><h2>${nice(d)}</h2><div class="list">${eventsOn(d).map(evRow).join('') || '<p class="empty">No events.</p>'}</div></section>`).join('')}`;
  },
};

/** The screen with this name, or undefined. A function, because settings.js and this file need each other. */
export const viewNamed = name => mainViews[name] || settingsView[name];

export function projectView(id) {
  const p = S.projects.find(x => x.id === id);
  if (!p) return '<h1>Project not found</h1>';
  const a = S.tasks.filter(t => t.project_id === id),
    i = home(p),
    sib = i ? live().filter(x => x.initiative_id === i.id && x.id !== id) : [];
  const head = `${trail(i)}<div class="head"><h1>${esc(nameOf(p))}</h1><div class="tools">${p.kind === 'knowledge' && a.some(isOpen) ? `<button class="btn main" data-a="topages" data-id="${id}">Turn into pages</button>` : ''}${hasRoad(p) ? `<button class="btn" data-a="road" data-id="${id}">See its road</button>` : ''}<button class="btn" data-a="editproject" data-id="${id}">Edit project</button></div></div>${about(p)}`;
  const g = Map.groupBy(
    a.filter(isOpen).sort((x, y) => x.sort - y.sort),
    t => t.section,
  );
  const main =
    p.kind === 'knowledge'
      ? [...g]
          .sort((x, y) => !!x[0] - !!y[0])
          .map(
            ([k, x]) =>
              `<section class="grp">${k ? `<h2>${esc(k)}</h2>` : ''}<div class="list">${nest(x)
                .map(([t, sub]) => row(t, { project: true, sub }))
                .join('')}</div></section>`,
          )
          .join('')
      : taskView('Tasks', a, 'p:' + id, true)
          .replace('<h1>', '<h2>')
          .replace('</h1>', '</h2>');
  return `${head}<div class="wide"><div>${main}</div><aside>${id === 'inbox' ? '' : PG.shelf('p-' + id)}${sib.length ? section(`Also in ${esc(i.name)}`, `<div class="list">${sib.map(x => `<button class="leaf" data-a="go" data-id="p-${x.id}"><span>${esc(x.name)}</span><small>${openIn(x).length || ''}</small></button>`).join('')}</div>`) : ''}</aside></div>`;
}

export function initiativeView(id) {
  const i = S.initiatives.find(x => x.id === id);
  if (!i) return '<h1>Initiative not found</h1>';
  const ps = live().filter(p => p.initiative_id === id);
  return `${trail()}<div class="head big" style="--c:${colour(i)}"><h1>${esc(i.name)}</h1>${scene(kindOf(i))}<div class="tools"><button class="btn" data-a="editinit" data-id="${id}">Edit initiative</button><button class="btn main" data-a="newproject" data-init="${id}">New project</button></div></div>${about(i)}<div class="wide"><div class="map"><section class="ini" style="--c:${colour(i)}"><div class="limb">${ps.map(p => projectNode(p, 'm')).join('') || '<p class="empty">No projects yet. Create the first one.</p>'}</div></section></div><aside>${PG.shelf('i-' + id)}</aside></div>`;
}
