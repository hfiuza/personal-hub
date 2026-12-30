// The Journey: finished tasks as a road on the map, for the week, the month or since the start.
import { addDays, esc, isOpen } from '../core.js';
import {
  STAGE,
  STRETCH,
  WEEK_GOAL,
  monthEnd,
  monthGoal,
  monthStart,
  placeAt,
  totals,
  weekStart,
  weeks,
} from '../journey.js';
import { journeyArt } from '../map.js';
import { icon } from '../pages/index.js';
import { S, ask } from '../store.js';
import { draw, go } from './frame.js';
import { journeyTasks } from './journey-tasks.js';
import { count, fmt, isWork, nameOf, today } from './lookup.js';
import { ui } from './state.js';

const PERIODS = { week: 'This week', month: 'This month', all: 'So far' };

/* The totals come from the server, because the app only holds the latest finished tasks. */
const SAVED = 'hub-journey-2'; // a new name whenever the reply changes meaning
let data = null,
  loading = false;
try {
  data = JSON.parse(localStorage.getItem(SAVED));
} catch {
  /* none yet, or storage is blocked */
}
async function load() {
  if (loading || data?.v === S.v) return;
  loading = true;
  try {
    const fresh = await ask('journey'),
      changed = JSON.stringify(fresh.days) !== JSON.stringify(data?.days);
    data = fresh;
    try {
      localStorage.setItem(SAVED, JSON.stringify(data));
    } catch {
      /* storage is full or blocked */
    }
    if (changed && !document.getElementById('panel').open) draw();
  } catch {
    /* offline: the last known road stays, and the next change asks again */
  } finally {
    loading = false;
  }
}

/* ---- the road: `f` runs from 0 at its start to 1 at its end ---- */
const angle = f => f * 3 * Math.PI - 0.6,
  X = f => 180 + 88 * Math.sin(angle(f)),
  Y = f => 480 - 400 * f;
const trace = (a, b) =>
  [...Array(61)]
    .map((_, i) => a + ((b - a) * i) / 60)
    .map(f => `${X(f).toFixed(1)},${Y(f).toFixed(1)}`)
    .join(' ');
/** Words sit inside the bend, moved up or down where the road runs diagonally. */
function words(f, text, gap) {
  const right = X(f) < 180,
    dy = 5 + Math.round((right ? 11 : -11) * Math.cos(angle(f)));
  return `<text x="${right ? gap : -gap}" y="${dy}" text-anchor="${right ? 'start' : 'end'}">${esc(text)}</text>`;
}
const place = f => `transform="translate(${X(f).toFixed(1)} ${Y(f).toFixed(1)})"`;
const FIRE =
  '<path class="flame" d="M0-17Q9-7 6 0 3 4 0 4T-6 0Q-9-7 0-17z"/><path d="M-9 6L9 1M-9 1L9 6" stroke-width="2.4"/>';
const mark = m =>
  `<g ${place(m.f)}>${m.fire ? FIRE : '<circle class="stop" r="4.5"/>'}${m.label ? words(m.f, m.label, 16) : ''}</g>`;
const NEAR = 0.045; // closer than this, two labels would touch
function drawRoad({ from = 0, to, marks, you, title }) {
  const shown = [];
  // The most important marks come first; a later one too close to them keeps its drawing but loses its words.
  for (const m of marks) {
    if (Math.abs(m.f - to) < NEAR || shown.some(x => x.label && Math.abs(x.f - m.f) < NEAR)) {
      // A fire right under the traveller would only peek out from behind.
      if (m.fire && Math.abs(m.f - to) > 0.03) shown.push({ ...m, label: '' });
    } else shown.push(m);
  }
  return `<svg class="road-map" viewBox="0 0 358 520" role="img" aria-label="${esc(title)}">${journeyArt}<polyline class="ahead" points="${trace(to, 1)}"/>${from > 0 ? `<polyline class="before" points="${trace(0, from)}"/>` : ''}${to > from ? `<polyline class="walked" points="${trace(from, to)}"/>` : ''}${shown.map(mark).join('')}<g class="you" ${place(to)}><circle r="10"/><circle class="dot" r="4.5"/><path d="M0-10V-34"/><path class="dot" d="M0-34L18-28 0-21z"/>${words(to, you, 18)}</g></svg>`;
}

/* ---- what each road shows ---- */
const short = d => fmt(d, { day: 'numeric', month: 'short' }),
  inWeek = d => fmt(d, { weekday: 'short', day: 'numeric', month: 'short' }).replace(',', '');
const range = (period, t0) =>
  period === 'week'
    ? { from: weekStart(t0), to: addDays(weekStart(t0), 6) }
    : period === 'month'
      ? { from: monthStart(t0), to: monthEnd(t0) }
      : { from: data.start, to: t0 };

