/** Browser topology model: checks, and conversion from and to EVE-NG .unl files. */
import { XMLParser } from 'fast-xml-parser';
import { randomUUID } from 'node:crypto';
import { AppError } from './errors.js';
import { id as newId } from './crypto.js';

export const ROLES = ['router', 'switch', 'firewall', 'server', 'pc'];
const NAME = /^[A-Za-z0-9_-]{1,40}$/; // EVE-NG's own node name rule
const LAB = /^[\p{L}\p{N} ._()-]{1,80}$/u;
export const empty = () => ({ nodes: [], nets: [], links: [], labels: [] });

const n = (v, lo, hi, dflt = null) => { if (v === null || v === undefined || v === '') return dflt; const x = Number(v); return Number.isFinite(x) ? Math.min(hi, Math.max(lo, Math.round(x))) : dflt; };
const s = (v, max) => v === null || v === undefined ? null : String(v).slice(0, max);
const key = v => /^[A-Za-z0-9_-]{1,40}$/.test(String(v)) ? String(v) : null;

export function checkName(name) { const t = String(name || '').trim(); if (!LAB.test(t)) throw new AppError('LAB_NAME_INVALID', 422); return t; }

/** Rebuilds the topology from known fields only, so nothing unexpected is stored. Throws on broken structure. */
export function clean(t) {
  if (!t || typeof t !== 'object' || !Array.isArray(t.nodes) || !Array.isArray(t.links)) throw new AppError('TOPOLOGY_INVALID', 422);
  if (t.nodes.length > 500 || t.links.length > 3000 || (t.labels || []).length > 500 || (t.nets || []).length > 300) throw new AppError('TOPOLOGY_TOO_BIG', 422);
  const ids = new Set(), take = v => { const k = key(v); if (!k || ids.has(k)) throw new AppError('TOPOLOGY_INVALID', 422, {}, 'duplicate or bad id'); ids.add(k); return k; };
  const nodes = t.nodes.map(o => ({
    id: take(o.id), name: s(o.name, 40) || 'Node', role: ROLES.includes(o.role) ? o.role : 'router', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0),
    template: s(o.template, 80), type: s(o.type, 20), image: s(o.image, 200), icon: s(o.icon, 80), ram: n(o.ram, 1, 1048576), cpu: n(o.cpu, 1, 128), ethernet: n(o.ethernet, 0, 128), serial: n(o.serial, 0, 16), nvram: n(o.nvram, 0, 65536),
    idlepc: s(o.idlepc, 20), delay: n(o.delay, 0, 3600, 0), console: s(o.console, 20), config: s(o.config, 200000),
    extra: Object.fromEntries(Object.entries(o.extra || {}).filter(([k]) => /^[\w-]{1,40}$/.test(k) && k !== '__proto__').slice(0, 40).map(([k, v]) => [k, s(v, 500)])),
  }));
  const nets = (t.nets || []).map(o => ({ id: take(o.id), name: s(o.name, 40) || 'Net', type: s(o.type, 40) || 'bridge', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0) }));
  const nodeIds = new Set(nodes.map(o => o.id)), netIds = new Set(nets.map(o => o.id));
  const end = e => { if (e && e.net !== undefined) { if (!netIds.has(e.net)) throw new AppError('TOPOLOGY_INVALID', 422, {}, 'link to unknown network'); return { net: e.net }; } if (!e || !nodeIds.has(e.node)) throw new AppError('TOPOLOGY_INVALID', 422, {}, 'link to unknown node'); return { node: e.node, port: n(e.port, 0, 100000, 0) }; };
  const links = t.links.map(o => ({ id: take(o.id), kind: o.kind === 'serial' ? 'serial' : 'ethernet', a: end(o.a), b: end(o.b) }));
  const labels = (t.labels || []).map(o => ({ id: take(o.id), text: s(o.text, 300) || '', x: n(o.x, -20000, 20000, 0), y: n(o.y, -20000, 20000, 0) }));
  return { nodes, nets, links, labels };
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

