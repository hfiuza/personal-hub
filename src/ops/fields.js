// Which fields can be set, and how each value is checked and cleaned before it is stored.
import { KIND, PRIORITY, PROJECT_STATUS, STATUS, isDate, isTime } from '../../public/core.js';
import { bad } from '../errors.js';

export const text = max => v => String(v ?? '').slice(0, max);

const pick = list => v =>
  list.some(x => x[0] === v) ? v : bad(`"${v}" is not one of: ${list.map(x => x[0]).join(', ')}`);

const date = v => (!v ? '' : isDate(v) ? v : bad(`"${v}" is not a date (YYYY-MM-DD)`));

const int = (a, b) => v => Math.min(b, Math.max(a, Math.round(+v || 0)));

const required = max => v => text(max)(v).trim() || bad('A title is needed');

export const TASK = {
  project_id: text(64),
  parent_id: text(64),
  title: required(500),
  notes: text(50000),
  status: pick(STATUS),
  priority: v => pick(PRIORITY)(+v),
  labels: v => JSON.stringify((Array.isArray(v) ? v : []).map(x => String(x).slice(0, 60)).slice(0, 30)),
  section: text(120),
  due_date: date,
  due_time: v => (!v ? '' : isTime(v) ? v : bad(`"${v}" is not a time (HH:MM)`)),
  deadline: date,
  duration: int(0, 100000),
  repeat: v =>
    v
      ? JSON.stringify({
          f: 'dwmy'.includes(v.f) && v.f ? v.f : bad('Unknown repeat'),
          n: int(1, 999)(v.n || 1),
          ...(v.wd?.length ? { wd: v.wd.map(int(0, 6)) } : {}),
          ...(v.md ? { md: int(-1, 31)(v.md) } : {}),
          ...(v.after ? { after: true } : {}),
        })
      : '',
  repeat_text: text(200),
  remind_before: int(0, 40320),
  sort: v => +v || 0,
};

export const PROJECT = {
  name: required(120),
  key: v =>
    text(6)(v)
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') || bad('A project key needs letters'),
  summary: text(20000),
  color: int(0, 7),
  status: pick(PROJECT_STATUS),
  target_date: date,
  initiative_id: text(64),
  kind: pick(KIND),
  sort: v => +v || 0,
};

export const { key: _k, initiative_id: _i, kind: _d, ...INITIATIVE } = PROJECT;

export const EVENT = { title: required(1000), location: text(1000), notes: text(8000) };

export const strings = (n, len) => v =>
  JSON.stringify(
    [...new Set((Array.isArray(v) ? v : []).map(x => String(x).trim().slice(0, len)).filter(Boolean))].slice(
      0,
      n,
    ),
  );

export const PAGE = {
  title: required(300),
  body: v => {
    const s = String(v ?? '');
    return s.length > 9e5 ? bad('That page is too long: split it into subpages') : s;
  },
  theme_id: text(64),
  parent_id: text(64),
  project_id: text(64),
  initiative_id: text(64),
  tags: strings(30, 60),
  props: v =>
    JSON.stringify(
      (Array.isArray(v) ? v : [])
        .filter(x => Array.isArray(x) && String(x[0] ?? '').trim())
        .map(x => [String(x[0]).trim().slice(0, 80), String(x[1] ?? '').slice(0, 2000)])
        .slice(0, 40),
    ),
  pinned: int(0, 1),
  sort: v => +v || 0,
};

export const THEME = { name: required(80), color: int(0, 7), icon: text(20), sort: v => +v || 0 };

export const clean = (shape, set) =>
  Object.fromEntries(
    Object.entries(set || {})
      .filter(([k]) => shape[k])
      .map(([k, v]) => [k, shape[k](v)]),
  );