// Counts on the road are running totals, so every stop says "Up to …": all that was done up to then.
function weekRoad(t0, from) {
  const done = totals(data.days, { from }).done,
    end = Math.max(WEEK_GOAL, done),
    marks = [{ f: WEEK_GOAL / end, fire: done >= WEEK_GOAL, label: `Campfire: ${WEEK_GOAL}` }];
  for (let d = addDays(t0, -1); d >= from; d = addDays(d, -1)) {
    const n = totals(data.days, { from, to: d }).done;
    if (totals(data.days, { from: d, to: d }).done)
      marks.push({ f: n / end, label: `Up to ${fmt(d, { weekday: 'long' })}: ${n}` });
  }
  return {
    to: done / end,
    marks,
    you: `Up to today: ${done}`,
    title: `${done} of ${WEEK_GOAL} this week`,
    note:
      done >= WEEK_GOAL
        ? 'This week’s campfire is lit. A new road starts on Sunday.'
        : `Reach ${WEEK_GOAL} by Saturday to light this week’s campfire. A new road starts on Sunday.`,
  };
}
function monthRoad(t0, from) {
  const done = totals(data.days, { from }).done,
    goal = monthGoal(t0),
    end = Math.max(goal, done),
    marks = [
      { f: goal / end, fire: done >= goal, label: `Month’s goal: ${goal}` },
      { f: 0, label: short(from) },
    ];
  for (const w of weeks(data.days, from, t0))
    if (w.to >= from && w.to < t0 && w.done) {
      const n = totals(data.days, { from, to: w.to }).done;
      if (n) marks.push({ f: n / end, fire: w.met, label: `Up to ${short(w.to)}: ${n}` });
    }
  return {
    to: done / end,
    marks,
    you: `Up to today: ${done}`,
    title: `${done} of ${goal} this month`,
    note: `The goal is ${WEEK_GOAL} a week, for the ${+monthEnd(t0).slice(8)} days of this month. A new road starts on the 1st.`,
  };
}
function longRoad(t0) {
  const { leagues } = totals(data.days, { from: data.start }),
    base = Math.floor(leagues / STRETCH) * STRETCH,
    at = n => (n - base) / STRETCH,
    marks = [base, base + STAGE, base + STRETCH].map(n => ({
      f: at(n),
      label: n ? `${placeAt(n)}: ${n}` : short(data.start),
    }));
  weeks(data.days, data.start, t0).forEach((w, i) => {
    if (w.met && w.leagues > base) marks.push({ f: at(w.leagues), fire: true, label: `Week ${i + 1}` });
  });
  return {
    to: at(leagues),
    marks,
    you: `Up to today: ${count(leagues, 'league')}`,
    title: `${count(leagues, 'league')} so far`,
    note: `1 league for each task, and 1 more if it was done by its deadline. ${placeAt((Math.floor(leagues / STAGE) + 1) * STAGE)} is ${count(STAGE - (leagues % STAGE), 'league')} away. A campfire marks a week that met its goal.`,
  };
}
/** A project's road begins with the long one, or with the period when that began earlier. */
const sofar = r => (r.from < data.start ? r.from : data.start);
/** How far one project is: what is done, against what is still open. Without one-time tasks open, its road has no end. */
function projectLine(p, r) {
  const all = totals(data.days, { from: sofar(r), project: p.id }),
    now = totals(data.days, { ...r, project: p.id }),
    open = S.tasks.filter(t => t.project_id === p.id && isOpen(t) && !t.repeat).length,
    to = open ? all.done / (all.done + open) : all.done ? 0.85 : 0;
  return { all, now, open, to, from: all.done ? to * (1 - now.done / all.done) : 0 };
}
function projectRoad(p, period, r) {
  const { all, now, open, from, to } = projectLine(p, r),
    when = period === 'all' ? 'so far' : PERIODS[period].toLowerCase();
  return {
    from,
    to,
    marks: [{ f: 0, label: 'Start' }, ...(open ? [{ f: 1, label: 'All done' }] : [])],
    you: `Up to today: ${all.done}`,
    title: `${now.done} done ${when}`,
    note: `${period === 'all' ? 'The solid road is everything done so far.' : `Red is ${when}, black is earlier.`} ${open ? `The dots are the ${count(open, 'task')} still open.` : 'With no one-time tasks open, this road has no end.'}`,
  };
}

