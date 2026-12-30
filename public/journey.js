// The rules of the Journey: what counts, how far it takes you, and where weeks and months begin.
// `days` is what the server sends: one row per day and project, { day, project, done, ontime, closed, added }.
import { addDays, weekday } from './core.js';

export const WEEK_GOAL = 10;
/** Leagues from one place to the next. */
export const STAGE = 50;
/** One screen of the long road shows two stages. */
export const STRETCH = 2 * STAGE;

const PLACES = [
  'Alder Ford',
  'Heron Rock',
  'Mill Hollow',
  'Foxglove Hill',
  'Lantern Quay',
  'Three Oaks',
  'Saltmarsh',
  'Copper Gate',
  'Juniper Pass',
  'Swallow Bridge',
  'Old Orchard',
  'Winter Well',
];
/** The place at a number of leagues. After the last name the list starts again. */
export const placeAt = leagues => PLACES[(leagues / STAGE - 1) % PLACES.length];

/** Weeks start on Sunday, months on the 1st. */
export const weekStart = d => addDays(d, -weekday(d));
export const monthStart = d => d.slice(0, 8) + '01';
export const monthEnd = d => addDays(monthStart(addDays(monthStart(d), 31)), -1);
/** The weekly goal, for as many days as the month has. */
export const monthGoal = d => Math.round((WEEK_GOAL * +monthEnd(d).slice(8)) / 7);

/** Totals from one day to another, both included; of one project, or of all. */
export function totals(days, { from = '', to = '9999', project = '' } = {}) {
  const t = { done: 0, ontime: 0, closed: 0, added: 0 };
  for (const x of days)
    if (x.day >= from && x.day <= to && (!project || x.project === project)) for (const k in t) t[k] += x[k];
  // One league for each task, and one more when it was done by its deadline.
  return { ...t, leagues: t.done + t.ontime };
}

/**
 * Every week from the one that holds `start`. A week counts all its days, but `leagues`, the length of
 * the road by its end, only grows from `start` on.
 */
export function weeks(days, start, today) {
  const list = [];
  let leagues = 0;
  for (let from = weekStart(start); from <= today; from = addDays(from, 7)) {
    const to = addDays(from, 6),
      { done } = totals(days, { from, to });
    leagues += totals(days, { from: from < start ? start : from, to }).leagues;
    list.push({ from, to, done, met: done >= WEEK_GOAL, leagues });
  }
  return list;
}
