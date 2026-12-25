/** Where devices stand: buildings, rooms and racks, and how long the cables between them are.
 *  Copper reaches 100 metres, fiber 10 kilometres here. Longer cables do not work. */
export const HIGH = role => ({ server: 2 })[role] || 1, FAR = { copper: 100, fiber: 10000 }, RACKED = ['router', 'switch', 'firewall', 'server', 'wlc'];
export const newPhys = () => ({ b: [], r: [], k: [], at: {} });
const num = (x, a, z, d) => Number.isFinite(+x) ? Math.min(z, Math.max(a, Math.round(+x))) : d, str = x => String(x ?? '').slice(0, 40);
export function cleanPhys(p, ids) {
  if (!p || typeof p !== 'object') return null; const L = x => (Array.isArray(x) ? x : []).slice(0, 60).filter(o => o && o.id), o = newPhys(); o.b = L(p.b).map(x => ({ id: str(x.id), name: str(x.name), dist: num(x.dist, 0, 1e7, 0) })); const B = new Set(o.b.map(x => x.id)); o.r = L(p.r).filter(x => B.has(x.b)).map(x => ({ id: str(x.id), name: str(x.name), b: x.b, run: num(x.run, 1, 5000, 20) })); const R = new Set(o.r.map(x => x.id)); o.k = L(p.k).filter(x => R.has(x.r)).map(x => ({ id: str(x.id), name: str(x.name), r: x.r, units: num(x.units, 6, 42, 12) })); const K = new Map(o.k.map(x => [x.id, x]));
  for (const [id, a] of Object.entries(p.at || {})) if (ids.has(id) && a) { if (K.has(a.k)) o.at[id] = { k: a.k, u: num(a.u, 1, K.get(a.k).units, 1) }; else if (R.has(a.r)) o.at[id] = { r: a.r }; } return o.b.length ? o : null;
}
const where = (p, id) => { const a = p.at[id], k = a && a.k && p.k.find(x => x.id === a.k), r = a && p.r.find(x => x.id === (k ? k.r : a.r)); return r ? { k: k || null, r, b: p.b.find(x => x.id === r.b) } : null; };
/** Metres of cable between two devices, or null when one of them has no place */
export function metres(T, l) { const p = T.phys; if (!p || l.a.node === undefined || l.b.node === undefined) return null; const x = where(p, l.a.node), y = where(p, l.b.node); if (!x || !y) return null; if (x.r === y.r) return x.k && x.k === y.k ? 2 : 10; return x.b === y.b ? x.r.run + y.r.run : x.r.run + y.r.run + x.b.dist + y.b.dist; }
export const tooFar = (T, l) => { if (l.kind !== 'ethernet') return false; const m = metres(T, l); return m !== null && m > (l.cable === 'fiber' ? FAR.fiber : FAR.copper); };
/** Light needs 5 microseconds for a kilometre */
export const lagOf = (T, l) => { const m = metres(T, l); return m === null ? 0 : Math.round(m / 200000 * 100) / 100; };
/** Is this place in the rack free for a device of that height? u counts from the bottom. */
export function freeAt(T, rack, u, id) { const h = HIGH((T.nodes.find(n => n.id === id) || {}).role), k = T.phys.k.find(x => x.id === rack); if (!k || u < 1 || u + h - 1 > k.units) return false; return !Object.entries(T.phys.at).some(([o, a]) => { if (o === id || a.k !== rack) return false; const g = HIGH((T.nodes.find(n => n.id === o) || {}).role); return u < a.u + g && a.u < u + h; }); }
export function firstFree(T, rack, id) { const k = T.phys.k.find(x => x.id === rack); for (let u = k ? k.units : 0; u > 0; u--) if (freeAt(T, rack, u, id)) return u; return null; }
/** Puts every device without a place somewhere sensible */
export function autoPlace(T, uid, names) {
  const p = T.phys ||= newPhys(), mk = (l, o) => { const x = { id: uid(), ...o }; p[l].push(x); return x; }, b = p.b[0] || mk('b', { name: names.b + ' 1', dist: 0 }), left = T.nodes.filter(n => !p.at[n.id]), dev = left.filter(n => RACKED.includes(n.role)).sort((x, y) => x.y - y.y), rest = left.filter(n => !RACKED.includes(n.role));
  if (dev.length) { let r = p.r.find(r => p.k.some(k => k.r === r.id)) || mk('r', { name: names.s, b: b.id, run: 20 }), racks = p.k.filter(k => k.r === r.id); for (const n of dev) { let u = null, k = racks.find(k => (u = firstFree(T, k.id, n.id)) !== null); if (!k) { k = mk('k', { name: `${names.k} ${racks.length + 1}`, r: r.id, units: 12 }); racks.push(k); u = firstFree(T, k.id, n.id); } p.at[n.id] = { k: k.id, u }; } }
  if (rest.length) { const r = p.r.find(r => !p.k.some(k => k.r === r.id)) || mk('r', { name: names.o, b: b.id, run: 30 }); for (const n of rest) p.at[n.id] = { r: r.id }; }
}
