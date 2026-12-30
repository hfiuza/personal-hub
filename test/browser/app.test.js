/* global document, location, window -- used inside the page */
// Uses the app the way its owner does: a real browser, at phone width with taps and on a wide screen with clicks.
// Needs Chrome. Run with `npm run test:browser`; set CHROME to its path if it isn't found.
import test, { after, before } from 'node:test';
import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { totals, weekStart } from '../../public/journey.js';
import { g } from '../mock.js';
import { start } from '../start.js';

let hub, browser, cookie;
const DEVICES = {
  wide: { viewport: { width: 1280, height: 850 } },
  phone: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true },
};
const api = async (path, body) => {
  const r = await fetch(`${hub.base}/api/${path}`, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, origin: hub.base, 'content-type': 'application/json' },
    body: body && JSON.stringify(body),
  });
  return r.json();
};
let opNumber = 0;
const ops = (...list) => api('ops', { ops: list.map(o => ({ id: `browser${opNumber++}`, ...o })) });

/** Waits until the server has what `find` looks for. */
async function saved(find) {
  for (let i = 0; i < 40; i++) {
    const hit = find(await api('state'));
    if (hit) return hit;
    await new Promise(r => setTimeout(r, 100));
  }
  return null;
}
const task = title => saved(s => s.tasks.find(t => t.title === title));

before(async () => {
  hub = await start(8793, 8794);
  const login = await fetch(hub.base + '/auth/login', { redirect: 'manual' }),
    asked = new URL(login.headers.get('location')).searchParams;
  g.nonce = asked.get('nonce');
  const back = await fetch(`${hub.base}/auth/callback?code=x&state=${asked.get('state')}`, {
    redirect: 'manual',
    headers: { cookie: login.headers.get('set-cookie').split(';')[0] },
  });
  cookie = back.headers
    .getSetCookie()
    .find(c => c.startsWith('__Host-hub='))
    .split(';')[0];
  const drive = await fetch(hub.base + '/auth/drive', { redirect: 'manual', headers: { cookie } }),
    grant = new URL(drive.headers.get('location')).searchParams;
  g.nonce = grant.get('nonce');
  await fetch(`${hub.base}/auth/callback?code=x&state=${grant.get('state')}`, {
    redirect: 'manual',
    headers: { cookie: cookie + '; ' + drive.headers.get('set-cookie').split(';')[0] },
  });
  await ops(
    { op: 'project.save', project: 'p1', set: { name: 'House' } },
    {
      op: 'task.save',
      task: 'daily',
      set: { title: 'Stretch', due_date: '2099-01-01', repeat: { f: 'd', n: 1 } },
    },
  );
  await api('calendars/add', { id: 'cal@example.com' });
  await api('sync', {});
  browser = await chromium.launch({
    ...(process.env.CHROME ? { executablePath: process.env.CHROME } : { channel: 'chrome' }),
    args: process.env.CI || process.getuid?.() === 0 ? ['--no-sandbox'] : [],
  });
});
after(async () => {
  await browser?.close();
  hub?.stop();
});

