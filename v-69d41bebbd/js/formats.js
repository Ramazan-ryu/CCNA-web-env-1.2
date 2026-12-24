/**
 * Lab file formats: EVE-NG (.unl, .zip), GNS3 (.gns3, .gns3project), Cisco Modeling Labs (.yaml), this app (.json),
 * and a build kit for Cisco Packet Tracer. Runs unchanged in the browser and in Node.
 * A lab here is { name, description, topology: { nodes, nets, links, labels } }.
 * Every reader returns { name, description, topology, lost, renamed? }: "lost" names what the format holds but this app cannot show.
 */
export class FormatError extends Error { constructor(code, detail = null) { super(code); this.code = code; this.detail = detail; } }
const bad = d => { throw new FormatError('IMPORT_INVALID', d); };
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');
const uuid = () => { const b = crypto.getRandomValues(new Uint8Array(16)); b[6] = b[6] & 15 | 64; b[8] = b[8] & 63 | 128; const h = Array.from(b, x => x.toString(16).padStart(2, '0')).join(''); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`; };
const enc = new TextEncoder(), dec = new TextDecoder();
const to64 = s => { let r = ''; for (const b of enc.encode(s)) r += String.fromCharCode(b); return btoa(r); }, from64 = s => { try { return dec.decode(Uint8Array.from(atob(String(s).replace(/\s/g, '')), c => c.charCodeAt(0))); } catch { return ''; } };
const arr = v => v === undefined || v === null || v === '' ? [] : Array.isArray(v) ? v : [v], int = v => Math.round(Number(v)) || 0, by = list => new Map(list.map(o => [o.id, o]));
export const empty = () => ({ nodes: [], nets: [], links: [], labels: [] });
export const slug = s => String(s).normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'lab';
export const iolName = (p, kind = 'ethernet') => `${kind === 'serial' ? 's' : 'e'}${p % 16}/${p >> 4}`;

export function guessRole(template = '', icon = '') {
  const v = (template + ' ' + icon).toLowerCase();
  if (/fire|asa|ftd|forti|palo|checkpoint|cpsg|pfsense|srx|sophos/.test(v)) return 'firewall';
  if (/l2|switch|veos|nxos|cumulus/.test(v)) return 'switch';
  if (/vpcs|desktop|win|host|pc|alpine/.test(v)) return 'pc';
  if (/linux|server|docker|vmware|ubuntu|nginx/.test(v)) return 'server';
  return 'router';
}
/** Unique names made of letters, digits, - and _, because EVE-NG and network devices accept nothing else. */
export function namer() { const used = new Set(); return raw => { const b = slug(raw).slice(0, 36) || 'Node'; let n = b, i = 2; while (used.has(n.toLowerCase())) n = `${b}-${i++}`; used.add(n.toLowerCase()); return n; }; }
/** Position of a port on its node. IOL numbers ports e0/0, e0/1 ... as 0, 16 ..., everything else counts 0, 1, 2. */
const pos = (n, e) => n.type === 'iol' ? (e.port % 16) * 4 + (e.port >> 4) : e.port;
const used = (t, id) => Math.max(0, ...t.links.flatMap(l => [l.a, l.b]).filter(e => e.node === id).map(e => pos(t.nodes.find(n => n.id === id), e) + 1));

/** A plain bridge with two ends is drawn as a cable. Anything else becomes a network object. */
export function addNets(t, list) {
  for (const w of list) {
    if (w.type === 'bridge' && w.ends.length === 2) { t.links.push({ id: newId(), kind: 'ethernet', a: w.ends[0], b: w.ends[1], ...(w.track ? { track: w.track } : {}) }); continue; }
    if (w.type === 'bridge' && !w.ends.length && w.visible === false) continue;
    const net = { id: newId(), name: w.name, type: w.type, x: w.left, y: w.top }; t.nets.push(net); if (w.track) net.track = w.track;
    for (const e of w.ends) t.links.push({ id: newId(), kind: 'ethernet', a: e, b: { net: net.id } });
  }
}

/* ---------- EVE-NG .unl ---------- */
const KNOWN = ['id', 'name', 'type', 'template', 'image', 'ram', 'cpu', 'ethernet', 'serial', 'nvram', 'idlepc', 'delay', 'console', 'icon', 'left', 'top', 'config'];
/** @param d XML as a tree: attributes are '@name', text is '#', repeated children are arrays */
export function unlToLab(d) {
  const lab = d && d.lab; if (!lab || typeof lab !== 'object') bad();
  const top = lab.topology || {}, t = empty(), nodeOf = new Map(), netEnds = new Map(), netRaw = new Map(), configs = new Map(), lost = [], nodes = arr((top.nodes || {}).node);
  for (const c of arr(((lab.objects || {}).configs || {}).config)) if (c && c['#']) configs.set(c['@id'], from64(c['#']));
  for (const w of arr((top.networks || {}).network)) { netRaw.set(w['@id'], w); netEnds.set(w['@id'], []); }
  for (const w of nodes) {
    const g = k => w['@' + k], extra = {};
    for (const [k, v] of Object.entries(w)) if (k[0] === '@' && !KNOWN.includes(k.slice(1))) extra[k.slice(1)] = v;
    for (const sl of arr(w.slot)) extra['slot' + sl['@id']] = sl['@module'];
    const o = { id: newId(), name: g('name'), role: guessRole(g('template'), g('icon')), x: parseInt(g('left')) || 0, y: parseInt(g('top')) || 0, template: g('template'), type: g('type'), image: g('image') || null, icon: g('icon'), ram: g('ram'), cpu: g('cpu'), ethernet: g('ethernet'), serial: g('serial'), nvram: g('nvram'), idlepc: g('idlepc'), delay: g('delay'), console: g('console'), config: configs.get(g('id')) || null, extra };
    nodeOf.set(g('id'), o); t.nodes.push(o);
    for (const i of arr(w.interface)) if (i['@type'] !== 'serial') { const e = netEnds.get(i['@network_id']); if (e) e.push({ node: o.id, port: Number(i['@id']) }); }
  }
  for (const w of nodes) for (const i of arr(w.interface)) if (i['@type'] === 'serial') { const a = nodeOf.get(w['@id']), b = nodeOf.get(i['@remote_id']); if (b && Number(w['@id']) < Number(i['@remote_id'])) t.links.push({ id: newId(), kind: 'serial', a: { node: a.id, port: Number(i['@id']) }, b: { node: b.id, port: Number(i['@remote_if']) } }); }
  addNets(t, [...netRaw].map(([k, w]) => ({ name: w['@name'], type: w['@type'], left: parseInt(w['@left']) || 0, top: parseInt(w['@top']) || 0, ends: netEnds.get(k) })));
  for (const [k, l] of [['textobjects', 'textobject'], ['pictures', 'picture']]) for (const x of arr(((lab.objects || {})[k] || {})[l])) lost.push(`${l}: ${x['@name'] || ''}`);
  return { name: lab['@name'] || 'Imported lab', description: typeof lab.description === 'string' ? lab.description : '', topology: t, lost };
}
/* placeholders without a device type get one that every EVE-NG installation knows; EVE-NG picks the image itself */
const EVE = { router: ['qemu', 'vios'], switch: ['qemu', 'viosl2'], firewall: ['qemu', 'asav'], server: ['qemu', 'linux'], pc: ['vpcs', 'vpcs'] };
const x = v => String(v).replace(/[\x00-\x08\x0b\x0c\x0e-\x1f]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/\n/g, '&#10;');
export function labToUnl({ name, description, topology }, ifNames = {}) {
  const t = { ...topology, nodes: topology.nodes.map(o => o.template ? o : { ...o, type: EVE[o.role][0], template: EVE[o.role][1], image: null, ethernet: o.role === 'pc' ? 1 : Math.max(o.ethernet ?? 4, used(topology, o.id)), ...(o.role === 'pc' ? {} : { cpu: 1, ram: { router: 512, switch: 768, firewall: 2048, server: 1024 }[o.role], console: 'telnet' }) }) };
  const at = o => Object.entries(o).filter(([, v]) => v !== null && v !== undefined).map(([k, v]) => ` ${k}="${x(v)}"`).join(''), nodeOf = by(t.nodes);
  const nid = new Map(t.nodes.map((o, i) => [o.id, i + 1])), netId = new Map(t.nets.map((o, i) => [o.id, i + 1])); let next = t.nets.length;
  const nets = t.nets.map(o => ({ id: netId.get(o.id), type: o.type, name: o.name, left: o.x, top: o.y, visibility: 1 })), ifs = new Map(t.nodes.map(o => [o.id, []]));
  for (const l of t.links) {
    const nm = (e, k) => ((ifNames[e.node] || {})[k] || {})[e.port] || (nodeOf.get(e.node).type === 'iol' ? iolName(e.port, k) : (k === 'serial' ? 's' : 'e') + e.port);
    if (l.kind === 'serial') { for (const [p, q] of [[l.a, l.b], [l.b, l.a]]) ifs.get(p.node).push({ id: p.port, type: 'serial', name: nm(p, 'serial'), remote_id: nid.get(q.node), remote_if: q.port }); continue; }
    let k; const nx = [l.a, l.b].find(e => e.net !== undefined);
    if (nx) k = netId.get(nx.net); else { k = ++next; const [p, q] = [l.a, l.b].map(e => nodeOf.get(e.node)); nets.push({ id: k, type: 'bridge', name: 'Net-' + k, left: Math.round((p.x + q.x) / 2), top: Math.round((p.y + q.y) / 2), visibility: 0 }); }
    for (const e of [l.a, l.b]) if (e.node !== undefined) ifs.get(e.node).push({ id: e.port, name: nm(e, 'ethernet'), type: 'ethernet', network_id: k });
  }
  const nodes = t.nodes.map(o => {
    const slots = Object.entries(o.extra || {}).filter(([k]) => /^slot\d+$/.test(k)), extra = Object.fromEntries(Object.entries(o.extra || {}).filter(([k]) => !/^slot\d+$/.test(k)));
    return `      <node${at({ id: nid.get(o.id), name: o.name, type: o.type || 'qemu', template: o.template, image: o.image || '', console: o.console, cpu: o.cpu, ram: o.ram, ethernet: o.ethernet, serial: o.serial, nvram: o.nvram, idlepc: o.idlepc, delay: o.delay || 0, icon: o.icon, config: o.config ? 1 : 0, left: o.x, top: o.y, ...extra })}>\n${slots.map(([k, v]) => `        <slot id="${k.slice(4)}" module="${x(v)}"/>\n`).join('')}${ifs.get(o.id).map(i => `        <interface${at(i)}/>\n`).join('')}      </node>`;
  });
  const cfg = t.nodes.filter(o => o.config).map(o => `      <config id="${nid.get(o.id)}">${to64(o.config)}</config>`);
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n<lab name="${x(name)}" id="${uuid()}" version="1" scripttimeout="300">\n${description ? `  <description>${x(description)}</description>\n` : ''}  <topology>\n    <nodes>\n${nodes.join('\n')}\n    </nodes>\n    <networks>\n${nets.map(w => `      <network${at(w)}/>`).join('\n')}\n    </networks>\n  </topology>\n${cfg.length ? `  <objects>\n    <configs>\n${cfg.join('\n')}\n    </configs>\n  </objects>\n` : ''}</lab>\n`;
}
/** DOM document to the tree unlToLab() reads (browser side; the server uses its own XML parser). */
export function domTree(doc) {
  const walk = e => { const o = {}; for (const a of e.attributes) o['@' + a.name] = a.value; const kids = [...e.children]; if (!kids.length) { const s = e.textContent.trim(); if (!e.attributes.length) return s; if (s) o['#'] = s; } for (const k of kids) { const v = walk(k); if (k.tagName in o) o[k.tagName] = [].concat(o[k.tagName], [v]); else o[k.tagName] = v; } return o; };
  const r = doc.documentElement; if (!r || doc.querySelector('parsererror')) bad(); return { [r.tagName]: walk(r) };
}

