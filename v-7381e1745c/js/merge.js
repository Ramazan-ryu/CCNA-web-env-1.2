/** Keeps the drawings of several people equal. A lab is cut into small parts (a device, a cable, a zone); only parts that changed are sent.
 *  The person who shares the lab decides the order, so everybody ends with the same drawing even when two change the same thing at once. */
const LISTS = { n: 'nodes', e: 'nets', l: 'links', t: 'labels', z: 'zones' }, KEYS = ['env', 'tasks', 'phys'];
/** The parts of a lab: name of the part -> text */
export function parts(T, off = []) { const m = new Map(); for (const [k, list] of Object.entries(LISTS)) for (const o of T[list] || []) m.set(`${k}:${o.id}`, JSON.stringify(o)); for (const k of KEYS) if (T[k] !== undefined) m.set('x:' + k, JSON.stringify(T[k])); for (const id of off) m.set('p:' + id, 'true'); return m; }
export function changes(a, b) { const out = []; for (const [k, v] of b) if (a.get(k) !== v) out.push([k, v]); for (const k of a.keys()) if (!b.has(k)) out.push([k, null]); return out; }
/** Puts changed parts into a lab. Returns the devices that were touched, and those switched on or off. */
export function apply(T, ops) {
  const nodes = new Set(), power = []; for (const [key, v] of ops) { const k = key[0], id = key.slice(2), list = LISTS[k]; if (k === 'p') { power.push([id, v === null]); continue; } if (k === 'x') { if (!KEYS.includes(id)) continue; if (v === null) delete T[id]; else T[id] = JSON.parse(v); continue; } if (!list) continue; const l = T[list] ||= [], i = l.findIndex(o => o.id === id); if (v === null) { if (i >= 0) l.splice(i, 1); } else { const o = JSON.parse(v); if (String(o.id) !== id) continue; if (i >= 0) l[i] = o; else l.push(o); if (k === 'n') nodes.add(id); } }
  const has = new Set([...T.nodes, ...T.nets].map(o => o.id)); T.links = T.links.filter(l => [l.a, l.b].every(e => has.has(e.node ?? e.net))); return { nodes: [...nodes], power };
}
/** One person's side. host: this side decides the order. send(message, except) goes to all others. */
export class Merge {
  constructor(host, me, T, off, send) { Object.assign(this, { host, me, send, base: parts(T, off), wait: new Map() }); }
  /** Something changed here */
  local(T, off) { const now = parts(T, off), ops = changes(this.base, now); this.base = now; if (!ops.length) return 0; if (!this.host) for (const [k] of ops) this.wait.set(k, (this.wait.get(k) || 0) + 1); this.send({ t: 'ops', from: this.me, ops }); return ops.length; }
  /** Something came in. Returns the changes to put into the lab here. */
  remote(m) {
    if (this.host) this.send({ t: 'ops', from: m.from, ops: m.ops }); else if (m.from === this.me) { for (const [k] of m.ops) { const n = (this.wait.get(k) || 1) - 1; if (n) this.wait.set(k, n); else this.wait.delete(k); } return []; }
    const ops = m.ops.filter(([k, v]) => !this.wait.has(k) && (this.base.get(k) ?? null) !== v); for (const [k, v] of ops) if (v === null) this.base.delete(k); else this.base.set(k, v); return ops;
  }
}
