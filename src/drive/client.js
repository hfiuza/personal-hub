// Google Drive: the connection, requests and folders.
// The permission is `drive.file`: the hub can only see files it created itself, never the rest of the Drive.
import { MINUTE } from '../../public/core.js';
import { bump, kvGet, kvSet, run } from '../db.js';
import { UserError } from '../errors.js';

const base = env => env.API_MOCK || 'https://www.googleapis.com';

const saved = async env => JSON.parse((await kvGet(env, 'drive')) || 'null');

export async function driveState(env) {
  const d = await saved(env);
  return !d ? '' : d.error ? 'error' : 'on';
}

export async function saveGrant(env, refresh) {
  const old = await saved(env);
  await kvSet(env, 'drive', JSON.stringify({ ...old, refresh, error: '', token: '', exp: 0 }));
  await bump(env);
}

export async function disconnectDrive(env) {
  await run(env, `DELETE FROM kv WHERE key='drive'`);
  await bump(env);
}

async function token(env) {
  const d = await saved(env);
  if (!d) throw new UserError('Connect Google Drive in Settings first');
  if (d.token && d.exp > Date.now() + MINUTE) return d.token;
  const r = await fetch(env.API_MOCK ? env.API_MOCK + '/token' : 'https://oauth2.googleapis.com/token', {
      method: 'POST',
      body: new URLSearchParams({
        client_id: env.GOOGLE_CLIENT_ID,
        client_secret: env.GOOGLE_CLIENT_SECRET,
        grant_type: 'refresh_token',
        refresh_token: d.refresh,
      }),
    }),
    j = await r.json().catch(() => ({}));
  if (!r.ok) {
    if (j.error === 'invalid_grant') {
      await kvSet(env, 'drive', JSON.stringify({ ...d, token: '', error: 'expired' }));
      await bump(env);
      throw new UserError('Google Drive needs to be connected again in Settings');
    }
    throw new Error('Drive token ' + r.status);
  }
  await kvSet(
    env,
    'drive',
    JSON.stringify({ ...d, token: j.access_token, exp: Date.now() + j.expires_in * 1000 }),
  );
  return j.access_token;
}

export async function api(env, path, o = {}) {
  const r = await fetch(/^https?:/.test(path) ? path : base(env) + path, {
    ...o,
    headers: { authorization: 'Bearer ' + (await token(env)), ...o.headers },
  });
  if (r.status === 403 && /accessNotConfigured|SERVICE_DISABLED/.test(await r.clone().text()))
    throw new UserError('Turn on the Google Drive API in your Google Cloud project first');
  return r;
}

export const okJson = async r => {
  if (!r.ok) throw new Error(`Drive answered ${r.status}`);
  return r.json();
};

const J = b => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });

export const mkdir = async (env, name, parent) =>
  (
    await okJson(
      await api(
        env,
        '/drive/v3/files?fields=id',
        J({ name, mimeType: 'application/vnd.google-apps.folder', ...(parent ? { parents: [parent] } : {}) }),
      ),
    )
  ).id;

/** The hub's folders in Drive, made on first use and made again if they were deleted. */
export async function folder(env, which) {
  const key = 'folder:' + which,
    id = await kvGet(env, key);
  if (id) {
    const r = await api(env, `/drive/v3/files/${id}?fields=id,trashed`);
    if (r.ok && !(await r.json()).trashed) return id;
  }
  const made =
    which === 'root' ? await mkdir(env, 'Personal hub') : await mkdir(env, which, await folder(env, 'root'));
  await kvSet(env, key, made);
  return made;
}
