// Pieces that several screens are made of.
import { PRIORITY, describeRepeat, esc, isOpen } from '../core.js';
import { S } from '../store.js';
import { links } from './dom.js';
import { DARK, colour, emblem, statusIcon, tone } from './look.js';
import { day, evTime, home, nice, plainTitle, project, today } from './lookup.js';
import { ui } from './state.js';

export const path = p => {
  const i = home(p);
  return `<span class="path" style="--c:${colour(i)}">${esc(i ? i.name + ' / ' + p.name : p.id === 'inbox' ? 'Not sorted' : p.name)}</span>`;
};

export function row(t, o = {}) {
  const p = project(t.project_id),
    know = p.kind === 'knowledge',
    kids = S.tasks.filter(x => x.parent_id === t.id),
    d = day(t),
    late = isOpen(t) && d && d < today();
  const meta = [
    !o.project && path(p),
    t.repeat && describeRepeat(t.repeat),
    t.repeat_text && !t.repeat && `<span class="late">Check repeat: ${esc(t.repeat_text)}</span>`,
    t.priority > 0 &&
      t.priority < 3 &&
      `<span class="late">${PRIORITY.find(p => p[0] === t.priority)[1]}</span>`,
    kids.length && `${kids.filter(k => !isOpen(k)).length} of ${kids.length} subtasks`,
    t.comments && `${t.comments} comment${t.comments > 1 ? 's' : ''}`,
    ...t.labels.map(l => `<span class="tag">${esc(l)}</span>`),
  ].filter(Boolean);
  const when = !d || o.day === d ? t.due_time : nice(d) + (t.due_time ? ' ' + t.due_time : '');
  return `<div class="row ${isOpen(t) ? '' : 'done'} ${ui.selected === t.id ? 'sel' : ''} ${o.sub ? 'sub' : ''}" data-row="${t.id}">${know ? '<span class="st"></span>' : `<button class="st" data-a="complete" data-id="${t.id}" aria-label="${isOpen(t) ? 'Complete' : 'Reopen'} ${esc(plainTitle(t))}">${statusIcon(t)}</button>`}<button class="go" data-a="task" data-id="${t.id}"><span class="t">${esc(plainTitle(t))}</span>${when ? `<span class="when ${late ? 'late' : d === today() ? 'now' : ''}">${when}</span>` : ''}${meta.length ? `<span class="m">${meta.join('')}</span>` : ''}</button></div>`;
}

export const list = (a, o, none) =>
  `<div class="list">${a.map(t => row(t, o || {})).join('') || `<p class="empty">${none || 'Nothing here.'}</p>`}</div>`;

export const evRow = e =>
  `<div class="row"><span class="time">${e.all_day ? 'All day' : evTime(e.start)}</span><button class="go" data-a="event" data-id="${esc(e.id)}" data-cal="${esc(e.cal)}"><span class="t">${esc(e.title)}</span><span class="m">${[!e.all_day && 'until ' + evTime(e.end), esc(e.location), (e.series || e.rrule) && 'repeats', e.pending && 'waiting for Google'].filter(Boolean).join(' <span></span>')}</span></button></div>`;

export const section = (title, body, o = {}) =>
  `<section class="grp ${o.cls || ''}"><h2>${title}${o.n ? ` <small>${o.n}</small>` : ''}</h2>${body}</section>`;

export const trail = (i, end) =>
  `<nav class="crumb" aria-label="Where this is"><button data-a="go" data-id="tree">Overview</button>${i ? `<button class="badge" style="--c:${DARK[tone(i)]}" data-a="go" data-id="i-${i.id}">${emblem(i)}${esc(i.name)}</button>` : ''}${end || ''}</nav>`;

export const about = x => (x.summary ? `<p class="about">${links(x.summary)}</p>` : '');
