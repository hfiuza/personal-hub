import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { g, put } from './mock.js';
import { start } from './start.js';
let hub, base, cookie = '';
const id = () => randomUUID().replaceAll('-', ''), wait = ms => new Promise(r => setTimeout(r, ms));
const req = (path, o = {}) => fetch(base + path, { redirect: 'manual', ...o, headers: { cookie, ...o.headers } });
const post = (path, body, h = {}) => req('/api/' + path, { method: 'POST', body: JSON.stringify(body), headers: { origin: base, 'content-type': 'application/json', ...h } });
const ops = async (...o) => (await (await post('ops', { ops: o.map(x => ({ id: id(), ...x })) })).json()).results;
const state = async () => (await req('/api/state')).json();
const sync = async () => { for (let i = 0; i < 20; i++) { const r = await (await post('sync', {})).json(); if (!r.more && !r.busy) return; await wait(100); } throw new Error('sync never finished'); };
async function login() {
  const a = await fetch(base + '/auth/login', { redirect: 'manual' }), u = new URL(a.headers.get('location')); g.nonce = u.searchParams.get('nonce');
  return fetch(`${base}/auth/callback?code=x&state=${u.searchParams.get('state')}`, { redirect: 'manual', headers: { cookie: a.headers.get('set-cookie').split(';')[0] } });
}
before(async () => { hub = await start(8791, 8792); base = hub.base; });
after(() => hub?.stop());

