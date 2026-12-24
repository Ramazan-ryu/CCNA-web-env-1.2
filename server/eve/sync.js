/** Maps the browser topology to an EVE-NG lab and back. Push is idempotent: running it again retries what failed. */
import { createHash } from 'node:crypto';
import { AppError } from '../errors.js';
import { EveAdapter } from './adapter.js';
import { addNets, clean, guessRole, portLabel } from '../topology.js';
import { id as newId } from '../crypto.js';

const hash = v => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 24);
export const quickSig = nodes => hash(nodes.map(n => [n.id, n.name, n.template, n.image]).sort((a, b) => a[0] - b[0]));
async function pool(items, k, fn) { const out = []; let i = 0; await Promise.all(Array.from({ length: Math.min(k, items.length) }, async () => { while (i < items.length) { const j = i++; out[j] = await fn(items[j]); } })); return out; }

export async function readRemote(eve, path) {
  const [nodes, nets] = await Promise.all([eve.nodes(path), eve.networks(path)]);
  const ifs = new Map(); await pool(nodes, 4, async n => ifs.set(n.id, await eve.interfaces(path, n.id)));
  return { nodes, nets, ifs, sig: fullSig(nodes, nets, ifs), quick: quickSig(nodes) };
}
function fullSig(nodes, nets, ifs) {
  const by = (a, b) => a.id - b.id;
  return hash([[...nodes].sort(by).map(n => [n.id, n.name, n.template, n.image, n.ram, n.cpu, n.ethernet, n.serial, wires(ifs.get(n.id))]), [...nets].sort(by).map(n => [n.id, n.name, n.type])]);
}
const wires = i => [Object.entries(i.ethernet).filter(([, v]) => v.net).map(([k, v]) => [k, v.net]), Object.entries(i.serial).filter(([, v]) => v.node).map(([k, v]) => [k, v.node, v.port])];

const FIELDS = ['image', 'ram', 'cpu', 'ethernet', 'serial', 'nvram'];

/**
 * @param map the stored mapping { path, nodes: {local: eve}, nets: {local: eve}, links: {local: {net, key}}, configs: {local: hash} }
 * @returns { map, steps, ok }: one step per object that was changed, with its own error when it failed
 */
