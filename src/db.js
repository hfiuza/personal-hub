// Database schema. The Worker applies missing steps itself, so there is nothing to run by hand.
// Never edit a step that has been released: add a new one.
const STEPS = [
  [
    `CREATE TABLE initiatives(id TEXT PRIMARY KEY, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', color INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', target_date TEXT NOT NULL DEFAULT '', sort REAL NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE projects(id TEXT PRIMARY KEY, key TEXT NOT NULL, name TEXT NOT NULL, summary TEXT NOT NULL DEFAULT '', color INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'active', target_date TEXT NOT NULL DEFAULT '', initiative_id TEXT NOT NULL DEFAULT '', kind TEXT NOT NULL DEFAULT 'tasks', sort REAL NOT NULL DEFAULT 0, next_num INTEGER NOT NULL DEFAULT 1, deleted_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE tasks(id TEXT PRIMARY KEY, num INTEGER NOT NULL DEFAULT 0, project_id TEXT NOT NULL DEFAULT 'inbox', parent_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, notes TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'todo', priority INTEGER NOT NULL DEFAULT 0, labels TEXT NOT NULL DEFAULT '[]', section TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL DEFAULT '', due_time TEXT NOT NULL DEFAULT '', deadline TEXT NOT NULL DEFAULT '', duration INTEGER NOT NULL DEFAULT 0, repeat TEXT NOT NULL DEFAULT '', repeat_text TEXT NOT NULL DEFAULT '', remind_before INTEGER NOT NULL DEFAULT 0, remind_at INTEGER NOT NULL DEFAULT 0, reminded_at INTEGER NOT NULL DEFAULT 0, sort REAL NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, done_at INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX tasks_open ON tasks(deleted_at, status, project_id)`,
    `CREATE INDEX tasks_remind ON tasks(remind_at) WHERE remind_at>0`,
    `CREATE TABLE completions(id TEXT PRIMARY KEY, task_id TEXT NOT NULL, due_date TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)`,
    `CREATE TABLE comments(id TEXT PRIMARY KEY, task_id TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', file_name TEXT NOT NULL DEFAULT '', file_url TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
    `CREATE INDEX comments_task ON comments(task_id)`,
    `CREATE TABLE calendars(id TEXT PRIMARY KEY, name TEXT NOT NULL, tz TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT '', sync_token TEXT NOT NULL DEFAULT '', page_token TEXT NOT NULL DEFAULT '', gen INTEGER NOT NULL DEFAULT 1, full_at INTEGER NOT NULL DEFAULT 0, synced_at INTEGER NOT NULL DEFAULT 0, dirty INTEGER NOT NULL DEFAULT 1, error TEXT NOT NULL DEFAULT '', channel_id TEXT NOT NULL DEFAULT '', channel_token TEXT NOT NULL DEFAULT '', resource_id TEXT NOT NULL DEFAULT '', channel_exp INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE events(cal TEXT NOT NULL, id TEXT NOT NULL, etag TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, start TEXT NOT NULL, end TEXT NOT NULL, all_day INTEGER NOT NULL DEFAULT 0, tz TEXT NOT NULL DEFAULT '', location TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', series TEXT NOT NULL DEFAULT '', rrule TEXT NOT NULL DEFAULT '', guests INTEGER NOT NULL DEFAULT 0, locked INTEGER NOT NULL DEFAULT 0, link TEXT NOT NULL DEFAULT '', gen INTEGER NOT NULL DEFAULT 0, pending TEXT NOT NULL DEFAULT '', rev INTEGER NOT NULL DEFAULT 0, edited_at INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(cal,id))`,
    `CREATE INDEX events_time ON events(start)`,
    `CREATE INDEX events_pending ON events(pending) WHERE pending<>''`,
    `CREATE TABLE conflicts(id TEXT PRIMARY KEY, cal TEXT NOT NULL, event_id TEXT NOT NULL, reason TEXT NOT NULL, data TEXT NOT NULL, at INTEGER NOT NULL)`,
    `CREATE TABLE sessions(hash TEXT PRIMARY KEY, expires_at INTEGER NOT NULL)`,
    `CREATE TABLE push_subs(endpoint TEXT PRIMARY KEY, created_at INTEGER NOT NULL)`,
    `CREATE TABLE op_log(id TEXT PRIMARY KEY, at INTEGER NOT NULL)`,
    `INSERT INTO projects(id,key,name,sort) VALUES('inbox','IN','Inbox',-1)`,
  ],
  [
    `CREATE TABLE themes(id TEXT PRIMARY KEY, name TEXT NOT NULL, color INTEGER NOT NULL DEFAULT 0, icon TEXT NOT NULL DEFAULT 'folder', sort REAL NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0)`,
    `CREATE TABLE pages(id TEXT PRIMARY KEY, theme_id TEXT NOT NULL DEFAULT '', parent_id TEXT NOT NULL DEFAULT '', project_id TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', excerpt TEXT NOT NULL DEFAULT '', tags TEXT NOT NULL DEFAULT '[]', props TEXT NOT NULL DEFAULT '[]', pinned INTEGER NOT NULL DEFAULT 0, sort REAL NOT NULL DEFAULT 0, rev INTEGER NOT NULL DEFAULT 1, by TEXT NOT NULL DEFAULT '', body_at INTEGER NOT NULL DEFAULT 0, created_at INTEGER NOT NULL DEFAULT 0, updated_at INTEGER NOT NULL DEFAULT 0, deleted_at INTEGER NOT NULL DEFAULT 0)`,
    `CREATE INDEX pages_body ON pages(body_at,id)`,
    `CREATE TABLE page_versions(id TEXT PRIMARY KEY, page_id TEXT NOT NULL, title TEXT NOT NULL, body TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '', at INTEGER NOT NULL)`,
    `CREATE INDEX versions_page ON page_versions(page_id,at)`,
    `CREATE TABLE files(id TEXT PRIMARY KEY, name TEXT NOT NULL, mime TEXT NOT NULL, size INTEGER NOT NULL, page_id TEXT NOT NULL DEFAULT '', created_at INTEGER NOT NULL)`,
  ],
  [`ALTER TABLE pages ADD COLUMN initiative_id TEXT NOT NULL DEFAULT ''`],
  [
    // the deadline leads; a date, when there is one, is the same day
    `UPDATE tasks SET deadline=due_date WHERE due_date<>'' AND deadline=''`,
    `UPDATE tasks SET due_date=deadline WHERE due_date<>'' AND due_date<>deadline AND status NOT IN ('done','canceled')`,
    `UPDATE kv SET value=CAST(value AS INTEGER)+1 WHERE key='v'`,
  ],
  [
    // the Journey starts on the day this step runs; from here on, completions say if the task repeats
    `ALTER TABLE completions ADD COLUMN repeated INTEGER NOT NULL DEFAULT 0`,
    `UPDATE completions SET repeated=1 WHERE task_id IN (SELECT id FROM tasks WHERE repeat<>'')`,
    `INSERT OR IGNORE INTO kv VALUES('journey_start', CAST(strftime('%s','now') AS INTEGER)*1000)`,
  ],
];
let ready = false;
export async function migrate(env) {
  if (ready) return;
  await env.DB.prepare(`CREATE TABLE IF NOT EXISTS kv(key TEXT PRIMARY KEY, value TEXT NOT NULL)`).run();
  let v = +((await kvGet(env, 'schema')) || 0);
  for (; v < STEPS.length; v++) {
    try {
      await env.DB.batch([
        ...STEPS[v].map(s => env.DB.prepare(s)),
        env.DB.prepare(`INSERT INTO kv VALUES('schema',?1) ON CONFLICT(key) DO UPDATE SET value=?1`).bind(
          String(v + 1),
        ),
      ]);
    } catch (e) {
      if (+((await kvGet(env, 'schema')) || 0) <= v) throw e;
    } // another request got there first
  }
  ready = true;
}
export const all = async (env, sql, ...a) =>
  (
    await env.DB.prepare(sql)
      .bind(...a)
      .all()
  ).results;
export const one = (env, sql, ...a) =>
  env.DB.prepare(sql)
    .bind(...a)
    .first();
export const run = async (env, sql, ...a) =>
  (
    await env.DB.prepare(sql)
      .bind(...a)
      .run()
  ).meta.changes;
export const kvGet = async (env, k) =>
  (await env.DB.prepare('SELECT value FROM kv WHERE key=?').bind(k).first())?.value;
export const kvSet = (env, k, v) =>
  run(env, 'INSERT INTO kv VALUES(?1,?2) ON CONFLICT(key) DO UPDATE SET value=?2', k, String(v));
export const bump = env =>
  run(env, `INSERT INTO kv VALUES('v','1') ON CONFLICT(key) DO UPDATE SET value=CAST(value AS INTEGER)+1`);
let tz = { at: 0, v: '' };
export const timezone = async env => {
  if (tz.at < Date.now() - 3e4) tz = { at: Date.now(), v: (await kvGet(env, 'tz')) || 'America/Sao_Paulo' };
  return tz.v;
};
export const forgetTimezone = () => {
  tz.at = 0;
};
/** Bulk upsert in one query (the free plan limits queries per request). */
export function upsert(env, table, cols, rows, key, extra = '') {
  return env.DB.prepare(
    `INSERT INTO ${table}(${cols.join()}) SELECT ${cols.map(c => `json_extract(value,'$.${c}')`).join()} FROM json_each(?) WHERE true ON CONFLICT(${key}) DO UPDATE SET ${cols
      .filter(c => !key.split(',').includes(c))
      .map(c => `${c}=excluded.${c}`)
      .join()} ${extra}`,
  ).bind(JSON.stringify(rows));
}
export const newId = () => crypto.randomUUID().replaceAll('-', '');
