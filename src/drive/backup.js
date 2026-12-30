// The nightly backup: one dated folder of JSON files, written a few files per minute.
import { DAY, localDate, localTime } from '../../public/core.js';
import { all, kvGet, kvSet, newId, timezone } from '../db.js';
import { api, driveState, folder, mkdir, okJson } from './client.js';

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

/** A calendar row without what only this hub's sync may use. Changes the row. */
export const withoutKeys = calendar => {
  for (const k of ['channel_token', 'channel_id', 'resource_id', 'sync_token']) delete calendar[k];
};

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
    if (t === 'calendars') rows.forEach(withoutKeys);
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
  const limit = new Date(Date.parse(today) - 30 * DAY).toISOString().slice(0, 10);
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
