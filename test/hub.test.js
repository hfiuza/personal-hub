import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { finishedAt, g, put } from './mock.js';
import { start } from './start.js';
let hub,
  base,
  cookie = '';
const id = () => randomUUID().replaceAll('-', ''),
  wait = ms => new Promise(r => setTimeout(r, ms));
const req = (path, o = {}) =>
  fetch(base + path, { redirect: 'manual', ...o, headers: { cookie, ...o.headers } });
const post = (path, body, h = {}) =>
  req('/api/' + path, {
    method: 'POST',
    body: JSON.stringify(body),
    headers: { origin: base, 'content-type': 'application/json', ...h },
  });
const ops = async (...o) =>
  (await (await post('ops', { ops: o.map(x => ({ id: id(), ...x })) })).json()).results;
const state = async () => (await req('/api/state')).json();
const sync = async () => {
  for (let i = 0; i < 20; i++) {
    const r = await (await post('sync', {})).json();
    if (!r.more && !r.busy) return;
    await wait(100);
  }
  throw new Error('sync never finished');
};
async function login() {
  const a = await fetch(base + '/auth/login', { redirect: 'manual' }),
    u = new URL(a.headers.get('location'));
  g.nonce = u.searchParams.get('nonce');
  return fetch(`${base}/auth/callback?code=x&state=${u.searchParams.get('state')}`, {
    redirect: 'manual',
    headers: { cookie: a.headers.get('set-cookie').split(';')[0] },
  });
}
before(async () => {
  hub = await start(8791, 8792);
  base = hub.base;
});
after(() => hub?.stop());

