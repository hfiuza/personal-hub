// Rules shared by the browser app and the server: dates, repeats, quick add.
export const STATUS = [
  ['doing', 'In progress'],
  ['todo', 'Todo'],
  ['backlog', 'Backlog'],
  ['done', 'Done'],
  ['canceled', 'Canceled'],
];
export const PRIORITY = [
  [1, 'Urgent'],
  [2, 'High'],
  [3, 'Medium'],
  [4, 'Low'],
  [0, 'No priority'],
];
export const PROJECT_STATUS = [
  ['active', 'Active'],
  ['planned', 'Planned'],
  ['paused', 'Paused'],
  ['done', 'Completed'],
  ['archived', 'Archived'],
];
export const KIND = [
  ['tasks', 'Tasks'],
  ['knowledge', 'Knowledge'],
];
export const isOpen = t => t.status !== 'done' && t.status !== 'canceled';
export const isDate = s => /^\d{4}-\d\d-\d\d$/.test(s) && dateOf(utc(s)) === s;
export const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s);
export const norm = s =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');

export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;
export const DAY = 24 * HOUR;

/* ---- calendar dates as plain YYYY-MM-DD strings ---- */
const utc = d => new Date(d + 'T00:00:00Z');
const dateOf = d => (isNaN(d) ? '' : d.toISOString().slice(0, 10));
const pad = (n, w = 2) => String(n).padStart(w, '0');
export const addDays = (d, n) => {
  const x = utc(d);
  x.setUTCDate(x.getUTCDate() + n);
  return dateOf(x);
};
export const weekday = d => utc(d).getUTCDay();
const lastDay = (y, m) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
const addMonths = (d, n, day) => {
  const x = utc(d),
    i = x.getUTCFullYear() * 12 + x.getUTCMonth() + n,
    y = Math.floor(i / 12),
    m = i % 12;
  return `${pad(y, 4)}-${pad(m + 1)}-${pad(Math.min(day === -1 ? 31 : day || x.getUTCDate(), lastDay(y, m)))}`;
};
const parts = (ms, tz) =>
  Object.fromEntries(
    new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(ms)
      .map(p => [p.type, p.value]),
  );
export const localDate = (tz, ms = Date.now()) => {
  const p = parts(ms, tz);
  return `${p.year}-${p.month}-${p.day}`;
};
export const localTime = (tz, ms = Date.now()) => {
  const p = parts(ms, tz);
  return `${p.hour}:${p.minute}`;
};
/** Wall-clock date and time in a time zone → UTC milliseconds. */
export function zonedToUtc(date, time, tz) {
  const want = Date.parse(`${date}T${time}:00Z`);
  let ms = want;
  for (let i = 0; i < 3; i++) ms += want - Date.parse(`${localDate(tz, ms)}T${localTime(tz, ms)}:00Z`);
  return ms;
}

