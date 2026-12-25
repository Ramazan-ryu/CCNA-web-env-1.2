/* Small helpers to build a simulated lab in a test */
import assert from 'node:assert/strict';
import { Sim } from '../web/js/sim/sim.js';
import { Session } from '../web/js/sim/ios.js';
import { HostShell } from '../web/js/sim/host.js';
import { tidy } from '../web/js/offline.js';
export const N = (id, role, sim, o = {}) => ({ id, name: id, role, x: 0, y: 0, ...(sim ? { sim } : {}), ...o });
export const P = (ip, gw, o = {}) => ({ os: 'linux', mode: 'static', ip, len: 24, gw, ...o });
const link = ([a, b, o]) => { const p = s => { const [n, k] = s.split(':'); return { node: n, port: +k }; }; return { id: (a + b).replace(/:/g, '_'), kind: 'ethernet', a: p(a), b: p(b), ...o }; };
export function lab(nodes, links, more = {}) {
  const T = tidy({ nets: [], labels: [], nodes, links: links.map(link), ...more }), s = new Sim(() => s.collect(T), () => {}); s.sync(T); const d = n => s.dev(n);
  return { T, s, d, net: s.net,
    conf(n, t) { const c = new Session(s.net, d(n)); c.mode = 'priv'; for (const l of ['conf t', ...t.trim().split('\n')]) assert.doesNotMatch(c.exec(l), /\^|^% (?!Note|NOTE)/, `${n}: ${l}`); s.save(); },
    cli(n, l) { const c = new Session(s.net, d(n)); c.mode = 'priv'; const o = c.exec(l); assert.doesNotMatch(o, /Invalid input/, l); return o; },
    sh: (n, l) => new HostShell(s.net, d(n), 'linux').exec(l), ping: (a, ip, c = 1) => s.net.ping(d(a), ip, { count: c }), ok: (a, ip, c = 1) => s.net.ping(d(a), ip, { count: c }).at(-1).ok,
    /** The same lab opened again from what was saved */
    again() { const t = tidy(JSON.parse(JSON.stringify(T))), z = new Sim(() => {}, () => {}); z.sync(t); assert.deepEqual([...z.warned], []); return z; } };
}
export const rib = (l, n) => l.d(n).rt.rib.filter(r => !'CL'.includes(r.code[0])).map(r => `${r.code} ${r.net}/${r.len} ${r.nhs.map(h => h.nh || h.ifc.name).join('+')}`).sort();