/* ---------- GNS3 ---------- */
const G3ROLE = n => ({ vpcs: 'pc', ethernet_switch: 'switch', atm_switch: 'switch', frame_relay_switch: 'switch', dynamips: 'router', iou: /l2/i.test((n.properties || {}).path || '') ? 'switch' : 'router', traceng: 'pc', docker: 'server' })[n.node_type] || guessRole(`${n.name} ${(n.properties || {}).hda_disk_image || ''}`, n.symbol || '');
export function gns3ToLab(j) {
  const top = j && j.topology; if (!top || !Array.isArray(top.nodes)) bad(); if (Number(j.revision) < 7) throw new FormatError('IMPORT_GNS3_OLD');
  const t = empty(), name = namer(), node = new Map(), net = new Map(), lost = [], renamed = [], ports = new Map();
  for (const n of top.nodes) {
    const p = n.properties || {};
    if (['cloud', 'nat', 'ethernet_hub'].includes(n.node_type)) { const o = { id: newId(), name: String(n.name).slice(0, 40), type: n.node_type === 'ethernet_hub' ? 'bridge' : 'pnet0', x: int(n.x) + 30, y: int(n.y) + 30 }; t.nets.push(o); net.set(n.node_id, o); continue; }
    const o = { id: newId(), name: name(n.name), role: G3ROLE(n), x: int(n.x) + 30, y: int(n.y) + 30, ethernet: n.node_type === 'vpcs' ? 1 : 4, ram: p.ram || null }; if (o.name !== n.name) renamed.push(`${n.name} > ${o.name}`); t.nodes.push(o); node.set(n.node_id, o); ports.set(o.id, []);
    if (typeof p.startup_config_content === 'string' && p.startup_config_content) o.config = p.startup_config_content;
    if (n.node_type === 'ethernet_switch' && arr(p.ports_mapping).some(m => m.type !== 'access' || int(m.vlan) !== 1)) lost.push(`${o.name}: VLAN`);
  }
  const raw = arr(top.links).filter(l => arr(l.nodes).length === 2), key = e => int(e.adapter_number) * 1000 + int(e.port_number);
  for (const l of raw) for (const e of l.nodes) { const o = node.get(e.node_id); if (o && !ports.get(o.id).includes(key(e))) ports.get(o.id).push(key(e)); }
  /* GNS3 counts adapter and port. Dense numbering (0/0, 1/0, 2/0) keeps its adapter number; anything else is packed in order. */
  const idx = (o, e) => { const l = ports.get(o.id).sort((a, b) => a - b), one = l.every(k => k % 1000 === 0), flat = l.every(k => k < 1000); return one && Math.max(...l) / 1000 < 32 ? key(e) / 1000 : flat && Math.max(...l) < 64 ? key(e) : l.indexOf(key(e)); };
  for (const l of raw) { const end = e => node.has(e.node_id) ? { node: node.get(e.node_id).id, port: idx(node.get(e.node_id), e) } : net.has(e.node_id) ? { net: net.get(e.node_id).id } : null, a = end(l.nodes[0]), b = end(l.nodes[1]); if (!a || !b) { lost.push('link'); continue; } if (a.net && b.net) { lost.push('link: ' + l.nodes.map(e => net.get(e.node_id).name).join(' - ')); continue; } t.links.push({ id: newId(), kind: 'ethernet', a, b }); }
  for (const o of t.nodes) if (o.role !== 'pc' || used(t, o.id) > 1) o.ethernet = Math.max(o.ethernet, used(t, o.id));
  for (const d of arr(top.drawings)) { const s = /<text[^>]*>([\s\S]*?)<\/text>/.exec(d.svg || ''); if (s) t.labels.push({ id: newId(), text: s[1].replace(/<[^>]+>/g, '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').slice(0, 300), x: int(d.x), y: int(d.y) + 16 }); else lost.push('drawing'); }
  return { name: j.name || 'Imported lab', description: '', topology: t, lost, renamed };
}
/** PCs become VPCS and switches GNS3's built-in switch, which both run at once. Others are empty QEMU machines that need an image. */
export function labToGns3({ name, topology: t }) {
  const id = new Map([...t.nodes, ...t.nets].map(o => [o.id, uuid()])), nodeOf = by(t.nodes), netPort = new Map(t.nets.map(n => [n.id, 0])), label = (text, dy = -25) => ({ rotation: 0, style: 'font-family: TypeWriter;font-size: 10.0;font-weight: bold;fill: #000000;fill-opacity: 1.0;', text, x: 0, y: dy });
  const base = (o, type, extra) => ({ compute_id: 'local', console: null, console_auto_start: false, console_type: 'none', custom_adapters: [], first_port_name: null, height: 60, label: label(o.name), locked: false, name: o.name, node_id: id.get(o.id), node_type: type, port_name_format: 'Ethernet{0}', port_segment_size: 0, properties: {}, symbol: ':/symbols/classic/computer.svg', template_id: null, width: 60, x: o.x - 30, y: o.y - 30, z: 1, ...extra });
  const ether = n => ({ ports_mapping: Array.from({ length: n }, (_, i) => ({ name: 'Ethernet' + i, port_number: i, type: 'access', vlan: 1 })) });
  const kind = o => o.role === 'pc' && used(t, o.id) <= 1 ? 'vpcs' : o.role === 'switch' ? 'ethernet_switch' : 'qemu';
  const nodes = t.nodes.map(o => { const k = kind(o), n = Math.max(o.type === 'iol' ? (o.ethernet ?? 1) * 4 : o.ethernet ?? 4, used(t, o.id)); return k === 'vpcs' ? base(o, k, { console_type: 'telnet', symbol: ':/symbols/classic/vpcs_guest.svg' }) : k === 'ethernet_switch' ? base(o, k, { symbol: ':/symbols/classic/ethernet_switch.svg', properties: ether(Math.max(8, n)) })
    : base(o, k, { console_type: 'telnet', symbol: `:/symbols/classic/${{ router: 'router', firewall: 'firewall', server: 'server', pc: 'computer' }[o.role] || 'computer'}.svg`, properties: { adapters: Math.max(1, n), adapter_type: 'e1000', cpus: o.cpu || 1, ram: o.ram || 512, platform: 'x86_64', hda_disk_image: '', usage: `Placeholder for ${o.name}. Set a disk image before starting.` } }); });
  for (const o of t.nets) { const n = t.links.flatMap(l => [l.a, l.b]).filter(e => e.net === o.id).length; nodes.push(/^pnet/.test(o.type) && n <= 1 ? base(o, 'nat', { symbol: ':/symbols/cloud.svg' }) : base(o, 'ethernet_switch', { symbol: ':/symbols/classic/ethernet_switch.svg', properties: ether(Math.max(8, n)) })); }
  const links = t.links.map(l => ({ filters: {}, link_id: uuid(), link_type: 'ethernet', suspend: false, nodes: [l.a, l.b].map(e => { if (e.net !== undefined) { const p = netPort.get(e.net); netPort.set(e.net, p + 1); return { adapter_number: 0, port_number: p, node_id: id.get(e.net), label: label('e' + p, 0) }; } const o = nodeOf.get(e.node), p = pos(o, e), sw = kind(o) === 'ethernet_switch'; return { adapter_number: sw || kind(o) === 'vpcs' ? 0 : p, port_number: sw ? p : 0, node_id: id.get(e.node), label: label('e' + p, 0) }; }) }));
  const drawings = t.labels.map(l => { const lines = l.text.split('\n'), w = Math.max(...lines.map(s => s.length)) * 11 + 10, h = lines.length * 22 + 4; return { drawing_id: uuid(), locked: false, rotation: 0, svg: `<svg height="${h}" width="${w}"><text fill="#000000" fill-opacity="1.0" font-family="TypeWriter" font-size="12.0" font-weight="bold">${x(l.text).replace(/&#10;/g, '\n')}</text></svg>`, x: l.x, y: l.y - 16, z: 2 }; });
  return { auto_close: true, auto_open: false, auto_start: false, drawing_grid_size: 25, grid_size: 75, name, project_id: uuid(), revision: 9, scene_height: 1500, scene_width: 2500, show_grid: false, show_interface_labels: true, show_layers: false, snap_to_grid: false, supplier: null, topology: { computes: [], drawings, links, nodes }, type: 'topology', variables: null, version: '2.2.0', zoom: 100 };
}