/* ---- repeats: {f:'d'|'w'|'m'|'y', n, wd:[0-6], md, after} ---- */
const DAYS = {
  sun: 0,
  sunday: 0,
  dom: 0,
  domingo: 0,
  mon: 1,
  monday: 1,
  seg: 1,
  segunda: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  ter: 2,
  terca: 2,
  wed: 3,
  wednesday: 3,
  qua: 3,
  quarta: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  qui: 4,
  quinta: 4,
  fri: 5,
  friday: 5,
  sex: 5,
  sexta: 5,
  sat: 6,
  saturday: 6,
  sab: 6,
  sabado: 6,
};
const UNIT = [
  [/^(days?|dias?)$/, 'd'],
  [/^(weeks?|semanas?)$/, 'w'],
  [/^(months?|mes|meses)$/, 'm'],
  [/^(years?|anos?)$/, 'y'],
];
const unit = s => UNIT.find(u => u[0].test(s))?.[1];
/** "every 2 weeks", "every mon, thu", "toda segunda" → rule, or null when any part isn't understood. */
export function parseRepeat(text) {
  let s = norm(text).trim().replace(/\s+/g, ' ');
  if (!s) return null;
  s = s.replace(/\s*(\bat|\bas|@)\s*\d{1,2}(:\d\d|h\d{0,2})?\s*(am|pm)?$/, '').trim();
  const simple = {
    daily: 'd',
    diariamente: 'd',
    weekly: 'w',
    semanalmente: 'w',
    monthly: 'm',
    mensalmente: 'm',
    yearly: 'y',
    annually: 'y',
    anualmente: 'y',
  }[s];
  if (simple) return { f: simple, n: 1 };
  const m = s.match(/^(every!|every|each|after|a cada|cada|todos os|todas as|todos|todas|todo|toda)\s+(.+)$/);
  if (!m) return null;
  const after = m[1] === 'every!' || m[1] === 'after' ? { after: true } : {};
  s = m[2];
  let n = 1,
    k;
  if ((k = s.match(/^(\d{1,3})\s+(\D+)$/)) && unit(k[2]))
    return +k[1] ? { f: unit(k[2]), n: +k[1], ...after } : null;
  if ((k = s.match(/^other\s+(.+)$/))) {
    n = 2;
    s = k[1];
  }
  if (unit(s)) return { f: unit(s), n, ...after };
  if (/^(weekday|workday|dia util|dias uteis)$/.test(s)) return { f: 'w', n, wd: [1, 2, 3, 4, 5], ...after };
  if (/^(weekend|fim de semana)$/.test(s)) return { f: 'w', n, wd: [0, 6], ...after };
  if (/^(last day|ultimo dia)( of the month| do mes)?$/.test(s)) return { f: 'm', n, md: -1, ...after };
  if ((k = s.match(/^(?:dia )?(\d{1,2})(?:st|nd|rd|th)?$/)) && +k[1] >= 1 && +k[1] <= 31)
    return { f: 'm', n, md: +k[1], ...after };
  const words = s
    .replace(/-feira/g, '')
    .split(/\s*,\s*|\s+(?:and|e)\s+|\s+/)
    .filter(Boolean);
  const wd = words.map(w => DAYS[w]);
  return wd.length && wd.every(d => d !== undefined)
    ? { f: 'w', n, wd: [...new Set(wd)].sort(), ...after }
    : null;
}
/** Fixes the day of the month, so a bill due on the 31st doesn't drift to the 28th. */
export const anchorRepeat = (r, due) => (r && r.f === 'm' && !r.md && due ? { ...r, md: +due.slice(8) } : r);
export function nextDue(r, due, today) {
  const base = r.after ? today : due || today,
    floor = r.after || !due || due < today ? today : due,
    n = r.n || 1;
  if (r.f === 'w' && r.wd?.length) {
    const monday = d => addDays(d, -((weekday(d) + 6) % 7)),
      w0 = Date.parse(monday(base));
    for (let i = 1, d = base; i < 4000; i++) {
      d = addDays(d, 1);
      if (
        d > floor &&
        r.wd.includes(weekday(d)) &&
        Math.round((Date.parse(monday(d)) - w0) / (7 * DAY)) % n === 0
      )
        return d;
    }
  }
  for (let i = 1; i < 40000; i++) {
    const d =
      r.f === 'd'
        ? addDays(base, n * i)
        : r.f === 'w'
          ? addDays(base, 7 * n * i)
          : addMonths(base, n * i * (r.f === 'y' ? 12 : 1), r.md);
    if (d > floor) return d;
  }
  return addDays(today, 1);
}
/** What changes when a repeating task moves on to its next date, whether it was done or skipped. */
export function moveOn(task, today) {
  const next = nextDue(task.repeat, task.due_date, today);
  return { due_date: next, deadline: next, status: task.status === 'doing' ? 'todo' : task.status };
}
const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export function describeRepeat(r) {
  if (!r) return '';
  const e = r.after ? 'every! ' : 'every ',
    u = { d: 'day', w: 'week', m: 'month', y: 'year' }[r.f],
    every = r.n > 1 ? `${r.n} ${u}s` : u;
  if (r.wd?.length)
    return r.wd.join() === '1,2,3,4,5' && r.n < 2
      ? e + 'weekday'
      : e + (r.n > 1 ? 'other ' : '') + r.wd.map(d => DN[d]).join(', ');
  if (r.md)
    return r.n > 1
      ? e + every
      : e +
          (r.md === -1
            ? 'last day'
            : r.md + (['', 'st', 'nd', 'rd'][r.md % 100 > 10 && r.md % 100 < 14 ? 0 : r.md % 10] || 'th'));
  return e + every;
}
/** Repeat rule → Google Calendar recurrence line. */
export const toRRule = r =>
  'RRULE:FREQ=' +
  { d: 'DAILY', w: 'WEEKLY', m: 'MONTHLY', y: 'YEARLY' }[r.f] +
  (r.n > 1 ? ';INTERVAL=' + r.n : '') +
  (r.wd ? ';BYDAY=' + r.wd.map(d => DN[d].slice(0, 2).toUpperCase()).join() : '') +
  (r.md === -1 ? ';BYMONTHDAY=-1' : '');

