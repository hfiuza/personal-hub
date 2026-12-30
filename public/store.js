// The app's copy of your data. Changes show at once, wait in a queue, and are sent when there is a connection.
import { localDate } from './core.js';
import { change } from './local-changes.js';
const load = k => {
  try {
    return JSON.parse(localStorage.getItem(k));
  } catch {
    return null;
  }
};
const save = (k, v) => {
  try {
    localStorage.setItem(k, JSON.stringify(v));
  } catch {
    /* storage full or blocked: the server still has everything */
  }
};
export const uid = () => crypto.randomUUID().replaceAll('-', '');
let base = load('hub-data'),
  queue = load('hub-queue') || [],
  sending = false,
  problem = () => {};
const listeners = [];
export let S = null;
export const net = { online: true, signedOut: false, problem: '' };
export const waiting = () => queue.length;
export const onChange = f => listeners.push(f),
  onProblem = f => {
    problem = f;
  };
const tell = () => listeners.forEach(f => f());
const today = () => localDate(S?.tz || Intl.DateTimeFormat().resolvedOptions().timeZone);

/* ---- page texts: too big for localStorage, so they live in IndexedDB and in memory ---- */
export const bodies = new Map();
export const device = load('hub-device') || uid();
save('hub-device', device);
const db = new Promise(ok => {
  try {
    const r = indexedDB.open('hub', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('bodies', { keyPath: 'id' });
    r.onsuccess = () => ok(r.result);
    r.onerror = () => ok(null);
  } catch {
    ok(null);
  }
});
const table = async mode => (await db)?.transaction('bodies', mode).objectStore('bodies');
const keepBody = async b => {
  bodies.set(b.id, b);
  try {
    (await table('readwrite'))?.put(b);
  } catch {}
};
let cursor = { at: 0, id: '' },
  pulling = false;
const loaded = (async () => {
  const t = await table('readonly');
  if (!t) return;
  await new Promise(ok => {
    const r = t.getAll();
    r.onsuccess = () => {
      for (const b of r.result) {
        if (!bodies.has(b.id)) bodies.set(b.id, b);
        if (b.body_at > cursor.at || (b.body_at === cursor.at && b.id > cursor.id))
          cursor = { at: b.body_at, id: b.id };
      }
      ok();
    };
    r.onerror = ok;
  });
  tell();
})();
const unsent = id => queue.some(o => o.op === 'page.save' && o.page === id && 'body' in o.set);
export async function pullBodies() {
  await loaded;
  if (pulling || !base?.pages) return;
  pulling = true;
  try {
    const have = new Set(base.pages.map(p => p.id));
    for (const id of [...bodies.keys()])
      if (!have.has(id) && !unsent(id)) {
        bodies.delete(id);
        try {
          (await table('readwrite'))?.delete(id);
        } catch {}
      }
    const behind = () =>
      base.pages.some(p => !bodies.has(p.id) || (bodies.get(p.id).rev < p.rev && !unsent(p.id)));
    if (base.pages.some(p => !bodies.has(p.id) && p.body_at <= cursor.at)) cursor = { at: 0, id: '' };
    for (let n = 0; n < 500 && behind(); n++) {
      const got = await call(`bodies?at=${cursor.at}&id=${encodeURIComponent(cursor.id)}`);
      if (!got.length) break;
      for (const b of got) {
        if (!unsent(b.id)) await keepBody(b);
        cursor = { at: b.body_at, id: b.id };
      }
      tell();
    }
  } catch {
    /* offline: next refresh tries again */
  } finally {
    pulling = false;
  }
}

function rebuild() {
  S = base && structuredClone(base);
  if (S) {
    S.themes ||= [];
    S.pages ||= [];
  }
  if (S)
    for (const op of queue)
      try {
        change(S, op);
      } catch (e) {
        console.error(e);
      }
}
rebuild();

/** A repeating task's next date depends on the day it was done or skipped, not the day it was sent. */
const NEEDS_TODAY = new Set(['task.complete', 'task.skip']);

/** Makes changes: shown at once, then queued and sent. Returns the ops with their ids. */
export function mutate(...ops) {
  ops = ops.map(o => ({
    id: uid(),
    ...o,
    ...(NEEDS_TODAY.has(o.op) ? { today: today() } : {}),
  }));
  for (const op of ops)
    if (op.op === 'page.save') {
      op.by = device;
      const b = bodies.get(op.page);
      if ('body' in op.set) {
        if (!('base' in op) && b) op.base = b.rev;
        keepBody({ id: op.page, rev: b?.rev || 0, body_at: b?.body_at || 0, body: op.set.body });
        // While waiting to be sent, only the newest text of a page matters.
        const last = queue.at(-1);
        if (
          !sending &&
          last?.op === op.op &&
          last.page === op.page &&
          Object.keys(last.set).join() === 'body' &&
          Object.keys(op.set).join() === 'body'
        ) {
          op.base = last.base;
          queue.pop();
        }
      }
    }
  queue.push(...ops);
  save('hub-queue', queue);
  ops.forEach(op => change(S, op));
  tell();
  send();
  return ops;
}
async function call(path, body) {
  const r = await fetch(
    '/api/' + path,
    body === undefined
      ? {}
      : { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) },
  );
  if (r.status === 401) {
    net.signedOut = true;
    tell();
    throw Object.assign(new Error('Please sign in'), { known: true });
  }
  if (r.status === 204) return null;
  const d = await r.json().catch(() => ({ error: 'The hub is not answering properly' }));
  if (!r.ok) throw Object.assign(new Error(d.error), { known: true, retry: r.status >= 500 });
  return d;
}
/** For things that need a connection right away. */
export async function ask(path, body) {
  try {
    const d = await call(path, body);
    net.online = true;
    return d;
  } catch (e) {
    throw e.known ? e : new Error('You seem to be offline. Try again when connected.');
  }
}
/** The most changes the server takes at once. */
const MAX_BATCH = 5;
let batch = MAX_BATCH,
  retry;
