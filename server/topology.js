/** Browser topology model: checks, and conversion from and to EVE-NG .unl files. */
import { XMLParser } from 'fast-xml-parser';
import { AppError } from './errors.js';
import { hueOf } from '../web/js/colors.js';
import { addNets, empty, guessRole, iolName, labToUnl, unlToLab } from '../web/js/formats.js';
export { addNets, empty, guessRole, iolName };

export const ROLES = ['router', 'switch', 'firewall', 'server', 'pc'];
const NAME = /^[A-Za-z0-9_-]{1,40}$/; // EVE-NG's own node name rule
const LAB = /^[\p{L}\p{N} ._()-]{1,80}$/u;

const n = (v, lo, hi, dflt = null) => { if (v === null || v === undefined || v === '') return dflt; const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : dflt; };
const s = (v, max) => v === null || v === undefined ? null : String(v).slice(0, max);
const key = v => /^[A-Za-z0-9_-]{1,40}$/.test(String(v)) ? String(v) : null;

export function checkName(name) { const t = String(name || '').trim(); if (!LAB.test(t)) throw new AppError('LAB_NAME_INVALID', 422); return t; }

/** Rebuilds the topology from known fields only, so nothing unexpected is stored. Throws on broken structure. */
export function clean(t) {
  if (!t || typeof t !== 'object' || !Array.isArray(t.nodes) || !Array.isArray(t.links)) throw new AppError('TOPOLOGY_INVALID', 422);
  if (t.nodes.length > 500 || t.links.length > 3000 || (t.labels || []).length > 500 || (t.nets || []).length > 300) throw new AppError('TOPOLOGY_TOO_BIG', 422);
  const ids = new Set(), take = v => { const k = key(v); if (!k || ids.has(k)) throw new AppError('TOPOLOGY_INVALID', 422, {}, 'duplicate or bad id'); ids.add(k); return k; };
  const like = { laptop: 'pc', phone: 'pc', iot: 'pc', ipphone: 'pc', ap: 'switch', wlc: 'server', printer: 'pc' }; // devices only the simulator knows
  const nodes = t.nodes.map(o => ({
    id: take(o.id), name: s(o.name, 40) || 'Node', role: ROLES.includes(o.role) ? o.role : like[o.role] || 'router', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0),
    template: s(o.template, 80), type: s(o.type, 20), image: s(o.image, 200), icon: s(o.icon, 80), ram: n(o.ram, 1, 1048576), cpu: n(o.cpu, 1, 128), ethernet: n(o.ethernet, 0, 128), serial: n(o.serial, 0, 16), nvram: n(o.nvram, 0, 65536),
    idlepc: s(o.idlepc, 20), delay: n(o.delay, 0, 3600, 0), console: s(o.console, 20), config: s(o.config, 200000),
    extra: Object.fromEntries(Object.entries(o.extra || {}).filter(([k]) => /^[\w-]{1,40}$/.test(k) && k !== '__proto__').slice(0, 40).map(([k, v]) => [k, s(v, 500)])), ...hueOf(o),
  }));
  const nets = (t.nets || []).map(o => ({ id: take(o.id), name: s(o.name, 40) || 'Net', type: s(o.type, 40) || 'bridge', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0) }));
  const nodeIds = new Set(nodes.map(o => o.id)), netIds = new Set(nets.map(o => o.id));
  const end = e => { if (e && e.net !== undefined) { if (!netIds.has(e.net)) throw new AppError('TOPOLOGY_INVALID', 422, {}, 'link to unknown network'); return { net: e.net }; } if (!e || !nodeIds.has(e.node)) throw new AppError('TOPOLOGY_INVALID', 422, {}, 'link to unknown node'); return { node: e.node, port: n(e.port, 0, 100000, 0) }; };
  const links = t.links.filter(o => o && o.kind !== 'console').map(o => ({ id: take(o.id), kind: o.kind === 'serial' ? 'serial' : 'ethernet', ...hueOf(o), a: end(o.a), b: end(o.b) }));
  const labels = (t.labels || []).map(o => ({ id: take(o.id), text: s(o.text, 300) || '', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0), ...hueOf(o) }));
  const zones = (Array.isArray(t.zones) ? t.zones : []).slice(0, 200).map(o => ({ id: take(o.id), text: s(o.text, 80) || '', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0), w: n(o.w, 40, 20000, 200), h: n(o.h, 40, 20000, 120), ...(o.oval ? { oval: true } : {}), ...hueOf(o) }));
  return { nodes, nets, links, labels, ...(zones.length ? { zones } : {}) };
}