/* ---------- Cisco Modeling Labs ---------- */
const CML = { router: 'iol-xe', switch: 'ioll2-xe', firewall: 'asav', server: 'server', pc: 'desktop' };
const CML_NAMES = { 'iol-xe': i => `Ethernet${i >> 2}/${i & 3}`, 'ioll2-xe': i => `Ethernet${i >> 2}/${i & 3}`, asav: i => i ? `GigabitEthernet0/${i - 1}` : 'Management0/0', desktop: i => 'eth' + i, server: i => 'eth' + i, ubuntu: i => 'enp0s' + (i + 2), unmanaged_switch: i => 'port' + i, external_connector: () => 'port' };
export function cmlToLab(d) {
  if (!d || !Array.isArray(d.nodes) || !d.lab) bad();
  const t = empty(), name = namer(), lost = [], renamed = [], node = new Map(), net = new Map(), slot = new Map();
  for (const n of d.nodes) {
    const def = String(n.node_definition || ''), c = Array.isArray(n.configuration) ? (n.configuration[0] || {}).content : n.configuration;
    if (def === 'external_connector' || def === 'unmanaged_switch') { const o = { id: newId(), name: String(n.label).slice(0, 40), type: def === 'unmanaged_switch' ? 'bridge' : 'pnet0', x: int(n.x), y: int(n.y) }; t.nets.push(o); net.set(n.id, o); continue; }
    const o = { id: newId(), name: name(n.label), role: guessRole(def.replace('desktop', 'pc').replace(/^iosv$|xrv/, 'router'), ''), x: int(n.x), y: int(n.y), ethernet: 4, ram: n.ram || null, cpu: n.cpus || null, config: typeof c === 'string' && c.trim() ? c : null }; if (o.name !== n.label) renamed.push(`${n.label} > ${o.name}`); t.nodes.push(o); node.set(n.id, o);
    let k = 0; for (const i of arr(n.interfaces)) if (i.type !== 'loopback') { slot.set(n.id + '|' + i.id, Number.isInteger(i.slot) ? i.slot : k); k++; }
  }
  for (const l of arr(d.links)) { const end = (n, i) => node.has(n) && slot.has(n + '|' + i) ? { node: node.get(n).id, port: slot.get(n + '|' + i) } : net.has(n) ? { net: net.get(n).id } : null, a = end(l.n1, l.i1), b = end(l.n2, l.i2); if (!a || !b || (a.net && b.net)) { lost.push('link: ' + (l.label || l.id)); continue; } t.links.push({ id: newId(), kind: 'ethernet', a, b }); }
  for (const o of t.nodes) o.ethernet = o.role === 'pc' && used(t, o.id) <= 1 ? 1 : Math.max(4, used(t, o.id));
  for (const a of arr(d.annotations)) if (a.type === 'text') t.labels.push({ id: newId(), text: String(a.text_content || '').slice(0, 300), x: int(a.x1), y: int(a.y1) + 16 }); else lost.push('annotation: ' + a.type);
  return { name: d.lab.title || 'Imported lab', description: String(d.lab.description || '').slice(0, 2000), topology: t, lost, renamed };
}
export function labToCml({ name, description, topology: t }) {
  const nodes = [], links = [], idOf = new Map(), nodeOf = by(t.nodes), netPort = new Map();
  const add = (o, def, count) => { const id = 'n' + nodes.length, f = CML_NAMES[def], ifs = [], loop = /^iol/.test(def); if (loop) ifs.push({ id: 'i0', label: 'Loopback0', type: 'loopback' }); for (let i = 0; i < count; i++) ifs.push({ id: 'i' + ifs.length, label: f(i), slot: i, type: 'physical' }); nodes.push({ id, label: o.name, node_definition: def, image_definition: null, x: o.x, y: o.y, boot_disk_size: null, cpu_limit: null, cpus: null, data_volume: null, ram: null, configuration: def === 'external_connector' ? 'NAT' : o.config || (loop ? `hostname ${o.name}\n` : ''), tags: [], hide_links: false, interfaces: ifs }); return { id, off: loop ? 1 : 0 }; };
  for (const o of t.nodes) { const u = used(t, o.id), def = (o.role === 'pc' || o.role === 'server') && u > 1 ? 'ubuntu' : CML[o.role], min = { 'iol-xe': 4, 'ioll2-xe': 4, asav: 3, ubuntu: 4 }[def] || 1, c = /^iol/.test(def) ? Math.ceil(Math.max(min, u) / 4) * 4 : Math.max(min, u); idOf.set(o.id, add(o, def, c)); }
  const wire = (a, b) => links.push({ id: 'l' + links.length, n1: a.n, n2: b.n, i1: a.i, i2: b.i, label: '', conditioning: {} });
  for (const o of t.nets) { const n = t.links.flatMap(l => [l.a, l.b]).filter(e => e.net === o.id).length, out = /^pnet/.test(o.type); if (out && n <= 1) { idOf.set(o.id, add(o, 'external_connector', 1)); continue; } const sw = add(out ? { ...o, name: o.name + '-switch', y: o.y + 80 } : o, 'unmanaged_switch', Math.max(8, n + 1)); idOf.set(o.id, sw); netPort.set(o.id, 0); if (out) { const ext = add(o, 'external_connector', 1); wire({ n: ext.id, i: 'i0' }, { n: sw.id, i: 'i0' }); netPort.set(o.id, 1); } }
  for (const l of t.links) { const end = e => { if (e.net !== undefined) { const p = netPort.get(e.net) || 0; if (netPort.has(e.net)) netPort.set(e.net, p + 1); return { n: idOf.get(e.net).id, i: 'i' + p }; } const r = idOf.get(e.node); return { n: r.id, i: 'i' + (pos(nodeOf.get(e.node), e) + r.off) }; }; wire(end(l.a), end(l.b)); }
  const annotations = t.labels.map(l => ({ border_color: '#00000000', border_style: '', color: '#000000FF', rotation: 0, text_bold: true, text_content: l.text, text_font: 'monospace', text_italic: false, text_size: 14, text_unit: 'pt', thickness: 1, type: 'text', x1: l.x, y1: l.y - 16, z_index: 0 }));
  return { annotations, nodes, links, lab: { description: description || '', notes: '', title: name, version: '0.3.0' } };
}