/* ---- quick add ---- */
const MON = [
  'jan',
  'feb|fev',
  'mar',
  'apr|abr',
  'may|mai',
  'jun',
  'jul',
  'aug|ago',
  'sep|set',
  'oct|out',
  'nov',
  'dec|dez',
];
/** "Pay rent every 5th 18:00 #home @bills p1" → fields. `projects` is [{id,name,key}]. */
export function parseQuick(text, today, projects = []) {
  const r = { title: '', project_id: '', priority: 0, labels: [], due_date: '', due_time: '', repeat: null };
  let t = ' ' + text.replace(/\s+/g, ' ') + ' ';
  const eat = (re, f) => {
    const m = t.match(re);
    if (m && f(m) !== false) {
      t = t.replace(m[0], ' ');
      return true;
    }
  };
  eat(/ #([^\s]+)(?= )/, m => {
    const q = norm(m[1]),
      f = x => norm(x.name).replace(/\s+/g, ''),
      p = projects.find(x => norm(x.key) === q || f(x) === q) || projects.find(x => f(x).startsWith(q));
    if (!p) return false;
    r.project_id = p.id;
  });
  while (
    eat(/ @([^\s@]+)(?= )/, m => {
      r.labels.push(m[1]);
    })
  );
  eat(/ (?:!|p)([1-4])(?= )/i, m => {
    r.priority = +m[1];
  });
  for (let words = 6; words > 0 && !r.repeat; words--)
    eat(new RegExp(` ((?:every!?|a cada|todos os|todas as|todo|toda)(?: [^ ]+){${words}})(?= )`, 'i'), m => {
      if (/\d{1,2}(:|h|\s?[ap]m)/i.test(m[1])) return false;
      const p = parseRepeat(m[1]);
      if (!p) return false;
      r.repeat = p;
    });
  eat(/ (today|hoje)(?= )/i, () => {
    r.due_date = today;
  }) ||
    eat(/ (tomorrow|tmr|amanhã|amanha)(?= )/i, () => {
      r.due_date = addDays(today, 1);
    }) ||
    eat(/ (?:in|em) (\d{1,3}) (days?|dias?|weeks?|semanas?)(?= )/i, m => {
      r.due_date = addDays(today, +m[1] * (/^[ws]/i.test(m[2]) ? 7 : 1));
    }) ||
    eat(/ (\d{4}-\d\d-\d\d)(?= )/, m => {
      if (!isDate(m[1])) return false;
      r.due_date = m[1];
    }) ||
    eat(/ (\d{1,2})\/(\d{1,2})(?:\/(\d{4}))?(?= )/, m => day(+m[1], +m[2], +m[3])) ||
    eat(new RegExp(` (\\d{1,2})(?: de)? (${MON.join('|')})[a-zç]*(?= )`, 'i'), m =>
      day(+m[1], MON.findIndex(x => x.split('|').includes(m[2].toLowerCase())) + 1),
    ) ||
    eat(new RegExp(` (${MON.join('|')})[a-zç]* (\\d{1,2})(?:st|nd|rd|th)?(?= )`, 'i'), m =>
      day(+m[2], MON.findIndex(x => x.split('|').includes(m[1].toLowerCase())) + 1),
    ) ||
    eat(
      / (?:on |next |na |no )?(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tue|wed|thu|fri|sat|segunda|terça|terca|quarta|quinta|sexta|sábado|sabado|domingo)(?:-feira)?(?= )/i,
      m => {
        r.due_date = addDays(today, (DAYS[norm(m[1])] - weekday(today) + 7) % 7 || 7);
      },
    );
  function day(d, m, y) {
    const yr = y || +today.slice(0, 4),
      f = v => `${v}-${pad(m)}-${pad(d)}`;
    if (!isDate(f(yr))) return false;
    r.due_date = !y && f(yr) < today && isDate(f(yr + 1)) ? f(yr + 1) : f(yr);
  }
  eat(/ (?:at |às |as )?([01]?\d|2[0-3])(?::([0-5]\d)|h([0-5]\d)?)(?= )/i, m => {
    r.due_time = pad(m[1]) + ':' + (m[2] || m[3] || '00');
  }) ||
    eat(/ (?:at )?(1[0-2]|[1-9])(?::([0-5]\d))? ?(am|pm)(?= )/i, m => {
      r.due_time = pad((m[1] % 12) + (/pm/i.test(m[3]) ? 12 : 0)) + ':' + (m[2] || '00');
    });
  if (r.repeat && !r.due_date)
    r.due_date =
      r.repeat.f === 'd'
        ? today
        : r.repeat.wd || r.repeat.md
          ? nextDue(r.repeat, addDays(today, -1), addDays(today, -1))
          : today;
  if (r.due_time && !r.due_date) r.due_date = today;
  r.repeat = anchorRepeat(r.repeat, r.due_date);
  r.title = t.replace(/\s+/g, ' ').trim();
  return r;
}
/** Short project key for IDs such as HOME-12. */
export function makeKey(name, taken = []) {
  const base = norm(name)
      .toUpperCase()
      .replace(/[^A-Z0-9 ]/g, ''),
    w = base.split(' ').filter(Boolean);
  let k = (w.length > 1 ? w.map(x => x[0]).join('') : w[0] || 'P').slice(0, 4);
  if (k.length < 2) k = (base.replace(/ /g, '') + 'PX').slice(0, 3);
  if (/^\d/.test(k)) k = 'P' + k.slice(0, 3);
  for (let i = 2, b = k; taken.includes(k); i++) k = b.slice(0, 4) + i;
  return k;
}
export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);

/** The deadline leads. A date is optional, and when there is one it is always the same day as the deadline. Changes `t`; `f` is what was just set. */
export function syncDates(t, f) {
  if (f.deadline) {
    if (t.due_date) t.due_date = f.deadline;
  } else if (f.deadline === '' && !f.due_date) t.due_date = '';
  else if (f.due_date) t.deadline = f.due_date;
  return t;
}
