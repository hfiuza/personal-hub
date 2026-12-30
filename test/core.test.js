import test from 'node:test';
import assert from 'node:assert/strict';
import {
  anchorRepeat,
  describeRepeat,
  makeKey,
  nextDue,
  parseQuick,
  parseRepeat,
  toRRule,
  zonedToUtc,
} from '../public/core.js';
const T = '2026-12-24'; // a Thursday
test('repeat phrases, English and Portuguese', () => {
  for (const [s, r] of [
    ['every day', { f: 'd', n: 1 }],
    ['every 3 days', { f: 'd', n: 3 }],
    ['every! 3 days', { f: 'd', n: 3, after: true }],
    ['every other week', { f: 'w', n: 2 }],
    ['every weekday at 9am', { f: 'w', n: 1, wd: [1, 2, 3, 4, 5] }],
    ['every mon, thu', { f: 'w', n: 1, wd: [1, 4] }],
    ['every 15th', { f: 'm', n: 1, md: 15 }],
    ['every last day', { f: 'm', n: 1, md: -1 }],
    ['todo dia', { f: 'd', n: 1 }],
    ['toda segunda-feira', { f: 'w', n: 1, wd: [1] }],
    ['a cada 2 meses', { f: 'm', n: 2 }],
    ['todo dia 10', { f: 'm', n: 1, md: 10 }],
    ['toda terça e quinta às 18h', { f: 'w', n: 1, wd: [2, 4] }],
  ])
    assert.deepEqual(parseRepeat(s), r, s);
  for (const s of [
    'every 3rd friday',
    'every jan 5',
    'every day until May',
    'every blue moon',
    'monday',
    '',
    'every 45',
  ])
    assert.equal(parseRepeat(s), null, s);
  for (const s of [
    'every 2 weeks',
    'every weekday',
    'every 21st',
    'every 11th',
    'every! 3 days',
    'every last day',
    'every Mon, Thu',
    'every other Tue',
  ])
    assert.equal(describeRepeat(parseRepeat(s)), s);
});
test('next date', () => {
  const n = (s, due, today = T) => nextDue(anchorRepeat(parseRepeat(s), due), due, today);
  assert.equal(n('every day', '2026-12-01'), '2026-12-25'); // overdue: skips the missed days
  assert.equal(n('every day', '2026-12-26'), '2026-12-27'); // done early: moves on from its own date
  assert.equal(n('every! 3 days', '2026-12-20'), '2026-12-27');
  assert.equal(n('every 2 weeks', '2026-12-24'), '2027-01-07');
  assert.equal(n('every mon, thu', T), '2026-12-28');
  assert.equal(n('every other mon', '2026-12-21', '2026-12-21'), '2027-01-04');
  assert.equal(n('every month', '2027-01-31', '2027-01-31'), '2027-02-28');
  assert.equal(nextDue({ f: 'm', n: 1, md: 31 }, '2027-02-28', '2027-02-28'), '2027-03-31'); // no drift
  assert.equal(n('every last day', '2027-01-31', '2027-01-31'), '2027-02-28');
  assert.equal(n('every year', '2028-02-29', '2028-02-29'), '2029-02-28');
});
test('quick add', () => {
  const P = [
      { id: 'h', name: 'Home', key: 'HOME' },
      { id: 'w', name: 'Work stuff', key: 'WS' },
    ],
    q = s => parseQuick(s, T, P);
  assert.deepEqual(q('Pay rent every 5th 18:00 #home @bills p1'), {
    title: 'Pay rent',
    project_id: 'h',
    priority: 1,
    labels: ['bills'],
    due_date: '2027-01-05',
    due_time: '18:00',
    repeat: { f: 'm', n: 1, md: 5 },
  });
  assert.equal(q('Call Ana fri').due_date, '2026-12-25');
  assert.equal(q('Plan thu').due_date, '2026-12-31');
  assert.equal(q('Ligar amanhã 9h').due_time, '09:00');
  assert.equal(q('x 3pm').due_time, '15:00');
  assert.equal(q('Buy 3 eggs').title, 'Buy 3 eggs');
  assert.equal(q('Fix #nothing').title, 'Fix #nothing');
  assert.equal(q('Party 31/2').title, 'Party 31/2');
  assert.equal(q('a #workstuff').project_id, 'w');
  assert.equal(q('Trip 5 jan').due_date, '2027-01-05');
});
test('time zones, keys and Google rules', () => {
  assert.equal(
    new Date(zonedToUtc('2026-12-24', '18:00', 'America/Sao_Paulo')).toISOString(),
    '2026-12-24T21:00:00.000Z',
  );
  assert.equal(
    new Date(zonedToUtc('2026-07-01', '09:00', 'Europe/Lisbon')).toISOString(),
    '2026-07-01T08:00:00.000Z',
  );
  assert.equal(makeKey('Home'), 'HOME');
  assert.equal(makeKey('Relações com amigos'), 'RCA');
  assert.equal(makeKey('Home', ['HOME']), 'HOME2');
  assert.match(makeKey('日本'), /^[A-Z]/);
  assert.equal(toRRule(parseRepeat('every other mon')), 'RRULE:FREQ=WEEKLY;INTERVAL=2;BYDAY=MO');
});
