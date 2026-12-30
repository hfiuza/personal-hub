// Page text is stored as Markdown, one block per line. These functions turn it into editable blocks and back.
import { esc } from './core.js';
const LIST = /^(\s*)(?:([-*+]) \[([ xX])\] |([-*+]) |(\d+)[.)] )(.*)$/;
export function parse(md) {
  const L = String(md ?? '')
      .replace(/\r\n?/g, '\n')
      .split('\n'),
    out = [];
  for (let i = 0; i < L.length; i++) {
    const s = L[i];
    let m;
    if ((m = s.match(/^\s*```(.*)$/))) {
      const a = [];
      for (i++; i < L.length && !/^\s*```\s*$/.test(L[i]); i++) a.push(L[i]);
      out.push({ k: 'code', x: a.join('\n'), lang: m[1].trim() });
    } else if (/^\s*\|.*\|\s*$/.test(s) && /^\s*\|[\s:|-]+\|\s*$/.test(L[i + 1] || '')) {
      const a = [cells(s)];
      for (i += 2; i < L.length && /^\s*\|.*\|\s*$/.test(L[i]); i++) a.push(cells(L[i]));
      i--;
      const w = Math.max(...a.map(r => r.length));
      out.push({ k: 'table', x: '', rows: a.map(r => [...r, ...Array(w - r.length).fill('')]) });
    } else if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(s)) out.push({ k: 'hr', x: '' });
    else if ((m = s.match(/^(#{1,6}) (.*)$/))) out.push({ k: 'h' + Math.min(3, m[1].length), x: m[2] });
    else if ((m = s.match(LIST)))
      out.push({
        k: m[2] ? 'c' : m[4] ? 'b' : 'n',
        x: m[6],
        i: Math.min(6, Math.round(m[1].replace(/\t/g, '    ').length / 4 + 0.01)),
        ...(m[2] ? { on: m[3] !== ' ' } : {}),
      });
    else if ((m = s.match(/^> ?(.*)$/))) out.push({ k: 'q', x: m[1] });
    else {
      const d = s.match(/^( {4,}|\t+)(?=\S)/);
      out.push({
        k: 'p',
        x: s.trim() ? s.trimStart() : '',
        ...(d ? { i: Math.min(6, Math.round(d[0].replace(/\t/g, '    ').length / 4)) } : {}),
      });
    }
  }
  return out.length ? out : [{ k: 'p', x: '' }];
}
const cells = s =>
  s
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(c =>
      c
        .trim()
        .replace(/\\\|/g, '|')
        .replace(/<br\s*\/?>/gi, ' '),
    );
const cell = s => String(s).replace(/\n/g, ' ').replace(/\|/g, '\\|');
export function format(blocks) {
  const num = [];
  return blocks
    .map(b => {
      const pad = '    '.repeat(b.i || 0);
      if (b.k !== 'n') num.length = b.k === 'b' || b.k === 'c' ? (b.i || 0) + 0 : 0;
      if (b.k === 'n') {
        num.length = (b.i || 0) + 1;
        num[b.i || 0] = (num[b.i || 0] || 0) + 1;
        return `${pad}${num[b.i || 0]}. ${b.x}`;
      }
      if (b.k === 'code') return '```' + (b.lang || '') + '\n' + b.x + '\n```';
      if (b.k === 'table')
        return b.rows
          .map(
            (r, i) =>
              '| ' + r.map(cell).join(' | ') + ' |' + (i ? '' : '\n|' + r.map(() => ' --- |').join('')),
          )
          .join('\n');
      if (b.k === 'hr') return '---';
      if (b.k[0] === 'h') return '#'.repeat(+b.k[1]) + ' ' + b.x;
      return b.k === 'c'
        ? `${pad}- [${b.on ? 'x' : ' '}] ${b.x}`
        : b.k === 'b'
          ? `${pad}- ${b.x}`
          : b.k === 'q'
            ? '> ' + b.x
            : pad + b.x;
    })
    .join('\n');
}
/** Text written elsewhere has blank lines between paragraphs; here every line is already its own block. */
export function tidy(md) {
  const out = [];
  let code = false,
    blank = 0;
  for (const l of String(md ?? '')
    .replace(/\r\n?/g, '\n')
    .split('\n')) {
    if (/^\s*```/.test(l)) code = !code;
    if (!code && !l.trim()) {
      blank++;
      continue;
    }
    if (blank > 1 && out.length) out.push('');
    blank = 0;
    out.push(l);
  }
  return out.join('\n');
}
/** The Markdown for an uploaded file: shown in place if it is an image, a link if not. */
export const fileMark = f => `${f.image ? '!' : ''}[${f.name.replace(/[[\]\n]/g, '')}](${f.url})`;
/** Shortens text without splitting an emoji in half. */
export const cut = (s, n) =>
  String(s ?? '')
    .slice(0, n)
    .replace(/[\ud800-\udbff]$/, '');
export const plain = md =>
  String(md ?? '')
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]+)\]\((?:[^()]|\([^()]*\))*\)/g, '$1')
    .replace(/\[\[([^\]|]+)(\|[^\]]+)?\]\]/g, '$1')
    .replace(/^\s*(#{1,6} |> ?|[-*+] (\[[ xX]\] )?|\d+[.)] |\|[\s:|-]+\|$|-{3,}$)/gm, '')
    .replace(/[*`~|]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
const INLINE =
  /!\[([^\]\n]*)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\[([^\]\n]+)\]\(((?:[^()\s]|\([^()\s]*\))+)\)|\[\[([^\]|\n]+)(\|[^\]\n]+)?\]\]|(`[^`\n]+`)|(\*\*(?=\S).+?\*\*)|(~~(?=\S).+?~~)|(\*(?=[^\s*])[^*\n]+\*)|(https?:\/\/[^\s<>]+[^\s<>.,;:!?)])/g;
/** Styles a line without changing its text: the Markdown signs stay in place and are hidden while you're not on the line. */
export function deco(x, find = () => '') {
  const mk = s => `<span class="mk">${esc(s)}</span>`;
  let out = '',
    at = 0;
  for (const m of String(x).matchAll(INLINE)) {
    out += esc(x.slice(at, m.index));
    at = m.index + m[0].length;
    const s = m[0];
    if (m[2])
      out += /^\/api\/file\/[\w-]+$/.test(m[2])
        ? `<img src="${esc(m[2])}" alt="${esc(m[1])}" loading="lazy" data-a="openfile" data-id="${esc(m[2])}">${mk(s)}`
        : link(m[2], m[1] || 'Image', '![', `](${m[2]})`);
    else if (m[4]) out += link(m[4], m[3], '[', `](${m[4]})`);
    else if (m[5]) {
      const id = find(m[5], m[6]?.slice(1));
      out +=
        mk('[[') +
        `<span class="${id ? 'lk' : 'nolk'}"${id ? ` data-a="go" data-id="n-${esc(id)}"` : ''}>${esc(m[5])}</span>` +
        mk((m[6] || '') + ']]');
    } else if (m[7]) out += mk('`') + `<code>${esc(s.slice(1, -1))}</code>` + mk('`');
    else if (m[8]) out += mk('**') + `<b>${deco(s.slice(2, -2), find)}</b>` + mk('**');
    else if (m[9]) out += mk('~~') + `<s>${esc(s.slice(2, -2))}</s>` + mk('~~');
    else if (m[10]) out += mk('*') + `<i>${esc(s.slice(1, -1))}</i>` + mk('*');
    else out += link(s, s, '', '');
  }
  function link(u, t, a, b) {
    const ok = /^(https?:\/\/|mailto:|\/api\/file\/[\w-]+$)/i.test(u);
    return (
      (a ? mk(a) : '') +
      (ok ? `<span class="lk" data-a="openurl" data-id="${esc(u)}">${esc(t)}</span>` : esc(t)) +
      (b ? mk(b) : '')
    );
  }
  return out + esc(x.slice(at));
}