/** Interface ids EVE-NG will create, or null when only EVE-NG can say (Dynamips modules). */
export function ports(node, kind) {
  if (node.type === 'dynamips') return null;
  const out = [], eth = node.type === 'vpcs' ? 1 : node.ethernet ?? (node.type === 'iol' ? 1 : 4);
  if (node.type === 'iol') { const from = kind === 'serial' ? eth : 0, to = kind === 'serial' ? eth + (node.serial || 0) : eth; for (let g = from; g < to; g++) for (let p = 0; p < 4; p++) out.push(g + p * 16); return out; }
  if (kind === 'serial') return out;
  for (let i = 0; i < eth; i++) out.push(i); return out;
}

export const portLabel = (o, kind, p) => o.type === 'iol' ? iolName(p, kind) : String(p + 1);

/** What can be judged without EVE-NG. Each issue: { level, code, params, ref }. */
export function validate(t, limits = {}) {
  const out = [], add = (level, code, ref, params = {}) => out.push({ level, code, ref, params }), names = new Map(), used = new Map(), node = new Map(t.nodes.map(o => [o.id, o]));
  if (!t.nodes.length) add('error', 'EMPTY', null);
  if (limits.maxNodesPerLab && t.nodes.length > limits.maxNodesPerLab) add('error', 'TOO_MANY_NODES', null, { count: t.nodes.length, max: limits.maxNodesPerLab });
  for (const o of t.nodes) {
    if (!NAME.test(o.name)) add('error', 'NAME_INVALID', o.id, { name: o.name });
    const k = o.name.toLowerCase(); if (names.has(k)) add('error', 'NAME_DUPLICATE', o.id, { name: o.name }); names.set(k, o);
    if (!o.template) add('error', 'NODE_NO_TEMPLATE', o.id, { name: o.name });
  }
  for (const l of t.links) {
    if (l.a.net !== undefined && l.b.net !== undefined) add('error', 'LINK_NO_NODE', l.id);
    if (l.kind === 'serial' && (l.a.net !== undefined || l.b.net !== undefined)) add('error', 'LINK_SERIAL_NET', l.id);
    for (const e of [l.a, l.b]) if (e.node !== undefined) {
      const o = node.get(e.node), k = `${e.node}:${l.kind}:${e.port}`, p = ports(o, l.kind);
      if (used.has(k)) add('error', 'LINK_PORT_USED', l.id, { name: o.name, port: portLabel(o, l.kind, e.port) }); used.set(k, l);
      if (p && !p.includes(e.port)) add('error', 'LINK_PORT_RANGE', l.id, { name: o.name, port: portLabel(o, l.kind, e.port) });
    }
    if (l.a.node !== undefined && l.a.node === l.b.node) add('error', 'LINK_SELF', l.id, { name: node.get(l.a.node).name });
  }
  return out;
}

/* ---------- .unl: same converter as the browser, with a server-side XML parser ---------- */
export function fromUnl(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new AppError('IMPORT_INVALID', 422);
  try { const r = unlToLab(new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#', parseAttributeValue: false, parseTagValue: false, trimValues: true }).parse(xml, true)); return { ...r, topology: clean(r.topology) }; } catch (e) { throw e instanceof AppError ? e : new AppError('IMPORT_INVALID', 422, {}, e.detail ?? null); }
}
export const toUnl = labToUnl;
