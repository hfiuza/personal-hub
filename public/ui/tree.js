// The tree: initiatives, their projects, and the tasks and pages in each.
import { esc } from '../core.js';
import * as PG from '../pages/index.js';
import { S } from '../store.js';
import { colour, emblem } from './look.js';
import {
  count,
  day,
  loosePages,
  nameOf,
  nest,
  nice,
  openIn,
  order,
  pagesIn,
  plainTitle,
  today,
} from './lookup.js';
import { row } from './pieces.js';
import { prefs, ui } from './state.js';

export const isShut = (k, def) => (prefs.tree ||= {})[k] ?? def;

const twist = (k, shut, name) =>
  `<button class="tw" data-a="twist" data-id="${k}" data-shut="${shut ? 1 : ''}" aria-expanded="${!shut}" aria-label="${shut ? 'Open' : 'Close'} ${esc(name)}"><svg viewBox="0 0 12 12" aria-hidden="true"><path d="M4 2.500L8 6 4 9.500"/></svg></button>`;

const mv = (side, k, id, name) => (side ? `data-mv="${k}-${id}" data-name="${esc(name)}"` : '');

const hv = (a, id, label, ic) =>
  `<button class="hv" data-a="${a}" ${id} aria-label="${esc(label)}" title="${esc(label)}">${PG.icon(ic)}</button>`;

export function projectNode(p, where) {
  const k = where + p.id,
    shut = isShut(k, true),
    a = nest(openIn(p).sort(order)),
    pg = pagesIn(p),
    next = a
      .map(x => day(x[0]))
      .filter(Boolean)
      .sort()[0],
    late = next && next < today();
  const max = where === 's' ? 8 : 15,
    side = where === 's';
  const inner = shut
    ? ''
    : `<div class="leaves">${
        side
          ? a
              .slice(0, max)
              .map(
                ([t]) =>
                  `<button class="leaf" ${mv(1, 't', t.id, plainTitle(t))} data-a="task" data-id="${t.id}"><span>${esc(plainTitle(t))}</span></button>`,
              )
              .join('')
          : a
              .slice(0, max)
              .map(([t, sub]) => row(t, { project: true, sub }))
              .join('')
      }${a.length > max ? `<button class="leaf more" data-a="go" data-id="p-${p.id}">${count(a.length - max, 'more task')}</button>` : ''}${pg
        .slice(0, max)
        .map(
          x =>
            `<button class="leaf lp" ${mv(side, 'n', x.id, x.title)} data-a="go" data-id="n-${x.id}">${PG.icon('page')}<span>${esc(x.title)}</span></button>`,
        )
        .join('')}${a.length || pg.length ? '' : '<p class="empty">Nothing here yet.</p>'}</div>`;
  return `<div class="proj" data-proj="${p.id}"><div class="ph" ${mv(side && p.id !== 'inbox', 'p', p.id, p.name)}>${twist(k, shut, p.name)}<button class="pn" data-a="go" data-id="p-${p.id}" ${side && ui.route === 'p-' + p.id ? 'aria-current="page"' : ''}><span>${esc(nameOf(p))}</span>${
    side
      ? `<small>${a.length || ''}</small>`
      : `<small>${
          [
            next &&
              `<span class="${late ? 'late' : ''}">${late ? 'Overdue since ' + nice(next) : next === today() ? 'Due today' : 'Next ' + nice(next)}</span>`,
            a.length && count(a.length, 'task'),
            pg.length && count(pg.length, 'page'),
          ]
            .filter(Boolean)
            .map(x => `<i>${x}</i>`)
            .join('') || '<i>Empty</i>'
        }</small>`
  }</button>${side ? hv('addto', `data-id="${p.id}"`, `Add a task to ${nameOf(p)}`, 'plus') + (p.id === 'inbox' ? '' : hv('editproject', `data-id="${p.id}"`, `Edit ${p.name}`, 'pencil')) : ''}</div>${inner}</div>`;
}

export function initiativeNode(i, ps, where) {
  const id = i ? i.id : 'none',
    k = where + id,
    shut = isShut(k, false),
    side = where === 's',
    own = i ? S.pages.filter(p => p.initiative_id === i.id && !p.parent_id) : loosePages(),
    n = ps.reduce((s, p) => s + openIn(p).length, 0);
  if (!i && !ps.length && !own.length) return '';
  const name = i ? i.name : 'Not sorted yet';
  return `<section class="ini" data-init="${i ? i.id : ''}" style="--c:${colour(i)}"><div class="ih" ${mv(side && i, 'i', id, name)}>${twist(k, shut, name)}${i ? `<button class="in" data-a="go" data-id="i-${i.id}" ${side && ui.route === 'i-' + i.id ? 'aria-current="page"' : ''}>${emblem(i)}<span>${esc(name)}</span>${side ? '' : `<small><i>${count(ps.length, 'project')}</i><i>${count(n, 'open task')}</i></small>`}</button>${side ? hv('newproject', `data-init="${i.id}"`, `Add a project to ${name}`, 'plus') + hv('editinit', `data-id="${i.id}"`, `Edit ${name}`, 'pencil') : `<button class="btn" data-a="newproject" data-init="${i.id}">Add project</button>`}` : `<span class="in">${PG.icon('folder')}<span>${name}</span></span>`}</div>${shut ? '' : `<div class="limb">${ps.map(p => projectNode(p, where)).join('')}${own.map(x => `<button class="leaf lp own" ${mv(side, 'n', x.id, x.title)} data-a="go" data-id="n-${x.id}">${PG.icon('page')}<span>${esc(x.title)}</span></button>`).join('')}${ps.length || own.length ? '' : '<p class="empty">No projects yet.</p>'}</div>`}</section>`;
}
