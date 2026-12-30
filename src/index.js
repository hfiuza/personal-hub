// The Worker: sends each request to the right place, and runs the clock job every minute.
import OAuthProvider from '@cloudflare/workers-oauth-provider';
import { DAY } from '../public/core.js';
import { api } from './api.js';
import { callback, login, signedIn } from './auth.js';
import { authorize } from './authorize.js';
import { hook, needsSync, sync } from './calendar/index.js';
import { migrate } from './db.js';
import { backup } from './drive/backup.js';
import { UserError } from './errors.js';
import { json } from './http.js';
import { mcp } from './mcp/index.js';
import { remind } from './push.js';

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
/** Once a day: removes what has expired. */
async function cleanUp(env) {
  const now = Date.now();
  await env.DB.batch(
    [
      ['sessions', 'expires_at', now],
      ['op_log', 'at', now - 14 * DAY],
      ['conflicts', 'at', now - 60 * DAY],
      ['completions', 'at', now - 730 * DAY],
    ].map(([table, column, before]) => env.DB.prepare(`DELETE FROM ${table} WHERE ${column}<?`).bind(before)),
  );
}

export default {
  async fetch(req, env, ctx) {
    await migrate(env);
    return provider(new URL(req.url).origin).fetch(req, env, ctx);
  },
  async scheduled(event, env) {
    await migrate(env);
    await remind(env);
    if (await needsSync(env)) await sync(env);
    else await backup(env).catch(e => console.error('backup', e.message));
    const now = new Date(event.scheduledTime);
    if (now.getUTCHours() === 6 && now.getUTCMinutes() === 0) await cleanUp(env);
  },
};