export async function push(eve, t, map, onStep = () => {}) {
  const path = map.path, steps = [], step = async (kind, action, name, ref, fn) => {
    try { await fn(); steps.push({ kind, action, name, ref, ok: true }); onStep(); return true; }
    catch (e) { if (!(e instanceof AppError)) throw e; steps.push({ kind, action, name, ref, ok: false, error: e.toJSON() }); if (['EVE_UNREACHABLE', 'EVE_TIMEOUT', 'EVE_AUTH', 'EVE_TLS'].includes(e.code)) throw Object.assign(e, { steps }); return false; }
  };
  map.nodes ||= {}; map.nets ||= {}; map.links ||= {}; map.configs ||= {};
  let r = await readRemote(eve, path);
  const live = new Map(r.nodes.map(n => [n.id, n])), liveNets = new Map(r.nets.map(n => [n.id, n]));
  const isUp = id => live.has(id) && EveAdapter.running(live.get(id).status);
  for (const k of Object.keys(map.nodes)) if (!live.has(map.nodes[k])) { delete map.nodes[k]; delete map.configs[k]; }
  for (const k of Object.keys(map.nets)) if (!liveNets.has(map.nets[k]) || !t.nets.some(n => n.id === k)) delete map.nets[k];

  const local = new Map(t.nodes.map(n => [n.id, n])), owned = new Set(Object.values(map.nodes));
  const replace = [];
  for (const n of t.nodes) { const e = live.get(map.nodes[n.id]); if (e && (e.template !== n.template || (n.type && e.type !== n.type))) replace.push(n.id); }
  /* 1. nodes that are gone from the browser, or unknown to it, or must be rebuilt */
  const doomed = [...r.nodes.filter(n => !owned.has(n.id)).map(n => [null, n]), ...Object.entries(map.nodes).filter(([k]) => !local.has(k) || replace.includes(k)).map(([k, v]) => [k, live.get(v)])];
  for (const [k, n] of doomed) await step('node', 'delete', n.name, k, async () => { if (isUp(n.id)) throw new AppError('NODE_RUNNING', 409, { name: n.name }); await eve.deleteNode(path, n.id); live.delete(n.id); if (k) { delete map.nodes[k]; delete map.configs[k]; } });
  /* 2. create or edit nodes */
  for (const n of t.nodes) {
    const eid = map.nodes[n.id], e = live.get(eid);
    if (!e) { await step('node', 'create', n.name, n.id, async () => { map.nodes[n.id] = await eve.addNode(path, n, [...live.keys()]); live.set(map.nodes[n.id], { id: map.nodes[n.id], status: 0 }); }); }
    else {
      const ch = {}; if (e.name !== n.name) ch.name = n.name; for (const f of FIELDS) if (n[f] !== null && n[f] !== undefined && e[f] !== null && e[f] !== n[f]) ch[f] = n[f];
      if (e.icon && n.icon && e.icon !== n.icon) ch.icon = n.icon;
      const pos = Math.abs(e.left - n.x) > 1 || Math.abs(e.top - n.y) > 1;
      if (Object.keys(ch).length) await step('node', 'edit', n.name, n.id, async () => { if (isUp(eid)) throw new AppError('NODE_RUNNING', 409, { name: n.name }); await eve.editNode(path, eid, { ...ch, left: n.x, top: n.y }); });
      else if (pos) await step('node', 'move', n.name, n.id, () => eve.editNode(path, eid, { left: n.x, top: n.y }));
    }
    const h = n.config ? hash(n.config) : null;
    if (h && map.nodes[n.id] && map.configs[n.id] !== h) await step('config', 'upload', n.name, n.id, async () => { await eve.setConfig(path, map.nodes[n.id], n.config); map.configs[n.id] = h; });
  }
  /* 3. network objects */
  const nets = new Map(t.nets.map(n => [n.id, n]));
  for (const n of t.nets) { const e = liveNets.get(map.nets[n.id]); if (e && e.type !== n.type) { await step('net', 'delete', e.name, n.id, async () => { await eve.deleteNetwork(path, e.id); liveNets.delete(e.id); delete map.nets[n.id]; }); } }
  for (const n of t.nets) if (!map.nets[n.id]) await step('net', 'create', n.name, n.id, async () => { map.nets[n.id] = await eve.addNetwork(path, n); liveNets.set(map.nets[n.id], { id: map.nets[n.id], name: n.name, type: n.type }); });
  /* 4. links: compare with what EVE-NG has now */
  r = await readRemote(eve, path);
  const name = id => (local.get(id) || {}).name, want = new Map();
  for (const l of t.links) {
    const eps = [l.a, l.b].filter(e => e.node !== undefined), label = eps.map(e => name(e.node)).join(' - ') + (eps.length < 2 ? ' - ' + nets.get((l.a.net !== undefined ? l.a : l.b).net).name : '');
    want.set(l.id, { l, eps, label });
  }
  const has = (e, kind) => { const i = r.ifs.get(map.nodes[e.node]); return i && i[kind][e.port]; };
  const keepNets = new Set(Object.values(map.nets)), linkOk = new Set();
  for (const [k, w] of want) {
    if (w.l.kind === 'serial') { const p = has(w.l.a, 'serial'); if (p && p.node === map.nodes[w.l.b.node] && p.port === w.l.b.port) linkOk.add(k); continue; }
    const nx = [w.l.a, w.l.b].find(e => e.net !== undefined), target = nx ? map.nets[nx.net] : (map.links[k] || {}).net, got = w.eps.map(e => (has(e, 'ethernet') || {}).net || 0);
    if (target && got.every(g => g === target) && (nx || r.nets.some(x => x.id === target))) { linkOk.add(k); keepNets.add(target); }
  }
  for (const n of r.nets) if (!keepNets.has(n.id)) await step('link', 'delete', n.name, null, () => eve.deleteNetwork(path, n.id)); // also frees both interfaces
  for (const k of Object.keys(map.links)) if (!linkOk.has(k)) delete map.links[k];
  const wanted = new Map(); for (const [, w] of want) for (const e of w.eps) wanted.set(`${map.nodes[e.node]}:${w.l.kind}:${e.port}`, 1);
  for (const [nid, i] of r.ifs) for (const kind of ['ethernet', 'serial']) for (const [port, v] of Object.entries(i[kind])) if ((kind === 'ethernet' ? v.net && keepNets.has(v.net) : v.node) && !wanted.has(`${nid}:${kind}:${port}`)) await step('link', 'disconnect', v.name, null, () => eve.connect(path, nid, port, ''));
  for (const [k, w] of want) {
    if (linkOk.has(k)) continue;
    await step('link', 'connect', w.label, k, async () => {
      for (const e of w.eps) { if (!map.nodes[e.node]) throw new AppError('LINK_NODE_MISSING', 409, { name: name(e.node) }); if (!has(e, w.l.kind)) throw new AppError('LINK_PORT_RANGE', 422, { name: name(e.node), port: portLabel(local.get(e.node), w.l.kind, e.port) }); }
      if (w.l.kind === 'serial') return eve.connect(path, map.nodes[w.l.a.node], w.l.a.port, `${map.nodes[w.l.b.node]}:${w.l.b.port}`);
      const nx = [w.l.a, w.l.b].find(e => e.net !== undefined);
      if (nx) { if (!map.nets[nx.net]) throw new AppError('LINK_NODE_MISSING', 409, { name: nets.get(nx.net).name }); return eve.connect(path, map.nodes[w.eps[0].node], w.eps[0].port, map.nets[nx.net]); }
      const [p, q] = w.eps.map(e => local.get(e.node)), net = await eve.addNetwork(path, { type: 'bridge', name: `${p.name}-${q.name}`.slice(0, 40), x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 });
      try { for (const e of w.eps) await eve.connect(path, map.nodes[e.node], e.port, net); } catch (e) { await eve.deleteNetwork(path, net).catch(() => {}); throw e; }
      map.links[k] = { net }; await eve.hideNetwork(path, net).catch(() => {}); // cosmetic in the EVE-NG page
    });
  }
  r = await readRemote(eve, path); stamp(map, r);
  return { map, steps, ok: steps.every(s => s.ok) };
}
export function stamp(map, r) {
  map.sig = r.sig; map.quick = r.quick; map.at = Date.now(); map.ifs = {};
  for (const [k, v] of Object.entries(map.nodes)) { const i = r.ifs.get(v); if (i) map.ifs[k] = { ethernet: Object.fromEntries(Object.entries(i.ethernet).map(([p, e]) => [p, e.name])), serial: Object.fromEntries(Object.entries(i.serial).map(([p, e]) => [p, e.name])) }; }
}

