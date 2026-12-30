// The overview drawn as an old map: every initiative is a land, every project a place in it. All drawings are original.
const seedOf = s => [...String(s)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);
const at = (x, y, d, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})">${d}</g>`;
const peak =
  '<path d="M0 0L24-46 48 0z"/><path d="M24-46l-5 20 8 7-5 14" fill="none"/><path d="M29-30l9 22M34-26l8 18" fill="none" stroke-width=".8"/>';
const tree =
  '<path d="M0 0v-9"/><path d="M-12-10q-6-9 2-14 1-10 10-9 10-1 11 9 7 5 1 14-12 4-24 0z"/><path d="M3-14q5-2 5-8" fill="none" stroke-width=".8"/>';
const hill =
  '<path d="M0 0Q26-30 54 0"/><path d="M34-9q7 2 10 6M28-6q5 1 8 4" fill="none" stroke-width=".8"/>';
const house =
  '<path d="M0 0v-14L11-25 22-14V0z"/><path d="M22-14L40-14 40 0H22M11-25H31L40-14"/><path d="M8 0v-8h6v8M29-6h5" fill="none" stroke-width="1"/>';
const tower =
  '<path d="M0 0v-34h4v5h5v-5h5v5h5v-5h4V0z"/><path d="M9 0v-9a3 3 0 0 1 6 0v9M11-20v5" fill="none"/>';
const ship =
  '<path d="M0 0q22 12 46 0l-5 11H7z"/><path d="M22 2v-40"/><path d="M22-37q22 14 3 31zM19-31q-16 12-2 25z"/>';
const wave = '<path d="M0 0q6-6 12 0t12 0 12 0" fill="none" stroke-width="1"/>';
const book =
  '<path d="M0 0q14-8 26 0 12-8 26 0v-26q-14-8-26 0-12-8-26 0z"/><path d="M26 0v-26M6-18q8-3 14 0M6-11q8-3 14 0M32-18q8-3 14 0M32-11q8-3 14 0" fill="none" stroke-width=".9"/>';
const spring =
  '<path d="M27-14q-10 10 2 16t-2 16" fill="none" stroke-width="1"/><path d="M33-14q-10 10 2 16t-2 16" fill="none" stroke-width="1"/>';
const ART = {
  work: at(0, 0, peak, 1.15) + at(74, 3, peak, 0.95) + at(36, 8, peak, 1.05),
  music: [
    [8, -14],
    [36, -18],
    [64, -13],
    [92, -17],
    [22, 2],
    [50, 0],
    [78, 3],
  ]
    .map(([x, y]) => at(x, y, tree, 0.9))
    .join(''),
  people: at(0, -4, house, 0.85) + at(74, -6, house, 0.8) + at(34, 6, house, 1),
  plane: at(20, 0, ship, 1.15) + at(-22, 8, wave) + at(82, 4, wave) + at(20, 22, wave),
  money: at(0, 4, hill, 1.1) + at(48, -6, tower, 1.05) + at(62, 6, hill, 1),
  heart: at(0, -4, hill) + at(48, -6, hill, 1.1) + at(20, 6, hill, 1.1) + at(18, 10, spring, 0.7),
  home: at(0, 4, hill, 0.8) + at(30, 2, house, 1.2) + at(90, 2, tree, 0.9),
  book: at(26, 2, book, 1.1),
  star: at(0, 0, hill, 0.9) + at(44, 2, tree) + at(62, 4, hill, 0.8),
};
export const scene = kind =>
  `<svg class="scene" viewBox="-14 -62 150 86" aria-hidden="true">${ART[kind] || ART.star}</svg>`;
/** The land around the Journey's road, for a drawing of 358 by 520. The road runs where nothing is drawn. */
export const journeyArt =
  '<g class="frame"><rect x="1" y="1" width="356" height="518"/><rect x="6" y="6" width="346" height="508" stroke-width=".7"/></g><path class="sea" d="M7 420C30 415 52 428 66 446S92 490 84 513H7z"/>' +
  at(14, 474, ship, 0.8) +
  at(16, 76, peak) +
  at(50, 84, peak, 0.85) +
  at(16, 296, house) +
  at(40, 312, house, 0.9) +
  at(272, 88, tower) +
  [
    [292, 292, 0.9],
    [322, 300, 0.9],
    [306, 316, 1],
    [300, 476, 0.9],
    [328, 484, 1],
    [272, 490, 0.8],
    [330, 190, 0.8],
  ]
    .map(([x, y, s]) => at(x, y, tree, s))
    .join('');
const compass =
  '<circle r="34" fill="none" stroke-width="1"/><circle r="29" fill="none" stroke-width=".6"/><path d="M0-50L8 0 0 50-8 0z" class="solid"/><path d="M-50 0L0-8 50 0 0 8z"/><path d="M22-22L5-5M22 22L5 5M-22 22L-5 5M-22-22L-5-5" stroke-width="1"/>';
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

