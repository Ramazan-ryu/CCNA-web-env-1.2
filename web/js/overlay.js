/** Everything drawn over the topology while choosing and moving: the frame that is pulled up, the box around chosen things, guide lines and corner handles. It stays in the page between redraws, so it can glide. */
import { s } from './dom.js';
const put = (e, r) => { for (const [k, v] of [['x', r.x], ['y', r.y], ['width', r.w], ['height', r.h]]) { e.setAttribute(k, v); e.style.setProperty(k, v + 'px'); } };
export const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
export class Overlay {
  constructor() { this.marquee = s('rect', { class: 'marquee', rx: 6 }); this.box = s('rect', { class: 'selbox', rx: 16 }); this.lines = s('g'); this.corners = s('g'); this.fx = s('g'); this.el = s('g', {}, this.box, this.marquee, this.lines, this.corners, this.fx); this.last = null; }
  frame(r) { this.marquee.classList.toggle('on', !!r); if (r) put(this.marquee, r); }
  /** @param now follow the pointer without gliding */
  around(r, now) { const e = this.box; if (!r) { e.classList.remove('on'); this.last = null; return; } e.classList.toggle('now', !!now || !this.last); put(e, r); e.classList.add('on'); this.last = r; }
  guides(l) { this.lines.replaceChildren(...l.map(([x1, y1, x2, y2]) => s('line', { class: 'guide', x1, y1, x2, y2 }))); }
  handles(z, k) { this.corners.replaceChildren(...(z ? [['nw', z.x, z.y], ['ne', z.x + z.w, z.y], ['sw', z.x, z.y + z.h], ['se', z.x + z.w, z.y + z.h]] : []).map(([d, x, y]) => s('circle', { class: 'handle', 'data-h': d, 'data-z': z.id, cx: x, cy: y, r: 7 / Math.max(.6, k) }))); }
}
/** Lines moved things up with others: returns how far to shift and which lines to show */
export function snap(boxes, others, reach) {
  let bx = null, by = null; for (const b of boxes) for (const o of others) { const dx = o.x - b.x, dy = o.y - b.y; if (Math.abs(dx) <= reach && (!bx || Math.abs(dx) < Math.abs(bx.d))) bx = { d: dx, b, o }; if (Math.abs(dy) <= reach && (!by || Math.abs(dy) < Math.abs(by.d))) by = { d: dy, b, o }; }
  const dx = bx ? bx.d : 0, dy = by ? by.d : 0, L = []; if (bx) { const y = [bx.b.y + dy, bx.o.y].sort((a, b) => a - b); L.push([bx.o.x, y[0] - 45, bx.o.x, y[1] + 45]); } if (by) { const x = [by.b.x + dx, by.o.x].sort((a, b) => a - b); L.push([x[0] - 45, by.o.y, x[1] + 45, by.o.y]); } return { dx, dy, lines: L };
}
/** New places for chosen things: in a row, in a column, or with even gaps */
export function arrange(how, l) {
  const xs = l.map(o => o.x), ys = l.map(o => o.y), mean = a => Math.round(a.reduce((x, y) => x + y, 0) / a.length); if (how === 'row') { const y = mean(ys); return l.map(o => ({ o, x: o.x, y })); } if (how === 'col') { const x = mean(xs); return l.map(o => ({ o, x, y: o.y })); }
  const k = how === 'gapx' ? 'x' : 'y', q = [...l].sort((a, b) => a[k] - b[k]), a = q[0][k], d = (q.at(-1)[k] - a) / (q.length - 1 || 1); if (how === 'grid') { const n = Math.ceil(Math.sqrt(l.length)), g = 132, x0 = Math.min(...xs), y0 = Math.min(...ys); return [...l].sort((a, b) => a.y - b.y || a.x - b.x).map((o, i) => ({ o, x: x0 + (i % n) * g, y: y0 + Math.floor(i / n) * g })); }
  return q.map((o, i) => ({ o, x: o.x, y: o.y, [k]: Math.round(a + d * i) }));
}
