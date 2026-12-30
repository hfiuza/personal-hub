// Google Drive: page images and files, and a nightly copy of everything.
// The permission is `drive.file`: the hub can only see files it created itself, never the rest of the Drive.
import { all, bump, kvGet, kvSet, newId, one, run, timezone, UserError } from './db.js';
import { localDate, localTime } from '../public/core.js';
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
  if (d.token && d.exp > Date.now() + 6e4) return d.token;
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
async function api(env, path, o = {}) {
  const r = await fetch(/^https?:/.test(path) ? path : base(env) + path, {
    ...o,
    headers: { authorization: 'Bearer ' + (await token(env)), ...o.headers },
  });
  if (r.status === 403 && /accessNotConfigured|SERVICE_DISABLED/.test(await r.clone().text()))
    throw new UserError('Turn on the Google Drive API in your Google Cloud project first');
  return r;
}
const okJson = async r => {
  if (!r.ok) throw new Error(`Drive answered ${r.status}`);
  return r.json();
};
const J = b => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
const mkdir = async (env, name, parent) =>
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
async function folder(env, which) {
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
const INLINE = /^(image\/(png|jpeg|gif|webp|avif|heic)|application\/pdf)$/;
export async function upload(env, req, name, page) {
  const size = +req.headers.get('content-length') || 0,
    type = /^[\w.+-]+\/[\w.+-]+$/.test(req.headers.get('content-type') || '')
      ? req.headers.get('content-type')
      : 'application/octet-stream';
  if (!size || !req.body) throw new UserError('That file is empty');
  if (size > 9e7) throw new UserError('Files can be up to 90 MB');
  name = String(name || 'file')
    .replace(/[\u0000-\u001f/\\]/g, ' ')
    .slice(0, 150);
  const s = await api(env, '/upload/drive/v3/files?uploadType=resumable&fields=id', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-upload-content-type': type,
      'x-upload-content-length': String(size),
    },
    body: JSON.stringify({ name, parents: [await folder(env, 'Files')] }),
  });
  if (!s.ok || !s.headers.get('location')) throw new Error('Drive upload ' + s.status);
  const { readable, writable } = new FixedLengthStream(size),
    pipe = req.body.pipeTo(writable),
    r = await api(env, s.headers.get('location'), { method: 'PUT', body: readable });
  await pipe;
  const { id } = await okJson(r);
  await run(env, 'INSERT INTO files VALUES(?,?,?,?,?,?)', id, name, type, size, page || '', Date.now());
  return { id, name, url: '/api/file/' + id, image: /^image\//.test(type) && INLINE.test(type) };
}
export async function serve(env, id) {
  const f = await one(env, 'SELECT * FROM files WHERE id=?', id);
  if (!f) throw new UserError('That file is not in the hub');
  const r = await api(env, `/drive/v3/files/${encodeURIComponent(id)}?alt=media`);
  if (!r.ok)
    throw new UserError(
      r.status === 404
        ? 'That file was deleted from Google Drive'
        : 'Google Drive is not answering. Try again.',
    );
  return new Response(r.body, {
    headers: {
      'content-type': INLINE.test(f.mime) ? f.mime : 'application/octet-stream',
      'content-disposition': `${INLINE.test(f.mime) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}`,
      'cache-control': 'private, max-age=604800',
      'x-content-type-options': 'nosniff',
      'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    },
  });
}

/* ---- nightly backup: one dated folder of JSON files, written a few files per minute ---- */
export const TABLES = [
  'initiatives',
  'projects',
  'tasks',
  'comments',
  'completions',
  'themes',
  'pages',
  'page_versions',
  'files',
  'events',
  'calendars',
];
export async function backup(env, force) {
  if ((await driveState(env)) !== 'on') return null;
  const tz = await timezone(env),
    today = localDate(tz);
  let b = JSON.parse((await kvGet(env, 'backup')) || 'null');
  if (!b || (b.done && (force || (b.date !== today && localTime(tz) >= '03:00'))))
    b = {
      date: today,
      t: 0,
      off: 0,
      n: 1,
      done: false,
      last: b?.last || 0,
      folder: await mkdir(env, `${today} ${localTime(tz).replace(':', 'h')}`, await folder(env, 'Backups')),
    };
  if (b.done) return b;
  for (let i = 0; i < 3 && !b.done; i++) {
    const t = TABLES[b.t],
      size = t === 'pages' || t === 'page_versions' ? 40 : 200,
      rows = await all(env, `SELECT * FROM ${t} ORDER BY rowid LIMIT ? OFFSET ?`, size, b.off);
    for (const c of t === 'calendars' ? rows : []) {
      delete c.channel_token;
      delete c.channel_id;
      delete c.resource_id;
      delete c.sync_token;
    }
    if (rows.length) {
      const cut = 'hub' + newId();
      await okJson(
        await api(env, '/upload/drive/v3/files?uploadType=multipart&fields=id', {
          method: 'POST',
          headers: { 'content-type': 'multipart/related; boundary=' + cut },
          body: `--${cut}\r\ncontent-type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify({ name: `${t}-${b.n}.json`, parents: [b.folder] })}\r\n--${cut}\r\ncontent-type: application/json\r\n\r\n${JSON.stringify(rows)}\r\n--${cut}--`,
        }),
      );
    }
    if (rows.length < size) {
      b.t++;
      b.off = 0;
      b.n = 1;
    } else {
      b.off += size;
      b.n++;
    }
    if (b.t >= TABLES.length) {
      b.done = true;
      b.last = Date.now();
    }
    await kvSet(env, 'backup', JSON.stringify(b));
  }
  if (b.done) await prune(env, today);
  return b;
}
/** Keeps 30 days of backups, and the first of each month for good. */
async function prune(env, today) {
  const q = `'${await folder(env, 'Backups')}' in parents and trashed=false and mimeType='application/vnd.google-apps.folder'`,
    { files } = await okJson(
      await api(env, '/drive/v3/files?pageSize=100&fields=files(id,name)&q=' + encodeURIComponent(q)),
    );
  const limit = new Date(Date.parse(today) - 30 * 864e5).toISOString().slice(0, 10);
  for (const f of files
    .filter(
      f => /^\d{4}-\d\d-\d\d/.test(f.name) && f.name.slice(0, 10) < limit && f.name.slice(8, 10) !== '01',
    )
    .slice(0, 5))
    await api(env, '/drive/v3/files/' + f.id, { method: 'DELETE' });
}
export const backupInfo = async env => {
  const b = JSON.parse((await kvGet(env, 'backup')) || 'null');
  return b && { last: b.last, running: !b.done };
};
