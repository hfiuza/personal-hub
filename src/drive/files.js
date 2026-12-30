// Images and files of pages, kept in the owner's Drive.
import { one, run } from '../db.js';
import { UserError } from '../errors.js';
import { api, folder, okJson } from './client.js';

const INLINE = /^(image\/(png|jpeg|gif|webp|avif|heic)|application\/pdf)$/;

export async function upload(env, req, name, page) {
  const size = +req.headers.get('content-length') || 0,
    type = /^[\w.+-]+\/[\w.+-]+$/.test(req.headers.get('content-type') || '')
      ? req.headers.get('content-type')
      : 'application/octet-stream';
  if (!size || !req.body) throw new UserError('That file is empty');
  if (size > 9e7) throw new UserError('Files can be up to 90 MB');
  name = String(name || 'file')
    // eslint-disable-next-line no-control-regex -- control characters are exactly what must go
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
