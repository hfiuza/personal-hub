// Reads the .zip that Notion's own export makes ("Markdown & CSV"), entirely in the browser.
import { tidy } from './md.js';
import { norm } from './core.js';
const HEX = / ?([0-9a-f]{32})(?=(_all)?(\.\w+)?$)/,
  strip = s => s.replace(HEX, ''),
  hex = s => s.match(HEX)?.[1] || '';
/** Zip → [{path, bytes()}]. Opens zips inside the zip too, since Notion splits big exports. */
export async function readZip(blob, prefix = '') {
  const tail = new DataView(await blob.slice(Math.max(0, blob.size - 65557)).arrayBuffer()),
    T = blob.size - tail.byteLength;
  let e = tail.byteLength - 22;
  while (e >= 0 && tail.getUint32(e, true) !== 0x06054b50) e--;
  if (e < 0) throw new Error('This is not a .zip file. Use the file exactly as Notion gave it to you.');
  let n = tail.getUint16(e + 10, true),
    at = tail.getUint32(e + 16, true),
    size = tail.getUint32(e + 12, true);
  if (at === 0xffffffff || n === 0xffff) {
    const p = Number(tail.getBigUint64(e - 20 + 8, true)) - T;
    n = Number(tail.getBigUint64(p + 32, true));
    size = Number(tail.getBigUint64(p + 40, true));
    at = Number(tail.getBigUint64(p + 48, true));
  }
  const d = new DataView(await blob.slice(at, at + size).arrayBuffer()),
    out = [];
  for (let p = 0; p + 46 <= d.byteLength && d.getUint32(p, true) === 0x02014b50;) {
    const flags = d.getUint16(p + 8, true),
      how = d.getUint16(p + 10, true),
      nl = d.getUint16(p + 28, true),
      xl = d.getUint16(p + 30, true),
      cl = d.getUint16(p + 32, true);
    let packed = d.getUint32(p + 20, true),
      real = d.getUint32(p + 24, true),
      off = d.getUint32(p + 42, true);
    const raw = new Uint8Array(d.buffer, p + 46, nl);
    let path = new TextDecoder().decode(raw);
    for (let x = p + 46 + nl, end = x + xl; x + 4 <= end;) {
      const id = d.getUint16(x, true),
        l = d.getUint16(x + 2, true);
      let y = x + 4;
      if (id === 1) {
        if (real === 0xffffffff) {
          real = Number(d.getBigUint64(y, true));
          y += 8;
        }
        if (packed === 0xffffffff) {
          packed = Number(d.getBigUint64(y, true));
          y += 8;
        }
        if (off === 0xffffffff) off = Number(d.getBigUint64(y, true));
      }
      if (id === 0x7075) path = new TextDecoder().decode(new Uint8Array(d.buffer, y + 5, l - 5));
      x += 4 + l;
    }
    p += 46 + nl + xl + cl;
    if (path.endsWith('/') || /(^|\/)(__MACOSX|\.DS_Store)/.test(path)) continue;
    if (flags & 1) throw new Error('This .zip is protected by a password');
    const bytes = async () => {
      const h = new DataView(await blob.slice(off, off + 30).arrayBuffer()),
        s = off + 30 + h.getUint16(26, true) + h.getUint16(28, true),
        part = blob.slice(s, s + packed);
      return how === 0
        ? part
        : new Response(part.stream().pipeThrough(new DecompressionStream('deflate-raw'))).blob();
    };
    if (/\.zip$/i.test(path)) {
      // Notion packs content in inner zips under all sorts of names: look inside each one
      const inside = await readZip(await bytes(), prefix).catch(() => null);
      if (inside?.some(f => /\.(md|csv)$/i.test(f.path))) {
        out.push(...inside);
        continue;
      }
    }
    out.push({ path: prefix + path.normalize('NFC'), size: real, bytes });
  }
  return out;
}
export function parseCsv(s) {
  const rows = [[]];
  let q = false,
    v = '';
  s = s.replace(/^\ufeff/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          v += '"';
          i++;
        } else q = false;
      } else v += c;
    } else if (c === '"') q = true;
    else if (c === ',') {
      rows.at(-1).push(v);
      v = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      rows.at(-1).push(v);
      v = '';
      rows.push([]);
    } else v += c;
  }
  rows.at(-1).push(v);
  return rows.filter(r => r.length > 1 || r[0]);
}
const short = v => v.replace(/\s*\((?:https?:\/\/[^)]*|[^()]*?\.(?:md|csv))\)/g, '').trim();
/** Files → pages with parents and fields, before anything is saved. */
export async function plan(files, progress = () => {}) {
  const text = async f => (await f.bytes()).text(),
    dir = p => p.split('/').slice(0, -1).join('/'),
    clean = p => p.split('/').map(strip).join('/');
  const nodes = [],
    byPath = new Map(),
    byDir = new Map(),
    assets = files.filter(f => !/\.(md|csv)$/i.test(f.path));
  const node = (f, x) => {
    const k = f.path.replace(/(_all)?\.\w+$/, ''),
      n = { id: 'n' + (hex(k) || ''), path: f.path, key: k, title: '', body: '', props: [], ...x };
    if (n.id === 'n') {
      let h = 0n;
      for (const c of f.path) h = (h * 131n + BigInt(c.codePointAt(0))) & ((1n << 64n) - 1n);
      n.id = 'nx' + h.toString(16);
    }
    nodes.push(n);
    byPath.set(f.path, n);
    for (const p of [k, clean(k)]) if (!byDir.has(p)) byDir.set(p, n);
    return n;
  };
  const csv = files.filter(f => /\.csv$/i.test(f.path)),
    md = files.filter(f => /\.md$/i.test(f.path));
  let done = 0;
  for (const f of csv.sort((a, b) => /_all\.csv$/.test(b.path) - /_all\.csv$/.test(a.path))) {
    const k = f.path.replace(/(_all)?\.csv$/i, ''),
      have = nodes.find(n => n.key === k);
    if (have) {
      byPath.set(f.path, have);
      continue;
    }
    const rows = parseCsv(await text(f));
    node(f, {
      db: true,
      title: strip(k.split('/').pop()) || 'Database',
      cols: rows[0] || [],
      rows: rows.slice(1),
    });
  }
  const above = n => {
    const d = dir(n.path),
      p = byDir.get(d) || byDir.get(clean(d));
    return p !== n ? p : undefined;
  };
  for (const f of md) {
    const n = node(f, {});
    let s = (await text(f)).replace(/^\ufeff/, '').replace(/\r\n/g, '\n');
    const h = s.match(/^\s*# (.*)\n?/);
    if (h) s = s.slice(h[0].length);
    n.title = (h?.[1] || strip(f.path.split('/').pop().replace(/\.md$/i, ''))).trim() || 'Untitled';
    n.raw = s;
    progress(++done, md.length);
  }
  for (const n of nodes) {
    const p = above(n);
    n.parent = p?.id || '';
  }
  for (const n of nodes)
    if (!n.db) {
      const p = nodes.find(x => x.id === n.parent);
      let L = n.raw.replace(/^\n+/, '').split('\n');
      if (p?.db) {
        let i = 0;
        for (; i < L.length; i++) {
          const m = L[i].match(/^([^:\n]{1,80}): ?(.*)$/);
          if (!m || !p.cols.includes(m[1].trim())) break;
          if (short(m[2])) n.props.push([m[1].trim(), short(m[2])]);
        }
        L = L.slice(i);
      }
      n.lines = L.join('\n');
    }
  // Rows that are only a line in the table, with no page of their own in the export.
  for (const d of nodes.filter(n => n.db)) {
    const have = nodes.filter(n => n.parent === d.id).map(n => norm(n.title));
    d.rows.forEach((r, i) => {
      const t = (r[0] || '').trim(),
        at = have.indexOf(norm(t));
      if (at >= 0) {
        have.splice(at, 1);
        return;
      }
      if (t || r.some(x => x.trim()))
        nodes.push({
          id: d.id + 'r' + i,
          title: t || 'Untitled',
          body: '',
          lines: '',
          props: d.cols
            .slice(1)
            .map((c, j) => [c, short(r[j + 1] || '')])
            .filter(x => x[1]),
          parent: d.id,
          path: d.path,
        });
    });
  }
  const count = new Map();
  for (const n of nodes) count.set(n.title, (count.get(n.title) || 0) + 1);
  const byAsset = new Map(assets.map(a => [a.path, a])),
    used = new Set(),
    clear = s => s.replace(/[[\]|\n]/g, ' ').trim();
  for (const n of nodes) n.title = clear(n.title) || 'Untitled';
  const resolve = (n, href) => {
    let h = href;
    try {
      h = decodeURIComponent(href);
    } catch {}
    const p = [];
    for (const x of [...dir(n.path).split('/'), ...h.split('/')])
      x === '..' ? p.pop() : x && x !== '.' && p.push(x);
    return p.join('/').normalize('NFC');
  };
  for (const n of nodes) {
    if (n.db) continue;
    n.files = [];
    let s = n.lines
      .replace(/<aside>\n?([\s\S]*?)<\/aside>/g, (m, x) =>
        x
          .trim()
          .split('\n')
          .filter(l => l.trim())
          .map(l => '> ' + l)
          .join('\n'),
      )
      .replace(/<br\s*\/?>/g, '\n');
    s = s.replace(
      /(!?)\[((?:[^\]\\]|\\.)*)\]\((<[^>]+>|(?:[^()\s]|\([^()]*\))+)\)/g,
      (m, img, label, href) => {
        href = href.replace(/^<|>$/g, '');
        const id = href.match(/notion\.(?:so|com|site)\/.*?([0-9a-f]{32})(?=[?#]|$)/)?.[1],
          page = id && nodes.find(x => x.id === 'n' + id);
        if (!page && /^[a-z]+:/i.test(href)) return m;
        if (href[0] === '#') return label;
        const path = resolve(n, href),
          t = page || byPath.get(path);
        if (t) return `[[${t.title}${count.get(t.title) > 1 ? '|' + t.id : ''}]]`;
        const a = byAsset.get(path);
        if (!a) return label;
        used.add(a);
        if (!n.files.includes(a)) n.files.push(a);
        return `${img}[${label.replace(/[[\]]/g, '') || a.path.split('/').pop()}](notion-file:${encodeURIComponent(a.path)})`;
      },
    );
    n.body = tidy(s.replace(/^(\s*(?:[-*] \[[ xX]\]|[-*]|\d+\.)) {2,}/gm, '$1 '));
  }
  for (const n of nodes) {
    delete n.raw;
    delete n.lines;
  }
  const roots = nodes
    .filter(n => !n.parent)
    .map(n => {
      const all = [];
      const walk = x => {
        all.push(x);
        nodes.filter(c => c.parent === x.id).forEach(walk);
      };
      walk(n);
      let by = '';
      // A table with a category-like column can become themes: one theme per category.
      if (n.db) {
        const rows = nodes.filter(c => c.parent === n.id);
        let best = 0;
        for (const c of n.cols.slice(1)) {
          const v = rows.map(r => r.props.find(p => p[0] === c)?.[1]).filter(Boolean),
            u = new Set(v);
          if (
            u.size > 1 &&
            u.size <= 15 &&
            v.length >= rows.length / 2 &&
            u.size < v.length &&
            ![...u].some(x => x.length > 30 || /^(yes|no|sim|não)$|\d{4}/i.test(x)) &&
            v.length > best
          ) {
            best = v.length;
            by = c;
          }
        }
      }
      return {
        id: n.id,
        title: n.title,
        db: !!n.db,
        skip: !!n.db && n.cols.includes('Membership Type'),
        pages: all.length - (n.db && by ? 1 : 0),
        by,
      };
    });
  return {
    nodes,
    roots,
    files: [...used],
    bytes: [...used].reduce((s, f) => s + f.size, 0),
    texts: md.length + csv.length,
  };
}
const TYPES = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
  heic: 'image/heic',
  avif: 'image/avif',
  pdf: 'application/pdf',
};
/** Saves the plan. `choice[rootId]` is '' (skip), 'keep' (sort later), 'i:<initiative>' or 'p:<project>'. */
export async function run(p, choice, { S, mutate, upload, settle, progress, withFiles }) {
  const made = { pages: 0, files: 0, failed: [] };
  const url = new Map(),
    total = p.nodes.length;
  const save = async (n, set) => {
    let body = n.body || '';
    for (const f of n.files || []) {
      const key = `notion-file:${encodeURIComponent(f.path)}`,
        name = f.path.split('/').pop();
      if (withFiles && !url.has(key))
        try {
          const b = await f.bytes();
          url.set(
            key,
            (
              await upload(
                new Blob([b], {
                  type: TYPES[name.split('.').pop().toLowerCase()] || 'application/octet-stream',
                }),
                name,
                n.id,
              )
            ).url,
          );
          made.files++;
        } catch (e) {
          made.failed.push(`${name}: ${e.message}`);
          url.set(key, '');
        }
      body = url.get(key)
        ? body.replaceAll(key, url.get(key))
        : body.replace(
            new RegExp(`!?\\[([^\\]]*)\\]\\(${key.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\)`, 'g'),
            (m, l) => `(file not copied: ${l})`,
          );
    }
    mutate({
      op: 'page.save',
      page: n.id,
      fresh: true,
      set: { title: n.title, body, props: n.props, tags: [], sort: made.pages, ...set },
    });
    progress(++made.pages, total);
    if (made.pages % 20 === 0) await settle();
  };
  for (const r of p.roots) {
    const c = choice[r.id];
    if (!c) continue;
    const root = p.nodes.find(n => n.id === r.id),
      kids = id => p.nodes.filter(n => n.parent === id);
    const place =
      c[0] === 'i' ? { initiative_id: c.slice(2) } : c[0] === 'p' ? { project_id: c.slice(2) } : {};
    const walk = async (n, parent) => {
      if (S().pages.some(x => x.id === n.id)) progress(++made.pages, total);
      else await save(n, parent ? { parent_id: parent } : place);
      for (const k of kids(n.id)) await walk(k, n.id);
    };
    if (r.by) for (const k of kids(root.id)) await walk(k, '');
    else await walk(root, ''); // a table of notes becomes separate pages, each keeping its category as a field
  }
  await settle();
  return made;
}