export async function send() {
  if (sending) return;
  sending = true;
  try {
    // A change can arrive while the copy is being refreshed, so look at the queue again after that.
    do {
      while (queue.length) {
        const some = queue.slice(0, batch),
          { results } = await call('ops', { ops: some.map(({ back, ...o }) => o) });
        net.online = true;
        net.problem = '';
        batch = MAX_BATCH;
        queue = queue.slice(some.length);
        save('hub-queue', queue);
        for (const r of results) if (r.error) problem(r.error);
      }
      await refresh(true);
    } while (queue.length);
  } catch (e) {
    // The changes stay in the queue. Say so, and try again more gently, one at a time.
    if (!e.known) net.online = false;
    else if (!net.signedOut) {
      net.problem = e.message;
      batch = 1;
      clearTimeout(retry);
      retry = setTimeout(send, 20000);
    }
    tell();
  } finally {
    sending = false;
  }
}
export async function refresh(force) {
  try {
    const d = await call('state' + (base && !force ? '?v=' + base.v : ''));
    const was = net.online;
    net.online = true;
    net.signedOut = false;
    if (d) {
      base = d;
      save('hub-data', base);
      rebuild();
      tell();
    } else if (!was) tell();
    pullBodies();
    if (queue.length && !sending) send();
  } catch (e) {
    if (!e.known && net.online) {
      net.online = false;
      tell();
    }
  }
}
export async function forget() {
  base = S = null;
  queue = [];
  bodies.clear();
  try {
    localStorage.clear();
    (await table('readwrite'))?.clear();
  } catch {}
}
export async function upload(file, name = file.name, page = '') {
  let r;
  try {
    r = await fetch(
      `/api/upload?name=${encodeURIComponent(name || 'image')}&page=${encodeURIComponent(page)}`,
      { method: 'POST', headers: { 'content-type': file.type || 'application/octet-stream' }, body: file },
    );
  } catch {
    throw new Error('Uploading needs a connection');
  }
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'The upload failed');
  return d;
}