export function guessRole(template = '', icon = '') {
  const v = (template + ' ' + icon).toLowerCase();
  if (/fire|asa|ftd|forti|palo|checkpoint|cpsg|pfsense|srx|sophos/.test(v)) return 'firewall';
  if (/l2|switch|veos|nxos|cumulus/.test(v)) return 'switch';
  if (/vpcs|desktop|win|host|pc/.test(v)) return 'pc';
  if (/linux|server|docker|vmware/.test(v)) return 'server';
  return 'router';
}

/* ---------- .unl ---------- */
const arr = v => v === undefined || v === '' ? [] : Array.isArray(v) ? v : [v];
const KNOWN = ['id', 'name', 'type', 'template', 'image', 'ram', 'cpu', 'ethernet', 'serial', 'nvram', 'idlepc', 'delay', 'console', 'icon', 'left', 'top', 'config'];

export function fromUnl(xml) {
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw new AppError('IMPORT_INVALID', 422);
  let d; try { d = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#', parseAttributeValue: false, parseTagValue: false, trimValues: true }).parse(xml, true); } catch (e) { throw new AppError('IMPORT_INVALID', 422, {}, e.message); }
  const lab = d.lab; if (!lab || typeof lab !== 'object') throw new AppError('IMPORT_INVALID', 422);
  const top = lab.topology || {}, t = empty(), nodeOf = new Map(), netEnds = new Map(), netRaw = new Map(), configs = new Map(), lost = [];
  for (const c of arr(((lab.objects || {}).configs || {}).config)) if (c && c['#']) configs.set(c['@id'], Buffer.from(c['#'], 'base64').toString('utf8'));
  for (const w of arr((top.networks || {}).network)) { netRaw.set(w['@id'], w); netEnds.set(w['@id'], []); }
  for (const w of arr((top.nodes || {}).node)) {
    const g = k => w['@' + k], extra = {};
    for (const [k, v] of Object.entries(w)) if (k[0] === '@' && !KNOWN.includes(k.slice(1))) extra[k.slice(1)] = v;
    for (const sl of arr(w.slot)) extra['slot' + sl['@id']] = sl['@module'];
    const o = { id: newId(), name: g('name'), role: guessRole(g('template'), g('icon')), x: parseInt(g('left')) || 0, y: parseInt(g('top')) || 0, template: g('template'), type: g('type'), image: g('image') || null, icon: g('icon'), ram: g('ram'), cpu: g('cpu'), ethernet: g('ethernet'), serial: g('serial'), nvram: g('nvram'), idlepc: g('idlepc'), delay: g('delay'), console: g('console'), config: configs.get(g('id')) || null, extra };
    nodeOf.set(g('id'), o); t.nodes.push(o);
    for (const i of arr(w.interface)) if (i['@type'] !== 'serial') { const e = netEnds.get(i['@network_id']); if (e) e.push({ node: o.id, port: Number(i['@id']) }); }
  }
  for (const w of arr((top.nodes || {}).node)) for (const i of arr(w.interface)) if (i['@type'] === 'serial') {
    const a = nodeOf.get(w['@id']), b = nodeOf.get(i['@remote_id']); if (!b) continue;
    if (Number(w['@id']) < Number(i['@remote_id'])) t.links.push({ id: newId(), kind: 'serial', a: { node: a.id, port: Number(i['@id']) }, b: { node: b.id, port: Number(i['@remote_if']) } });
  }
  addNets(t, [...netRaw].map(([k, w]) => ({ name: w['@name'], type: w['@type'], left: parseInt(w['@left']) || 0, top: parseInt(w['@top']) || 0, ends: netEnds.get(k) })));
  for (const x of arr(((lab.objects || {}).textobjects || {}).textobject)) lost.push('textobject:' + x['@name']);
  for (const x of arr(((lab.objects || {}).pictures || {}).picture)) lost.push('picture:' + x['@name']);
  return { name: lab['@name'] || 'Imported lab', description: typeof lab.description === 'string' ? lab.description : '', topology: clean(t), lost };
}
/** A plain bridge with two ends is drawn as a cable. Anything else becomes a network object. */
export function addNets(t, list) {
  for (const w of list) {
    if (w.type === 'bridge' && w.ends.length === 2) { t.links.push({ id: newId(), kind: 'ethernet', a: w.ends[0], b: w.ends[1], ...(w.track ? { track: w.track } : {}) }); continue; }
    if (w.type === 'bridge' && !w.ends.length && w.visible === false) continue;
    const net = { id: newId(), name: w.name, type: w.type, x: w.left, y: w.top }; t.nets.push(net); if (w.track) net.track = w.track;
    for (const e of w.ends) t.links.push({ id: newId(), kind: 'ethernet', a: e, b: { net: net.id } });
  }
}

const x = v => String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
export function toUnl({ id, name, description, topology: t }, ifNames = {}) {
  const at = o => Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` ${k}="${x(v)}"`).join('');
  const nid = new Map(t.nodes.map((o, i) => [o.id, i + 1])), netId = new Map(t.nets.map((o, i) => [o.id, i + 1])); let next = t.nets.length;
  const nets = t.nets.map(o => ({ id: netId.get(o.id), type: o.type, name: o.name, left: o.x, top: o.y, visibility: 1 })), ifs = new Map(t.nodes.map(o => [o.id, []]));
  for (const l of t.links) {
    const nm = (e, k) => ((ifNames[e.node] || {})[k] || {})[e.port] || (nodeType(t, e.node) === 'iol' ? iolName(e.port, k) : (k === 'serial' ? 's' : 'e') + e.port);
    if (l.kind === 'serial') { for (const [p, q] of [[l.a, l.b], [l.b, l.a]]) ifs.get(p.node).push({ id: p.port, type: 'serial', name: nm(p, 'serial'), remote_id: nid.get(q.node), remote_if: q.port }); continue; }
    let k; const nx = [l.a, l.b].find(e => e.net !== undefined);
    if (nx) k = netId.get(nx.net); else { k = ++next; const [p, q] = [l.a, l.b].map(e => t.nodes.find(o => o.id === e.node)); nets.push({ id: k, type: 'bridge', name: 'Net-' + k, left: Math.round((p.x + q.x) / 2), top: Math.round((p.y + q.y) / 2), visibility: 0 }); }
    for (const e of [l.a, l.b]) if (e.node !== undefined) ifs.get(e.node).push({ id: e.port, name: nm(e, 'ethernet'), type: 'ethernet', network_id: k });
  }
  const nodes = t.nodes.map(o => {
    const slots = Object.entries(o.extra || {}).filter(([k]) => /^slot\d+$/.test(k)), extra = Object.fromEntries(Object.entries(o.extra || {}).filter(([k]) => !/^slot\d+$/.test(k)));
    return `      <node${at({ id: nid.get(o.id), name: o.name, type: o.type || 'qemu', template: o.template || '', image: o.image || '', console: o.console, cpu: o.cpu, ram: o.ram, ethernet: o.ethernet, serial: o.serial, nvram: o.nvram, idlepc: o.idlepc, delay: o.delay || 0, icon: o.icon, config: o.config ? 1 : 0, left: o.x, top: o.y, ...extra })}>\n${slots.map(([k, v]) => `        <slot id="${k.slice(4)}" module="${x(v)}"/>\n`).join('')}${ifs.get(o.id).map(i => `        <interface${at(i)}/>\n`).join('')}      </node>`;
  });
  const cfg = t.nodes.filter(o => o.config).map(o => `      <config id="${nid.get(o.id)}">${Buffer.from(o.config).toString('base64')}</config>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<lab name="${x(name)}" id="${uuid(id)}" version="1" scripttimeout="300">\n${description ? `  <description>${x(description)}</description>\n` : ''}  <topology>\n    <nodes>\n${nodes.join('\n')}\n    </nodes>\n    <networks>\n${nets.map(w => `      <network${at(w)}/>`).join('\n')}\n    </networks>\n  </topology>\n${cfg.length ? `  <objects>\n    <configs>\n${cfg.join('\n')}\n    </configs>\n  </objects>\n` : ''}</lab>\n`;
}
const nodeType = (t, id) => (t.nodes.find(o => o.id === id) || {}).type;
export const iolName = (p, kind = 'ethernet') => `${kind === 'serial' ? 's' : 'e'}${p % 16}/${p >> 4}`;
const uuid = () => randomUUID(); // a fresh id, so an import never collides with an existing EVE-NG lab
