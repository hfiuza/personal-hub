// Builds a small export shaped like Notion's, with invented content.
import { deflateRawSync } from 'node:zlib';
const h = n => String(n).padStart(32, 'a0b1');
export function zip(files) {
  const parts = [],
    dir = [];
  let at = 0;
  for (const [name, data] of Object.entries(files)) {
    const n = Buffer.from(name),
      raw = Buffer.from(data),
      c = deflateRawSync(raw),
      l = Buffer.alloc(30),
      d = Buffer.alloc(46);
    l.writeUInt32LE(0x04034b50, 0);
    l.writeUInt16LE(8, 8);
    l.writeUInt32LE(c.length, 18);
    l.writeUInt32LE(raw.length, 22);
    l.writeUInt16LE(n.length, 26);
    d.writeUInt32LE(0x02014b50, 0);
    d.writeUInt16LE(8, 10);
    d.writeUInt32LE(c.length, 20);
    d.writeUInt32LE(raw.length, 24);
    d.writeUInt16LE(n.length, 28);
    d.writeUInt32LE(at, 42);
    parts.push(l, n, c);
    dir.push(d, n);
    at += 30 + n.length + c.length;
  }
  const cd = Buffer.concat(dir),
    e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0);
  e.writeUInt16LE(Object.keys(files).length, 10);
  e.writeUInt32LE(cd.length, 12);
  e.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, cd, e]);
}
const png = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const N = `Notes ${h(1)}`;
export const files = {
  [`${N}_all.csv`]:
    '\ufeffName,Criada em,Categoria\n"Viagem, 2026",1 May,Viagens\nPiano class,2 May,Piano\nScales,3 May,Piano\nOnly a row,4 May,Viagens\n',
  [`${N}.csv`]: 'Name,Criada em,Categoria\nPiano class,2 May,Piano\n',
  [`${N}/Viagem, 2026 ${h(2)}.md`]: `# Viagem, 2026\n\nCriada em: 1 May\nCategoria: Viagens\n\n# Plano\n\nVoo: 12:40\n\n- **Livro**\n    \n    Uma nota\n    \n- [x]  Hotel\n\n| Movimento | Valor |\n| --- | --- |\n| Hotel | 1.234,50 |\n\n![mapa.png](Viagem,%202026%20${h(2)}/mapa.png)\n\nVeja [Piano class](Piano%20class%20${h(3)}.md) e [site](https://example.com/a_(b)).\n`,
  [`${N}/Viagem, 2026 ${h(2)}/mapa.png`]: png,
  [`${N}/Piano class ${h(3)}.md`]:
    '# Piano class\n\nCategoria: Piano\n\n<aside>\n💡 Practise daily\n\n</aside>\n',
  [`${N}/Scales ${h(4)}.md`]: '# Scales\n\nCategoria: Piano\n',
  [`Study ${h(5)}.md`]: `# Study\n\nHello\n\n[Algebra](Study/Algebra%20${h(6)}.md)\n`,
  [`Study/Algebra ${h(6)}.md`]: '# Algebra\n\nGroups: not a field\n',
  [`Study/Algebra/Rings ${h(7)}.md`]: '# Rings\n\n```\na\n\nb\n```\n',
};
export const nested = () => zip({ 'Export-1234abcd-Part-1.zip': zip(files) });
