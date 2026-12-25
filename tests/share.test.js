import test from 'node:test';
import assert from 'node:assert/strict';
import { N, P, lab } from './kit.js';
import { Sim } from '../web/js/sim/sim.js';
import { Merge, apply, parts } from '../web/js/merge.js';
import { autoPlace, metres, tooFar, freeAt, newPhys } from '../web/js/sim/place.js';
import { Session } from '../web/js/sim/ios.js';
import { tidy } from '../web/js/offline.js';
const copy = o => JSON.parse(JSON.stringify(o));
test('three people change one lab at the same time and end with the same drawing', () => {
  let r = 7; const rnd = n => (r = (r * 1103515245 + 12345) & 0x7fffffff) % n; for (let round = 0; round < 40; round++) {
    const T0 = { nodes: [1, 2, 3, 4].map(i => ({ id: 'n' + i, name: 'N' + i, x: 0 })), nets: [], links: [{ id: 'l1', a: { node: 'n1' }, b: { node: 'n2' } }], labels: [] }, q = []; const W = [0, 1, 2].map(i => ({ T: copy(T0), i })); for (const w of W) w.m = new Merge(!w.i, w.i, w.T, [], msg => { for (const o of w.i ? [W[0]] : W.slice(1)) q.push([w.i, o, copy(msg)]); });
    const act = w => { const T = w.T, k = rnd(5), n = T.nodes[rnd(T.nodes.length || 1)]; if (k === 0) T.nodes.push({ id: `a${w.i}${rnd(1e6)}`, name: 'X', x: rnd(100) }); else if (k === 1 && n) T.nodes = T.nodes.filter(x => x !== n), T.links = T.links.filter(l => l.a.node !== n.id && l.b.node !== n.id); else if (k === 2 && T.nodes.length > 1) T.links.push({ id: 'k' + rnd(1e6), a: { node: T.nodes[0].id }, b: { node: T.nodes[1].id } }); else if (n) n.x = rnd(1000); w.m.local(T, []); };
    /* messages between the same two people keep their order, others overtake each other */
    const step = () => { const i = rnd(q.length), pair = q[i], k = q.findIndex(x => x[0] === pair[0] && x[1] === pair[1]), [, to, msg] = q.splice(k, 1)[0]; const ops = to.m.remote(msg); apply(to.T, ops); }; for (let k = 0; k < 60; k++) { act(W[rnd(3)]); while (q.length && rnd(3)) step(); } while (q.length) step(); for (let k = 0; k < 5; k++) { for (const w of W) w.m.local(w.T, []); while (q.length) step(); }
    const look = w => [...parts(w.T)].sort(([a], [b]) => a < b ? -1 : 1); assert.deepEqual(look(W[1]), look(W[0]), 'round ' + round); assert.deepEqual(look(W[2]), look(W[0]));
  }
});
test('commands typed by one person work on the device of the other', () => {
  const l = lab([N('PC1', 'pc', P('192.168.1.10', '192.168.1.1')), N('R1', 'router')], [['PC1:0', 'R1:0']]), T2 = tidy(copy(l.T)), s2 = new Sim(() => s2.collect(T2), () => {}); s2.sync(T2); const q = [], a = new Merge(true, 0, l.T, [], m => q.push(copy(m))), b = new Merge(false, 1, T2, [], () => {}); a.base = parts(l.T); b.base = parts(l.T);
  const c = new Session(s2.net, s2.dev('R1')); c.mode = 'if'; c.ctx = { ifs: ['GigabitEthernet0/0'] }; l.conf('R1', 'hostname EDGE\nint g0/0\nip address 192.168.1.1 255.255.255.0\nno shutdown\nrouter ospf 1\nnetwork 192.168.1.0 0.0.0.255 area 0'); a.local(l.T, []); while (q.length) { const h = apply(T2, b.remote(q.shift())); s2.adopt(T2, h.nodes); }
  assert.ok(s2.net.ping(s2.dev('PC1'), '192.168.1.1', { count: 1 })[0].ok); assert.equal(c.prompt(), 'EDGE(config-if)#'); assert.equal(s2.collect(T2), false, 'nothing is sent back'); assert.deepEqual(b.local(T2, []), 0); c.exec('ip address 192.168.1.254 255.255.255.0'); s2.save(); assert.equal(b.local(T2, []), 1);
});
test('the place of devices decides how long a cable is, and copper ends after 100 metres', () => {
  const l = lab([N('R1', 'router'), N('SRV', 'server', P('10.0.0.2', '10.0.0.1')), N('PC1', 'pc', P('10.0.1.2', '10.0.1.1'))], [['R1:0', 'SRV:0', { id: 'x' }], ['R1:1', 'PC1:0', { id: 'y' }]]); l.conf('R1', 'int g0/0\nip address 10.0.0.1 255.255.255.0\nno shut\nint g0/1\nip address 10.0.1.1 255.255.255.0\nno shut'); assert.ok(l.ok('PC1', '10.0.0.2')); let i = 0; autoPlace(l.T, () => 'p' + ++i, { b: 'Building', s: 'Server room', o: 'Office', k: 'Rack' }); const p = l.T.phys, [x, y] = l.T.links;
  assert.equal(metres(l.T, x), 2); assert.equal(metres(l.T, y), 50); assert.deepEqual(p.at.R1, { k: 'p3', u: 12 }); assert.equal(freeAt(l.T, 'p3', 12, 'SRV'), false); p.r[1].run = 90; l.s.sync(l.T); assert.ok(tooFar(l.T, y)); assert.equal(l.s.linkState('y')[0], 'down'); assert.equal(l.ok('PC1', '10.0.0.2'), false); y.cable = 'fiber'; assert.equal(tooFar(l.T, y), false); const t = tidy(copy(l.T)); assert.deepEqual(t.phys, p); assert.equal(tidy({ ...copy(l.T), phys: { b: 5 } }).phys, undefined); assert.deepEqual(newPhys().at, {});
});