/** lands: [{ id, name, kind, colour, places: [{ id, name, due, when, late }] }], `due` being how soon (sorts the road). */
export function map(lands, esc) {
  const W = 1000,
    CW = 312,
    PER = 6,
    STEP = 29,
    sea = lands.filter(l => l.kind === 'plane').slice(0, 1),
    dry = lands.filter(l => !sea.includes(l));
  const rows = [];
  for (let i = 0; i < dry.length; i += 3) rows.push(dry.slice(i, i + 3));
  const tall = l => 128 + Math.min(l.places.length, PER + 1) * STEP;
  let y = 44,
    out = '';
  const stops = [];
  const land = (l, x, y0) => {
    const r = seedOf(l.id),
      many = l.places.length > PER + 1,
      shown = many
        ? [...l.places].sort((a, b) => (a.due ?? Infinity) - (b.due ?? Infinity) || 0).slice(0, PER)
        : l.places; // never hide what is due
    out += `<g transform="translate(${x + 14 + (r % 24)} ${y0 + 52})">${ART[l.kind] || ART.star}</g><g class="land" ${l.id ? `data-a="go" data-id="i-${l.id}" role="link" tabindex="0"` : ''}><text x="${x}" y="${y0 + 100}">${esc(cut(l.name, 21))}</text></g>`;
    shown.forEach((p, i) => {
      const px = x + 10 + [4, 26, 12, 38, 18, 30, 8][(i + r) % 7],
        py = y0 + 128 + i * STEP;
      if (p.due !== undefined) stops.push([p.due, px, py]);
      out += `<g class="place ${p.due !== undefined ? 'due' : ''}" data-a="go" data-id="p-${p.id}" role="link" tabindex="0"><circle cx="${px}" cy="${py - 5}" r="4.500"/><text x="${px + 13}" y="${py}">${esc(cut(p.name, p.when ? 24 : 30))}${p.when ? `<tspan class="wh" dx="7">${esc(p.when)}</tspan>` : ''}</text></g>`;
    });
    if (many)
      out += `<g class="place" data-a="go" data-id="i-${l.id}" role="link" tabindex="0"><text class="wh" x="${x + 40}" y="${y0 + 128 + PER * STEP}">and ${l.places.length - PER} more</text></g>`;
  };
  for (const row of rows) {
    row.forEach((l, c) =>
      land(l, 46 + c * CW + (row.length === 2 ? c * 60 + 40 : row.length === 1 ? 300 : 0), y + [0, 16, 5][c]),
    );
    y += Math.max(...row.map(tall)) + 34;
  }
  const shore = y + 4,
    H = shore + (sea[0] ? tall(sea[0]) + 40 : 130),
    line = (dy, w) =>
      `<path d="M17 ${shore + dy}C110 ${shore - 22 + dy} 160 ${shore + 34 + dy} 260 ${shore + 14 + dy}S420 ${shore + 40 + dy} 520 ${shore + 18 + dy} 690 ${shore + 44 + dy} 790 ${shore + 12 + dy} 910 ${shore + 20 + dy} 983 ${shore - 8 + dy}" fill="none" stroke-width="${w}"/>`;
  if (sea[0]) {
    out += '<g class="over">';
    land(sea[0], 330, shore + 26);
    out += '</g>';
  }
  stops.sort((a, b) => a[0] - b[0]);
  let road = '';
  stops.forEach(([, x, y1], i) => {
    y1 -= 5;
    if (!i) {
      road = `M${x} ${y1}`;
      return;
    }
    const [, a, b0] = stops[i - 1],
      b = b0 - 5,
      k = x === a ? 26 : 46;
    road += `C${a - k} ${b + (y1 > b ? 10 : -10)} ${x - k - 10} ${y1 + (y1 > b ? -14 : 14)} ${x} ${y1}`;
  });
  const waves = [
    [70, 74],
    [150, 104],
    [230, 70],
    [690, 82],
    [640, 116],
    [760, 118],
    [120, 150],
    [700, 160],
  ]
    .filter(([, d]) => shore + d < H - 34)
    .map(([x, d]) => at(x, shore + d, wave))
    .join('');
  return `<svg class="chart" viewBox="0 0 ${W} ${H}" role="group" aria-label="Map of your initiatives and projects"><g class="frame"><rect x="10" y="10" width="${W - 20}" height="${H - 20}"/><rect x="17" y="17" width="${W - 34}" height="${H - 34}" stroke-width=".7"/></g><path class="sea" d="M17 ${shore}C110 ${shore - 22} 160 ${shore + 34} 260 ${shore + 14}S420 ${shore + 40} 520 ${shore + 18} 690 ${shore + 44} 790 ${shore + 12} 910 ${shore + 20} 983 ${shore - 8}V${H - 17}H17z"/><g>${line(0, 2)}${line(8, 0.9)}${line(17, 0.5)}</g>${waves}${at(884, shore + 84 > H - 70 ? H - 74 : shore + 92, compass)}${road ? `<path class="road" d="${road}"/>` : ''}${out}</svg>`;
}
