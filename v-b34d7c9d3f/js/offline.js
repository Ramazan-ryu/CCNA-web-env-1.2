/**
 * Stands in for the server on the GitHub Pages copy and stores labs in this browser.
 * Devices there are simulated (js/sim) and labelled as such; every EVE-NG call answers STATIC_ONLY.
 */
import { cleanPhys } from './sim/place.js';
import { dropLab } from './vmfiles.js';
import { newId } from './formats.js';
import { THING, cleanEnv } from './sim/things.js';
import { WALLS } from './sim/radio.js';
import { hueOf } from './colors.js';
const KEY = 'ccna-labs'; let mem = null;
const load = () => { if (!mem) { try { mem = JSON.parse(localStorage.getItem(KEY)) || []; } catch { mem = []; } } return mem; };
const store = () => { try { localStorage.setItem(KEY, JSON.stringify(mem)); } catch { /* private mode: kept until the page closes */ } };
const fail = code => ({ error: { code, params: {}, detail: null } }), copy = o => JSON.parse(JSON.stringify(o));
const empty = () => ({ nodes: [], nets: [], links: [], labels: [] });
const NAME = /^[\p{L}\p{N} ._()-]{1,80}$/u, list = v => Array.isArray(v) ? v : [];

/** Settings of a simulated device */
function simOf(o) {
  if (!o || typeof o !== 'object') return null; const s = v => typeof v === 'string' ? v.slice(0, 64) : null, n = v => Number.isInteger(v) && v >= 0 && v <= 65535 ? v : 0, v = o.svc || {}, p = o.pool;
  if ('startup' in o) return { startup: o.startup === true ? true : typeof o.startup === 'string' ? o.startup.slice(0, 200000) : null, ...(Array.isArray(o.ports) ? { ports: o.ports.filter(p => /^[A-Za-z]{6,20}[\d/]{1,12}$/.test(p)).slice(0, 64) } : {}), ...ptOf(o), ...(Array.isArray(o.extra) ? { extra: extraOf(o.extra) } : {}), ...([2, 3].includes(o.layer) ? { layer: o.layer } : {}), ...(o.asa ? { asa: true } : {}) };
  if ('ssid' in o) return { ssid: s(o.ssid) || '', key: s(o.key) || '', ...(o.range ? { range: Math.min(2000, Math.max(50, n(o.range))) } : {}), ...(n(o.channel) ? { channel: n(o.channel) } : {}), ...(o.mode === 'wlc' ? { mode: 'wlc', wlc: s(o.wlc) || '' } : {}), ...ptOf(o) }; const w = o.wifi, x = o.thing;
  return { os: o.os === 'windows' ? 'windows' : 'linux', ...(o.mode ? { mode: o.mode === 'dhcp' ? 'dhcp' : 'static' } : {}), ip: s(o.ip), len: n(o.len), gw: s(o.gw), dns: s(o.dns), ip6: s(o.ip6), len6: n(o.len6), gw6: s(o.gw6), ...(o.svc ? { svc: Object.fromEntries(['http', 'dns', 'dhcp', 'iot', 'tftp', 'syslog', 'mail', 'aaa', 'ntp', 'snmp'].map(k => [k, !!v[k]])) } : {}), records: list(o.records).slice(0, 100).map(r => ({ name: s(r && r.name), ip: s(r && r.ip) })), pool: p && typeof p === 'object' ? { start: s(p.start), max: n(p.max) } : null, ...(o.nics ? { nics: list(o.nics).slice(0, 7).map(c => ({ ip: s(c && c.ip), len: n(c && c.len), dhcp: !!(c && c.dhcp), off: !!(c && c.off), ...(c && c.fiber ? { fiber: true } : {}) })) } : {}), ...(list(o.flows).length ? { flows: list(o.flows).slice(0, 8).filter(f => f && typeof f === 'object').map(f => ({ kind: ['voice', 'video', 'web', 'files'].includes(f.kind) ? f.kind : 'files', to: s(f.to) || '', kbps: Math.min(1e7, Math.max(1, +f.kbps || 1)), proto: f.proto === 'udp' ? 'udp' : 'tcp', port: n(f.port), dscp: Math.min(63, n(f.dscp)), on: f.on !== false })) } : {}), ...(o.off ? { off: true } : {}), ...(o.forward ? { forward: true } : {}), ...(w && typeof w === 'object' ? { wifi: { ssid: s(w.ssid) || '', key: s(w.key) || '', ...(w.user ? { user: s(w.user) || '' } : {}) } } : {}), ...(x && typeof x === 'object' ? { thing: { type: Object.hasOwn(THING, x.type) ? x.type : 'lamp', ...(x.hand ? { hand: true } : {}), on: !!x.on, value: Number.isFinite(x.value) ? Math.round(x.value * 10) / 10 : 21, server: s(x.server) || '' } } : {}), ...(Array.isArray(o.rules) ? { rules: o.rules.slice(0, 50).filter(r => r && /^[\w-]{1,40}$/.test(r.when) && /^[\w-]{1,40}$/.test(r.then) && ['on', 'off', 'gt', 'lt'].includes(r.op)).map(r => ({ when: r.when, op: r.op, value: Number.isFinite(r.value) ? Math.round(r.value) : 0, then: r.then, set: !!r.set, back: !!r.back })) } : {}), ...(o.wcard ? { wcard: true } : {}), ...appsOf(o), ...(typeof o.page === 'string' ? { page: o.page.slice(0, 20000) } : {}), ...ptOf(o) };
}
const extraOf = l => { const seen = new Set(); return l.filter(p => p && Number.isInteger(p.id) && p.id > 63 && p.id < 400 && /^(FastEthernet|GigabitEthernet|TenGigabitEthernet|Serial)[\d/]{1,8}$/.test(p.name) && !seen.has(p.id) && !seen.has(p.name) && seen.add(p.id) && seen.add(p.name)).slice(0, 80).map(p => ({ id: p.id, name: p.name, kind: /^Serial/.test(p.name) ? 'serial' : 'ethernet', ...(p.fiber ? { fiber: true } : {}) })); };
/** Settings of the server programs */
function appsOf(o) {
  const x = (v, n = 64) => typeof v === 'string' ? v.slice(0, n) : '', obj = v => v && typeof v === 'object' ? v : null, out = {}, f = obj(o.files), w = obj(o.fw), a = obj(o.aaa), m = obj(o.mailsrv), c = obj(o.mail), k = obj(o.wlc);
  if (f) out.files = Object.fromEntries(Object.entries(f).filter(([n, v]) => /^\/?[\w .-]{1,60}(\/[\w .-]{1,60}){0,12}\/?$/.test(n) && n !== '__proto__' && !n.split('/').includes('..') && typeof v === 'string').slice(0, 300).map(([n, v]) => [n, v.slice(0, 100000)]));
  if (w) out.fw = { on: !!w.on, ping: w.ping !== false, ports: list(w.ports).filter(p => Number.isInteger(p) && p > 0 && p < 65536).slice(0, 100) };
  if (a) out.aaa = { key: x(a.key), users: list(a.users).slice(0, 200).map(u => ({ name: x(u && u.name), pass: x(u && u.pass), priv: u && u.priv === 15 ? 15 : 1, ...(u && Number.isInteger(u.vlan) && u.vlan > 0 && u.vlan < 4095 ? { vlan: u.vlan } : {}) })).filter(u => u.name) };
  if (m) out.mailsrv = { domain: x(m.domain), users: list(m.users).slice(0, 200).map(u => ({ name: x(u && u.name), pass: x(u && u.pass) })).filter(u => u.name), box: list(m.box).slice(-100).filter(obj).map(b => ({ box: x(b.box), from: x(b.from), to: x(b.to), subj: x(b.subj, 200), text: x(b.text, 5000), t: Number(b.t) || 0 })) };
  const e = obj(o.dot1x); if (e) out.dot1x = { on: !!e.on, user: x(e.user), pass: x(e.pass) };
  if (obj(o.sys)) out.sys = { users: list(o.sys.users).filter(u => /^[\w.-]{1,31}$/.test(u)).slice(0, 50) };
  if (c) out.mail = { addr: x(c.addr), srv: x(c.srv), pass: x(c.pass) };
  if (Array.isArray(o.jobs)) out.jobs = o.jobs.slice(-30).filter(obj).map(j => ({ name: x(j.name), text: x(j.text, 5000), from: x(j.from), t: Number(j.t) || 0 })); if (Array.isArray(o.texts)) out.texts = o.texts.slice(-50).filter(obj).map(j => ({ n: x(j.n, 20), text: x(j.text, 500), dir: j.dir === 'in' ? 'in' : 'out', t: Number(j.t) || 0 }));
  if (obj(o.voip)) out.voip = { on: !!o.voip.on, srv: x(o.voip.srv) }; if (obj(o.phone)) out.phone = { dnd: !!o.phone.dnd, fwd: x(o.phone.fwd, 20) };
  if (k) out.wlc = { wlans: list(k.wlans).slice(0, 16).filter(obj).map(q => ({ ssid: x(q.ssid, 32), key: x(q.key), sec: ['open', 'psk', 'radius'].includes(q.sec) ? q.sec : 'psk', vlan: Number.isInteger(q.vlan) && q.vlan > 0 && q.vlan < 4095 ? q.vlan : null, on: !!q.on, ...(Number.isInteger(q.id) && q.id > 0 && q.id < 513 ? { id: q.id } : {}), ...(q.profile ? { profile: x(q.profile, 32) } : {}) })).filter(q => q.ssid), ...(k.sys ? { sys: x(k.sys, 30) } : {}), ...(Array.isArray(k.ifs) ? { ifs: k.ifs.filter(obj).slice(0, 50).map(i => ({ name: x(i.name, 32), vlan: Number.isInteger(i.vlan) && i.vlan > 0 && i.vlan < 4095 ? i.vlan : 1 })).filter(i => i.name) } : {}), radius: { ip: x((obj(k.radius) || {}).ip), key: x((obj(k.radius) || {}).key) } };
  return out;
}
const ptOf = o => /^[\w .+-]{1,40}$/.test(o.model || '') ? { model: o.model, ...(Array.isArray(o.modules) ? { modules: o.modules.filter(m => Array.isArray(m) && /^[\d/]{1,12}$/.test(m[0]) && /^[\w ./-]{1,40}$/.test(m[1])).slice(0, 20).map(m => [m[0], m[1]]) } : {}) } : {};
/** Imported files are untrusted: keep known fields only and refuse links that lead nowhere. */
export function tidy(t) {
  if (!t || !Array.isArray(t.nodes) || !Array.isArray(t.links) || t.nodes.length > 500 || t.links.length > 3000) return null;
  const s = (v, n) => v === null || v === undefined ? null : String(v).slice(0, n), num = v => Number.isFinite(Number(v)) ? Math.round(Number(v)) : 0, ok = v => /^[\w-]{1,40}$/.test(String(v)), roles = ['router', 'switch', 'firewall', 'server', 'pc', 'laptop', 'phone', 'ipphone', 'ap', 'iot', 'wlc', 'printer'];
  const o = { nodes: t.nodes.map(n => ({ id: String(n.id), name: s(n.name, 40) || 'Node', role: roles.includes(n.role) ? n.role : 'router', x: num(n.x), y: num(n.y), template: s(n.template, 80), type: s(n.type, 20), image: s(n.image, 200), ethernet: n.ethernet === null || n.ethernet === undefined ? 4 : Math.min(128, Math.max(0, num(n.ethernet))), serial: n.serial ? Math.min(16, num(n.serial)) : null, ram: n.ram ? num(n.ram) : null, cpu: n.cpu ? num(n.cpu) : null, config: s(n.config, 200000), sim: simOf(n.sim), ...hueOf(n), ...(['tablet', 'cloud'].includes(n.look) ? { look: n.look } : {}), icon: s(n.icon, 80), nvram: n.nvram ? num(n.nvram) : null, idlepc: s(n.idlepc, 20), delay: num(n.delay), console: s(n.console, 20), extra: Object.fromEntries(Object.entries(n.extra && typeof n.extra === 'object' ? n.extra : {}).filter(([k]) => /^[\w-]{1,40}$/.test(k) && k !== '__proto__').slice(0, 40).map(([k, v]) => [k, s(v, 500)])) })),
    nets: list(t.nets).map(n => ({ id: String(n.id), name: s(n.name, 40) || 'Net', type: s(n.type, 40) || 'bridge', x: num(n.x), y: num(n.y) })), labels: list(t.labels).map(l => ({ id: String(l.id), text: s(l.text, 300) || '', x: num(l.x), y: num(l.y), ...hueOf(l) })) };
  const zones = list(t.zones).slice(0, 200).map(z => ({ id: String(z.id), text: s(z.text, 80) || '', x: num(z.x), y: num(z.y), w: Math.min(20000, Math.max(Object.hasOwn(WALLS, z.wall) ? 10 : 40, num(z.w))), h: Math.min(20000, Math.max(Object.hasOwn(WALLS, z.wall) ? 10 : 40, num(z.h))), ...(Object.hasOwn(WALLS, z.wall) ? { wall: z.wall } : {}), ...(z.oval ? { oval: true } : {}), ...hueOf(z) })); if (zones.length) o.zones = zones; const env = cleanEnv(t.env); if (env) o.env = env; const phys = cleanPhys(t.phys, new Set(t.nodes.map(n => String(n.id)))); if (phys) o.phys = phys;
  const tasks = list(t.tasks).slice(0, 50).filter(k => k && ['ping', 'web', 'config'].includes(k.type)).map(k => ({ id: String(k.id || newId()), type: k.type, from: s(k.from, 40) || '', to: s(k.to, 80) || '', text: s(k.text, 200) || '', want: k.want !== false, title: s(k.title, 200) || '' })); if (tasks.length) o.tasks = tasks; const q = l => { const v = l.q, n = (x, m) => Math.min(m, Math.max(0, num(x))); if (!v || typeof v !== 'object') return {}; const r = { delay: n(v.delay, 1000), jitter: n(v.jitter, 1000), loss: n(v.loss, 100), ...(v.off ? { off: true } : {}) }; return r.delay || r.jitter || r.loss || r.off ? { q: r } : {}; };
  const nodes = new Set(o.nodes.map(n => n.id)), nets = new Set(o.nets.map(n => n.id)), end = e => e && e.net !== undefined ? (nets.has(String(e.net)) ? { net: String(e.net) } : null) : e && nodes.has(String(e.node)) ? { node: String(e.node), port: Math.max(0, num(e.port)) } : null;
  o.links = t.links.map(l => ({ id: String(l.id), kind: ['serial', 'console'].includes(l.kind) ? l.kind : 'ethernet', ...(['straight', 'cross', 'fiber', 'serial', 'console'].includes(l.cable) ? { cable: l.cable } : {}), ...q(l), ...hueOf(l), a: end(l.a), b: end(l.b) })); const all = [...o.nodes, ...o.nets, ...o.labels, ...o.links, ...(o.zones || [])];
  return all.every(x => ok(x.id)) && new Set(all.map(x => x.id)).size === all.length && o.links.every(l => l.a && l.b) ? o : null;
}
const add = (name, description, topology) => { const n = String(name || '').trim(), t = tidy(topology || empty()); if (!NAME.test(n)) return fail('LAB_NAME_INVALID'); if (!t) return fail('TOPOLOGY_INVALID'); const l = { id: newId(), name: n, description: String(description || '').slice(0, 2000), topology: t, rev: 1, updated: Date.now() }; load().unshift(l); store(); return { id: l.id }; };