test('only the owner gets in', async () => {
  for (const p of ['/api/state', '/api/export', '/api/setup', '/api/comments?task=x'])
    assert.equal((await fetch(base + p)).status, 401, p);
  assert.equal((await fetch(base + '/api/ops', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(base + '/mcp', { method: 'POST', body: '{}' })).status, 401);
  g.email = 'stranger@example.com';
  const s = await login();
  assert.equal(s.status, 403);
  assert.ok(!/__Host-hub=./.test(s.headers.get('set-cookie') || ''));
  g.email = 'owner@example.com';
  const r = await login();
  assert.equal(r.status, 302);
  cookie = r.headers
    .getSetCookie()
    .find(c => c.startsWith('__Host-hub'))
    .split(';')[0];
  assert.equal((await req('/api/state')).status, 200);
  assert.equal((await post('ops', { ops: [] }, { origin: 'https://evil.example' })).status, 403);
  assert.equal(
    (await fetch(base + '/auth/callback?code=x&state=forged', { redirect: 'manual' })).status,
    400,
  );
  assert.equal(
    (await fetch(base + '/hooks/calendar', { method: 'POST', headers: { 'x-goog-channel-id': 'x' } })).status,
    404,
  );
});
test('initiatives, projects and tasks', async () => {
  await ops(
    { op: 'initiative.save', initiative: 'i1', set: { name: 'Health' } },
    { op: 'project.save', project: 'p1', set: { name: 'Running', initiative_id: 'i1' } },
    { op: 'task.save', task: 'x1', set: { title: 'Buy shoes', project_id: 'p1' } },
    { op: 'task.save', task: 'x2', set: { title: 'Compare', parent_id: 'x1' } },
  );
  let s = await state();
  const t = x => s.tasks.find(y => y.id === x);
  assert.equal(s.projects.find(p => p.id === 'p1').key, 'RUNN');
  assert.deepEqual([t('x1').num, t('x2').num, t('x2').project_id], [1, 2, 'p1']);
  const [cycle, title, date] = await ops(
    { op: 'task.save', task: 'x1', set: { parent_id: 'x2' } },
    { op: 'task.save', task: 'x9', set: { title: ' ' } },
    { op: 'task.save', task: 'x1', set: { due_date: '2026-02-31' } },
  );
  assert.ok(cycle.error && title.error && date.error);
  await ops({ op: 'task.delete', task: 'x1' });
  s = await state();
  assert.ok(!t('x1') && !t('x2'));
  await ops({ op: 'task.restore', task: 'x1' });
  s = await state();
  assert.ok(t('x1') && t('x2'));
  await ops({ op: 'initiative.delete', initiative: 'i1' });
  assert.ok((await state()).projects.some(p => p.id === 'p1'));
  await ops({ op: 'initiative.restore', initiative: 'i1' });
});
test('the deadline leads, and a date is always the same day', async () => {
  const at = async () => {
      const t = (await state()).tasks.find(t => t.id === 'dl1');
      return [t.deadline, t.due_date, t.due_time];
    },
    set = async f => {
      await ops({ op: 'task.save', task: 'dl1', set: f });
      return at();
    };
  assert.deepEqual(await set({ title: 'Tax form', deadline: '2099-03-01' }), ['2099-03-01', '', '']);
  assert.deepEqual(await set({ due_date: '2099-03-05', due_time: '10:00' }), [
    '2099-03-05',
    '2099-03-05',
    '10:00',
  ]);
  assert.deepEqual(await set({ deadline: '2099-04-01' }), ['2099-04-01', '2099-04-01', '10:00']);
  assert.deepEqual(await set({ due_date: '2099-01-01', deadline: '2099-05-01' }), [
    '2099-05-01',
    '2099-05-01',
    '10:00',
  ]);
  assert.deepEqual(await set({ due_date: '' }), ['2099-05-01', '', '']);
  await set({ due_date: '2099-05-02', repeat: { f: 'd', n: 1 } });
  await ops({ op: 'task.complete', task: 'dl1' });
  assert.deepEqual((await at()).slice(0, 2), ['2099-05-03', '2099-05-03']);
  assert.deepEqual(await set({ deadline: '' }), ['', '', '']);
});
test('skipping moves a repeating task on without marking it done', async () => {
  await ops({
    op: 'task.save',
    task: 'sk1',
    set: { title: 'Stretch', due_date: '2099-03-01', repeat: { f: 'd', n: 1 } },
  });
  const o = { id: id(), op: 'task.skip', task: 'sk1' };
  await post('ops', { ops: [o] });
  await post('ops', { ops: [o] });
  const t = (await state()).tasks.find(x => x.id === 'sk1');
  assert.deepEqual([t.due_date, t.deadline, t.status], ['2099-03-02', '2099-03-02', 'todo']);
  await ops({ op: 'task.save', task: 'sk2', set: { title: 'Once' } });
  assert.match((await ops({ op: 'task.skip', task: 'sk2' }))[0].error, /repeating/);
  await ops({ op: 'task.delete', task: 'sk1' }, { op: 'task.delete', task: 'sk2' });
});
test('a repeated request changes nothing twice', async () => {
  await ops({
    op: 'task.save',
    task: 'r1',
    set: { title: 'Water plants', due_date: '2099-01-01', repeat: { f: 'd', n: 1 } },
  });
  const o = { id: id(), op: 'task.complete', task: 'r1', today: '2026-12-24' };
  await post('ops', { ops: [o] });
  await post('ops', { ops: [o] });
  assert.equal((await state()).tasks.find(t => t.id === 'r1').due_date, '2099-01-02');
});
test('the Journey counts what was done and added, once each', async () => {
  const totals = async () => {
    const { days } = await (await req('/api/journey')).json(),
      sum = { done: 0, ontime: 0, closed: 0, added: 0 };
    for (const d of days) if (d.project === 'jr') for (const k in sum) sum[k] += d[k];
    return Object.values(sum);
  };
  await ops(
    { op: 'project.save', project: 'jr', set: { name: 'Road' } },
    { op: 'task.save', task: 'jr1', set: { title: 'Once', project_id: 'jr', deadline: '2099-01-01' } },
    { op: 'task.save', task: 'jr2', set: { title: 'Late', project_id: 'jr', deadline: '2020-01-01' } },
    {
      op: 'task.save',
      task: 'jr3',
      set: { title: 'Daily', project_id: 'jr', due_date: '2099-01-01', repeat: { f: 'd', n: 1 } },
    },
  );
  assert.deepEqual(await totals(), [0, 0, 0, 3]);
  await ops({ op: 'task.complete', task: 'jr1' }, { op: 'task.complete', task: 'jr2' });
  assert.deepEqual(await totals(), [2, 1, 2, 3]);
  // each time a repeating task is done counts, skipping doesn't, and undoing takes it back
  await ops({ op: 'task.complete', task: 'jr3' }, { op: 'task.skip', task: 'jr3' });
  assert.deepEqual(await totals(), [3, 2, 2, 3]);
  const again = id();
  await post('ops', { ops: [{ id: again, op: 'task.complete', task: 'jr3' }] });
  await ops({ op: 'task.uncomplete', task: 'jr3', completion: again, set: {} });
  assert.deepEqual(await totals(), [3, 2, 2, 3]);
  // reopening and finishing again is still one task
  await ops({ op: 'task.save', task: 'jr1', set: { status: 'todo' } }, { op: 'task.complete', task: 'jr1' });
  assert.deepEqual(await totals(), [3, 2, 2, 3]);
  // the list has the same tasks, newest first, and only those of the days and project asked for
  const list = async query => (await (await req('/api/journey/tasks?' + query)).json()).map(x => x.title);
  assert.deepEqual(await list('from=2020-01-01&to=2100-01-01&project=jr'), ['Once', 'Daily', 'Late']);
  assert.deepEqual(await list('from=2020-01-01&to=2020-02-01&project=jr'), []);
  await ops({ op: 'project.save', project: 'jr', set: { kind: 'knowledge' } });
  assert.deepEqual(await totals(), [0, 0, 0, 0]);
  await ops({ op: 'project.delete', project: 'jr' });
});
test('Todoist import is complete and safe to run again', async () => {
  const go = async () => {
    let r = await (await post('import', { restart: true })).json();
    for (let i = 0; i < 60 && !r.done; i++) {
      r = await (await post('import', {})).json();
      assert.ok(!r.error, r.error);
    }
    return r;
  };
  const r = await go();
  assert.deepEqual(
    [r.done, r.stored.open, r.stored.done, r.stored.comments, r.stored.unclear],
    [true, 130, 1, 1, 1],
  );
  let s = await state();
  const t = s.tasks.find(t => t.id === 'ta1');
  assert.deepEqual(
    [t.section, t.due_date, t.due_time, t.repeat, t.remind_before],
    ['Bills', '2099-01-05', '18:00', { f: 'm', n: 1, md: 5 }, 30],
  );
  assert.equal(s.tasks.find(t => t.id === 'ta3').parent_id, 'ta1');
  assert.equal(s.tasks.find(t => t.id === 'ta0').priority, 1);
  assert.equal(s.tasks.find(t => t.id === 'ta7').repeat_text, 'every 3rd friday');
  assert.equal(s.initiatives.find(i => i.id === 'ipar').name, 'Life');
  assert.equal(s.projects.find(p => p.id === 'phome').initiative_id, 'ipar');
  assert.equal(s.projects.find(p => p.id === 'pold').status, 'archived');
  const nums = s.tasks.filter(t => t.project_id === 'inbox').map(t => t.num);
  assert.equal(new Set(nums).size, nums.length);
  assert.ok(!nums.includes(0));
  await ops(
    { op: 'task.save', task: 'ta2', set: { title: 'Edited in the hub' } },
    { op: 'task.delete', task: 'ta4' },
  );
  await go();
  s = await state();
  assert.equal(s.tasks.find(t => t.id === 'ta2').title, 'Edited in the hub');
  assert.ok(!s.tasks.some(t => t.id === 'ta4'));
});
test('the Journey also has the days of this month before the road began', async () => {
  const day = finishedAt.slice(0, 10),
    { days } = await (await req('/api/journey')).json(),
    list = await (await req(`/api/journey/tasks?from=${day}&to=${day}&project=`)).json();
  assert.ok(list.some(x => x.title === 'Finished thing'));
  assert.equal(
    days.filter(d => d.day === day).reduce((n, d) => n + d.done, 0),
    list.length,
  );
});
const at = (d, h) => ({ dateTime: `${d}T${h}:00Z`, timeZone: 'America/Sao_Paulo' }),
  day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10),
  C = 'cal@example.com';