/** Takes the lab as it is in EVE-NG. Keeps local ids, roles and labels where the node is already known. */
export async function pull(eve, t, map) {
  const r = await readRemote(eve, map.path), back = new Map(Object.entries(map.nodes || {}).map(([k, v]) => [v, k])), old = new Map(t.nodes.map(n => [n.id, n]));
  const out = { nodes: [], nets: [], links: [], labels: t.labels }, m = { path: map.path, nodes: {}, nets: {}, links: {}, configs: {} };
  for (const n of r.nodes) {
    const lid = back.get(n.id) || newId(), o = old.get(lid) || {}; m.nodes[lid] = n.id; if (map.configs && map.configs[lid]) m.configs[lid] = map.configs[lid];
    out.nodes.push({ ...o, id: lid, name: n.name, role: o.role || guessRole(n.template, n.icon || ''), x: n.left, y: n.top, template: n.template, type: n.type, image: n.image, icon: n.icon, ram: n.ram, cpu: n.cpu, ethernet: n.ethernet, serial: n.serial, nvram: n.nvram, delay: n.delay, console: n.console });
  }
  const lid = new Map(Object.entries(m.nodes).map(([k, v]) => [v, k])), ends = new Map(r.nets.map(n => [n.id, []]));
  for (const [nid, i] of r.ifs) {
    for (const [p, v] of Object.entries(i.ethernet)) if (v.net && ends.has(v.net)) ends.get(v.net).push({ node: lid.get(nid), port: Number(p) });
    for (const [p, v] of Object.entries(i.serial)) if (v.node && lid.has(v.node) && (nid < v.node || (nid === v.node && Number(p) < v.port))) out.links.push({ id: newId(), kind: 'serial', a: { node: lid.get(nid), port: Number(p) }, b: { node: lid.get(v.node), port: v.port } });
  }
  addNets(out, r.nets.map(n => ({ ...n, ends: ends.get(n.id), track: n.id })));
  for (const l of out.links) if (l.track) m.links[l.id] = { net: l.track };
  for (const n of out.nets) if (n.track) m.nets[n.id] = n.track;
  stamp(m, r); return { topology: clean(out), map: m };
}