test('only the owner gets in', async () => {
  for (const p of ['/api/state', '/api/export', '/api/setup', '/api/comments?task=x']) assert.equal((await fetch(base + p)).status, 401, p);
  assert.equal((await fetch(base + '/api/ops', { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(base + '/mcp', { method: 'POST', body: '{}' })).status, 401);
  g.email = 'stranger@example.com'; const s = await login(); assert.equal(s.status, 403); assert.ok(!/__Host-hub=./.test(s.headers.get('set-cookie') || ''));
  g.email = 'owner@example.com'; const r = await login(); assert.equal(r.status, 302); cookie = r.headers.getSetCookie().find(c => c.startsWith('__Host-hub')).split(';')[0];
  assert.equal((await req('/api/state')).status, 200);
  assert.equal((await post('ops', { ops: [] }, { origin: 'https://evil.example' })).status, 403);
  assert.equal((await fetch(base + '/auth/callback?code=x&state=forged', { redirect: 'manual' })).status, 400);
  assert.equal((await fetch(base + '/hooks/calendar', { method: 'POST', headers: { 'x-goog-channel-id': 'x' } })).status, 404);
});
test('initiatives, projects and tasks', async () => {
  await ops({ op: 'initiative.save', initiative: 'i1', set: { name: 'Health' } }, { op: 'project.save', project: 'p1', set: { name: 'Running', initiative_id: 'i1' } }, { op: 'task.save', task: 'x1', set: { title: 'Buy shoes', project_id: 'p1' } }, { op: 'task.save', task: 'x2', set: { title: 'Compare', parent_id: 'x1' } });
  let s = await state(); const t = x => s.tasks.find(y => y.id === x);
  assert.equal(s.projects.find(p => p.id === 'p1').key, 'RUNN'); assert.deepEqual([t('x1').num, t('x2').num, t('x2').project_id], [1, 2, 'p1']);
  const [cycle, title, date] = await ops({ op: 'task.save', task: 'x1', set: { parent_id: 'x2' } }, { op: 'task.save', task: 'x9', set: { title: ' ' } }, { op: 'task.save', task: 'x1', set: { due_date: '2026-02-31' } }); assert.ok(cycle.error && title.error && date.error);
  await ops({ op: 'task.delete', task: 'x1' }); s = await state(); assert.ok(!t('x1') && !t('x2')); await ops({ op: 'task.restore', task: 'x1' }); s = await state(); assert.ok(t('x1') && t('x2'));
  await ops({ op: 'initiative.delete', initiative: 'i1' }); assert.ok((await state()).projects.some(p => p.id === 'p1')); await ops({ op: 'initiative.restore', initiative: 'i1' });
});
test('a repeated request changes nothing twice', async () => {
  await ops({ op: 'task.save', task: 'r1', set: { title: 'Water plants', due_date: '2099-01-01', repeat: { f: 'd', n: 1 } } });
  const o = { id: id(), op: 'task.complete', task: 'r1', today: '2026-12-24' }; await post('ops', { ops: [o] }); await post('ops', { ops: [o] });
  assert.equal((await state()).tasks.find(t => t.id === 'r1').due_date, '2099-01-02');
});
test('Todoist import is complete and safe to run again', async () => {
  const go = async () => { let r = await (await post('import', { restart: true })).json(); for (let i = 0; i < 60 && !r.done; i++) { r = await (await post('import', {})).json(); assert.ok(!r.error, r.error); } return r; };
  const r = await go(); assert.deepEqual([r.done, r.stored.open, r.stored.done, r.stored.comments, r.stored.unclear], [true, 130, 1, 1, 1]);
  let s = await state(); const t = s.tasks.find(t => t.id === 'ta1');
  assert.deepEqual([t.section, t.due_date, t.due_time, t.repeat, t.remind_before], ['Bills', '2099-01-05', '18:00', { f: 'm', n: 1, md: 5 }, 30]);
  assert.equal(s.tasks.find(t => t.id === 'ta3').parent_id, 'ta1'); assert.equal(s.tasks.find(t => t.id === 'ta0').priority, 1); assert.equal(s.tasks.find(t => t.id === 'ta7').repeat_text, 'every 3rd friday');
  assert.equal(s.initiatives.find(i => i.id === 'ipar').name, 'Life'); assert.equal(s.projects.find(p => p.id === 'phome').initiative_id, 'ipar'); assert.equal(s.projects.find(p => p.id === 'pold').status, 'archived');
  const nums = s.tasks.filter(t => t.project_id === 'inbox').map(t => t.num); assert.equal(new Set(nums).size, nums.length); assert.ok(!nums.includes(0));
  await ops({ op: 'task.save', task: 'ta2', set: { title: 'Edited in the hub' } }, { op: 'task.delete', task: 'ta4' }); await go(); s = await state();
  assert.equal(s.tasks.find(t => t.id === 'ta2').title, 'Edited in the hub'); assert.ok(!s.tasks.some(t => t.id === 'ta4'));
});
const at = (d, h) => ({ dateTime: `${d}T${h}:00Z`, timeZone: 'America/Sao_Paulo' }), day = n => new Date(Date.now() + n * 864e5).toISOString().slice(0, 10), C = 'cal@example.com';
const ev = async x => (await state()).events.find(e => e.id === x), save = async (x, set) => { const [r] = await ops({ op: 'event.save', cal: C, event: x, set }); assert.ok(!r.error, r.error); };
test('calendar: both directions', async () => {
  for (let i = 0; i < 230; i++) put({ id: 'g' + i, summary: 'Event ' + i, start: at(day(1 + i % 20), '12:00'), end: at(day(1 + i % 20), '13:00') });
  assert.match((await (await post('calendars/add', { id: 'nope@example.com' })).json()).error, /robot@example.com/);
  assert.equal((await (await post('calendars/add', { id: C })).json()).writable, true); await sync();
  assert.equal((await state()).events.length, 230);
  put({ id: 'g1', summary: 'Moved in Google' }); put({ id: 'g2', status: 'cancelled' }); await sync(); assert.equal((await ev('g1')).title, 'Moved in Google'); assert.equal(await ev('g2'), undefined);
  await save('habc1', { title: 'From the hub', start: `${day(2)}T10:00:00Z`, end: `${day(2)}T11:00:00Z`, all_day: false, tz: 'America/Sao_Paulo' }); await sync(); assert.equal(g.events.get('habc1').summary, 'From the hub');
  await save('g3', { title: 'Renamed in the hub' }); await sync(); assert.equal(g.events.get('g3').summary, 'Renamed in the hub'); assert.equal((await ev('g3')).pending, '');
  await save('g3', { start: day(3), end: day(4), all_day: true }); await sync(); assert.deepEqual(g.events.get('g3').start, { date: day(3) });
  await ops({ op: 'event.delete', cal: C, event: 'habc1' }); await sync(); assert.equal(g.events.get('habc1').status, 'cancelled'); assert.equal(await ev('habc1'), undefined);
});
test('calendar: an outage loses nothing', async () => {
  g.down = true; await save('g5', { title: 'Edited while Google was down' }); await post('sync', {}); await wait(300); assert.equal((await ev('g5')).pending, 'update'); assert.match((await state()).calendars[0].error, /503/);
  g.down = false; await sync(); assert.equal(g.events.get('g5').summary, 'Edited while Google was down'); assert.equal((await state()).calendars[0].error, '');
});
test('calendar: when both sides changed, the latest wins and the other is kept', async () => {
  g.down = true; await save('g6', { title: 'Hub edit, older' }); await wait(300); put({ id: 'g6', summary: 'Google edit, newer' }); g.down = false; await sync();
  assert.equal((await ev('g6')).title, 'Google edit, newer'); let c = (await state()).conflicts.find(c => c.event_id === 'g6'); assert.equal(c.data.title, 'Hub edit, older');
  await ops({ op: 'conflict.restore', conflict: c.id }); await sync(); assert.equal(g.events.get('g6').summary, 'Hub edit, older');
  g.down = true; put({ id: 'g7', summary: 'Google edit, older' }); await wait(20); await save('g7', { title: 'Hub edit, newer' }); await wait(300); g.down = false; await sync();
  assert.equal(g.events.get('g7').summary, 'Hub edit, newer'); c = (await state()).conflicts.find(c => c.event_id === 'g7'); assert.equal(c.data.title, 'Google edit, older');
  g.refuse = 'Not allowed here'; await save('g8', { title: 'Will be refused' }); await sync(); g.refuse = ''; assert.equal((await ev('g8')).title, 'Event 8'); assert.ok((await state()).conflicts.some(c => c.event_id === 'g8'));
});
test('calendar: repeating events', async () => {
  await save('hdef1', { title: 'Class', start: `${day(1)}T10:00:00Z`, end: `${day(1)}T11:00:00Z`, all_day: false, tz: 'America/Sao_Paulo', rrule: 'RRULE:FREQ=WEEKLY' }); await sync();
  const list = async () => (await state()).events.filter(e => e.series === 'hdef1'); let l = await list(); assert.equal(l.length, 3); assert.equal(await ev('hdef1'), undefined);
  await save(l[0].id, { title: 'Only this one' }); await sync(); assert.equal((await list()).filter(e => e.title === 'Class').length, 2);
  await post('series', { cal: C, event: l[1].id, set: { title: 'All of them' } }); await sync(); assert.ok((await list()).every(e => e.title === 'All of them'));
  await post('series', { cal: C, event: l[1].id, remove: true }); await sync(); assert.equal((await list()).length, 0);
});
test('Claude connector: approval, tools and undo', async () => {
  const meta = await (await fetch(base + '/.well-known/oauth-protected-resource/mcp')).json(); assert.equal(meta.resource, base + '/mcp');
  const cb = 'https://claude.ai/api/mcp/auth_callback', c = await (await fetch(base + '/oauth/register', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ client_name: '<b>Claude</b>', redirect_uris: [cb], token_endpoint_auth_method: 'none' }) })).json(), v = 'v'.repeat(50);
  const q = '/authorize?' + new URLSearchParams({ client_id: c.client_id, redirect_uri: cb, response_type: 'code', scope: 'hub', state: 's', code_challenge: createHash('sha256').update(v).digest('base64url'), code_challenge_method: 'S256', resource: base + '/mcp' });
  assert.match((await fetch(base + q, { redirect: 'manual' })).headers.get('location'), /\/auth\/login\?next=/);
  const page = await req(q), html = await page.text(); assert.ok(!html.includes('<b>Claude</b>')); assert.match(html, /claude\.ai/);
  const ck = cookie + '; ' + page.headers.getSetCookie().map(x => x.split(';')[0]).join('; '), form = d => ({ method: 'POST', redirect: 'manual', headers: { cookie: ck, origin: d }, body: new URLSearchParams({ handle: html.match(/name="handle" value="([^"]+)"/)[1].replace(/&#(\d+);/g, (m, n) => String.fromCharCode(n)), decision: 'approve' }) });
  assert.equal((await fetch(base + q, form('https://evil.example'))).status, 403);
  const code = new URL((await fetch(base + q, form(base))).headers.get('location')).searchParams.get('code'); assert.ok(code);
  const tok = await (await fetch(base + '/oauth/token', { method: 'POST', body: new URLSearchParams({ grant_type: 'authorization_code', code, client_id: c.client_id, redirect_uri: cb, code_verifier: v, resource: base + '/mcp' }) })).json(); assert.ok(tok.access_token, JSON.stringify(tok));
  const rpc = async (method, params) => (await (await fetch(base + '/mcp', { method: 'POST', headers: { authorization: 'Bearer ' + tok.access_token, 'content-type': 'application/json' }, body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }) })).json()).result;
  const call = async (name, args = {}) => { const r = await rpc('tools/call', { name, arguments: args }); return r.isError ? { error: r.content[0].text } : JSON.parse(r.content[0].text); };
  assert.equal((await rpc('initialize', { protocolVersion: '2025-06-18' })).protocolVersion, '2025-06-18'); assert.ok((await rpc('tools/list')).tools.length > 10);
  assert.ok((await call('get_overview')).initiatives.some(i => i.name === 'Health' && i.projects[0].name === 'Running'));
  await call('save_initiative', { name: 'Travel' }); await call('save_project', { name: 'Lisbon trip', initiative: 'Travel' });
  const { created: [t] } = await call('create_tasks', { tasks: [{ title: 'Book hotel', project: 'lisbon', due: '2099-02-01 18:00', priority: 2, repeat: 'every week' }] }); assert.deepEqual([t.id, t.due, t.repeat], ['LT-1', '2099-02-01 18:00', 'every week']);
  assert.equal((await call('update_tasks', { tasks: [{ id: 'LT-1', repeat: '', notes: 'Near the river' }] })).updated[0].repeat, undefined);
  assert.equal((await call('complete_tasks', { ids: ['lt-1'] })).completed[0].status, 'done');
  const d = await call('delete_tasks', { ids: ['LT-1'] }); assert.match((await call('get_task', { id: 'LT-1' })).error, /No task/); await call('restore', { token: d.deleted[0].undo_token }); assert.equal((await call('get_task', { id: 'LT-1' })).notes, 'Near the river');
  assert.match((await call('create_tasks', { tasks: [{ title: 'x', project: 'nothing' }] })).error, /There are:/);
  const e = (await call('save_event', { title: 'Flight', start: `${day(5)} 07:40` })).saved; assert.equal(e.end, `${day(5)} 08:40`); assert.equal(g.events.get(e.id).summary, 'Flight');
  const m = (await call('save_event', { id: e.id, start: `${day(6)} 09:00` })).saved; assert.deepEqual([m.start, m.end], [`${day(6)} 09:00`, `${day(6)} 10:00`]);
  assert.ok((await call('search', { query: 'flight' })).events.length); await call('delete_event', { id: e.id }); assert.equal(g.events.get(e.id).status, 'cancelled');
  await call('save_project', { id: 'Lisbon trip', kind: 'knowledge' }); await call('update_tasks', { tasks: [{ id: 'LT-1', status: 'todo', due: '' }] }); assert.ok(!(await call('list_tasks', { limit: 200 })).tasks.some(x => x.id === 'LT-1')); assert.equal((await call('list_tasks', { project: 'Lisbon trip' })).tasks.length, 1);
});
test('reminders fire once, and the clock job runs', async () => {
  const s = await state(), p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: s.tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(Date.now()).map(x => [x.type, x.value]));
  await ops({ op: 'task.save', task: 'rem1', set: { title: 'Take the cake out', due_date: `${p.year}-${p.month}-${p.day}`, due_time: `${p.hour}:${p.minute}` } });
  assert.ok((await fetch(base + '/cdn-cgi/handler/scheduled')).ok); assert.deepEqual((await (await req('/api/push/due')).json()).map(x => x.title), ['Take the cake out']);
  await ops({ op: 'task.complete', task: 'rem1' }); assert.equal((await (await req('/api/push/due')).json()).length, 0);
});
test('signing out ends the session', async () => { assert.equal((await post('logout', {})).status, 204); assert.equal((await req('/api/state')).status, 401); });
