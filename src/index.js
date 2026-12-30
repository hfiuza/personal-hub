import OAuthProvider, { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { callback, login, logout, sameOrigin, signedIn } from './auth.js';
import { connect, disconnect, editSeries, hook, needsSync, robot, sync } from './calendar.js';
import { all, kvGet, kvSet, migrate, timezone, UserError } from './db.js';
import { backup, backupInfo, disconnectDrive, driveState, serve, TABLES, upload } from './drive.js';
import { mcp } from './mcp.js';
import { applyOps } from './ops.js';
import { publicKey, recent, remind, send, subscribe, unsubscribe } from './push.js';
import { importStatus, importStep } from './todoist.js';

const json = (d, status = 200) => Response.json(d, { status, headers: { 'cache-control': 'no-store' } });
const TASK =
  'id,num,project_id,parent_id,title,notes,status,priority,labels,section,due_date,due_time,deadline,duration,repeat,repeat_text,remind_before,sort,created_at,updated_at,done_at';
const row = t => ({ ...t, labels: JSON.parse(t.labels), repeat: t.repeat ? JSON.parse(t.repeat) : null });
async function state(req, env) {
  const v = (await kvGet(env, 'v')) || '0',
    url = new URL(req.url);
  if (url.searchParams.get('v') === v) return new Response(null, { status: 204 });
  const [ini, pro, open, done, ev, cal, con, the, pag] = (
    await env.DB.batch(
      [
        `SELECT id,name,summary,color,status,target_date,sort FROM initiatives WHERE deleted_at=0 ORDER BY sort`,
        `SELECT id,key,name,summary,color,status,target_date,initiative_id,kind,sort FROM projects WHERE deleted_at=0 ORDER BY sort`,
        `SELECT ${TASK},(SELECT COUNT(*) FROM comments WHERE task_id=tasks.id) comments FROM tasks WHERE deleted_at=0 AND status NOT IN ('done','canceled')`,
        `SELECT ${TASK},(SELECT COUNT(*) FROM comments WHERE task_id=tasks.id) comments FROM tasks WHERE deleted_at=0 AND status IN ('done','canceled') ORDER BY done_at DESC LIMIT 200`,
        `SELECT cal,id,title,start,end,all_day,location,notes,series,rrule,guests,locked,link,pending FROM events WHERE pending<>'delete' AND end>=strftime('%Y-%m-%d','now','-31 days') ORDER BY start LIMIT 2500`,
        `SELECT id,name,role,error,synced_at,page_token<>'' loading FROM calendars ORDER BY rowid`,
        `SELECT * FROM conflicts ORDER BY at DESC LIMIT 50`,
        `SELECT id,name,color,icon,sort FROM themes WHERE deleted_at=0 ORDER BY sort`,
        `SELECT id,theme_id,parent_id,project_id,initiative_id,title,excerpt,tags,props,pinned,sort,rev,body_at,created_at,updated_at FROM pages WHERE deleted_at=0 ORDER BY sort`,
      ].map(s => env.DB.prepare(s)),
    )
  ).map(r => r.results);
  return json({
    v,
    tz: await timezone(env),
    initiatives: ini,
    projects: pro,
    tasks: [...open, ...done].map(row),
    events: ev,
    calendars: cal,
    conflicts: con.map(c => ({ ...c, data: JSON.parse(c.data) })),
    themes: the,
    pages: pag.map(p => ({ ...p, tags: JSON.parse(p.tags), props: JSON.parse(p.props) })),
    drive: await driveState(env),
  });
}
async function api(req, env, ctx, path) {
  if (!(await signedIn(req, env))) return json({ error: 'Please sign in' }, 401);
  const write = req.method === 'POST',
    u = new URL(req.url);
  if (!write && req.method !== 'GET') return json({ error: 'Not allowed' }, 405);
  if (write && !sameOrigin(req)) return json({ error: 'Not allowed' }, 403);
  if (write && path === 'upload')
    return json(await upload(env, req, u.searchParams.get('name'), u.searchParams.get('page')));
  if (!write && path.startsWith('file/')) return serve(env, path.slice(5));
  const b = write ? await req.json().catch(() => ({})) : null;
  if (!write)
    switch (path) {
      case 'state':
        return state(req, env);
      case 'comments':
        return json(
          await all(
            env,
            'SELECT id,body,file_name,file_url,created_at FROM comments WHERE task_id=? ORDER BY created_at',
            u.searchParams.get('task'),
          ),
        );
      case 'done': {
        const q = u.searchParams.get('q') || '',
          p = u.searchParams.get('project') || '';
        return json(
          (
            await all(
              env,
              `SELECT ${TASK} FROM tasks WHERE deleted_at=0 AND done_at>0 AND done_at<?1 AND (?2='' OR instr(lower(title||' '||notes),lower(?2))) AND (?3='' OR project_id=?3) ORDER BY done_at DESC LIMIT 50`,
              +u.searchParams.get('before') || Date.now(),
              q,
              p,
            )
          ).map(row),
        );
      }
      case 'setup': {
        await kvSet(env, 'origin', u.origin);
        return json({
          robot: robot(env)?.client_email || '',
          key: await publicKey(env),
          import: await importStatus(env),
          backup: await backupInfo(env),
          origin: u.origin,
        });
      }
      case 'bodies':
        return json(
          await all(
            env,
            'SELECT id,body,rev,body_at FROM pages WHERE deleted_at=0 AND (body_at,id)>(?,?) ORDER BY body_at,id LIMIT 40',
            +u.searchParams.get('at') || 0,
            u.searchParams.get('id') || '',
          ),
        );
      case 'versions':
        return json(
          await all(
            env,
            'SELECT id,title,reason,at,length(body) size FROM page_versions WHERE page_id=? ORDER BY at DESC',
            u.searchParams.get('page'),
          ),
        );
      case 'version':
        return json(await all(env, 'SELECT body FROM page_versions WHERE id=?', u.searchParams.get('id')));
      case 'push/due':
        return json(await recent(env));
      case 'export': {
        const o = {};
        for (const t of TABLES) o[t] = await all(env, `SELECT * FROM ${t}`);
        for (const c of o.calendars) {
          delete c.channel_token;
          delete c.channel_id;
          delete c.resource_id;
          delete c.sync_token;
        }
        return new Response(JSON.stringify(o), {
          headers: {
            'content-type': 'application/json',
            'cache-control': 'no-store',
            'content-disposition': `attachment; filename="hub-backup-${new Date().toISOString().slice(0, 10)}.json"`,
          },
        });
      }
    }
  else
    switch (path) {
      case 'ops': {
        if (!Array.isArray(b.ops) || b.ops.length > 5) return json({ error: 'Send 1 to 5 changes' }, 400);
        const r = await applyOps(env, b.ops);
        if (b.ops.some(o => /^(event|conflict)/.test(o?.op))) ctx.waitUntil(sync(env));
        return json({ results: r });
      }
      case 'sync':
        return json(await sync(env, { force: true }));
      case 'series':
        await editSeries(env, b);
        ctx.waitUntil(sync(env));
        return json({});
      case 'calendars/add':
        return json(await connect(env, b.id));
      case 'calendars/remove':
        await disconnect(env, b.id);
        return json({});
      case 'import':
        return json(await importStep(env, b.restart));
      case 'push/on':
        await subscribe(env, b.endpoint);
        return json({});
      case 'push/off':
        await unsubscribe(env, b.endpoint);
        return json({});
      case 'push/test':
        await send(env);
        return json({});
      case 'backup':
        return json((await backup(env, b.start)) || {});
      case 'drive/off':
        await disconnectDrive(env);
        return json({});
      case 'logout':
        return logout(req, env, b.everywhere);
    }
  return json({ error: 'Not found' }, 404);
}

/* ---- approving Claude's connection ---- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const shell = body =>
  `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Connect to your hub</title><link rel="stylesheet" href="/app.css"><main class="login">${body}</main>`;
async function authorize(req, env) {
  const url = new URL(req.url),
    oauth = env.OAUTH_PROVIDER;
  if (!(await signedIn(req, env)))
    return req.method === 'GET'
      ? Response.redirect(
          `${url.origin}/auth/login?next=${encodeURIComponent(url.pathname + url.search)}`,
          302,
        )
      : new Response('Please sign in', { status: 401 });
  try {
    if (req.method === 'POST') {
      if (!sameOrigin(req)) return new Response('Not allowed', { status: 403 });
      const form = await req.formData(),
        handle = String(form.get('handle'));
      if (form.get('decision') !== 'approve')
        return new Response(null, { status: 302, headers: (await oauth.denyConsent(req, handle)).headers });
      const ok = await oauth.approveConsent(req, handle),
        { redirectTo } = await oauth.completeAuthorization({
          request: ok.request,
          userId: 'owner',
          metadata: {},
          scope: ok.request.scope,
          props: { owner: true },
        });
      ok.headers.set('location', redirectTo);
      return new Response(null, { status: 302, headers: ok.headers });
    }
    const r = await oauth.parseAuthRequest(req),
      d = await oauth.describeConsent(r),
      c = await oauth.beginConsent(r);
    c.headers.set('content-type', 'text/html; charset=utf-8');
    return new Response(
      shell(
        `<h1>Let ${esc(d.clientName)} into your hub?</h1><p>It will be able to read, change and delete your tasks, projects, pages and calendar events.</p><p>${d.clientDomain ? `Published by <b>${esc(d.clientDomain)}</b>.` : 'This app registered itself, so its name is not verified.'} Access will be sent to <b>${esc(d.redirectHost)}</b>.</p>${d.redirectIsLoopback ? '<p><b>This gives access to an app on your computer.</b> Continue only if you just started connecting from it.</p>' : ''}<form method="post"><input type="hidden" name="handle" value="${esc(c.handle)}"><button class="btn main" name="decision" value="approve">Allow</button> <button class="btn" name="decision" value="deny">Don't allow</button></form>`,
      ),
      { headers: c.headers },
    );
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError || e instanceof CimdFetchError)
      return new Response(
        shell(
          `<h1>That didn't work</h1><p>${esc(e.description || 'The app asking for access could not be verified.')}</p><p>Start connecting again from Claude.</p>`,
        ),
        { status: 400, headers: { 'content-type': 'text/html; charset=utf-8' } },
      );
    throw e;
  }
}
const site = {
  async fetch(req, env, ctx) {
    const url = new URL(req.url),
      p = url.pathname;
    try {
      if (p.startsWith('/api/')) return await api(req, env, ctx, p.slice(5));
      if (p === '/auth/login') return await login(req, env);
      if (p === '/auth/drive')
        return (await signedIn(req, env))
          ? await login(req, env, true)
          : Response.redirect(url.origin + '/', 302);
      if (p === '/auth/callback') return await callback(req, env);
      if (p === '/authorize') return await authorize(req, env);
      if (p === '/hooks/calendar' && req.method === 'POST') return await hook(req, env, ctx);
    } catch (e) {
      if (e instanceof UserError) return json({ error: e.message }, 400);
      console.error(e.stack);
      return json({ error: 'Something went wrong in the hub. Try again.' }, 500);
    }
    return env.ASSETS.fetch(req);
  },
};
const providers = {};
const provider = origin =>
  (providers[origin] ??= new OAuthProvider({
    apiRoute: '/mcp',
    apiHandler: { fetch: mcp },
    defaultHandler: site,
    authorizeEndpoint: '/authorize',
    tokenEndpoint: '/oauth/token',
    clientRegistrationEndpoint: '/oauth/register',
    scopesSupported: ['hub', 'offline_access'],
    requiredScopes: ['hub'],
    clientIdMetadataDocumentEnabled: true,
    resourceMetadata: { resource: origin + '/mcp', authorization_servers: [origin] },
  }));
export default {
  async fetch(req, env, ctx) {
    await migrate(env);
    return provider(new URL(req.url).origin).fetch(req, env, ctx);
  },
  async scheduled(event, env, ctx) {
    await migrate(env);
    await remind(env);
    if (await needsSync(env)) await sync(env);
    else await backup(env).catch(e => console.error('backup', e.message));
    if (
      new Date(event.scheduledTime).getUTCHours() === 6 &&
      new Date(event.scheduledTime).getUTCMinutes() === 0
    )
      await env.DB.batch(
        [
          'sessions WHERE expires_at<?1',
          'op_log WHERE at<?1-1209600000',
          'conflicts WHERE at<?1-5184000000',
          'completions WHERE at<?1-63072000000',
        ].map(s => env.DB.prepare('DELETE FROM ' + s).bind(Date.now())),
      );
  },
};