/* ---------- Packet Tracer ----------
 * .pkt is an encrypted format that Cisco does not publish, so it is neither read nor written. Packet Tracer itself does that, see ptscript.js.
 * The kit is for people without the extension used there. It gives what a person needs to rebuild the lab there: models, ports, cables and one config file per device. */
const PT = { router: ['2911', i => i < 3 ? `GigabitEthernet0/${i}` : null], switch: ['2960-24TT', i => i < 24 ? `FastEthernet0/${i + 1}` : i < 26 ? `GigabitEthernet0/${i - 23}` : null], firewall: ['ASA 5506-X', i => i < 8 ? `GigabitEthernet1/${i + 1}` : null], server: ['Server-PT', i => i ? null : 'FastEthernet0'], pc: ['PC-PT', i => i ? null : 'FastEthernet0'], laptop: ['Laptop-PT', i => i ? null : 'FastEthernet0'], phone: ['SMARTPHONE-PT', () => null], ipphone: ['7960', i => ['Switch', 'PC'][i]], ap: ['AccessPoint-PT', () => 'Port 0'], iot: ['IoT device', () => 'FastEthernet0'] };
export const PT_THINGS = { lamp: 'Light', fan: 'Fan', door: 'Door', siren: 'Siren', motion: 'Motion Detector', temp: 'Temperature Monitor' };
export function labToPacketTracer({ name, description, topology: t }) {
  const nodeOf = by(t.nodes), netOf = by(t.nets), end = (e, l) => { if (e.net !== undefined) { const o = netOf.get(e.net); return `${o.name} (${/^pnet/.test(o.type) ? 'Cloud-PT' : 'an extra 2960 switch'}, any free port)`; } const o = nodeOf.get(e.node), i = pos(o, e); if (l.kind === 'console') return `${o.name} ${['pc', 'laptop', 'server'].includes(o.role) ? 'RS 232' : 'Console'}`; if (l.kind === 'serial') return `${o.name} Serial0/${e.port >> 1}/${e.port & 1} (HWIC-2T module)`; return `${o.name} ${PT[o.role][1](i) || `port ${i + 1} (add a network module)`}`; };
  const ios = o => o.role === 'router' || o.role === 'switch' || o.role === 'firewall', w = Math.max(6, ...t.nodes.map(o => o.name.length)), cable = l => { const s = [l.a, l.b].map(e => e.net !== undefined ? 'switch' : nodeOf.get(e.node).role); if (l.kind === 'console') return 'Console'; if (l.cable === 'fiber') return 'Fiber'; const host = r => r !== 'switch' && r !== 'ap'; return l.kind === 'serial' ? 'Serial DCE' : host(s[0]) === host(s[1]) ? 'Copper cross-over' : 'Copper straight-through'; };
  const plan = [name, '='.repeat([...name].length), '', ...(description ? [description, ''] : []), 'This plan and the config files let you rebuild the lab in Packet Tracer by hand, without any extension.', '', '1. PLACE THESE DEVICES', ...t.nodes.map(o => `   ${o.name.padEnd(w)}  ${o.role === 'iot' ? PT_THINGS[((o.sim || {}).thing || {}).type] || 'Light' : PT[o.role][0]}`), ...t.nets.map(o => `   ${o.name.padEnd(w)}  ${/^pnet/.test(o.type) ? 'Cloud-PT' : '2960-24TT'}`), '', '2. CONNECT THEM', ...t.links.map(l => `   ${end(l.a, l)}  <->  ${end(l.b, l)}   [${cable(l)}]`), '', '3. LOAD THE CONFIGS', '   Click a router or switch > Config > Startup Config > Load, choose configs/<device>.txt, then restart it.', '   Port names in a config made for another program may need changing to the names in step 2.', ...(t.nodes.some(o => o.sim && (o.sim.ip || o.sim.mode === 'dhcp')) ? ['', '4. SET THE ADDRESSES (click a PC or server > Desktop > IP Configuration)', ...t.nodes.filter(o => o.sim && (o.sim.ip || o.sim.mode === 'dhcp')).map(o => `   ${o.name.padEnd(w)}  ${o.sim.mode === 'dhcp' ? 'DHCP' : `${o.sim.ip}/${o.sim.len}   gateway ${o.sim.gw || '-'}   DNS ${o.sim.dns || '-'}`}`)] : []), ...(t.labels.length ? ['', 'NOTES IN THE DRAWING', ...t.labels.map(l => '   ' + l.text.replace(/\n/g, ' / '))] : []), ''].join('\r\n');
  return [{ name: 'BUILD-PLAN.txt', data: plan }, ...t.nodes.filter(ios).map(o => ({ name: `configs/${slug(o.name)}.txt`, data: (o.config || `hostname ${o.name}\n!\nend\n`).replace(/\r?\n/g, '\r\n') }))];
}

