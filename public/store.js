// The app's copy of your data. Changes show at once, wait in a queue, and are sent when there is a connection.
import { cut, plain } from './md.js';
import { anchorRepeat, isOpen, localDate, nextDue, syncDates } from './core.js';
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
  listeners = [],
  problem = () => {};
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

function change(s, op) {
  const set = (list, id, make, f) => {
    const x = s[list].find(x => x.id === id);
    x ? Object.assign(x, f) : s[list].push({ id, ...make(), ...f });
    if ('sort' in f) s[list].sort((a, b) => a.sort - b.sort);
  };
  const now = Date.now(),
    [kind, what] = op.op.split('.');
  if (what === 'restore' && kind !== 'conflict') {
    for (const [l, x] of op.back || []) if (!s[l].some(y => y.id === x.id)) s[l].push(x);
    return;
  }
  if (kind === 'task') {
    const t = s.tasks.find(t => t.id === op.task);
    if (what === 'save' || what === 'uncomplete') {
      const f = { ...op.set, updated_at: now };
      if (t && f.project_id && f.project_id !== t.project_id) f.num = 0;
      if (f.status) f.done_at = isOpen(f) ? 0 : t?.done_at || now;
      set(
        'tasks',
        op.task,
        () => ({
          num: 0,
          project_id: 'inbox',
          parent_id: '',
          title: '',
          notes: '',
          status: 'todo',
          priority: 0,
          labels: [],
          section: '',
          due_date: '',
          due_time: '',
          deadline: '',
          duration: 0,
          repeat: null,
          repeat_text: '',
          remind_before: 0,
          sort: now,
          created_at: now,
          done_at: 0,
          comments: 0,
        }),
        f,
      );
      const x = s.tasks.find(t => t.id === op.task);
      syncDates(x, f);
      if (!x.due_date) {
        x.due_time = '';
        x.repeat = null;
      } else x.repeat = anchorRepeat(x.repeat, x.due_date);
      if ('repeat' in f) x.repeat_text = '';
    } else if (!t) return;
    else if (what === 'complete' && isOpen(t))
      t.repeat
        ? (d =>
            Object.assign(t, { due_date: d, deadline: d, status: t.status === 'doing' ? 'todo' : t.status }))(
            nextDue(t.repeat, t.due_date, op.today),
          )
        : Object.assign(t, { status: 'done', done_at: now });
    else if (what === 'skip' && isOpen(t) && t.repeat) {
      const d = nextDue(t.repeat, t.due_date, op.today);
      Object.assign(t, { due_date: d, deadline: d, status: t.status === 'doing' ? 'todo' : t.status });
    } else if (what === 'delete') {
      const gone = new Set([t.id]);
      for (let n = 0; n !== gone.size;) {
        n = gone.size;
        s.tasks.forEach(x => gone.has(x.parent_id) && gone.add(x.id));
      }
      s.tasks = s.tasks.filter(x => !gone.has(x.id));
    }
  } else if (kind === 'project') {
    if (what === 'save')
      set(
        'projects',
        op.project,
        () => ({
          key: '…',
          summary: '',
          color: 0,
          status: 'active',
          target_date: '',
          initiative_id: '',
          kind: 'tasks',
          sort: now,
        }),
        op.set,
      );
    if (what === 'delete') {
      s.projects = s.projects.filter(p => p.id !== op.project);
      s.tasks = s.tasks.filter(t => t.project_id !== op.project);
    }
  } else if (kind === 'initiative') {
    if (what === 'save')
      set(
        'initiatives',
        op.initiative,
        () => ({ summary: '', color: 0, status: 'active', target_date: '', sort: now }),
        op.set,
      );
    if (what === 'delete') s.initiatives = s.initiatives.filter(p => p.id !== op.initiative);
  } else if (kind === 'theme') {
    if (what === 'save') set('themes', op.theme, () => ({ color: 0, icon: 'folder', sort: now }), op.set);
    if (what === 'delete') s.themes = s.themes.filter(t => t.id !== op.theme);
  } else if (kind === 'page') {
    if (what === 'save') {
      const { body, ...f } = op.set,
        old = s.pages.find(p => p.id === op.page);
      if (old && op.fresh) return;
      if (body !== undefined) f.excerpt = cut(plain(cut(body, 1500)), 160);
      if (f.parent_id) f.project_id = f.initiative_id = '';
      else if (f.project_id) f.initiative_id = '';
      else if (f.initiative_id) f.project_id = '';
      if (f.parent_id) f.theme_id = s.pages.find(p => p.id === f.parent_id)?.theme_id ?? '';
      set(
        'pages',
        op.page,
        () => ({
          theme_id: '',
          parent_id: '',
          project_id: '',
          initiative_id: '',
          title: '',
          excerpt: '',
          tags: [],
          props: [],
          pinned: 0,
          sort: now,
          rev: 0,
          body_at: 0,
          created_at: now,
        }),
        { ...f, updated_at: now },
      );
      if ('theme_id' in f) for (const x of family(s, op.page)) x.theme_id = f.theme_id;
    }
    if (what === 'delete') {
      const gone = new Set(family(s, op.page).map(p => p.id));
      s.pages = s.pages.filter(p => !gone.has(p.id));
    }
  } else if (kind === 'event') {
    if (what === 'save') {
      set(
        'events',
        op.event,
        () => ({ cal: op.cal, location: '', notes: '', series: '', guests: 0, locked: 0, link: '' }),
        { ...op.set, pending: 'update' },
      );
    }
    if (what === 'delete') s.events = s.events.filter(e => e.id !== op.event || e.cal !== op.cal);
  } else if (kind === 'conflict') s.conflicts = s.conflicts.filter(c => c.id !== op.conflict);
  else if (kind === 'settings') s.tz = op.tz;
  else if (kind === 'comment') {
    const t = s.tasks.find(t => t.id === op.task);
    if (t) t.comments += what === 'save' ? 1 : -1;
  }
}
export function family(s, id) {
  const ids = new Set([id]);
  for (let n = 0; n !== ids.size;) {
    n = ids.size;
    s.pages.forEach(p => ids.has(p.parent_id) && ids.add(p.id));
  }
  return s.pages.filter(p => ids.has(p.id));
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

export function mutate(...ops) {
  ops = ops.map(o => ({
    id: uid(),
    ...o,
    ...(o.op === 'task.complete' || o.op === 'task.skip' ? { today: today() } : {}),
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
let batch = 5,
  retry;
export async function send() {
  if (sending) return;
  sending = true;
  try {
    while (queue.length) {
      const some = queue.slice(0, batch),
        { results } = await call('ops', { ops: some.map(({ back, ...o }) => o) });
      net.online = true;
      net.problem = '';
      batch = 5;
      queue = queue.slice(some.length);
      save('hub-queue', queue);
      for (const r of results) if (r.error) problem(r.error);
    }
    await refresh(true);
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
