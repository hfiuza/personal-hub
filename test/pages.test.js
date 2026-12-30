import test from 'node:test';
import assert from 'node:assert/strict';
import { deco, format, parse, plain, tidy } from '../public/md.js';
import { parseCsv, plan, readZip } from '../public/notion.js';
import { nested, zip } from './fake-notion.js';
test('text survives the editor unchanged', () => {
  const s =
    '# A\n## B\ntext\n\n- a\n    - b\n        1. c\n        2. d\n- [ ] e\n- [x] f\n> q\n---\n```js\nx = 1\n\n  # no\n```\n| a | b |\n| --- | --- |\n| 1 | x \\| y |\n    indented\nend';
  assert.equal(format(parse(s)), s);
  assert.equal(format(parse('')), '');
  assert.equal(tidy('a\n\nb\n\n\nc\n```\n\n1\n```'), 'a\nb\n\nc\n```\n\n1\n```');
  assert.equal(plain('# T\n- [x] **b** [l](http://x) [[P|id]] ![i](u)'), 'T b l P');
});
test('styling never changes the text, and never lets code in', () => {
  const strip = h => h.replace(/<[^>]*>/g, '').replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n));
  for (const s of [
    'a **b** *c* `d` ~~e~~ [f](https://g.h) [[P]] [[P|1]] ![i](/api/file/x) https://z.y.',
    '<img src=x onerror=1>',
    '[x](javascript:alert(1))',
    '![x](https://evil/x.png)',
    '**a [[P]] b**',
    '2 * 3 * 4',
    '[w](https://e.org/a_(b)) x',
    '[a](https://x"onclick="1)',
  ]) {
    const h = deco(s, () => 'id"');
    assert.equal(strip(h), s, h);
    assert.ok(
      !/javascript:[^<]*"|onerror=1>|"onclick/.test(h.replace(/&#\d+;/g, '')) || !/<img src=x/.test(h),
    );
    assert.ok(!/<img src="https/.test(h));
  }
  assert.ok(!/data-id="javascript/.test(deco('[x](javascript:alert(1))')));
});
test('Notion export: content packed in inner zips is never skipped', async () => {
  const people = { 'People 1.csv': 'Person,Membership Type\nSomeone,Workspace owner\n' },
    h = n => String(n).padStart(32, 'a0b1'),
    notes = d => ({ [`${d}Ideas ${h(1)}.md`]: '# Ideas\n\nhi' });
  for (const f of [
    { ...people, 'Private & Shared.zip': zip(notes('')) },
    { ...people, 'Workspace of Someone.zip': zip(notes('Private & Shared/')) },
    { ...people, 'ExportBlock-1f-Part-1.zip': zip(notes('')) },
  ]) {
    const p = await plan(await readZip(new Blob([zip(f)])));
    assert.ok(p.roots.some(r => r.title === 'Ideas' && !r.skip));
    assert.ok(p.roots.find(r => r.title.startsWith('People')).skip);
  }
});
test('Notion export', async () => {
  assert.deepEqual(parseCsv('a,"b ""c"", d"\r\n"x\ny",2'), [
    ['a', 'b "c", d'],
    ['x\ny', '2'],
  ]);
  await assert.rejects(readZip(new Blob(['nope'])), /not a \.zip/);
  const p = await plan(await readZip(new Blob([nested()]))),
    n = t => p.nodes.find(x => x.title === t);
  assert.deepEqual(p.nodes.map(x => x.title).sort(), [
    'Algebra',
    'Notes',
    'Only a row',
    'Piano class',
    'Rings',
    'Scales',
    'Study',
    'Viagem, 2026',
  ]);
  assert.deepEqual(
    p.roots.map(r => [r.title, r.by, r.pages]),
    [
      ['Notes', 'Categoria', 4],
      ['Study', '', 3],
    ],
  );
  const v = n('Viagem, 2026');
  assert.deepEqual(v.props, [
    ['Criada em', '1 May'],
    ['Categoria', 'Viagens'],
  ]);
  assert.match(v.body, /^# Plano\nVoo: 12:40\n- \*\*Livro\*\*\n    Uma nota\n- \[x\] Hotel\n\| Movimento/);
  assert.match(v.body, /\[\[Piano class\]\] e \[site\]\(https:\/\/example\.com\/a_\(b\)\)/);
  assert.equal(v.files.length, 1);
  assert.equal((await v.files[0].bytes()).size, v.files[0].size);
  assert.equal(n('Piano class').body, '> 💡 Practise daily');
  assert.equal(n('Algebra').parent, n('Study').id);
  assert.equal(n('Rings').parent, n('Algebra').id);
  assert.equal(n('Algebra').body, 'Groups: not a field');
  assert.equal(n('Study').body, 'Hello\n[[Algebra]]');
  assert.equal(n('Rings').body, '```\na\n\nb\n```');
});
