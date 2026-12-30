// Adding and removing calendars.
import { bump, one, run } from '../db.js';
import { UserError } from '../errors.js';
import { P, api, fail, robot } from './google.js';

export async function connect(env, id) {
  id = String(id || '').trim();
  if (!id || id.length > 300) throw new UserError('Paste the calendar ID from Google Calendar settings');
  const r = await api(env, 'GET', P(id) + '?maxResults=1');
  if (r.status === 404 || r.status === 403)
    throw new UserError(
      r.reason === 'accessNotConfigured'
        ? 'The Google Calendar API is still off. Turn it on in Google Cloud (APIs & Services → Library → Google Calendar API), wait a minute and press Connect again.'
        : `Google won't let the hub open that calendar yet. Check that it is shared with ${robot(env).client_email} (step 2) and that the ID is complete (step 3). If you shared it just now, wait a minute and press Connect again.`,
    );
  if (!r.ok) throw fail(r);
  await run(
    env,
    'INSERT INTO calendars(id,name,role,tz) VALUES(?1,?2,?3,?4) ON CONFLICT(id) DO UPDATE SET role=?3, dirty=1',
    id,
    r.data.summary || id,
    r.data.accessRole || '',
    r.data.timeZone || '',
  );
  await bump(env);
  return { name: r.data.summary, writable: ['owner', 'writer'].includes(r.data.accessRole) };
}

export async function disconnect(env, id) {
  const c = await one(env, 'SELECT * FROM calendars WHERE id=?', id);
  if (!c) return;
  if (await one(env, `SELECT 1 x FROM events WHERE cal=? AND pending<>''`, id))
    throw new UserError('Some changes have not reached Google yet. Sync first.');
  if (c.channel_id)
    await api(env, 'POST', '/channels/stop', { id: c.channel_id, resourceId: c.resource_id }).catch(() => {});
  await env.DB.batch(
    ['events WHERE cal', 'conflicts WHERE cal', 'calendars WHERE id'].map(t =>
      env.DB.prepare(`DELETE FROM ${t}=?`).bind(id),
    ),
  );
  await bump(env);
}
