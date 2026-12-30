// The app's private API: /api/<path>. Every route needs the owner's session.
import { sameOrigin, signedIn, logout } from './auth.js';
import { connect, disconnect } from './calendar/connect.js';
import { robot } from './calendar/google.js';
import { sync } from './calendar/index.js';
import { editSeries } from './calendar/series.js';
import { all, kvSet } from './db.js';
import { backup, backupInfo, TABLES, withoutKeys } from './drive/backup.js';
import { disconnectDrive } from './drive/client.js';
import { serve, upload } from './drive/files.js';
import { json } from './http.js';
import { journey, journeyTasks } from './journey.js';
import { applyOps } from './ops/index.js';
import { publicKey, recent, send, subscribe, unsubscribe } from './push.js';
import { comments, doneTasks, pageBodies, pageVersion, pageVersions, state } from './state.js';
import { importStatus, importStep } from './todoist.js';

/** The free plan limits database queries per request. */
const MAX_OPS = 5;

async function exportAll(env) {
  const data = {};
  for (const table of TABLES) data[table] = await all(env, `SELECT * FROM ${table}`);
  data.calendars.forEach(withoutKeys);
  const day = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(data), {
    headers: {
      'content-type': 'application/json',
      'cache-control': 'no-store',
      'content-disposition': `attachment; filename="hub-backup-${day}.json"`,
    },
  });
}

async function setup(env, origin) {
  await kvSet(env, 'origin', origin);
  return {
    robot: robot(env)?.client_email || '',
    key: await publicKey(env),
    import: await importStatus(env),
    backup: await backupInfo(env),
    origin,
  };
}

// Each route returns a Response, or data to send as JSON.
const GET = {
  state: ({ req, env }) => state(req, env),
  comments: ({ env, query }) => comments(env, query.get('task')),
  done: ({ env, query }) =>
    doneTasks(env, {
      before: +query.get('before') || Date.now(),
      text: query.get('q') || '',
      project: query.get('project') || '',
    }),
  setup: ({ env, url }) => setup(env, url.origin),
  bodies: ({ env, query }) => pageBodies(env, +query.get('at') || 0, query.get('id') || ''),
  versions: ({ env, query }) => pageVersions(env, query.get('page')),
  version: ({ env, query }) => pageVersion(env, query.get('id')),
  journey: ({ env }) => journey(env),
  'journey/tasks': ({ env, query }) =>
    journeyTasks(env, query.get('from') || '', query.get('to') || '', query.get('project') || ''),
  'push/due': ({ env }) => recent(env),
  export: ({ env }) => exportAll(env),
};

const POST = {
  async ops({ env, ctx, body }) {
    if (!Array.isArray(body.ops) || body.ops.length > MAX_OPS)
      return json({ error: `Send 1 to ${MAX_OPS} changes` }, 400);
    const results = await applyOps(env, body.ops);
    if (body.ops.some(o => /^(event|conflict)/.test(o?.op))) ctx.waitUntil(sync(env));
    return { results };
  },
  sync: ({ env }) => sync(env, { force: true }),
  async series({ env, ctx, body }) {
    await editSeries(env, body);
    ctx.waitUntil(sync(env));
  },
  'calendars/add': ({ env, body }) => connect(env, body.id),
  async 'calendars/remove'({ env, body }) {
    await disconnect(env, body.id);
  },
  import: ({ env, body }) => importStep(env, body.restart),
  async 'push/on'({ env, body }) {
    await subscribe(env, body.endpoint);
  },
  async 'push/off'({ env, body }) {
    await unsubscribe(env, body.endpoint);
  },
  async 'push/test'({ env }) {
    await send(env);
  },
  backup: ({ env, body }) => backup(env, body.start),
  async 'drive/off'({ env }) {
    await disconnectDrive(env);
  },
  logout: ({ req, env, body }) => logout(req, env, body.everywhere),
};

export async function api(req, env, ctx, path) {
  if (!(await signedIn(req, env))) return json({ error: 'Please sign in' }, 401);
  const write = req.method === 'POST';
  if (!write && req.method !== 'GET') return json({ error: 'Not allowed' }, 405);
  if (write && !sameOrigin(req)) return json({ error: 'Not allowed' }, 403);

  const url = new URL(req.url),
    query = url.searchParams;
  // Files are streamed, so their body is never read as JSON.
  if (write && path === 'upload') return json(await upload(env, req, query.get('name'), query.get('page')));
  if (!write && path.startsWith('file/')) return serve(env, path.slice('file/'.length));

  const routes = write ? POST : GET;
  if (!Object.hasOwn(routes, path)) return json({ error: 'Not found' }, 404);
  const body = write ? await req.json().catch(() => ({})) : null;
  const result = await routes[path]({ req, env, ctx, url, query, body });
  return result instanceof Response ? result : json(result ?? {});
}