export async function handle(method, path, body = {}) {
  const [, a, id, act, sub] = path.split('?')[0].split('/'), key = `${method} ${a}`, lab = id && load().find(l => l.id === id);
  if (key === 'GET me') return { setup: false, user: { id: 'local', username: 'local', role: 'user' } };
  if (key === 'GET starters') return (await fetch(new URL('../starters/index.json', import.meta.url))).json();
  if (a !== 'labs') return fail('STATIC_ONLY');
  if (!id) return method === 'GET' ? copy(load()).sort((x, y) => y.updated - x.updated).map(l => ({ id: l.id, name: l.name, description: l.description, owner: 'local', updated: l.updated, level: 'owner', deployed: false, running: 0, nodes: l.topology.nodes, links: l.topology.links.filter(k => k.a.node && k.b.node).map(k => [k.a.node, k.b.node]) })) : add(body.name, body.description, body.topology);
  if (id === 'import') { let j; try { j = JSON.parse(body.text); } catch { return fail('IMPORT_INVALID'); } const r = add(String(j.name || 'Lab').replace(/[^\p{L}\p{N} ._()-]/gu, ' ').trim().slice(0, 80) || 'Lab', j.description, j.topology); return r.error ? r : { ...r, lost: [] }; }
  if (!lab) return fail('LAB_NOT_FOUND');
  if (act === 'duplicate') return add(lab.name.slice(0, 70) + ' (2)', lab.description, lab.topology);
  if (act === 'snaps') {
    const l = lab.snaps ||= []; if (method === 'POST') { l.unshift({ id: newId(), name: String(body.name || '').slice(0, 60), at: Date.now(), topology: copy(lab.topology) }); l.length = Math.min(l.length, 10); store(); return { id: l[0].id }; }
    if (!sub) return l.map(x => ({ id: x.id, name: x.name, at: x.at, n: x.topology.nodes.length })); const x = l.find(x => x.id === sub); if (!x) return fail('LAB_NOT_FOUND'); if (method === 'DELETE') { lab.snaps = l.filter(y => y !== x); store(); return {}; } return copy(x.topology);
  }
  if (act) return fail('STATIC_ONLY');
  if (method === 'GET') return { ...copy(lab), level: 'owner', owner: 'local', eve: null };
  if (method === 'DELETE') { mem = load().filter(l => l !== lab); store(); dropLab(lab.id); return { ok: true }; }
  if (body.rev !== lab.rev) return fail('LAB_CONFLICT'); const t = tidy(body.topology); if (!t) return fail('TOPOLOGY_INVALID'); if (!NAME.test(body.name)) return fail('LAB_NAME_INVALID');
  Object.assign(lab, { name: body.name, description: String(body.description || ''), topology: t, rev: lab.rev + 1, updated: Date.now() }); store(); return { rev: lab.rev };
}
