// Images and files of pages and tasks, kept in the owner's Drive.
import { one, run } from '../db.js';
import { UserError, bad } from '../errors.js';
import { api, folder, okJson } from './client.js';

const INLINE = /^(image\/(png|jpeg|gif|webp|avif|heic)|application\/pdf)$/;

export async function upload(env, req, name, page) {
  const size = +req.headers.get('content-length') || 0,
    type = /^[\w.+-]+\/[\w.+-]+$/.test(req.headers.get('content-type') || '')
      ? req.headers.get('content-type')
      : 'application/octet-stream';
  if (!size || !req.body) throw new UserError('That file is empty');
  if (size > 9e7) throw new UserError('Files can be up to 90 MB');
  const { readable, writable } = new FixedLengthStream(size);
  return keep(env, { name, type, size, page }, readable, () => req.body.pipeTo(writable));
}

/** Sends a file to Drive and notes it in the index. `flow` starts filling `body` when that is a stream. */
async function keep(env, { name, type, size, page = '' }, body, flow) {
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
  const pipe = flow?.(),
    r = await api(env, s.headers.get('location'), { method: 'PUT', body });
  await pipe;
  const { id } = await okJson(r);
  await run(env, 'INSERT INTO files VALUES(?,?,?,?,?,?)', id, name, type, size, page, Date.now());
  return { id, name, url: '/api/file/' + id, image: /^image\//.test(type) && INLINE.test(type) };
}

// How each kind of file starts. The content decides the type, not the name.
const KINDS = [
  [/^\x89PNG\r\n/, 'image/png'],
  [/^\xff\xd8\xff/, 'image/jpeg'],
  [/^GIF8[79]a/, 'image/gif'],
  [/^RIFF[^]{4}WEBP/, 'image/webp'],
  [/^%PDF-/, 'application/pdf'],
];

/** Keeps an image or PDF that arrives as base64 text, from the connector. */
export async function uploadText(env, name, content) {
  let bin = '';
  try {
    bin = atob(String(content ?? '').replace(/^data:[^,]*,/, ''));
  } catch {
    bad('content must be the file itself, as base64 text');
  }
  if (bin.length > 5e6) bad('Files sent this way can be up to 5 MB');
  const type = KINDS.find(k => k[0].test(bin))?.[1] || bad('Send a PNG, JPEG, GIF, WebP or PDF');
  return keep(
    env,
    { name, type, size: bin.length },
    Uint8Array.from(bin, c => c.charCodeAt(0)),
  );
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
