// The app's own copy must change the way the server will.
import test from 'node:test';
import assert from 'node:assert/strict';
import { change } from '../public/local-changes.js';

const data = () => ({
  initiatives: [],
  projects: [{ id: 'inbox' }, { id: 'p1' }],
  tasks: [],
  pages: [],
  themes: [],
  events: [],
  conflicts: [],
});
const weekly = { f: 'w', n: 1 };
function withTask(set) {
  const s = data();
  change(s, { op: 'task.save', task: 't1', set: { title: 'Stretch', ...set } });
  return [s, s.tasks[0]];
}

test('completing closes a task, or moves a repeating one on', () => {
  const [s, once] = withTask({});
  change(s, { op: 'task.complete', task: 't1', today: '2030-01-01' });
  assert.equal(once.status, 'done');
  assert.ok(once.done_at > 0);

  const [r, repeating] = withTask({ due_date: '2030-01-01', repeat: weekly, status: 'doing' });
  change(r, { op: 'task.complete', task: 't1', today: '2030-01-01' });
  assert.deepEqual(
    [repeating.due_date, repeating.deadline, repeating.status, repeating.done_at],
    ['2030-01-08', '2030-01-08', 'todo', 0],
  );
});
test('skipping moves a repeating task on, and does nothing to others', () => {
  const [s, repeating] = withTask({ due_date: '2030-01-01', repeat: weekly });
  change(s, { op: 'task.skip', task: 't1', today: '2030-01-01' });
  assert.deepEqual([repeating.due_date, repeating.status], ['2030-01-08', 'todo']);
  const [o, once] = withTask({ deadline: '2030-01-01' });
  change(o, { op: 'task.skip', task: 't1', today: '2030-01-01' });
  assert.deepEqual([once.deadline, once.status], ['2030-01-01', 'todo']);
});
test('deleting takes everything inside along, and undo brings it back', () => {
  const [s] = withTask({});
  change(s, { op: 'task.save', task: 't2', set: { title: 'Inside', parent_id: 't1' } });
  change(s, { op: 'task.save', task: 't3', set: { title: 'Deeper', parent_id: 't2' } });
  const back = s.tasks.map(t => ['tasks', t]);
  change(s, { op: 'task.delete', task: 't1' });
  assert.equal(s.tasks.length, 0);
  change(s, { op: 'task.restore', task: 't1', back });
  assert.equal(s.tasks.length, 3);
});
test('a page has one home', () => {
  const s = data();
  const home = () => [s.pages[0].project_id, s.pages[0].initiative_id];
  change(s, { op: 'page.save', page: 'a', set: { title: 'A', project_id: 'p1' } });
  change(s, { op: 'page.save', page: 'a', set: { initiative_id: 'i1' } });
  assert.deepEqual(home(), ['', 'i1']);
  change(s, { op: 'page.save', page: 'a', set: { parent_id: 'b' } });
  assert.deepEqual(home(), ['', '']);
});
test('an op this version does not know changes nothing', () => {
  const s = data();
  change(s, { op: 'something.new' });
  assert.deepEqual(s, data());
});