for (const [device, options] of Object.entries(DEVICES)) {
  const open = async (t, route) => {
    const context = await browser.newContext(options);
    t.after(() => context.close());
    const [name, value] = [cookie.slice(0, cookie.indexOf('=')), cookie.slice(cookie.indexOf('=') + 1)];
    await context.addCookies([
      { name, value, url: hub.base.replace('http:', 'https:'), secure: true, httpOnly: true },
    ]);
    const page = await context.newPage(),
      errors = [];
    page.setDefaultTimeout(5000);
    page.on('pageerror', e => errors.push(e.message));
    t.after(() => assert.deepEqual(errors, []));
    await page.goto(`${hub.base}/#${route}`);
    await page.waitForSelector('#view .head');
    const press = target => (options.hasTouch ? page.locator(target).tap() : page.locator(target).click());
    const tab = id => press(options.hasTouch ? `#tabs [data-id=${id}]` : `#side .nav [data-id=${id}]`);
    return { context, page, press, tab };
  };
  const ADD = '#add .btn.main';

  test(`${device}: the Add button adds a task`, async t => {
    const { page, press } = await open(t, 'today');
    await page.fill('#q', `Water plants ${device}`);
    await press(ADD);
    assert.ok(await task(`Water plants ${device}`));
    assert.equal(await page.inputValue('#q'), '');
  });
  test(`${device}: Add still adds a task after coming back from Calendar`, async t => {
    const { page, press, tab } = await open(t, 'today');
    await tab('calendar');
    assert.equal(await page.inputValue('#qk'), 'e');
    await page.goBack();
    await page.waitForSelector('h1:text("Today")');
    assert.equal(await page.inputValue('#qk'), '');
    await page.fill('#q', `After calendar ${device}`);
    await press(ADD);
    assert.ok(await task(`After calendar ${device}`));
  });
  test(`${device}: Add never loses text or stays silent`, async t => {
    const { page, press } = await open(t, 'today');
    await press(ADD);
    assert.match(await page.textContent('#toast span'), /Write it in the box/);
    assert.equal(await page.evaluate(() => document.activeElement.id), 'q');
    await page.fill('#q', 'tomorrow');
    await press(ADD);
    assert.match(await page.textContent('#toast span'), /title/);
    assert.equal(await page.inputValue('#q'), 'tomorrow');
  });
  test(`${device}: Add on Calendar adds an event`, async t => {
    const { page, press } = await open(t, 'calendar');
    await page.fill('#q', `Dinner ${device} tomorrow 20:00`);
    await press(ADD);
    assert.ok(await saved(s => s.events.find(e => e.title === `Dinner ${device}`)));
  });
  test(`${device}: complete, skip and undo`, async t => {
    const { page, press } = await open(t, 'task-daily');
    const due = () => api('state').then(s => s.tasks.find(x => x.id === 'daily').deadline);
    const before = await due();
    const movesTo = async (same, what) =>
      assert.ok(await saved(s => (s.tasks.find(x => x.id === 'daily').deadline === before) === same), what);
    await press('#panel [data-a=skip]');
    await movesTo(false, 'skipping moves it on');
    await press('#toast button');
    await movesTo(true, 'undo brings it back');
    await page.evaluate(() => (location.hash = 'task-daily'));
    await press('#panel [data-a=complete]');
    await movesTo(false, 'completing moves it on');
    await press('#toast button');
    await movesTo(true, 'undo brings it back');
  });
  test(`${device}: a link with a task's number opens it`, async t => {
    const s = await api('state'),
      x = s.tasks.find(x => x.id === 'daily'),
      { page } = await open(t, `task-${s.projects.find(p => p.id === x.project_id).key}-${x.num}`);
    assert.equal(await page.inputValue('#ptitle'), 'Stretch');
    assert.equal(await page.getAttribute('#panel [data-task]', 'data-task'), 'daily');
  });
  test(`${device}: a picture added to a task shows in its notes`, async t => {
    await ops({ op: 'task.save', task: `pic-${device}`, set: { title: `Bag ${device}`, notes: 'Dark one' } });
    const { page } = await open(t, `task-pic-${device}`);
    await page.setInputFiles('#nfile', {
      name: 'bag.png',
      mimeType: 'image/png',
      buffer: Buffer.from(
        'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==',
        'base64',
      ),
    });
    await page.waitForFunction(() => document.querySelector('#nview img')?.naturalWidth === 1);
    assert.ok(
      await saved(s => /^Dark one\n\n!\[bag\.png\]/.test(s.tasks.find(x => x.id === `pic-${device}`).notes)),
    );
  });
  test(`${device}: finishing a task moves the Journey`, async t => {
    const { page, press } = await open(t, 'today');
    const steps = () => page.locator('.strip .on').count();
    await page.waitForSelector('.strip');
    const before = await steps();
    await page.fill('#q', `Step ${device}`);
    await press(ADD);
    const made = await task(`Step ${device}`);
    await press(`#view [data-row="${made.id}"] .st`);
    await page.waitForFunction(n => document.querySelectorAll('.strip .on').length === n + 1, before);
    await press('.strip');
    await page.waitForSelector('h1:text("The Journey")');
    // the week and the month count from their first day, also when the long road began later
    const { start: today } = await api('journey');
    const first = [today.slice(0, 8) + '01', weekStart(today)];
    const day = (n, done) => ({ day: n, project: 'inbox', done, ontime: 0, closed: done, added: 0 });
    const days = [...first.map(d => day(d, 4)), day(today, 1)];
    await page.route('**/api/journey', route => route.fulfill({ json: { v: 'test', start: today, days } }));
    await page.evaluate(() => localStorage.clear());
    await page.reload();
    await page.waitForSelector('.road-map');
    const sum = from => totals(days, { from }).leagues;
    for (const [period, words] of [
      ['month', `Up to today: ${sum(first[0])}`],
      ['week', `Up to today: ${sum(first[1])}`],
      ['all', `Up to today: ${sum(today)} league`],
    ]) {
      await press(`[data-a=period][data-id=${period}]`);
      assert.ok((await page.textContent('.road-map .you text')).startsWith(words), period);
    }
    await page.unroute('**/api/journey');
    await page.reload();
    await page.waitForSelector('.scroll');
    for (const period of ['month', 'all', 'week']) {
      await press(`[data-a=period][data-id=${period}]`);
      assert.equal(await page.locator('.road-map .walked').count(), 1, period);
      if (period !== 'all') {
        const onMap = (await page.textContent('.road-map .you text')).match(/\d+/)[0];
        await page.waitForFunction(n => document.querySelectorAll('.scroll .done').length === +n, onMap);
      }
      assert.ok(!/NaN|undefined/.test(await page.innerHTML('#view')), period);
    }
    // the tasks behind it: due ones can be finished right there, and are then crossed out
    await page.fill('#q', `Due ${device} today`);
    await press(ADD);
    const due = await task(`Due ${device}`);
    const rows = page.locator('.scroll .row');
    await press(`.scroll [data-row="${due.id}"] .st`);
    await rows
      .filter({ hasText: `Due ${device}` })
      .and(page.locator('.done'))
      .waitFor();
    await saved(s => s.tasks.find(x => x.id === due.id && x.status === 'done'));
    await page.waitForTimeout(500);
    assert.equal(await rows.filter({ hasText: `Due ${device}` }).count(), 1);
    assert.equal(await page.locator('.scroll .done', { hasText: `Step ${device}` }).count(), 1);
    // a project's row opens its page, and the button beside it shows its road
    await ops({ op: 'task.save', task: `h-${device}`, set: { title: 'Paint', project_id: 'p1' } });
    await page.reload();
    const opener = '.road-row [data-a=go][data-id=p-p1]';
    await page.waitForSelector('.road-row', { state: 'attached' });
    // once opened, the group of waiting projects stays open while the page updates itself
    await press('#view details summary');
    await ops({ op: 'task.save', task: `h-${device}`, set: { title: 'Paint the wall' } });
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.waitForTimeout(800);
    assert.equal(await page.locator('#view details').evaluate(d => d.open), true);
    await press('.road-row [data-a=road][data-id=p1]');
    assert.match(await page.textContent('.scope'), /House/);
    await press(opener);
    await page.waitForSelector('h1:text("House")');
    await page.goBack();
    await page.waitForSelector('h1:text("The Journey")');
    await page.evaluate(() => (location.hash = 'p-p1'));
    await press('#view .tools [data-a=road]');
    assert.match(await page.textContent('.scope'), /House/);
    await press('.scope button');
    assert.match(await page.textContent('.scope'), /All projects/);
  });
  test(`${device}: a change made while the last one is being confirmed is sent too`, async t => {
    const { page, press } = await open(t, 'today');
    let release;
    const held = new Promise(r => (release = r));
    const reloading = page.waitForRequest('**/api/state*');
    await page.route('**/api/state*', async route => {
      await held;
      await route.continue();
    });
    await page.fill('#q', `First ${device}`);
    await press(ADD);
    await reloading;
    await page.fill('#q', `Second ${device}`);
    await press(ADD);
    release();
    assert.ok(await task(`Second ${device}`));
  });
  test(`${device}: works offline and sends later`, async t => {
    const { context, page, press } = await open(t, 'today');
    await page.evaluate(() => navigator.serviceWorker.ready);
    await page.waitForFunction(() => navigator.serviceWorker.controller);
    await context.setOffline(true);
    await page.reload();
    await page.waitForSelector('#view .head');
    await page.fill('#q', `Written offline ${device}`);
    await press(ADD);
    assert.equal(await page.locator('#view .row', { hasText: `Written offline ${device}` }).count(), 1);
    await context.setOffline(false);
    assert.ok(await task(`Written offline ${device}`));
  });
}
