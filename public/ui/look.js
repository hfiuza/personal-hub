// Colours, emblems and status icons.
import { norm } from '../core.js';
import * as PG from '../pages/index.js';
import { S } from '../store.js';

export const DARK = ['#2c5a5c', '#87420f', '#34507f', '#5e5210', '#5c4176', '#4d4a40', '#3d5c2a', '#7d2a1d'];

export const COLORS = ['Teal', 'Orange', 'Blue', 'Olive', 'Violet', 'Slate', 'Green', 'Brick'];

const COL = ['#8cc4c0', '#e2a066', '#9db8e6', '#cdbb62', '#c3a8e0', '#bdb7a4', '#a3c886', '#e59a86'].map(
  (c, i) => `light-dark(${DARK[i]},${c})`,
);

export const tone = i => {
  if (i.color) return i.color % DARK.length;
  const used = new Set(S.initiatives.map(x => x.color).filter(Boolean)),
    free = [...DARK.keys()].filter(n => !used.has(n)),
    a = S.initiatives.filter(x => !x.color);
  return free[a.indexOf(i) % free.length] ?? 0;
}; // one without a colour of its own takes the next free one

export const colour = i => (i ? COL[tone(i)] : 'var(--soft)');

const EMBLEM = [
  [/work|trab|career/, 'work'],
  [/cultur|music|art/, 'music'],
  [/social|relat|relac|friend/, 'people'],
  [/leisure|lazer|travel|viag|trip/, 'plane'],
  [/financ|money|dinheiro/, 'money'],
  [/health|saude/, 'heart'],
  [/day|dia a|home|casa/, 'home'],
  [/learn|study|estud/, 'book'],
];

export const kindOf = i => EMBLEM.find(e => e[0].test(norm(i.name)))?.[1] || 'star';

export const emblem = i => PG.icon(kindOf(i));

const ICON = {
  backlog: '<circle cx="10" cy="10" r="7.500" stroke-dasharray="2.500 2.500"/>',
  todo: '<circle cx="10" cy="10" r="7.500"/>',
  doing:
    '<circle cx="10" cy="10" r="7.500"/><path d="M10 5.500a4.500 4.500 0 0 1 0 9z" fill="currentColor" stroke="none"/>',
  done: '<circle cx="10" cy="10" r="8.500" fill="currentColor" stroke="none"/><path d="M6.500 10.300l2.500 2.400 4.500-5" stroke="var(--card)"/>',
  canceled: '<circle cx="10" cy="10" r="7.500"/><path d="M7.500 7.500l5 5m0-5l-5 5"/>',
};

export const statusIcon = t =>
  `<svg viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="2" style="color:${t.priority === 1 ? 'var(--late)' : t.status === 'todo' || t.status === 'backlog' ? 'var(--soft)' : 'var(--ac)'}" aria-hidden="true">${ICON[t.status]}</svg>`;