/* ---- the page ---- */
function projectRow(p, r, on) {
  const { all, now, open, from, to } = projectLine(p, r),
    x = f => (6 + 326 * f).toFixed(1);
  return `<div class="road-row ${on ? 'on' : ''}"><button class="open" data-a="go" data-id="p-${p.id}"><span class="t"><b>${esc(nameOf(p))}</b><small>${now.done} done, ${now.added} added</small></span><svg viewBox="0 0 346 26" aria-hidden="true"><path class="ahead" d="M6 14H332"/>${from > 0 ? `<path class="before" d="M6 14H${x(from)}"/>` : ''}${to > from ? `<path class="walked" d="M${x(from)} 14H${x(to)}"/>` : ''}<circle class="you" cx="${x(to)}" cy="14" r="6"/>${open ? '<path class="flag" d="M334 22V4L344 8 334 12"/>' : ''}</svg><small>${all.done} done in total, ${open ? `${open} open` : 'none open but repeats'}</small></button><button class="pick" data-a="road" data-id="${on ? '' : p.id}" aria-pressed="${on}" aria-label="Show the road of ${esc(nameOf(p))} on the map" title="Show on the map">${icon('road')}</button></div>`;
}
export function journeyView() {
  load();
  const head = `<div class="head"><h1>The Journey</h1></div>`;
  if (!data)
    return `${head}<p class="soft">Loading the road. The first time, this page needs a connection.</p>`;
  const t0 = today(),
    { period } = ui.journey,
    chosen = S.projects.find(p => p.id === ui.journey.project && p.kind === 'tasks'),
    r = range(period, t0),
    now = totals(data.days, { ...r, project: chosen?.id }),
    road = chosen
      ? projectRoad(chosen, period, r)
      : { week: weekRoad, month: monthRoad, all: longRoad }[period](t0, r.from),
    fewer = now.closed - now.added;
  const list = S.projects
      .filter(p => p.kind === 'tasks' && p.status !== 'archived')
      .map(p => ({
        p,
        now: totals(data.days, { ...r, project: p.id }),
        all: totals(data.days, { from: sofar(r), project: p.id }),
      }))
      .sort((a, b) => b.now.done - a.now.done || b.all.done - a.all.done),
    moving = list.filter(x => x.all.done || x.p === chosen),
    waiting = list.filter(x => !moving.includes(x) && x.p.id !== 'inbox'),
    rows = a => a.map(x => projectRow(x.p, r, x.p === chosen)).join('');
  return `${head}<div class="journey"><div><div class="seg" role="group" aria-label="Period">${Object.entries(
    PERIODS,
  )
    .map(([k, n]) => `<button data-a="period" data-id="${k}" aria-pressed="${k === period}">${n}</button>`)
    .join('')}</div><div class="scope"><span>${esc(chosen ? nameOf(chosen) : 'All projects')} · ${
    period === 'all'
      ? `since ${short(data.start)}`
      : `${period === 'week' ? inWeek(r.from) : short(r.from)} to ${period === 'week' ? inWeek(r.to) : short(r.to)}`
  }</span>${chosen ? '<button data-a="road" data-id="">Show all</button>' : ''}</div><h2>${road.title}</h2><p class="soft">${now.done} done, ${now.added} added: ${fewer ? `${Math.abs(fewer)} ${fewer > 0 ? 'fewer' : 'more'} open` : 'as many open as before'}</p>${drawRoad(road)}<p class="soft">${road.note}</p></div><div>${journeyTasks(r, chosen?.id || '', now.done)}<section class="grp"><h2>Roads by project</h2>${moving.length ? `<div class="list">${rows(moving)}</div>` : '<p class="empty">Finish a task and its project sets out from here.</p>'}</section>${waiting.length ? `<details data-keep="waiting"><summary>Not set out yet (${waiting.length})</summary><div class="list">${rows(waiting)}</div></details>` : ''}</div></div>`;
}

/** The week in one line, for Today. */
export function journeyStrip() {
  load();
  if (!data) return '';
  const { done } = totals(data.days, { from: weekStart(today()) }),
    { leagues } = totals(data.days, { from: data.start });
  return `<button class="strip" data-a="go" data-id="journey"><span class="feet" aria-hidden="true">${[...Array(WEEK_GOAL)].map((_, i) => `<i class="${i < done ? 'on' : ''}"></i>`).join('')}</span><span>${done} of ${WEEK_GOAL} this week</span><small>${count(leagues, 'league')}</small></button>`;
}
export const hasRoad = p => p.id !== 'inbox' && isWork({ project_id: p.id });

export const journeyActions = {
  period: d => {
    ui.journey.period = d.id;
    draw();
  },
  /** Chooses a project's road, or all of them with an empty id. */
  road: d => {
    ui.journey.project = d.id;
    if (ui.route === 'journey') draw();
    else go('journey');
    document.getElementById('main').scrollTop = 0;
  },
};