/* ---------- zip ---------- */
const CRC = Array.from({ length: 256 }, (_, n) => { for (let k = 0; k < 8; k++) n = n & 1 ? 0xedb88320 ^ n >>> 1 : n >>> 1; return n >>> 0; }), crc = b => { let c = ~0; for (const v of b) c = CRC[(c ^ v) & 255] ^ c >>> 8; return ~c >>> 0; };
export function zip(files) {
  const now = new Date(), time = now.getHours() << 11 | now.getMinutes() << 5 | now.getSeconds() >> 1, date = now.getFullYear() - 1980 << 9 | now.getMonth() + 1 << 5 | now.getDate(), out = [], dir = []; let off = 0;
  for (const f of files) {
    const n = enc.encode(f.name), d = typeof f.data === 'string' ? enc.encode(f.data) : f.data, h = new DataView(new ArrayBuffer(46)), c = crc(d), w = (v, at) => { v.setUint16(at, 20, true); v.setUint16(at + 2, 0x800, true); v.setUint16(at + 4, 0, true); v.setUint16(at + 6, time, true); v.setUint16(at + 8, date, true); v.setUint32(at + 10, c, true); v.setUint32(at + 14, d.length, true); v.setUint32(at + 18, d.length, true); v.setUint16(at + 22, n.length, true); };
    const l = new DataView(new ArrayBuffer(30)); l.setUint32(0, 0x04034b50, true); w(l, 4); h.setUint32(0, 0x02014b50, true); h.setUint16(4, 20, true); w(h, 6); h.setUint32(42, off, true);
    out.push(new Uint8Array(l.buffer), n, d); dir.push(new Uint8Array(h.buffer), n); off += 30 + n.length + d.length;
  }
  const size = dir.reduce((a, b) => a + b.length, 0), e = new DataView(new ArrayBuffer(22)); e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true); e.setUint32(12, size, true); e.setUint32(16, off, true);
  const all = [...out, ...dir, new Uint8Array(e.buffer)], r = new Uint8Array(off + size + 22); let p = 0; for (const b of all) { r.set(b, p); p += b.length; } return r;
}
const MAX = 20e6; // an unpacked lab file is far smaller; the cap stops zip bombs
export async function unzip(b, want) {
  const v = new DataView(b.buffer, b.byteOffset, b.length); let e = b.length - 22; while (e >= 0 && e > b.length - 66000 && v.getUint32(e, true) !== 0x06054b50) e--; if (e < 0 || v.getUint32(e, true) !== 0x06054b50) bad();
  const out = []; let p = v.getUint32(e + 16, true), total = 0;
  for (let i = v.getUint16(e + 10, true); i > 0 && p + 46 <= b.length && v.getUint32(p, true) === 0x02014b50; i--) {
    const method = v.getUint16(p + 10, true), size = v.getUint32(p + 20, true), nl = v.getUint16(p + 28, true), at = v.getUint32(p + 42, true), name = dec.decode(b.subarray(p + 46, p + 46 + nl)), flags = v.getUint16(p + 8, true); p += 46 + nl + v.getUint16(p + 30, true) + v.getUint16(p + 32, true);
    if (!want(name)) continue; if (flags & 1 || at + 30 > b.length || v.getUint32(at, true) !== 0x04034b50) bad();
    const s = at + 30 + v.getUint16(at + 26, true) + v.getUint16(at + 28, true), raw = b.subarray(s, s + size); if (method === 0) { total += raw.length; out.push({ name, data: raw }); } else if (method === 8) {
      const rd = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader(), parts = []; let n = 0; try { for (;;) { const { done, value } = await rd.read(); if (done) break; n += value.length; total += value.length; if (total > MAX) { rd.cancel().catch(() => {}); throw new FormatError('TOO_LARGE'); } parts.push(value); } } catch (x) { if (x instanceof FormatError) throw x; bad(); }
      const d = new Uint8Array(n); let q = 0; for (const c of parts) { d.set(c, q); q += c.length; } out.push({ name, data: d }); } else bad();
    if (total > MAX) throw new FormatError('TOO_LARGE');
  }
  return out;
}

