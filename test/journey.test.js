import test from 'node:test';
import assert from 'node:assert/strict';
import { monthEnd, monthGoal, monthStart, placeAt, totals, weekStart, weeks } from '../public/journey.js';

const row = (day, project, done, ontime = 0, closed = done, added = 0) => ({
  day,
  project,
  done,
  ontime,
  closed,
  added,
});

test('weeks start on Sunday, months on the 1st', () => {
  assert.equal(weekStart('2027-02-07'), '2027-02-07'); // a Sunday
  assert.equal(weekStart('2027-02-13'), '2027-02-07');
  assert.equal(weekStart('2027-01-01'), '2026-12-27');
  assert.deepEqual([monthStart('2027-02-10'), monthEnd('2027-02-10')], ['2027-02-01', '2027-02-28']);
  assert.equal(monthEnd('2026-12-30'), '2026-12-31');
  assert.deepEqual(['2027-02-10', '2027-04-10', '2027-05-10'].map(monthGoal), [40, 43, 44]);
});
test('totals of a period and a project', () => {
  const days = [row('2027-02-06', 'a', 2, 1), row('2027-02-07', 'a', 3), row('2027-02-07', 'b', 1, 1, 0, 4)];
  assert.equal(totals(days).leagues, 8);
  assert.deepEqual(totals(days, { from: '2027-02-07', project: 'b' }), {
    done: 1,
    ontime: 1,
    closed: 0,
    added: 4,
    leagues: 2,
  });
  assert.equal(totals(days, { to: '2027-02-06' }).done, 2);
});
test('a campfire is a week that met its goal, and a missed week takes nothing away', () => {
  const list = weeks(
    [row('2027-01-04', 'a', 10, 5), row('2027-01-12', 'a', 9), row('2027-01-23', 'a', 12)],
    '2027-01-04',
    '2027-01-24',
  );
  assert.deepEqual(
    list.map(w => [w.from, w.met, w.leagues]),
    [
      ['2027-01-03', true, 15],
      ['2027-01-10', false, 24],
      ['2027-01-17', true, 36],
      ['2027-01-24', false, 36],
    ],
  );
});
test('the first week counts all its days, but the road only grows from the start', () => {
  const [week] = weeks(
    [row('2027-01-04', 'a', 6, 6), row('2027-01-07', 'a', 5, 1)],
    '2027-01-06',
    '2027-01-08',
  );
  assert.deepEqual([week.done, week.met, week.leagues], [11, true, 6]);
});
test('every place on the road has a name', () => {
  for (let n = 50; n <= 5000; n += 50) assert.ok(placeAt(n), n);
  assert.notEqual(placeAt(50), placeAt(100));
});
