// Events in Google's form and in the hub's.

export const COLS = [
  'cal',
  'id',
  'etag',
  'title',
  'start',
  'end',
  'all_day',
  'tz',
  'location',
  'notes',
  'series',
  'guests',
  'locked',
  'link',
  'gen',
  'edited_at',
  'rrule',
  'pending',
];

export const fromGoogle = (e, cal, gen) => {
  const day = !!e.start?.date;
  return {
    cal,
    id: e.id,
    etag: e.etag,
    title: e.summary || '(No title)',
    start: day ? e.start.date : new Date(e.start.dateTime).toISOString(),
    end: day ? e.end.date : new Date(e.end.dateTime).toISOString(),
    all_day: +day,
    tz: e.start.timeZone || '',
    location: e.location || '',
    notes: e.description || '',
    series: e.recurringEventId || '',
    guests: e.attendees?.length || 0,
    locked: +(e.organizer?.self !== true && !!e.organizer && !e.guestsCanModify),
    link: e.htmlLink || '',
    gen,
    edited_at: Date.parse(e.updated) || 0,
    rrule: '',
    pending: '',
  };
};

const when = (v, all_day, tz) =>
  all_day
    ? { date: v, dateTime: null, timeZone: null }
    : { date: null, dateTime: v, ...(tz ? { timeZone: tz } : {}) };

export const toGoogle = e => ({
  summary: e.title,
  location: e.location,
  description: e.notes,
  start: when(e.start, e.all_day, e.tz),
  end: when(e.end, e.all_day, e.tz),
});

export const snapshot = e => ({
  title: e.title,
  start: e.start,
  end: e.end,
  all_day: e.all_day,
  tz: e.tz,
  location: e.location,
  notes: e.notes,
});

export const same = (a, b) => JSON.stringify(snapshot(a)) === JSON.stringify(snapshot(b));