/* ---------- entry points ---------- */
export const EXPORTS = ['ptb', 'eve', 'unl', 'gns3project', 'gns3', 'cml', 'pt', 'json'];
export function write(kind, lab, { yaml, ifNames } = {}) {
  const f = slug(lab.name), file = (name, data, type) => ({ name, data, type }), J = o => JSON.stringify(o, null, 2);
  if (kind === 'unl') return file(f + '.unl', labToUnl(lab, ifNames), 'application/xml');
  if (kind === 'eve') return file(f + '-eve-ng.zip', zip([{ name: f + '.unl', data: labToUnl(lab, ifNames) }]), 'application/zip');
  if (kind === 'gns3') return file(f + '.gns3', J(labToGns3(lab)), 'application/json');
  if (kind === 'gns3project') { const g = labToGns3(lab), pcs = g.topology.nodes.filter(n => n.node_type === 'vpcs').map(n => [n, lab.topology.nodes.find(o => o.name === n.name)]).filter(([, o]) => o.config); return file(f + '.gns3project', zip([{ name: 'project.gns3', data: J(g) }, ...pcs.map(([n, o]) => ({ name: `project-files/vpcs/${n.node_id}/startup.vpc`, data: o.config }))]), 'application/zip'); }
  if (kind === 'cml') return file(f + '.yaml', yaml.dump(labToCml(lab), { lineWidth: -1, noRefs: true }), 'application/yaml');
  if (kind === 'pt') return file(f + '-packet-tracer-kit.zip', zip(labToPacketTracer(lab)), 'application/zip');
  return file(f + '.json', J({ format: 'ccna-web-env/1', name: lab.name, description: lab.description, topology: lab.topology }), 'application/json');
}
/** @param tools { yaml, xml(text) => tree } */
export async function read(filename, bytes, { yaml, xml }) {
  const ext = (/\.([a-z0-9]+)$/i.exec(filename) || [])[1]?.toLowerCase(); if (['pkt', 'pka', 'pksz', 'pkz'].includes(ext)) throw new FormatError('IMPORT_PKT'); if (bytes.length > MAX) throw new FormatError('TOO_LARGE');
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    const G3 = /project-files\/(?:vpcs|iou|dynamips)\/([\w-]+)\/(?:configs\/)?(?:startup\.vpc|startup-config\.cfg|i\d+_startup-config\.cfg)$/, got = await unzip(bytes, n => (/(^|\/)project\.gns3$|\.(unl|gns3|ya?ml|json)$/i.test(n) && !/__MACOSX/.test(n)) || G3.test(n)), cfg = new Map(got.filter(o => G3.test(o.name)).map(o => [G3.exec(o.name)[1], dec.decode(o.data)]));
    const f = got.filter(o => !G3.test(o.name)).sort((a, b) => /\.unl$|project\.gns3$/i.test(b.name) - /\.unl$|project\.gns3$/i.test(a.name)); if (!f.length) throw new FormatError('IMPORT_UNKNOWN');
    if (cfg.size) { let j; try { j = JSON.parse(dec.decode(f[0].data)); } catch { bad(); } for (const n of arr((j.topology || {}).nodes)) if (cfg.has(n.node_id)) n.properties = { ...n.properties, startup_config_content: cfg.get(n.node_id) }; f[0].data = enc.encode(JSON.stringify(j)); }
    const r = await read(f[0].name, f[0].data, { yaml, xml }); if (f.length > 1) r.lost.push(...f.slice(1).map(o => o.name)); return r;
  }
  const text = dec.decode(bytes).replace(/^\uFEFF/, ''); if (/^\s*</.test(text)) { if (/<!DOCTYPE|<!ENTITY/i.test(text)) bad(); return unlToLab(xml(text)); }
  if (/^\s*\{/.test(text)) { let j; try { j = JSON.parse(text); } catch { bad(); } if (j.type === 'topology' || (j.topology && 'computes' in j.topology)) return gns3ToLab(j); if (j.nodes && j.lab) return cmlToLab(j); if (!j.topology) throw new FormatError('IMPORT_UNKNOWN'); return { name: j.name || filename, description: j.description || '', topology: j.topology, lost: [] }; }
  let y; try { y = yaml.load(text, yaml.JSON_SCHEMA ? { schema: yaml.JSON_SCHEMA } : {}); } catch (e) { bad(e.reason || null); } if (y && Array.isArray(y.nodes) && y.lab) return cmlToLab(y); throw new FormatError('IMPORT_UNKNOWN');
}