const ev = async x => (await state()).events.find(e => e.id === x),
  save = async (x, set) => {
    const [r] = await ops({ op: 'event.save', cal: C, event: x, set });
    assert.ok(!r.error, r.error);
  };
test('calendar: both directions', async () => {
  for (let i = 0; i < 230; i++)
    put({
      id: 'g' + i,
      summary: 'Event ' + i,
      start: at(day(1 + (i % 20)), '12:00'),
      end: at(day(1 + (i % 20)), '13:00'),
    });
  assert.match(
    (await (await post('calendars/add', { id: 'nope@example.com' })).json()).error,
    /robot@example.com/,
  );
  assert.equal((await (await post('calendars/add', { id: C })).json()).writable, true);
  await sync();
  assert.equal((await state()).events.length, 230);
  put({ id: 'g1', summary: 'Moved in Google' });
  put({ id: 'g2', status: 'cancelled' });
  await sync();
  assert.equal((await ev('g1')).title, 'Moved in Google');
  assert.equal(await ev('g2'), undefined);
  await save('habc1', {
    title: 'From the hub',
    start: `${day(2)}T10:00:00Z`,
    end: `${day(2)}T11:00:00Z`,
    all_day: false,
    tz: 'America/Sao_Paulo',
  });
  await sync();
  assert.equal(g.events.get('habc1').summary, 'From the hub');
  await save('g3', { title: 'Renamed in the hub' });
  await sync();
  assert.equal(g.events.get('g3').summary, 'Renamed in the hub');
  assert.equal((await ev('g3')).pending, '');
  await save('g3', { start: day(3), end: day(4), all_day: true });
  await sync();
  assert.deepEqual(g.events.get('g3').start, { date: day(3) });
  await ops({ op: 'event.delete', cal: C, event: 'habc1' });
  await sync();
  assert.equal(g.events.get('habc1').status, 'cancelled');
  assert.equal(await ev('habc1'), undefined);
});
test('calendar: an outage loses nothing', async () => {
  g.down = true;
  await save('g5', { title: 'Edited while Google was down' });
  await post('sync', {});
  await wait(300);
  assert.equal((await ev('g5')).pending, 'update');
  assert.match((await state()).calendars[0].error, /503/);
  g.down = false;
  await sync();
  assert.equal(g.events.get('g5').summary, 'Edited while Google was down');
  assert.equal((await state()).calendars[0].error, '');
});
test('calendar: when both sides changed, the latest wins and the other is kept', async () => {
  g.down = true;
  await save('g6', { title: 'Hub edit, older' });
  await wait(300);
  put({ id: 'g6', summary: 'Google edit, newer' });
  g.down = false;
  await sync();
  assert.equal((await ev('g6')).title, 'Google edit, newer');
  let c = (await state()).conflicts.find(c => c.event_id === 'g6');
  assert.equal(c.data.title, 'Hub edit, older');
  await ops({ op: 'conflict.restore', conflict: c.id });
  await sync();
  assert.equal(g.events.get('g6').summary, 'Hub edit, older');
  g.down = true;
  put({ id: 'g7', summary: 'Google edit, older' });
  await wait(20);
  await save('g7', { title: 'Hub edit, newer' });
  await wait(300);
  g.down = false;
  await sync();
  assert.equal(g.events.get('g7').summary, 'Hub edit, newer');
  c = (await state()).conflicts.find(c => c.event_id === 'g7');
  assert.equal(c.data.title, 'Google edit, older');
  g.refuse = 'Not allowed here';
  await save('g8', { title: 'Will be refused' });
  await sync();
  g.refuse = '';
  assert.equal((await ev('g8')).title, 'Event 8');
  assert.ok((await state()).conflicts.some(c => c.event_id === 'g8'));
});
test('calendar: repeating events', async () => {
  await save('hdef1', {
    title: 'Class',
    start: `${day(1)}T10:00:00Z`,
    end: `${day(1)}T11:00:00Z`,
    all_day: false,
    tz: 'America/Sao_Paulo',
    rrule: 'RRULE:FREQ=WEEKLY',
  });
  await sync();
  const list = async () => (await state()).events.filter(e => e.series === 'hdef1');
  const l = await list();
  assert.equal(l.length, 3);
  assert.equal(await ev('hdef1'), undefined);
  await save(l[0].id, { title: 'Only this one' });
  await sync();
  assert.equal((await list()).filter(e => e.title === 'Class').length, 2);
  await post('series', { cal: C, event: l[1].id, set: { title: 'All of them' } });
  await sync();
  assert.ok((await list()).every(e => e.title === 'All of them'));
  await post('series', { cal: C, event: l[1].id, remove: true });
  await sync();
  assert.equal((await list()).length, 0);
});
test('Claude connector: approval, tools and undo', async () => {
  const meta = await (await fetch(base + '/.well-known/oauth-protected-resource/mcp')).json();
  assert.equal(meta.resource, base + '/mcp');
  const cb = 'https://claude.ai/api/mcp/auth_callback',
    c = await (
      await fetch(base + '/oauth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          client_name: '<b>Claude</b>',
          redirect_uris: [cb],
          token_endpoint_auth_method: 'none',
        }),
      })
    ).json(),
    v = 'v'.repeat(50);
  const q =
    '/authorize?' +
    new URLSearchParams({
      client_id: c.client_id,
      redirect_uri: cb,
      response_type: 'code',
      scope: 'hub',
      state: 's',
      code_challenge: createHash('sha256').update(v).digest('base64url'),
      code_challenge_method: 'S256',
      resource: base + '/mcp',
    });
  assert.match(
    (await fetch(base + q, { redirect: 'manual' })).headers.get('location'),
    /\/auth\/login\?next=/,
  );
  const page = await req(q),
    html = await page.text();
  assert.ok(!html.includes('<b>Claude</b>'));
  assert.match(html, /claude\.ai/);
  const ck =
      cookie +
      '; ' +
      page.headers
        .getSetCookie()
        .map(x => x.split(';')[0])
        .join('; '),
    form = d => ({
      method: 'POST',
      redirect: 'manual',
      headers: { cookie: ck, origin: d },
      body: new URLSearchParams({
        handle: html
          .match(/name="handle" value="([^"]+)"/)[1]
          .replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)),
        decision: 'approve',
      }),
    });
  assert.equal((await fetch(base + q, form('https://evil.example'))).status, 403);
  const code = new URL((await fetch(base + q, form(base))).headers.get('location')).searchParams.get('code');
  assert.ok(code);
  const tok = await (
    await fetch(base + '/oauth/token', {
      method: 'POST',
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        client_id: c.client_id,
        redirect_uri: cb,
        code_verifier: v,
        resource: base + '/mcp',
      }),
    })
  ).json();
  assert.ok(tok.access_token, JSON.stringify(tok));
  const rpc = async (method, params) =>
    (
      await (
        await fetch(base + '/mcp', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + tok.access_token, 'content-type': 'application/json' },
          body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
        })
      ).json()
    ).result;
  const call = async (name, args = {}) => {
    const r = await rpc('tools/call', { name, arguments: args });
    return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text);
  };
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).protocolVersion, '2025-06-18');
  assert.ok((await rpc('tools/list')).tools.length > 10);
  assert.ok(
    (await call('get_overview')).initiatives.some(
      i => i.name === 'Health' && i.projects[0].name === 'Running',
    ),
  );
  await call('save_initiative', { name: 'Travel' });
  await call('save_project', { name: 'Lisbon trip', initiative: 'Travel' });
  for (const name of ['Beach', 'Andes']) await call('save_project', { name, initiative: 'Travel' });
  await call('save_initiative', { id: 'Travel', project_order: ['Andes', 'Beach'] });
  assert.deepEqual(
    (await call('get_overview')).initiatives.find(i => i.name === 'Travel').projects.map(p => p.name),
    ['Andes', 'Beach', 'Lisbon trip'],
  );
  await call('save_initiative', { id: 'Travel', project_order: '["Beach","Lisbon trip"]' });
  assert.deepEqual(
    (await call('get_overview')).initiatives.find(i => i.name === 'Travel').projects.map(p => p.name),
    ['Beach', 'Lisbon trip', 'Andes'],
  ); // a client with an old tool list sends text
  const {
    created: [t],
  } = await call('create_tasks', {
    tasks: [
      { title: 'Book hotel', project: 'lisbon', due: '2099-02-01 18:00', priority: 2, repeat: 'every week' },
    ],
  });
  assert.deepEqual([t.id, t.due, t.repeat], ['LT-1', '2099-02-01 18:00', 'every week']);
  assert.equal(
    (await call('update_tasks', { tasks: [{ id: 'LT-1', repeat: '', notes: 'Near the river' }] })).updated[0]
      .repeat,
    undefined,
  );
  assert.equal((await call('complete_tasks', { ids: ['lt-1'] })).completed[0].status, 'done');
  const d = await call('delete_tasks', { ids: ['LT-1'] });
  assert.match((await call('get_task', { id: 'LT-1' })).error, /No task/);
  await call('restore', { token: d.deleted[0].undo_token });
  assert.equal((await call('get_task', { id: 'LT-1' })).notes, 'Near the river');
  assert.match(
    (await call('create_tasks', { tasks: [{ title: 'x', project: 'nothing' }] })).error,
    /There are:/,
  );
  const e = (await call('save_event', { title: 'Flight', start: `${day(5)} 07:40` })).saved;
  assert.equal(e.end, `${day(5)} 08:40`);
  assert.equal(g.events.get(e.id).summary, 'Flight');
  const m = (await call('save_event', { id: e.id, start: `${day(6)} 09:00` })).saved;
  assert.deepEqual([m.start, m.end], [`${day(6)} 09:00`, `${day(6)} 10:00`]);
  assert.ok((await call('search', { query: 'flight' })).events.length);
  await call('delete_event', { id: e.id });
  assert.equal(g.events.get(e.id).status, 'cancelled');
  await call('save_project', { id: 'Lisbon trip', kind: 'knowledge' });
  await call('update_tasks', { tasks: [{ id: 'LT-1', status: 'todo', deadline: '' }] });
  assert.ok(!(await call('list_tasks', { limit: 200 })).tasks.some(x => x.id === 'LT-1'));
  assert.equal((await call('list_tasks', { project: 'Lisbon trip' })).tasks.length, 1);
});
test('pages: hierarchy, links, versions and undo', async () => {
  await ops(
    { op: 'theme.save', theme: 'ha', set: { name: 'Trips' } },
    { op: 'theme.save', theme: 'hb', set: { name: 'Friends' } },
    {
      op: 'page.save',
      page: 'pa',
      by: 'phone',
      set: {
        title: 'Lisbon',
        theme_id: 'ha',
        body: '# Plan\nSee [[Ana]]',
        props: [['Status', 'Idea']],
        tags: ['city', 'city'],
      },
    },
  );
  await ops(
    { op: 'page.save', page: 'pb', set: { title: 'Museums', parent_id: 'pa', body: 'x' } },
    { op: 'page.save', page: 'pc', set: { title: 'Ana', theme_id: 'hb' } },
  );
  const p = async x => (await state()).pages.find(y => y.id === x),
    body = async x => (await (await req('/api/bodies?at=0')).json()).find(y => y.id === x);
  assert.deepEqual(
    [(await p('pb')).theme_id, (await p('pa')).tags, (await p('pa')).excerpt],
    ['ha', ['city'], 'Plan See Ana'],
  );
  assert.ok((await ops({ op: 'page.save', page: 'pa', set: { parent_id: 'pb' } }))[0].error);
  await ops({ op: 'page.save', page: 'pa', set: { theme_id: 'hb' } });
  assert.equal((await p('pb')).theme_id, 'hb');
  await ops({ op: 'page.save', page: 'pc', set: { title: 'Ana Maria' } });
  assert.equal((await body('pa')).body, '# Plan\nSee [[Ana Maria]]');
  const rev = (await p('pa')).rev;
  await ops({
    op: 'page.save',
    page: 'pa',
    by: 'phone',
    base: rev,
    set: { body: 'Phone text that is long enough' },
  });
  await ops({
    op: 'page.save',
    page: 'pa',
    by: 'laptop',
    base: rev,
    set: { body: 'Laptop text that is long enough' },
  });
  const v = await (await req('/api/versions?page=pa')).json();
  assert.equal(v[0].reason, 'edited in two places');
  assert.equal(
    (await (await req('/api/version?id=' + v[0].id)).json())[0].body,
    'Phone text that is long enough',
  );
  await ops({ op: 'page.save', page: 'pa', fresh: true, set: { title: 'Import again', body: 'no' } });
  assert.equal((await p('pa')).title, 'Lisbon');
  await ops({ op: 'page.delete', page: 'pa' });
  assert.ok(!(await p('pb')));
  await ops({ op: 'page.restore', page: 'pa' });
  assert.ok(await p('pb'));
});
test('Google Drive: connect, files, nightly backup, lost access', async () => {
  assert.match(
    (
      await (
        await fetch(base + '/api/upload?name=a.png', {
          method: 'POST',
          headers: { cookie, origin: base, 'content-type': 'image/png' },
          body: 'x',
        })
      ).json()
    ).error,
    /Connect Google Drive/,
  );
  assert.equal(
    (await fetch(base + '/auth/drive', { redirect: 'manual' })).headers.get('location'),
    base + '/',
  );
  const a = await req('/auth/drive'),
    u = new URL(a.headers.get('location'));
  assert.match(u.searchParams.get('scope'), /drive\.file$/);
  g.nonce = u.searchParams.get('nonce');
  await fetch(`${base}/auth/callback?code=x&state=${u.searchParams.get('state')}`, {
    redirect: 'manual',
    headers: { cookie: cookie + '; ' + a.headers.get('set-cookie').split(';')[0] },
  });
  assert.equal((await state()).drive, 'on');
  const up = (type, name, data) =>
      fetch(`${base}/api/upload?name=${name}&page=pa`, {
        method: 'POST',
        headers: { cookie, origin: base, 'content-type': type },
        body: data,
      }).then(r => r.json()),
    bytes = Buffer.from([1, 2, 3, 250]);
  const f = await up('image/png', 'map.png', bytes);
  assert.ok(f.image);
  const r = await req(f.url);
  assert.deepEqual(Buffer.from(await r.arrayBuffer()), bytes);
  assert.equal(r.headers.get('content-type'), 'image/png');
  const h = await up('text/html', 'x.html', '<script>');
  assert.match((await req(h.url)).headers.get('content-disposition'), /^attachment/);
  assert.equal((await fetch(base + f.url)).status, 401);
  assert.equal((await req('/api/file/other')).status, 400);
  let b = await (await post('backup', { start: true })).json();
  for (let i = 0; i < 30 && !b.done; i++) b = await (await post('backup', {})).json();
  assert.ok(b.done);
  const files = [...g.drive.values()].filter(x => x.parents?.[0] === b.folder),
    names = files.map(x => x.name);
  for (const n of ['tasks-1.json', 'pages-1.json', 'themes-1.json']) assert.ok(names.includes(n), n);
  assert.ok(JSON.parse(files.find(x => x.name === 'pages-1.json').data).some(x => x.title === 'Lisbon'));
  assert.ok(!files.some(x => /channel_token|refresh/.test(x.data)));
  g.revoked = true;
  assert.equal((await (await post('backup', { start: true })).json()).done ?? false, false);
  g.revoked = false;
});
test('reminders fire once, and the clock job runs', async () => {
  const s = await state(),
    p = Object.fromEntries(
      new Intl.DateTimeFormat('en-CA', {
        timeZone: s.tz,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
        .formatToParts(Date.now())
        .map(x => [x.type, x.value]),
    );
  await ops({
    op: 'task.save',
    task: 'rem1',
    set: {
      title: 'Take the cake out',
      due_date: `${p.year}-${p.month}-${p.day}`,
      due_time: `${p.hour}:${p.minute}`,
    },
  });
  assert.ok((await fetch(base + '/cdn-cgi/handler/scheduled')).ok);
  assert.deepEqual(
    (await (await req('/api/push/due')).json()).map(x => x.title),
    ['Take the cake out'],
  );
  await ops({ op: 'task.complete', task: 'rem1' });
  assert.equal((await (await req('/api/push/due')).json()).length, 0);
});
test('Claude: pages', async () => {
  const { all } = await import('./mcp-client.js');
  const call = await all(base, cookie);
  const { saved: p } = await call('save_page', {
    title: 'Porto weekend',
    theme: 'Viagens',
    body: '# Plan\n\nDay one\n\nDay two',
    fields: { Status: 'Done' },
  });
  assert.equal(p.theme, 'Viagens');
  assert.equal((await call('get_page', { id: 'porto weekend' })).body, '# Plan\nDay one\nDay two');
  await call('save_page', {
    id: p.id,
    find: 'Day two',
    replace_with: 'Day 2: $& Beach',
    append: '- Pastries',
    fields: { Status: '', With: 'Ana' },
  });
  const q = await call('get_page', { id: p.id });
  assert.equal(q.body, '# Plan\nDay one\nDay 2: $& Beach\n- Pastries');
  assert.deepEqual(q.fields, { With: 'Ana' });
  assert.match(
    (await call('save_page', { id: p.id, find: 'nope', replace_with: 'x' })).error,
    /not in the page/,
  );
  assert.ok((await call('search', { query: 'pastries' })).pages.length);
  assert.ok((await call('list_pages', { theme: 'viagens' })).pages.length);
  // What the owner just wrote is always kept when Claude replaces it, however soon.
  await ops({ op: 'page.save', page: p.id, by: 'phone', set: { body: 'Written by hand a moment ago' } });
  await call('save_page', { id: p.id, body: 'Replaced by Claude, and pastries' });
  const kept = await (await req('/api/versions?page=' + p.id)).json();
  assert.ok(
    (
      await Promise.all(kept.map(async v => (await (await req('/api/version?id=' + v.id)).json())[0].body))
    ).includes('Written by hand a moment ago'),
  );
  const d = await call('delete_page', { id: p.id });
  assert.ok((await call('get_page', { id: p.id })).error);
  await call('restore', { token: d.undo_token });
  assert.ok((await call('get_page', { id: p.id })).body);
});
test('pages live in an initiative or in one of its projects', async () => {
  const { all } = await import('./mcp-client.js'),
    t = await all(base, cookie),
    st = state,
    pg = async n => (await st()).pages.find(p => p.title === n);
  await t('save_initiative', { name: 'Culture' });
  await t('save_project', { name: 'Learn chess', key: 'CHESS', initiative: 'Culture' });
  await t('save_page', { title: 'Openings', project: 'Learn chess' });
  await t('save_page', { title: 'Reading list', initiative: 'Culture' });
  await t('save_page', { title: 'Sicilian', parent: 'Openings' });
  const s = await st(),
    i = s.initiatives.find(x => x.name === 'Culture').id,
    j = s.projects.find(x => x.name === 'Learn chess').id,
    f = n => {
      const p = s.pages.find(x => x.title === n);
      return [p.initiative_id, p.project_id];
    };
  assert.deepEqual(
    [f('Openings'), f('Reading list'), f('Sicilian')],
    [
      ['', j],
      [i, ''],
      ['', ''],
    ],
  );
  await t('save_page', { id: 'Reading list', project: 'CHESS' });
  let p = await pg('Reading list');
  assert.deepEqual([p.initiative_id, p.project_id], ['', j]);
  await t('save_page', { id: 'Reading list', initiative: 'Culture' });
  p = await pg('Reading list');
  assert.deepEqual([p.initiative_id, p.project_id], [i, '']);
  // notes stored as tasks become pages word for word; dated ones are refused and nothing changes
  const made = await t('create_tasks', {
      tasks: [
        {
          title: 'Endgames [book](https://example.com/x)',
          notes: 'Rook first',
          project: 'CHESS',
          labels: ['study'],
        },
        { title: 'Club night', project: 'CHESS', due: '2031-01-01' },
      ],
    }),
    ids = JSON.stringify(made)
      .match(/CHESS-\d+/g)
      .filter((x, i, l) => l.indexOf(x) === i);
  await t('create_tasks', { tasks: [{ title: 'Pawns', parent: ids[0], notes: 'two lines\nhere' }] });
  await t('add_comment', { id: ids[0], text: 'good one' });
  const png = Buffer.from('89504e470d0a1a0a0001', 'hex').toString('base64'),
    pic = await t('add_file', { task: ids[0], name: 'board [1].png', content: png });
  assert.match(pic.markdown, /^!\[board 1\.png\]\(\/api\/file\/[\w-]+\)$/);
  assert.ok((await t('get_task', { id: ids[0] })).notes.endsWith(pic.markdown));
  assert.equal((await req(pic.markdown.match(/\((.+)\)/)[1])).headers.get('content-type'), 'image/png');
  assert.match((await t('add_file', { name: 'x.png', content: btoa('<script>') })).error, /PNG/);
  assert.match((await t('add_file', { name: 'x.png', content: '%%%' })).error, /base64/);
  const old = JSON.stringify(
    await t('create_tasks', { tasks: [{ title: 'Read chapter 1', parent: ids[0], due: '2020-02-03' }] }),
  ).match(/CHESS-\d+/)[0];
  await t('complete_tasks', { ids: [old] });
  const before = (await st()).pages.length;
  assert.match((await t('turn_into_pages', { ids, project: 'CHESS' })).error, /due date/);
  assert.equal((await st()).pages.length, before);
  await t('turn_into_pages', { ids: [ids[0]], project: 'CHESS' });
  const e = await pg('Endgames book'),
    body = JSON.stringify(await t('get_page', { id: 'Endgames book' }));
  assert.equal(e.project_id, j);
  assert.deepEqual(e.tags, ['study']);
  for (const w of [
    'https://example.com/x',
    'Rook first',
    'Pawns',
    'two lines',
    '[x] Read chapter 1 (2020-02-03)',
    'here',
    'good one',
  ])
    assert.ok(body.includes(w), w);
  assert.ok(!(await st()).tasks.some(x => /Endgames|Pawns/.test(x.title)));
});
test('signing out ends the session', async () => {
  assert.equal((await post('logout', {})).status, 204);
  assert.equal((await req('/api/state')).status, 401);
});
test('a page has a link that opens it, also after signing in', async () => {
  cookie = (await login()).headers
    .getSetCookie()
    .map(x => x.split(';')[0])
    .find(x => x.startsWith('__Host-hub='));
  const { all } = await import('./mcp-client.js'),
    call = await all(base, cookie),
    { saved: p } = await call('save_page', { title: 'Linked page' }),
    link = `${base}/#n-${p.id}`;
  assert.equal(p.link, link);
  assert.equal((await call('get_page', { id: p.id })).link, link);
  assert.equal((await call('search', { query: 'Linked page' })).pages[0].link, link);
  const made = (await call('create_tasks', { tasks: [{ title: 'Linked task' }] })).created[0],
    id = (await state()).tasks.find(x => x.title === 'Linked task').id;
  assert.equal(made.link, `${base}/#task-${id}`);
  assert.equal((await call('get_task', { id: made.id })).link, made.link);
  assert.equal((await call('search', { query: 'Linked task' })).tasks[0].link, made.link);
  const back = async next => {
    const a = await fetch(`${base}/auth/login?next=${encodeURIComponent(next)}`, { redirect: 'manual' }),
      u = new URL(a.headers.get('location'));
    g.nonce = u.searchParams.get('nonce');
    return (
      await fetch(`${base}/auth/callback?code=x&state=${u.searchParams.get('state')}`, {
        redirect: 'manual',
        headers: { cookie: a.headers.get('set-cookie').split(';')[0] },
      })
    ).headers.get('location');
  };
  assert.equal(await back('/#n-' + p.id), '/#n-' + p.id);
  for (const bad of ['//evil.example', '/#n-1\n//evil', 'https://evil.example/#n-1', '/\\evil.example'])
    assert.equal(await back(bad), '/');
});
