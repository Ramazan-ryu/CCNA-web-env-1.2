/** Wi-Fi in the air: distance, walls, channels that overlap, and what is left for a device. A simple model with round numbers:
 *  the edge of the range is -80 dBm, every tenfold distance costs 35 dB, and a wall takes away what is usual for its material. */
export const WALLS = { drywall: 3, glass: 4, wood: 5, brick: 9, concrete: 14, metal: 28 }, EDGE = -80, NOISE = -95, CHANNELS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 36, 40, 44, 48, 52, 56, 60, 64, 100, 104, 108, 112];
const five = ch => ch > 14, dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), reach = a => (a.range || 350);
/** How often a line crosses the walls of an area: a thin one is a single wall, a large one is a room with four */
function crossings(a, b, z) {
  const x0 = z.x, y0 = z.y, x1 = z.x + z.w, y1 = z.y + z.h, cut = (p, q, r, s) => { const o = (a, b, c) => Math.sign((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x)); return o(p, q, r) !== o(p, q, s) && o(r, s, p) !== o(r, s, q); }, P = (x, y) => ({ x, y });
  const n = [[P(x0, y0), P(x1, y0)], [P(x1, y0), P(x1, y1)], [P(x1, y1), P(x0, y1)], [P(x0, y1), P(x0, y0)]].filter(([r, s]) => cut(a, b, r, s)).length; return Math.min(z.w, z.h) <= 30 ? Math.min(1, n) : Math.min(2, n);
}
/** What walls take away between two points, in dB */
export const walled = (T, a, b, ch) => (T.zones || []).reduce((s, z) => s + (z.wall ? crossings(a, b, z) * WALLS[z.wall] * (five(ch) ? 1.5 : 1) : 0), 0);
/** Strength at a place in dBm */
export function strength(T, a, n, set, ch) { const d = Math.max(4, dist(a, n)), r = reach(set) * (five(ch) ? .75 : 1); return Math.min(-25, EDGE - 35 * Math.log10(d / r)) - walled(T, a, n, ch); }
const overlap = (a, b) => five(a) || five(b) ? (a === b ? 1 : 0) : Math.max(0, 1 - Math.abs(a - b) / 5);
/** Channels in use. Access points on "automatic" take the quietest of 1, 6 and 11. l: [{ n, set, on }] */
export function channels(T, l) {
  const out = new Map(l.filter(a => a.set.channel).map(a => [a.n.id, a.set.channel])); for (const a of l) { if (out.has(a.n.id)) continue; const cost = ch => l.reduce((s, b) => { const c = out.get(b.n.id); return b === a || !c || !b.on ? s : s + overlap(ch, c) * 10 ** (Math.max(-100, strength(T, b.n, a.n, b.set, c)) / 20) * 1e4; }, 0); out.set(a.n.id, [1, 6, 11].map(c => [c, cost(c)]).sort((x, y) => x[1] - y[1] || x[0] - y[0])[0][0]); } return out;
}
const RATE = [[28, 144], [25, 130], [22, 115], [18, 87], [14, 58], [10, 43], [7, 29], [4, 14], [-99, 7]];
/** What a device gets from its access point: others: [{ n, set, ch }], ovens: [node] (a microwave oven disturbs the 2.4 GHz band) */
export function quality(T, me, ap, set, ch, others, ovens) {
  const rssi = strength(T, ap, me, set, ch), from = [...others.map(o => ({ name: o.n.name, p: overlap(ch, o.ch) ? strength(T, o.n, me, o.set, o.ch) + 10 * Math.log10(overlap(ch, o.ch)) - 8 : -200 })), ...ovens.map(o => ({ name: o.name, p: five(ch) ? -200 : -38 - 35 * Math.log10(Math.max(20, dist(o, me)) / 60) - walled(T, o, me, 6) }))].filter(x => x.p > NOISE), sum = 10 * Math.log10([NOISE, ...from.map(x => x.p)].reduce((s, x) => s + 10 ** (x / 10), 0)), snr = rssi - sum;
  return { rssi: Math.round(rssi), snr: Math.round(snr), ch, mbps: RATE.find(([s]) => snr >= s)[1], loss: snr >= 12 ? 0 : snr >= 8 ? 2 : snr >= 4 ? 10 : snr >= 0 ? 25 : 50, by: from.sort((a, b) => b.p - a.p).slice(0, 3).map(x => x.name), wall: Math.round(walled(T, ap, me, ch)) };
}
export const bars = rssi => rssi >= -59 ? 4 : rssi >= -69.4 ? 3 : rssi >= -75.6 ? 2 : 1;
/** The outline of the area an access point covers, walls included */
export function outline(T, a, set, ch) { const r = reach(set) * (five(ch) ? .75 : 1), P = []; const has = (T.zones || []).some(z => z.wall); for (let k = 0; k < (has ? 120 : 60); k++) { const w = k / (has ? 60 : 30) * Math.PI, at = d => ({ x: a.x + Math.cos(w) * d, y: a.y + Math.sin(w) * d }); let far = r; if (has) { far = 6; for (let d = 6; d <= r; d += r / 60) if (strength(T, a, at(d), set, ch) >= EDGE) far = d; } P.push(at(far)); } return P; }
