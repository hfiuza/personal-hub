// Pretend Google and Todoist servers with invented data, so tests never touch a real account.
import http from 'node:http';
const first = new Date().toISOString().slice(0, 8) + '01T12:00:00Z';
/** The finished Todoist task was done on the 1st of this month, or an hour ago if that is still to come. */
export const finishedAt = Date.parse(first) < Date.now() ? first : new Date(Date.now() - 36e5).toISOString();
export const g = {
  email: 'owner@example.com',
  events: new Map(),
  log: [],
  seq: 1,
  down: false,
  nonce: '',
  refuse: '',
  drive: new Map(),
  revoked: false,
};
let tick = Date.now();
const stamp = e => {
  e.seq = ++g.seq;
  e.etag = `"${g.seq}"`;
  e.updated = new Date((tick = Math.max(tick + 1, Date.now()))).toISOString();
  return e;
};
export const put = e => {
  g.events.set(e.id, stamp({ status: 'confirmed', organizer: { self: true }, ...g.events.get(e.id), ...e }));
  return g.events.get(e.id);
};
const tasks = [...Array(130)].map((_, i) => ({
  id: 'a' + i,
  content: 'Sample task ' + i,
  project_id: i % 2 ? 'home' : 'inb',
  section_id: i === 1 ? 's1' : null,
  parent_id: i === 3 ? 'a1' : null,
  priority: i === 0 ? 4 : 1,
  labels: i === 5 ? ['errand'] : [],
  added_at: '2025-01-01T00:00:00Z',
  note_count: i === 1 ? 1 : 0,
  child_order: i,
  due:
    i === 1
      ? { date: '2099-01-05T18:00:00', string: 'every 5th', is_recurring: true }
      : i === 7
        ? { date: '2099-01-05', string: 'every 3rd friday', is_recurring: true }
        : null,
}));
const json = (res, d, s = 200) => {
  res.writeHead(s, { 'content-type': 'application/json' });
  res.end(d == null ? '' : JSON.stringify(d));
};
export const server = http.createServer(async (req, res) => {
  const chunks = [];
  for await (const c of req) chunks.push(c);
  const raw = Buffer.concat(chunks),
    body = raw.toString();
  const u = new URL(req.url, 'http://x'),
    p = u.pathname,
    q = u.searchParams;
  if (p === '/auth') {
    g.nonce = q.get('nonce');
    res.writeHead(302, { location: `${q.get('redirect_uri')}?code=x&state=${q.get('state')}` });
    return res.end();
  }
  if (p === '/token') {
    const f = new URLSearchParams(body);
    if (f.get('grant_type') === 'refresh_token')
      return g.revoked
        ? json(res, { error: 'invalid_grant' }, 400)
        : json(res, { access_token: 'drive', expires_in: 3600 });
    if (f.get('assertion')) return json(res, { access_token: 'robot', expires_in: 3600 });
    const claims = {
      iss: 'https://accounts.google.com',
      aud: 'client',
      nonce: g.nonce,
      exp: Date.now() / 1000 + 600,
      email: g.email,
      email_verified: true,
    };
    return json(res, {
      refresh_token: 'r1',
      scope: 'openid https://www.googleapis.com/auth/drive.file',
      id_token: 'x.' + Buffer.from(JSON.stringify(claims)).toString('base64url') + '.x',
    });
  }
  if (p.startsWith('/todoist')) {
    if (req.headers.authorization !== 'Bearer todo') return json(res, {}, 401);
    const t = p.slice(8),
      c = +q.get('cursor') || 0;
    if (t === '/sync')
      return json(res, {
        user: { joined_at: '2026-06-01T00:00:00Z' },
        projects: [
          { id: 'inb', name: 'Inbox', inbox_project: true },
          { id: 'par', name: 'Life', color: 'blue' },
          { id: 'home', name: 'Home', parent_id: 'par' },
        ],
        sections: [{ id: 's1', name: 'Bills' }],
        reminders: [{ type: 'relative', item_id: 'a1', minute_offset: 30 }],
      });
    if (t === '/projects/archived')
      return json(res, {
        results: [{ id: 'old', name: 'Old project', is_archived: true }],
        next_cursor: null,
      });
    if (t === '/tasks')
      return json(res, {
        results: tasks.slice(c, c + 100),
        next_cursor: c + 100 < tasks.length ? String(c + 100) : null,
      });
    if (t === '/tasks/completed/by_completion_date') {
      const at = finishedAt,
        hit = q.get('since') <= at && q.get('until') > at;
      return json(res, {
        items: hit
          ? [
              {
                id: 'z1',
                content: 'Finished thing',
                project_id: 'old',
                checked: true,
                completed_at: at,
                added_at: '2026-07-01T00:00:00Z',
                priority: 1,
                labels: [],
              },
            ]
          : [],
        next_cursor: null,
      });
    }
    if (t === '/comments')
      return json(res, {
        results: [
          {
            id: 'c1',
            item_id: 'a1',
            content: 'See the bill',
            posted_at: '2026-01-01T00:00:00Z',
            file_attachment: { file_name: 'bill.pdf', file_url: 'https://example.com/bill.pdf' },
          },
        ],
      });
    return json(res, {}, 404);
  }
  if (/^\/(upload\/)?drive\/v3/.test(p) || p === '/session') {
    if (req.headers.authorization !== 'Bearer drive') return json(res, {}, 401);
    const id = 'f' + ++g.seq;
    if (p === '/session') {
      const f = g.drive.get(q.get('id'));
      f.data = raw;
      return json(res, { id: q.get('id') });
    }
    if (p.startsWith('/upload') && q.get('uploadType') === 'resumable') {
      g.drive.set(id, JSON.parse(body));
      res.writeHead(200, { location: `http://${req.headers.host}/session?id=${id}` });
      return res.end();
    }
    if (p.startsWith('/upload')) {
      const x = body.split('\r\n\r\n');
      g.drive.set(id, { ...JSON.parse(x[1].split('\r\n--')[0]), data: x[2].split('\r\n--')[0] });
      return json(res, { id });
    }
    if (req.method === 'POST') {
      g.drive.set(id, JSON.parse(body));
      return json(res, { id });
    }
    const fid = p.split('/')[4],
      f = g.drive.get(fid);
    if (!fid) {
      const par = q.get('q').match(/'(.+?)' in parents/)[1];
      return json(res, {
        files: [...g.drive]
          .filter(([, f]) => f.parents?.includes(par))
          .map(([id, f]) => ({ id, name: f.name })),
      });
    }
    if (!f) return json(res, {}, 404);
    if (req.method === 'DELETE') {
      g.drive.delete(fid);
      return json(res, null, 204);
    }
    if (q.get('alt') === 'media') {
      res.writeHead(200);
      return res.end(f.data);
    }
    return json(res, { id: fid, trashed: false });
  }
  if (p.startsWith('/calendar/v3')) {
    g.log.push(req.method + ' ' + p);
    if (g.down) return json(res, {}, 503);
    const m = p.match(/^\/calendar\/v3\/calendars\/([^/]+)\/events(?:\/([^/]+))?$/);
    if (!m) return json(res, {}, 404);
    if (decodeURIComponent(m[1]) !== 'cal@example.com')
      return json(res, { error: { message: 'Not Found', errors: [{ reason: 'notFound' }] } }, 404);
    const id = m[2] && decodeURIComponent(m[2]),
      e = id && g.events.get(id),
      b = body ? JSON.parse(body) : null;
    if (g.refuse && req.method === 'PATCH')
      return json(res, { error: { message: g.refuse, errors: [{ reason: 'forbidden' }] } }, 403);
    if (!id && req.method === 'GET') {
      if (q.has('syncToken') && (q.has('timeMin') || q.has('timeMax'))) return json(res, {}, 400);
      if (q.get('syncToken') === 'expired') return json(res, {}, 410);
      const since = +q.get('syncToken') || 0,
        all = [...g.events.values()].filter(
          x => !x.recurrence && (since ? x.seq > since : x.status !== 'cancelled'),
        ),
        c = +q.get('pageToken') || 0,
        end = c + 100 >= all.length;
      return json(res, {
        summary: 'Test calendar',
        timeZone: 'America/Sao_Paulo',
        accessRole: 'writer',
        items: all.slice(c, c + 100),
        ...(end ? { nextSyncToken: String(g.seq) } : { nextPageToken: String(c + 100) }),
      });
    }
    if (!id && req.method === 'POST') {
      if (g.events.has(b.id)) return json(res, { error: { message: 'exists' } }, 409);
      const n = put({ ...b });
      if (b.recurrence)
        for (let i = 0; i < 3; i++) {
          const s = new Date(Date.parse(b.start.dateTime) + i * 6048e5).toISOString();
          put({
            id: `${b.id}_${i}`,
            summary: b.summary,
            recurringEventId: b.id,
            start: { dateTime: s, timeZone: b.start.timeZone },
            end: { dateTime: new Date(Date.parse(b.end.dateTime) + i * 6048e5).toISOString() },
          });
        }
      return json(res, n);
    }
    if (!e) return json(res, {}, 404);
    if (req.method === 'GET') return json(res, e);
    if (req.headers['if-match'] && req.headers['if-match'] !== e.etag) return json(res, {}, 412);
    if (req.method === 'PATCH') {
      for (const k of ['start', 'end'])
        if (b[k]) b[k] = Object.fromEntries(Object.entries({ ...e[k], ...b[k] }).filter(x => x[1] != null));
      put({ ...b, id });
      if (e.recurrence)
        for (const x of [...g.events.values()].filter(x => x.recurringEventId === id))
          put({ id: x.id, ...(b.summary ? { summary: b.summary } : {}) });
      return json(res, g.events.get(id));
    }
    if (req.method === 'DELETE') {
      put({ id, status: 'cancelled' });
      for (const x of [...g.events.values()].filter(x => x.recurringEventId === id))
        put({ id: x.id, status: 'cancelled' });
      return json(res, null, 204);
    }
  }
  json(res, {}, 404);
});
