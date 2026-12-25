/** Keeps the simulated network equal to the drawing, and gives every device a terminal. */
import { Net, HOOK, IP, KINDS, isHost, isIos, describe, short } from './engine.js';
import { Session, running, load, reload, ifName } from './ios.js';
import { HostShell } from './host.js';
import { ask } from './access.js';
import './routing.js';
import './vpn.js';
import { authenticate, macAllowed } from './guard.js';
import './asa.js';
import './qos.js';
import './fhrp.js';
import { sync as syncClocks } from './ops.js';
import { WlcSession } from './wlccli.js';
import { tooFar, lagOf } from './place.js';
import { strength, channels, quality, bars, outline, EDGE } from './radio.js';
export { WALLS, CHANNELS } from './radio.js';
export { STREAMS } from './qos.js';
export { query as snmp } from './ops.js';
import { THING, ENV, cleanEnv, isNum, reading, sensed, step } from './things.js';
export { IP, Session };
export const HOST = role => ['pc', 'laptop', 'server', 'phone', 'iot', 'ipphone', 'wlc', 'printer'].includes(role), AIR = role => ['laptop', 'phone', 'iot', 'printer'].includes(role), IOS = role => ['router', 'switch', 'firewall'].includes(role), PCS = role => ['pc', 'laptop', 'server'].includes(role);
/** A device with Wi-Fi: built in, or an added card */
export const RADIO = n => AIR(n.role) || !!(n.sim && n.sim.wcard && PCS(n.role));
/** A firewall that speaks the language of a Cisco ASA */
export const isAsa = n => n.role === 'firewall' && !!(n.sim && n.sim.asa);
/** Layer 2 switches do not route. Switches from older labs and other programs can do both. */
export const layerOf = n => n.role !== 'switch' ? 0 : (n.sim || {}).layer || (/^29\d0/.test((n.sim || {}).model || '') && !/^ip routing$|^\s+no switchport$/m.test(n.config || '') ? 2 : 3);
export { THING, THINGS, GROUPS, ENV, newEnv, reading, sensed, isAct, isNum, isActor } from './things.js';
HOOK.mac = macAllowed; const KIND = { router: 'router', firewall: 'router', ap: 'hub', switch: 'switch' }, NIC = 'FastEthernet0';
/** The ports a drawn device has here: { id, kind, name }. Ids are the ones the drawing uses, so labs from EVE-NG, GNS3 and CML keep their cabling. */
export function simPorts(n, links = []) {
  const out = [], add = (id, name, kind = 'ethernet', fiber) => out.push({ id, kind, name, ...(fiber === undefined ? {} : { fiber }) }), plus = () => { for (const p of (n.sim && n.sim.extra) || []) if (!out.some(o => o.name === p.name)) add(p.id, p.name, p.kind, p.kind === 'serial' ? undefined : !!p.fiber); }, count = Math.max(4, Math.min(32, n.ethernet || 4));
  if (n.role === 'phone') return out; if (n.role === 'ap') { add(0, 'Port0'); return out; } if (n.role === 'ipphone') { add(0, 'Switch'); add(1, 'PC'); return out; }
  if (n.role === 'wlc') { add(0, 'Management'); return out; }
  if (HOST(n.role)) { const more = PCS(n.role) ? Math.max(((n.sim || {}).nics || []).length, ...links.flatMap(l => [l.a, l.b].filter(e => e.node === n.id && l.kind === 'ethernet').map(e => e.port))) : 0; for (let i = 0; i <= Math.min(7, more); i++) add(i, (n.sim && n.sim.os === 'windows' ? 'Ethernet' : 'eth') + i, 'ethernet', !!(i && (((n.sim || {}).nics || [])[i - 1] || {}).fiber)); }
  else if (n.type === 'iol') { const e = n.ethernet ?? 1; for (let g = 0; g < e + (n.serial || 0); g++) for (let p = 0; p < 4; p++) add(g + p * 16, `${g < e ? 'Ethernet' : 'Serial'}${g}/${p}`, g < e ? 'ethernet' : 'serial'); }
  else if (n.type === 'dynamips') { add(0, 'FastEthernet0/0'); add(1, 'FastEthernet0/1'); }
  else if (n.role === 'switch') { if (!n.type) { KINDS.switch.ports.forEach(([p], i) => add(i, p)); for (let i = 26; i < Math.min(52, n.ethernet || 0); i++) add(i, 'GigabitEthernet0/' + (i - 23)); } else for (let i = 0; i < count; i++) add(i, `GigabitEthernet${i >> 2}/${i & 3}`); }
  else { for (let i = 0; i < count; i++) add(i, 'GigabitEthernet0/' + i); if (!n.type && !isAsa(n)) for (let i = 0; i < Math.min(8, n.serial || 2); i++) add(i, `Serial0/${i >> 1}/${i & 1}`, 'serial'); }
  if (IOS(n.role) && !n.type) plus(); const own = (n.sim && n.sim.ports) || configPorts(n.config); if (!HOST(n.role) && !n.type && own.length && ((n.sim && n.sim.model) || own.some(p => !out.some(o => o.name === p)))) { out.length = 0; plus(); let i = 0; const old = own.filter(p => !out.some(o => o.name === p)), more = out.splice(0); for (const p of old) if (!/^Serial/.test(p)) add(i++, p); for (const p of old) if (/^Serial/.test(p)) add(i++, p, 'serial'); out.push(...more); }
  for (const l of links) if (l.kind !== 'console') for (const e of [l.a, l.b]) if (e.node === n.id && !out.some(p => p.id === e.port && p.kind === l.kind)) add(e.port, HOST(n.role) ? 'eth' + e.port : l.kind === 'serial' ? `Serial${e.port >> 4}/${e.port % 16}` : n.type === 'dynamips' ? `FastEthernet${e.port >> 4}/${e.port % 16}` : `GigabitEthernet${n.role === 'switch' ? 1 : 0}/${e.port}`, l.kind);
  return out;
}
export const reach = a => a.range || 350; // in the units of the drawing
/** The Wi-Fi networks an access point offers according to the drawing: its own one, or those of the controller */
const drawn = T => a => a.sim.mode !== 'wlc' ? [a.sim].filter(x => x.ssid).map(x => ({ ssid: x.ssid, key: x.key || '', sec: x.key ? 'psk' : 'open', vlan: null })) : (T.nodes.find(n => n.role === 'wlc' && n.sim && n.sim.wlc) || { sim: { wlc: { wlans: [] } } }).sim.wlc.wlans.filter(w => w.on);
const fits = (w, c, ok) => w.ssid === c.ssid && (w.sec === 'radius' ? ok : (w.key || '') === (c.key || ''));
/** Devices with Wi-Fi and no cable join the nearest access point in range: one with their network name and password. [device, access point, VLAN] */
export function airLinks(T, nets = drawn(T), allowed = () => true, ch = null) {
  ch ||= channels(T, T.nodes.filter(n => n.role === 'ap' && n.sim).map(n => ({ n, set: n.sim, on: true })));
  const wired = new Set(T.links.filter(l => l.kind !== 'console').flatMap(l => [l.a, l.b]).filter(e => e.node && !(e.port && PCS((T.nodes.find(n => n.id === e.node) || {}).role))).map(e => e.node)), aps = T.nodes.filter(n => n.role === 'ap' && n.sim).map(a => [a, nets(a)]), out = [];
  for (const n of T.nodes) { const c = n.sim && n.sim.wifi; if (!RADIO(n) || wired.has(n.id) || !c || !c.ssid) continue; const best = aps.flatMap(([a, l]) => l.filter(w => fits(w, c, w.sec === 'radius' && allowed(n.id))).map(w => ({ a, w, q: strength(T, a, n, a.sim, ch.get(a.id)) }))).filter(x => x.q >= EDGE).sort((x, y) => y.q - x.q)[0]; if (best) out.push([n.id, best.a.id, best.w.vlan || null]); } return out;
}
/** What can be added to a device: [kind, first part of the name, fiber] */
export const PORT_KINDS = { fast: ['FastEthernet'], gig: ['GigabitEthernet'], gigf: ['GigabitEthernet', true], tenf: ['TenGigabitEthernet', true], serial: ['Serial'], card: [], cardf: [], wcard: [] };
export const portKinds = n => n.type ? [] : PCS(n.role) ? ['card', 'cardf', ...(AIR(n.role) || (n.sim || {}).wcard ? [] : ['wcard'])] : n.role === 'switch' ? ['gig', 'gigf', 'fast', 'tenf'] : IOS(n.role) ? ['gig', 'gigf', 'fast', 'tenf', 'serial'] : [];
/** One more port, module or card. Changes the drawn device; returns false when it is full. */
export function addPort(n, what, links) {
  if (!portKinds(n).includes(what)) return false; const all = simPorts(n, links), s = n.sim = { ...(n.sim || {}) };
  if (PCS(n.role)) { if (what === 'wcard') { s.wcard = true; return true; } if (all.length > 7) return false; s.nics = Array.from({ length: all.length }, (_, i) => (s.nics || [])[i] || { ip: null, len: 0, dhcp: false, off: false, ...(what === 'cardf' ? { fiber: true } : {}) }); return true; }
  const [base, fiber] = PORT_KINDS[what], has = new Set(all.map(p => p.name)), list = s.extra = [...(s.extra || [])], add = name => { list.push({ id: Math.max(63, ...list.map(p => p.id)) + 1, name, kind: what === 'serial' ? 'serial' : 'ethernet', ...(fiber ? { fiber: true } : {}) }); };
  if (what === 'serial') { if (all.filter(p => p.kind === 'serial').length > 14) return false; let k = 0; while (has.has(`Serial0/${k}/0`) || has.has(`Serial0/${k}/1`)) k++; add(`Serial0/${k}/0`); add(`Serial0/${k}/1`); return true; }
  if (all.length - all.filter(p => p.kind === 'serial').length >= (n.role === 'switch' ? 60 : 32)) return false; let k = n.role === 'switch' ? 1 : 0; while (has.has(`${base}0/${k}`)) k++; add(`${base}0/${k}`); return true;
}
/** Ports that were added by hand: { name, fiber, kind, free } */
export function addedPorts(n, links) {
  const all = simPorts(n, links), used = p => links.some(l => l.kind === p.kind && [l.a, l.b].some(e => e.node === n.id && e.port === p.id)); if (n.type) return []; if (PCS(n.role)) return [...all.slice(1).map((p, i, l) => ({ ...p, free: !used(p) && i === l.length - 1 })), ...(!AIR(n.role) && (n.sim || {}).wcard ? [{ name: 'Wi-Fi', kind: 'wifi', free: true }] : [])];
  if (!IOS(n.role)) return []; const x = new Map(((n.sim || {}).extra || []).map(p => [p.name, p])), e = all.filter(p => p.kind === 'ethernet' && !x.has(p.name)), old = (n.sim || {}).ports ? [] : e.slice(n.role === 'switch' ? 26 : 4); const mod = p => p.name.replace(/\d+$/, '');
  return [...old.map((p, i) => ({ ...p, free: !used(p) && i === old.length - 1 })), ...all.filter(p => x.has(p.name)).map(p => ({ ...p, free: p.kind === 'serial' ? !all.some(q => q.kind === 'serial' && mod(q) === mod(p) && used(q)) : !used(p) }))];
}
/** Takes an added port away again, if no cable is in it. A serial module leaves as a whole. */
export function dropPort(n, name, links) {
  const p = addedPorts(n, links).find(p => p.name === name); if (!p || !p.free) return false; if (p.kind === 'wifi') { n.sim = { ...n.sim, wcard: false }; return true; } if (PCS(n.role)) { n.sim = { ...n.sim, nics: n.sim.nics.slice(0, -1) }; return true; }
  const list = (n.sim || {}).extra || [], gone = p.kind === 'serial' ? list.filter(q => q.kind === 'serial' && q.name.replace(/\d+$/, '') === name.replace(/\d+$/, '')).map(q => q.name) : [name]; if (list.some(q => q.name === name)) n.sim = { ...n.sim, extra: list.filter(q => !gone.includes(q.name)) }; else n.ethernet = simPorts(n, links).filter(q => q.kind === 'ethernet' && !list.some(x => x.name === q.name)).length - 1;
  const cut = c => typeof c === 'string' ? c.split(/^!$/m).filter(b => !gone.some(g => new RegExp(`^\\s*interface ${g}(\\.\\d+)?\\s*$`, 'm').test(b))).join('!') : c; n.config = cut(n.config); if (n.sim) n.sim = { ...n.sim, startup: cut(n.sim.startup) }; return true;
}
/** Copper: like devices need a cross-over cable, unless one end finds out by itself (Auto-MDIX on switches and gigabit ports). */
export const copper = (a, b) => { const g = r => ['switch', 'ap', 'net'].includes(r); return a !== 'ipphone' && b !== 'ipphone' && g(a) === g(b) ? 'cross' : 'straight'; };
/** Everything a cable needs: the right kind, and not longer than it may be */
const works = (T, l, a, b) => cableOk(l, a, b) && !tooFar(T, l);
export const cableOk = (l, a, b) => l.kind !== 'ethernet' || !['straight', 'cross'].includes(l.cable) || l.cable === copper(a, b) || [a, b].some(r => !HOST(r) || r === 'ipphone');
/** Physical ports named in a configuration, so that a lab from a program with other port names keeps them */
function configPorts(c) {
  const out = new Set(); for (const m of String(c || '').matchAll(/^\s*int\w* +(?:range +)?([a-z]+ *\d.*)$/gmi)) for (const p of m[1].split(',')) { const q = /^\s*([a-z]+ *(?:\d+\/)+)(\d+)(?:\.\d+)?\s*(?:- *(?:[a-z]+ *(?:\d+\/)+)?(\d+))?\s*$/i.exec(p); if (q) for (let i = +q[2]; i <= Math.min(+(q[3] || q[2]), +q[2] + 63); i++) { const f = ifName(q[1].replace(/\s/g, '') + i); if (f && /^(Gig|Fast|Eth|Ser)/.test(f)) out.add(f); } }
  return [...out].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, 64);
}
const pt = n => ({ ...(n.sim && n.sim.model ? { model: n.sim.model, ...(n.sim.modules ? { modules: n.sim.modules } : {}) } : {}), ...(n.sim && (n.sim.extra || []).length ? { extra: n.sim.extra } : {}), ...(n.sim && n.sim.layer ? { layer: n.sim.layer } : {}), ...(n.sim && n.sim.wcard ? { wcard: true } : {}), ...(n.sim && n.sim.asa ? { asa: true } : {}) }); // Packet Tracer model, kept for the way back
/** Address settings inside a VPCS or Linux start script */
export function hostScript(text) {
  const g = r => (r.exec(text) || [])[1], c = g(/^\s*(?:ip|ip addr(?:ess)? add|ifconfig eth0)\s+(\d+\.\d+\.\d+\.\d+\/\d+)/m), m = /^\s*ifconfig eth0 (?:up )?(\d+\.\d+\.\d+\.\d+) netmask (\S+)/m.exec(text); if (/^\s*(ip dhcp|dhcp|dhclient|udhcpc)\b/m.test(text)) return { mode: 'dhcp' }; if (!c && !m) return {};
  const [ip, len] = c ? c.split('/') : [m[1], IP.maskLen(m[2])]; return { ip, len: +len, gw: g(/^\s*ip \d+\.\d+\.\d+\.\d+\/\d+\s+(\d+\.\d+\.\d+\.\d+)/m) || g(/^\s*(?:ip route add (?:default|0\.0\.0\.0\/0) via|route add default gw)\s+(\d+\.\d+\.\d+\.\d+)/m), dns: g(/^\s*(?:ip dns|echo "?nameserver)\s+(\d+\.\d+\.\d+\.\d+)/m) };
}

export class Sim {
  constructor(onConfig, onState) { Object.assign(this, { net: new Net(), map: new Map(), links: new Map(), onConfig, onState, shells: new Set(), warned: new Map(), snap: new Map(), air: new Map(), calls: new Map(), auth: new Set(), deep: 0, env: null, envKey: '', hist: new Map(), onGui: () => {} }); this.net.sim = this; this.net.onSyslog = (d, m) => { for (const s of this.shells) if (s.top.d === d && !s.top.remote && !d.host) s.notice(m); }; }
  dev(id) { const m = this.map.get(id); return m && m.d; }
  sync(T) {
    this.T = T; const env = JSON.stringify(T.env || null); if (env !== this.envKey) { this.envKey = env; this.env = cleanEnv(T.env); } const roam = new Set(), fresh = []; this.net.quietly(() => {
      const ids = new Set([...T.nodes, ...T.nets].map(o => o.id)); for (const [id, m] of this.map) if (!ids.has(id) || m.role !== (T.nodes.find(n => n.id === id) || { role: 'net' }).role) { this.net.remove(m.d.id); if (m.mgr) this.net.remove(m.mgr.id); this.map.delete(id); for (const [k, l] of this.links) if (l.a === id || l.b === id) this.links.delete(k); for (const s of [...this.shells]) if (s.home === id) s.end(); }
      const role = e => e.net !== undefined ? 'net' : T.nodes.find(n => n.id === e.node).role, joined = new Set(), sig = l => JSON.stringify([l.a, l.b, works(T, l, role(l.a), role(l.b))]), live = new Map(T.links.map(l => [l.id, l])); for (const [k, v] of this.links) if (!live.has(k) || v.sig !== sig(live.get(k))) { this.net.unlink(v.l.id, true); this.links.delete(k); }
      for (const n of T.nodes) { let m = this.map.get(n.id); if (!m) { const d = this.net.add(KIND[n.role] || n.role, n.name, 0, 0, true, n.id); if (d.host) d.host.page0 = d.host.page; m = { d, role: n.role }; this.map.set(n.id, m); fresh.push([n, m]); } m.d.name = n.name; m.d.layer = layerOf(n); m.d.asa = isAsa(n); if (PCS(n.role)) { const c = simPorts(n, T.links).length; for (let i = 1; i < 8; i++) { const k = 'FastEthernet' + i, x = m.d.ifs[k]; if (i < c && !x) this.net.makeIf(m.d, k, 'eth'); else if (i >= c && x && !x.link) delete m.d.ifs[k]; } } if (!isIos(m.d)) continue; const want = simPorts(n, T.links); for (const i of Object.values(m.d.ifs)) if ((i.kind === 'eth' || i.kind === 'serial') && !i.link && !want.some(p => p.name === i.name)) delete m.d.ifs[i.name];
        for (const p of want) if (!m.d.ifs[p.name]) { const i = this.net.makeIf(m.d, p.name, p.kind === 'serial' ? 'serial' : 'eth'); if (m.d.kind === 'switch') i.l2 = p.kind !== 'serial'; else i.shutdown = true; } }
      for (const o of T.nets) if (!this.map.has(o.id)) this.map.set(o.id, { d: this.net.add('hub', o.name), role: 'net' });
      this.ch = channels(T, T.nodes.filter(n => n.role === 'ap').map(n => ({ n, set: (this.dev(n.id) || {}).ap || n.sim || {}, on: !this.dev(n.id) || this.dev(n.id).on }))); const got = airLinks(T, a => this.offers(a), id => this.auth.has(id), this.ch), air = new Map(got), vlan = new Map(got.map(x => [x[0], x[2]])); for (const [k, v] of this.air) if (air.get(k) !== v.ap || vlan.get(k) !== v.vlan || !this.map.has(k) || !this.map.has(v.ap)) { this.net.unlink(v.l.id, true); this.air.delete(k); if (air.has(k)) roam.add(k); }
      const free = d => { const i = Object.values(d.ifs).find(i => !i.link) || this.net.makeIf(d, 'Port' + Object.keys(d.ifs).length, 'eth'); return [d, i.name]; };
      for (const l of T.links) { if (this.links.has(l.id) || l.kind === 'console' || !works(T, l, role(l.a), role(l.b))) continue; const end = e => { const id = e.node ?? e.net, d = this.dev(id); if (!d) return null; if (d.kind === 'hub') return free(d); const n = T.nodes.find(n => n.id === id), p = HOST(n.role) ? n.role === 'ipphone' && e.port === 1 ? 'PC' : 'FastEthernet' + (PCS(n.role) ? e.port : 0) : (simPorts(n, T.links).find(p => p.id === e.port && p.kind === l.kind) || {}).name; return p && d.ifs[p] && !d.ifs[p].link ? [d, p] : null; }, a = end(l.a), b = end(l.b); if (a && b && a[0] !== b[0]) for (const e of [l.a, l.b]) joined.add(e.node); if (a && b && a[0] !== b[0]) this.links.set(l.id, { l: this.net.link(...a, ...b), sig: sig(l), a: l.a.node ?? l.a.net, b: l.b.node ?? l.b.net }); }
      for (const l of T.links) { const x = this.links.get(l.id); if (x) { const lag = lagOf(T, l), q = l.q || {}; this.net.quality(x.l.id, lag >= .25 ? { ...q, delay: (q.delay || 0) + lag } : l.q || null); } }
      for (const [k, ap] of air) if (!this.air.has(k)) { const d = this.dev(k); if (d.ifs[NIC].link) continue; const [x, port] = free(this.dev(ap)); this.air.set(k, { ap, vlan: vlan.get(k), l: this.net.link(d, NIC, x, port) }); x.ifs[port].air = vlan.get(k); joined.add(k); }
      for (const n of T.nodes) if (n.role === 'ap') this.manager(n, this.map.get(n.id), free);
      for (const [n, m] of fresh) this.boot(n, m); this.tune(); this.joined = joined;
    });
    for (const id of this.joined) { const d = this.dev(id); if (d && isHost(d) && !fresh.some(f => f[0].id === id)) for (const i of Object.values(d.ifs)) if (i.up && (i.name === NIC ? d.host.mode === 'dhcp' : i.dhcp) && (!i.ip || roam.has(id) || i.ip.startsWith('169.254.'))) this.net.dhcp(d, i); }
    for (const [, m] of fresh) if (isHost(m.d)) { for (const i of Object.values(m.d.ifs)) if (i.name === NIC ? m.d.host.mode === 'dhcp' : i.dhcp) this.net.dhcp(m.d, i); } else if (isIos(m.d)) for (const i of Object.values(m.d.ifs)) if (i.dhcp && i.up) this.net.dhcp(m.d, i);
    for (const [n] of fresh) this.snap.set(n.id, JSON.stringify(this.state(n))); this.settle(); this.onState();
  }
  /** Somebody else changed these devices: they take over what the drawing says now */
  adopt(T, ids) {
    const known = ids.filter(id => this.map.has(id)); this.sync(T); let hit = false;
    for (const id of known) { const n = T.nodes.find(n => n.id === id), m = this.map.get(id); if (!n || !m || m.role !== n.role) continue; const st = this.state(n); if (JSON.stringify([st.config, st.sim]) === JSON.stringify([n.config, n.sim])) continue; hit = true; const d = m.d;
      if (isIos(d)) { if (d.on) this.net.quietly(() => { this.net.reset(d); this.boot(n, m); }); else d.startup = n.config || null; for (const s of this.shells) { const x = s.top; if (x && x.d === d && x.mode && !['user', 'priv', 'config', 'if'].includes(x.mode)) { x.mode = 'config'; x.ctx = {}; } } }
      else { this.net.quietly(() => { if (isHost(d)) { for (const i of Object.values(d.ifs)) { i.ip = null; i.len = 0; i.v6 = []; } Object.assign(d.host, { gw: null, dns: null, gw6: null }); } this.boot(n, m); }); if (isHost(d) && d.on) for (const i of Object.values(d.ifs)) if (i.name === NIC ? d.host.mode === 'dhcp' : i.dhcp) this.net.dhcp(d, i); }
      this.snap.set(id, JSON.stringify(this.state(n))); }
    if (hit) { this.sync(T); this.settle(); } this.onState();
  }
  /** How busy the two ends of a cable are: [{ name, pct, full }] */
  loads(id) { const l = this.links.get(id); return !l ? [] : [l.l.a, l.l.b].map(e => { const d = this.net.get(e.dev), i = d && d.ifs[e.if]; return i && i.load ? { name: `${d.name} ${short(i.name)}`, pct: Math.round(i.load.out / i.load.cap * 100), full: i.load.full, kbps: Math.round(i.load.out) } : null; }).filter(Boolean); }
  /** Loss in the air: walls, distance and others on the same channel */
  tune() { for (const [k, v] of this.air) { const r = this.radio(k); this.net.quality(v.l.id, r && r.loss ? { loss: r.loss } : null); } }
  /** Signal of a device at its access point: strength, noise, speed and who disturbs */
  radio(id) { const v = this.air.get(id), at = k => this.T.nodes.find(n => n.id === k), me = at(id); if (!v || !me) return null; const others = this.T.nodes.filter(n => n.role === 'ap' && n.id !== v.ap && this.dev(n.id) && this.dev(n.id).on && this.offers(n).length).map(n => ({ n, set: this.dev(n.id).ap, ch: this.ch.get(n.id) })), ovens = this.T.nodes.filter(n => n.role === 'iot' && this.dev(n.id) && this.dev(n.id).on && this.dev(n.id).host.thing.type === 'oven' && this.dev(n.id).host.thing.on); return { ap: this.dev(v.ap).name, ...quality(this.T, me, at(v.ap), this.dev(v.ap).ap, this.ch.get(v.ap), others, ovens) }; }
  channelOf(id) { return this.ch && this.ch.get(id); }
  coverage(id) { const n = this.T.nodes.find(n => n.id === id); return outline(this.T, n, this.dev(id).ap, this.channelOf(id) || 1); }
  boot(n, m) {
    const d = m.d, s = n.sim || (isHost(m.d) && n.config ? hostScript(n.config) : {}); if (d.kind === 'hub') { d.ap = { ssid: s.ssid || '', key: s.key || '', range: reach(s), ...(s.channel ? { channel: s.channel } : {}), ...(s.mode === 'wlc' ? { mode: 'wlc', wlc: s.wlc || '' } : {}) }; return; } if (!isHost(d)) { d.startup = s.startup === null ? null : typeof s.startup === 'string' ? s.startup : n.config || null; const bad = n.config ? load(this.net, d, n.config) : []; if (bad.length) this.warned.set(n.id, bad); else this.warned.delete(n.id); return; }
    const h = d.host, i = d.ifs[NIC]; h.mode = (s.mode || (['phone', 'iot', 'ipphone'].includes(d.kind) ? 'dhcp' : 'static')) === 'dhcp' ? 'dhcp' : 'static'; h.wifi = { ssid: '', key: '', ...(s.wifi || {}) }; if (d.kind === 'wlc') h.wlc = { wlans: [], ...(s.wlc || {}), radius: { ip: '', key: '', ...((s.wlc || {}).radius || {}) } }; h.files = { ...(s.files || {}) }; h.dot1x = { on: false, user: '', pass: '', ...(s.dot1x || {}) }; h.fw = { on: false, ping: true, ports: [], ...(s.fw || {}) }; h.aaa = { key: '', users: [], ...(s.aaa || {}) }; h.mailsrv = { domain: '', users: [], box: [], ...(s.mailsrv || {}) }; h.mail = { addr: '', srv: '', pass: '', ...(s.mail || {}) }; if (s.page) h.page = s.page; h.rules = (s.rules || []).map(r => ({ ...r })); if (d.kind === 'iot') { h.thing = { type: 'lamp', on: false, value: 21, server: '', ...(s.thing || {}) }; if (!THING[h.thing.type]) h.thing.type = 'lamp'; } h.flows = (s.flows || []).map(f => ({ ...f })); h.sys = { users: [...((s.sys || {}).users || [])] }; h.jobs = (s.jobs || []).map(j => ({ ...j })); h.texts = (s.texts || []).map(j => ({ ...j })); h.voip = { on: d.kind === 'phone' && !!s.voip, srv: '', ...(s.voip || {}) }; h.phone = { dnd: false, fwd: '', ...(s.phone || {}) }; if (h.mode === 'static' && IP.isV4(s.ip) && s.len > 0 && s.len <= 32) { i.ip = s.ip; i.len = s.len; } (s.nics || []).forEach((c, k) => { const x = d.ifs['FastEthernet' + (k + 1)]; if (!x) return; x.dhcp = !!c.dhcp; x.shutdown = !!c.off; if (!x.dhcp && IP.isV4(c.ip) && c.len > 0 && c.len <= 32) { x.ip = c.ip; x.len = c.len; } }); i.shutdown = !!s.off; h.forward = !!s.forward; if (IP.isV4(s.gw)) h.gw = s.gw; if (IP.isV4(s.dns)) h.dns = s.dns; if (IP.isV6(s.ip6)) { i.v6 = [{ ip: IP.canon(s.ip6), len: s.len6 || 64 }]; i.v6on = true; } if (IP.isV6(s.gw6)) h.gw6 = IP.canon(s.gw6);
    h.svc = { http: d.kind === 'server', dns: false, dhcp: false, iot: false, ...(s.svc || {}) }; h.records = (s.records || []).filter(r => r.name && IP.isV4(r.ip)); const on = s.pool && IP.isV4(s.pool.start) && Object.values(d.ifs).find(x => x.ip && IP.inNet(s.pool.start, x.ip, x.len)); if (on) h.pools = [{ name: 'lan', net: IP.netOf(on.ip, on.len), len: on.len, start: s.pool.start, max: s.pool.max || 50, gw: s.pool.gw || h.gw, dns: s.pool.dns || h.dns }]; else h.pools = [];
  }
  /** What is stored with the drawing, so that a lab opens as it was left */
  state(n) {
    const d = this.dev(n.id); if (d.kind === 'hub') return { config: null, sim: { ...d.ap } }; if (!isHost(d)) { const c = running(this.net, d); const own = (n.sim && n.sim.ports) || configPorts(n.config), std = simPorts({ ...n, config: null, sim: { extra: (n.sim || {}).extra } }).map(p => p.name); return { config: c, sim: { startup: d.startup === c ? true : d.startup, ...(!n.type && own.some(p => !std.includes(p)) || (n.sim && n.sim.model) ? { ports: own } : {}), ...pt(n) } }; } const h = d.host, i = d.ifs[NIC], v = i.v6[0], p = h.pools[0], auto = h.mode === 'dhcp';
    return { config: null, sim: { os: (n.sim && n.sim.os) || 'linux', mode: h.mode, ip: auto ? null : i.ip, len: auto ? 0 : i.len, gw: auto ? null : h.gw, dns: auto ? null : h.dns, ip6: v ? v.ip : null, len6: v ? v.len : 0, gw6: h.gw6, svc: { ...h.svc }, records: h.records, pool: p ? { start: p.start, max: p.max } : null, ...(PCS(n.role) ? { nics: Object.values(d.ifs).filter(x => /^FastEthernet[1-9]$/.test(x.name)).map(x => ({ ip: x.dhcp ? null : x.ip, len: x.dhcp ? 0 : x.len, dhcp: !!x.dhcp, off: x.shutdown, ...((((n.sim || {}).nics || [])[+x.name.slice(12) - 1] || {}).fiber ? { fiber: true } : {}) })), off: i.shutdown, forward: !!h.forward } : {}), ...(RADIO(n) ? { wifi: { ...h.wifi } } : {}), ...(h.thing ? { thing: { ...h.thing } } : {}), ...(h.page !== h.page0 ? { page: h.page } : {}), ...(h.wlc ? { wlc: h.wlc } : {}), ...(Object.keys(h.files).length ? { files: { ...h.files } } : {}), ...(h.sys && h.sys.users.length ? { sys: h.sys } : {}), ...(h.flows && h.flows.length ? { flows: h.flows.map(f => ({ ...f })) } : {}), ...(h.fw.on || h.fw.ports.length || !h.fw.ping ? { fw: h.fw } : {}), ...(h.dot1x.on || h.dot1x.user ? { dot1x: h.dot1x } : {}), ...(h.aaa.key || h.aaa.users.length ? { aaa: h.aaa } : {}), ...(h.mailsrv.domain || h.mailsrv.users.length ? { mailsrv: h.mailsrv } : {}), ...(h.mail.addr ? { mail: h.mail } : {}), ...(h.jobs.length ? { jobs: h.jobs.slice(-30) } : {}), ...(h.texts.length ? { texts: h.texts.slice(-50) } : {}), ...(h.voip.on || h.voip.srv ? { voip: h.voip } : {}), ...(h.phone.dnd || h.phone.fwd ? { phone: h.phone } : {}), ...(h.rules.length ? { rules: h.rules.map(r => ({ ...r })) } : {}), ...pt(n) } };
  }
  /** Writes changed device settings into the drawing. An imported configuration stays untouched until something changes it. */
  collect(T) { let hit = false; if (this.env && T === this.T) { T.env = JSON.parse(JSON.stringify(this.env)); this.envKey = JSON.stringify(T.env); } for (const n of T.nodes) { if (!this.map.has(n.id)) continue; const st = this.state(n), k = JSON.stringify(st); if (k !== this.snap.get(n.id)) { this.snap.set(n.id, k); Object.assign(n, st); hit = true; } } return hit; }
  configure(id, sim) { const m = this.map.get(id); this.net.quietly(() => { for (const i of Object.values(m.d.ifs)) { i.ip = null; i.len = 0; i.v6 = []; } Object.assign(m.d.host, { gw: null, dns: null, gw6: null }); this.boot({ id, sim }, m); }); const got = m.d.host.mode === 'dhcp' ? this.net.dhcp(m.d, m.d.ifs[NIC]) : null; for (const i of Object.values(m.d.ifs)) if (i.dhcp && i.name !== NIC) this.net.dhcp(m.d, i); this.save(id); return got; }
  save() { this.settle(); if (this.T) this.tune(); this.onConfig(); this.onState(); }
  /** What devices do on their own once the network changes: ask for an address again, and phones sign in at the router. */
  settle() {
    this.net.post();
    const key = JSON.stringify([[...this.map.values()].map(({ d, mgr }) => [d.on, !!mgr, isIos(d) ? running(this.net, d) : d.host ? [d.host.mode, d.host.svc, d.host.pools.length, d.host.wifi, d.host.wlc, d.host.aaa, d.host.fw, d.host.voip, d.host.dot1x] : d.ap]), [...this.links.keys()], [...this.air].map(([k, v]) => k + v.ap)]); if (key === this.key) return; this.key = key; if (syncClocks(this.net)) this.net.changed();
    for (const { d } of this.map.values()) if (d.kind === 'switch' && d.on && authenticate(this.net, d)) { this.net.changed(); for (const { d: x } of this.map.values()) if (x.host && x.on && x.host.mode === 'dhcp' && x.ifs[NIC].link && [x.ifs[NIC].link.a.dev, x.ifs[NIC].link.b.dev].includes(d.id)) this.net.dhcp(x, x.ifs[NIC]); }
    for (const { d } of this.map.values()) if (isIos(d) && d.on) for (const i of Object.values(d.ifs)) if (i.dhcp && i.up && !i.ip) this.net.dhcp(d, i);
    for (const { d } of this.map.values()) if (isHost(d) && d.on) for (const i of Object.values(d.ifs)) { if ((i.name === NIC ? d.host.mode === 'dhcp' : i.dhcp) && i.up && (!i.ip || i.ip.startsWith('169.254.') || ((d.kind === 'ipphone' || (d.host.voip.on && !d.host.voip.srv)) && !d.host.tftp && !d.host.asked))) this.net.dhcp(d, i); }
    for (const { d } of this.map.values()) if (d.host && (d.kind === 'ipphone' || d.host.voip.on || d.host.number)) { const h = d.host, cme = d.kind === 'ipphone' ? h.tftp : h.voip.on && ((h.voip.srv && this.net.resolve(d, h.voip.srv)) || h.tftp); h.number = null; if (d.on && cme && d.ifs[NIC].up) { const r = this.net.tcp(d, cme, 2000, { mac: d.ifs[NIC].mac, dev: d.id }); if (r.res && r.res.number) { h.number = r.res.number; h.cme = cme; } } }
    this.automate(); this.control();
    for (const [id, c] of this.calls) { const d = this.dev(id); if (!d || !d.on || !d.host.number || !this.dev(c.other)) this.hang(id); }
  }
  /* ---------- Wi-Fi controller ---------- */
  /** An access point run by a controller is a small computer of its own: it gets an address and looks for the controller. */
  manager(n, m, free) {
    const want = (m.d.ap || n.sim || {}).mode === 'wlc'; if (!want && m.mgr) { this.net.remove(m.mgr.id); m.mgr = null; m.join = null; } if (!want || m.mgr) { if (m.mgr) { m.mgr.name = n.name; m.mgr.on = m.d.on; } return; }
    m.mgr = this.net.add('iot', n.name, 0, 0, m.d.on, n.id + ' management'); m.mgr.host.mode = 'dhcp'; const [x, port] = free(m.d); this.net.link(m.mgr, NIC, x, port); x.ifs[port].air = null;
  }
  /** Networks an access point offers right now */
  offers(a) { const m = this.map.get(a.id), w = m && m.d.ap ? m.d.ap : a.sim; if (w.mode !== 'wlc') return w.ssid ? [{ ssid: w.ssid, key: w.key || '', sec: w.key ? 'psk' : 'open', vlan: null }] : []; const c = m && m.join && this.net.get(m.join); return c && c.on && c.host ? c.host.wlc.wlans.filter(x => x.on) : []; }
  /** Access points register at the controller, and the controller asks the RADIUS server about users. A change makes the devices join again. */
  control() {
    const was = JSON.stringify([[...this.map.values()].map(m => m.join || 0), [...this.auth]]), aps = [...this.map.values()].filter(m => m.mgr);
    for (const m of aps) { const g = m.mgr, i = g.ifs[NIC]; m.join = null; if (!m.d.on || !i.up) continue; if (!i.ip || i.ip.startsWith('169.254.')) this.net.dhcp(g, i); if (!i.ip || i.ip.startsWith('169.254.')) continue; const to = IP.isV4(m.d.ap.wlc) ? m.d.ap.wlc : IP.bcast(i.ip, i.len), r = this.net.udp(g, to, 5246, { capwap: 'discover' }); if (r.data && r.data.wlc) m.join = r.data.wlc; }
    this.auth = new Set(); const wlcs = [...new Set(aps.map(m => m.join).filter(Boolean))].map(id => this.net.get(id)); for (const n of (this.T || { nodes: [] }).nodes) { const m = this.map.get(n.id), c = m && m.d.host && m.d.host.wifi; if (!c || !c.ssid || !c.user || !m.d.on) continue; for (const w of wlcs) if (w.host.wlc.wlans.some(x => x.on && x.sec === 'radius' && x.ssid === c.ssid)) { const r = ask(this.net, w, 'radius', w.host.wlc.radius, c.user, c.key || ''); if (r && r.ok) this.auth.add(n.id); } }
    const nets = JSON.stringify([...this.map].filter(([, m]) => m.role === 'ap').map(([id, m]) => [this.offers({ id }), m.d.ap && m.d.ap.channel])), other = this.nets !== undefined && nets !== this.nets; this.nets = nets;
    if ((other || was !== JSON.stringify([[...this.map.values()].map(m => m.join || 0), [...this.auth]])) && this.T && this.deep < 4) { this.deep++; try { this.sync(this.T); } finally { this.deep--; } }
  }
  /** What the controller's window shows */
  wlcView(id) { const me = this.dev(id); return { aps: [...this.map].filter(([, m]) => m.join === me.id).map(([k, m]) => ({ id: k, name: m.d.name, ip: m.mgr.ifs[NIC].ip, n: [...this.air.values()].filter(v => v.ap === k).length })), clients: [...this.air].filter(([, v]) => (this.map.get(v.ap) || {}).join === me.id).map(([k, v]) => { const d = this.dev(k); return { id: k, name: d.name, ip: d.ifs[NIC].ip, ssid: d.host.wifi.ssid, user: d.host.wifi.user || '', ap: this.dev(v.ap).name, vlan: v.vlan }; }) }; }
  apState(id) { const m = this.map.get(id); return !m.mgr ? null : { ip: m.mgr.ifs[NIC].ip, wlc: m.join ? this.net.get(m.join).name : null }; }
  askRadius(id, user, pass) { const d = this.dev(id); return ask(this.net, d, 'radius', d.host.wlc.radius, user, pass); }
  /** Changes one part of a computer's settings */
  host(id, v) { Object.assign(this.dev(id).host, v); if (v.flows) this.net.changed(); this.save(); }
  /* ---------- mail ---------- */
  sendMail(id, m) {
    const d = this.dev(id), a = d.host.mail, ip = a.srv && this.net.resolve(d, a.srv); if (!ip) return 'dns'; const mail = { from: a.addr, to: m.to, subj: m.subj, text: m.text }, r = this.net.tcp(d, ip, 25, { mail }); if (r.state !== 'open') return r.state; let x = r.res || {};
    if (x.relay) { const s = r.dev, to = this.net.resolve(s, x.relay), q = to && this.net.tcp(s, to, 25, { mail, relayed: true }); x = !to ? { err: 'nodomain' } : q.state === 'open' ? q.res || {} : { err: 'nodomain' }; } this.save(); return x.err || null;
  }
  inbox(id) { const d = this.dev(id), a = d.host.mail, ip = a.srv && this.net.resolve(d, a.srv); if (!ip) return { err: 'dns' }; const r = this.net.tcp(d, ip, 110, { pop: { user: a.addr.split('@')[0], pass: a.pass } }); return r.state !== 'open' ? { err: r.state } : r.res && r.res.list ? { list: r.res.list } : { err: 'login' }; }
  idOf(devId) { for (const [k, m] of this.map) if (m.d.id === devId) return k; return null; }
  /* ---------- phones ---------- */
  dial(id, number) {
    const d = this.dev(id), h = d.host, fail = err => { this.calls.set(id, { state: 'fail', number, err }); this.onState(); }; if (!h.number) return fail('unreg'); if (number === h.number) return fail('self'); const r = this.net.tcp(d, h.cme, 2000, { dial: number }); if (r.state !== 'open') return fail('unreg'); let to = r.res && r.res.to && this.idOf(r.res.to); const fwd = to && this.dev(to).host.phone.fwd; if (fwd && fwd !== h.number) { const q = this.net.tcp(d, h.cme, 2000, { dial: fwd }); to = q.res && q.res.to && this.idOf(q.res.to); } if (!to || !this.dev(to).on) return fail('nonum'); this.note(id, number, 'out'); if (this.dev(to).host.phone.dnd) return fail('busy'); const c = this.calls.get(to); if (c && c.state !== 'fail') return fail('busy');
    this.calls.set(id, { state: 'dial', other: to, number }); this.calls.set(to, { state: 'ring', other: id, number: h.number }); this.note(to, h.number, 'in'); this.onState();
  }
  /** Calls made and received, newest last. Kept until the page closes. */
  note(id, n, dir) { const l = this.hist.get(id) || []; l.push({ n, dir, t: Date.now() }); this.hist.set(id, l.slice(-30)); }
  phoneBook(id) { const h = this.dev(id).host, r = h.number && this.net.tcp(this.dev(id), h.cme, 2000, { book: true }); return r && r.res && r.res.book ? r.res.book.filter(x => x.n !== h.number).sort((a, b) => a.n.localeCompare(b.n)) : []; }
  /** A short message goes to the call manager, which knows where the other phone is */
  text(id, n, text) { const d = this.dev(id), h = d.host; if (!h.number) return 'unreg'; const r = this.net.tcp(d, h.cme, 2000, { dial: n }); if (r.state !== 'open') return 'unreg'; const to = r.res && r.res.to && this.get(r.res.to); if (!to || !to.on || !this.net.ping(d, to.ifs[NIC].ip, { count: 1 })[0].ok) return 'nonum'; const m = { text: text.slice(0, 500), t: Date.now() }; h.texts.push({ ...m, n, dir: 'out' }); to.host.texts.push({ ...m, n: h.number, dir: 'in' }); for (const x of [h, to.host]) x.texts = x.texts.slice(-50); this.save(); return null; }
  get(devId) { return this.net.get(devId); }
  /** Sends a page to a printer */
  print(id, to, name, text) { const d = this.dev(id), ip = this.net.resolve(d, to); if (!ip) return 'dns'; const r = this.net.tcp(d, ip, 9100, { print: { name: name.slice(0, 60), text: text.slice(0, 5000), from: d.name } }); this.save(); return r.state === 'open' ? null : r.state; }
  answer(id) { const c = this.calls.get(id); if (!c || c.state !== 'ring') return; const o = this.calls.get(c.other), a = this.dev(id), b = this.dev(c.other), voice = this.net.ping(a, b.ifs[NIC].ip, { count: 1 })[0].ok; for (const x of [c, o]) { x.state = 'talk'; x.voice = voice; } this.onState(); }
  hang(id) { const c = this.calls.get(id); this.calls.delete(id); if (c && c.other) this.calls.delete(c.other); this.onState(); }
  /* ---------- web and IoT ---------- */
  browse(id, url) { const m = /^\s*(?:(https?):\/\/)?([^\s/:]+)(?::(\d+))?(\/\S*)?/i.exec(url || ''), d = this.dev(id); if (!m) return { err: 'url' }; const ip = this.net.resolve(d, m[2]); if (!ip) return { err: 'dns' }; const port = +m[3] || (/^https$/i.test(m[1] || '') ? 443 : 80), r = this.net.tcp(d, ip, port, 'GET /'); if (r.res && r.res.vm) { const n = this.net.route(d, ip); return { wait: r.dev.vm.fetch(port, m[4], n && n.ifc.ip, m[2]).then(x => x ? { body: x.body } : { err: 'timeout' }) }; } return r.state === 'open' && r.res ? { body: r.res.body || '' } : { err: r.state }; }
  /** Things that can reach the same IoT server as this device. Both ways go over the simulated network. */
  things(id, server) { const d = this.dev(id), ip = this.net.resolve(d, server || ''); if (!ip) return { err: 'dns' }; const r = this.net.tcp(d, ip, 1883, 'list'); if (r.state !== 'open') return { err: r.state }; return { list: [...this.map].filter(([, m]) => m.d.kind === 'iot' && m.d.on && m.d.host.thing.server && this.net.resolve(m.d, m.d.host.thing.server) === ip && this.net.tcp(m.d, ip, 1883, 'hello').state === 'open').map(([k, m]) => ({ id: k, name: m.d.name, ...m.d.host.thing, value: this.shown(m.d.host.thing), on: sensed(m.d.host.thing, this.env) })) }; }
  glows(x) { return sensed(x, this.env); }
  shown(x) { return isNum(x.type) ? reading(x, this.env) : x.value; }
  /** One second of life in the surroundings. Returns whether anything visible changed. */
  tick() {
    if (!this.env || !this.env.on) return false; const all = [...this.map.values()].filter(m => m.d.kind === 'iot' && m.d.on).map(m => m.d.host.thing), look = () => JSON.stringify([all.map(x => [x.on, this.shown(x), sensed(x, this.env)])]), was = look(), on = all.filter(x => x.on && !isNum(x.type)); on.blinds = all.some(x => x.type === 'blind'); step(this.env, on); const states = JSON.stringify(all.map(x => x.on)); this.net.mute = true; try { this.automate(); } finally { this.net.mute = false; } if (states !== JSON.stringify(all.map(x => x.on))) this.save(); return was !== look();
  }
  thing(id, v) { Object.assign(this.dev(id).host.thing, v); this.automate(); this.save(); }
  serverOf(ip) { for (const [id, { d }] of this.map) if (d.host && d.host.svc.iot && d.on && Object.values(d.ifs).some(i => i.up && i.ip === ip)) return id; return null; }
  /** "If this, then that" on every IoT server. Only things that reach their server take part. */
  automate() {
    for (const { d } of this.map.values()) { if (!d.host || !d.on || !d.host.svc.iot || !(d.host.rules || []).length) continue; const ips = Object.values(d.ifs).filter(i => i.up && i.ip).map(i => i.ip), here = new Map(); const get = id => { if (!here.has(id)) { const x = this.dev(id), h = x && x.kind === 'iot' && x.on && x.host.thing; const ip = h && h.server && this.net.resolve(x, h.server); here.set(id, ip && ips.includes(ip) && this.net.tcp(x, ip, 1883, 'hello').state === 'open' ? h : null); } return here.get(id); };
      for (let pass = 0, moved = true; moved && pass < 5; pass++) { moved = false; for (const r of d.host.rules) { const a = get(r.when), b = get(r.then); if (!a || !b) continue; const lit = sensed(a, this.env), n = this.shown(a), yes = r.op === 'on' ? lit : r.op === 'off' ? !lit : r.op === 'gt' ? n > r.value : n < r.value, want = yes ? r.set : r.back ? !r.set : b.on; if (b.on !== want) { b.on = want; moved = true; } } } }
  }
  setRules(id, l) { this.dev(id).host.rules = l; this.automate(); this.save(); }
  wifi(id, w) { this.dev(id).host.wifi = w; this.save(); }
  ap(id, w) { this.dev(id).ap = w; this.save(); if (this.T) this.sync(this.T); }
  /** Networks a device can hear, strongest first, with signal strength from 1 to 4 */
  networks(id) { const me = this.T.nodes.find(n => n.id === id), out = new Map(); for (const [k, m] of this.map) if (m.role === 'ap' && m.d.on) for (const w of this.offers({ id: k })) { const a = this.T.nodes.find(n => n.id === k), q = me ? strength(this.T, a, me, m.d.ap, this.channelOf(k) || 1) : -40; if (q < EDGE) continue; const lines = bars(q), o = out.get(w.ssid); if (!o || o.bars < lines) out.set(w.ssid, { ssid: w.ssid, lock: w.sec !== 'open', bars: lines, dbm: Math.round(q), ch: this.channelOf(k), ...(w.sec === 'radius' ? { user: true } : {}) }); } return [...out.values()].sort((a, b) => b.bars - a.bars); }
  isUp(id) { const d = this.dev(id); return !!d && !!d.host && d.ifs[NIC].up; }
  power(id, on) { const d = this.dev(id); this.net.quietly(() => { if (on && isIos(d)) this.net.reset(d); d.on = on; if (this.map.get(id).mgr) this.map.get(id).mgr.on = on; if (!on) for (const s of [...this.shells]) if (s.home === id) s.end(); }); if (on && isIos(d) && d.startup) load(this.net, d, d.startup); if (on && isHost(d) && d.host.mode === 'dhcp') this.net.dhcp(d, d.ifs[NIC]); this.save(); }
  wipe(id) { const d = this.dev(id); if (!isIos(d)) return; d.startup = null; reload(this.net, d); this.save(); }
  unsaved(id) { const d = this.dev(id); return isIos(d) && d.on && d.startup !== running(this.net, d); }
  /** State of both cable ends: up, down, or block when spanning tree holds the port */
  linkState(id) { const l = this.links.get(id); return l ? [l.l.a, l.l.b].map(e => { const d = this.net.get(e.dev), i = d.ifs[e.if]; if (!i.up) return 'down'; const n = (i.po || i).name || i.name, v = Object.values(d.rt.stp).map(t => t.ports[n]).filter(Boolean); return v.length && v.every(p => p.state === 'BLK') ? 'block' : 'up'; }) : ['down', 'down']; }
  ports(id) { const d = this.dev(id); return Object.values(d.ifs).filter(i => i.kind !== 'svi' || !i.shutdown || i.ip).map(i => ({ name: i.name, short: short(i.name), state: i.shutdown ? 'off' : i.err ? 'down' : i.up ? 'up' : 'down', ip: i.ip ? `${i.ip}/${i.len}` : '', used: !!i.link })); }
  config(id) { return running(this.net, this.dev(id)); }
  /* ---------- capture ---------- */
  net4(id) { const l = this.links.get(id) || this.air.get(id); return l ? l.l.id : null; }
  capture(id, on) { const k = this.net4(id); if (!k) return; if (on) { const l = []; l.start = Date.now(); l.now = this.net.now; this.net.caps.set(k, l); } else this.net.caps.delete(k); }
  recording(id) { const k = this.net4(id); return !!k && this.net.caps.has(k); }
  captured(id) { const l = this.net.caps.get(this.net4(id)); return l ? l.filter(e => e.kind === 'hop').map(e => ({ ms: (e.t - l.now) / 4, t: l.start + (e.t - l.now) / 4, frame: e.frame, ...describe(e.frame) })) : null; }
  /** Where an event took place on the drawing, for the animation */
  place(e) { const id = x => { const k = x && this.idOf(x); if (k) return k; for (const [n, m] of this.map) if (m.mgr && m.mgr.id === x) return n; return null; }; const link = e.link && ([...this.links].find(([, l]) => l.l.id === e.link) || [])[0]; return { from: id(e.from), to: id(e.to), at: id(e.dev), link: link || null }; }
  /** One goal of an exercise. Returns whether it is reached. */
  check(k) {
    const by = n => { const x = [...this.map].find(([, m]) => m.d.name.toLowerCase() === String(n || '').toLowerCase()); return x && x[1].d; }, a = by(k.from); if (!a) return false; if (k.type === 'config') { const c = isIos(a) ? running(this.net, a) : JSON.stringify(a.host || {}); return c.toLowerCase().replace(/\s+/g, ' ').includes(String(k.text).toLowerCase().replace(/\s+/g, ' ').trim()); }
    const b = by(k.to), ip = b ? (Object.values(b.ifs).find(i => i.ip && i.up) || {}).ip : this.net.resolve(a, String(k.to || '')); const ok = !!ip && (k.type === 'web' ? this.net.tcp(a, ip, 80, 'GET /').state === 'open' : this.net.ping(a, ip, { count: 2 }).some(r => r.ok)); return ok === (k.want !== false);
  }
  packets(n = 300) { return this.net.log.slice(-n).map(e => ({ n: e.n, from: e.from ? this.net.get(e.from)?.name : e.dev ? this.net.get(e.dev)?.name : '', to: e.to ? this.net.get(e.to)?.name : '', drop: e.kind !== 'hop', ...(e.kind === 'hop' ? { ...describe(e.frame), vlan: e.frame.vlan } : { proto: '', src: '', dst: '', info: e.info }) })); }
  shell(id, os, write, onEnd, size) { return new Shell(this, id, os, write, onEnd, size); }
}

/** Line editor on top of the command interpreters: history, cursor keys, Tab, "?", passwords and remote logins. */
class Shell {
  constructor(sim, id, os, write, onEnd, size = () => [80, 14]) { Object.assign(this, { sim, home: id, os, size, write: s => write(s.replace(/\r?\n/g, '\r\n')), onEnd, line: '', pos: 0, h: -1, stack: [] }); sim.shells.add(this); this.open(sim.dev(id), {}); }
  get top() { return this.stack.at(-1); }
  open(d, o) { const s = d.host ? d.kind === 'wlc' ? new WlcSession(this.sim.net, d) : new HostShell(this.sim.net, d, this.os) : new Session(this.sim.net, d, o); this.stack.push(s); if (this.stack.length === 1 && !d.host) this.write(`${d.name} console. Simulated device, ${d.asa ? 'Cisco ASA style commands. The enable password is empty: press Enter' : 'Cisco-style commands'}. Press ? for help.\n\n`); this.write(s.hello || ''); if (s.done) return this.pop(); this.draw(); }
  pop() { const s = this.stack.pop(); if (this.stack.length) { this.write(`\n[Connection to ${s.d.name} closed]\n`); this.draw(); } else { this.open(this.sim.dev(this.home), {}); } }
  end() { this.sim.shells.delete(this); if (this.raw) { const c = this.raw.c; this.raw = null; c.end(); } this.onEnd(); }
  /** A connection to a program on a real Linux. Keys go there, and what comes back is shown. */
  wire({ dev, port, from }) {
    const c = dev.vm.open(port, from), tel = port === 23, dec = new TextDecoder(); let esc = []; this.raw = { c, tel }; c.on = {
      data: b => { if (!tel) return this.write(dec.decode(Uint8Array.from(b), { stream: true })); const out = []; for (const x of b) { if (!esc.length) { if (x === 255) esc.push(x); else if (x) out.push(x); continue; } esc.push(x); if (esc[1] === 250) { if (x === 240) esc = []; } else if (esc.length === 2 && (x < 251 || x === 255)) esc = []; else if (esc.length === 3) { const [, k, o] = esc; if (k === 253) c.send([255, 252, o]); else if (k === 251) c.send([255, o === 1 || o === 3 ? 253 : 254, o]); esc = []; } } if (out.length) this.write(dec.decode(Uint8Array.from(out), { stream: true })); },
      close: () => { if (!this.raw) return; this.raw = null; this.write(`\n[Connection to ${dev.name} closed]\n`); if (this.sim.shells.has(this)) this.draw(); } };
  }
  draw() { const s = this.top; this.line = ''; this.pos = 0; this.h = -1; this.write(s.prompt()); }
  redraw() { const s = this.top; this.write(`\r\x1b[K${s.prompt().split('\n').pop()}${s.secret ? '' : this.line}`); const b = this.line.length - this.pos; if (b && !s.secret) this.write(`\x1b[${b}D`); }
  notice(m) { if (this.busy) return this.write(m + '\n'); const l = this.line, p = this.pos; this.write(`\r\x1b[K${m}\n`); this.line = l; this.pos = p; this.redraw(); }
  recall(k) { const H = this.top.history; if (this.top.wait || !H.length) return; this.h = this.h < 0 ? (k < 0 ? H.length - 1 : -1) : this.h + k; if (this.h >= H.length || this.h < 0) { this.h = this.h < 0 && k < 0 ? 0 : -1; } this.line = this.h < 0 ? '' : H[this.h]; this.pos = this.line.length; this.redraw(); }
  enter() { this.busy = true; try { this.run(); } finally { this.busy = false; } }
  run() {
    const s = this.top, l = this.line; this.write('\n'); let out; try { out = s.exec(l); } catch (e) { console.error(e); out = '% Internal error in the simulator.'; } if (s.clear) { s.clear = false; this.write('\x1b[2J\x1b[H'); } if (out) this.write(out + '\n'); this.line = ''; this.pos = 0; if (s.raw) { const r = s.raw; s.raw = null; this.sim.save(); return this.wire(r); } if (s.later) { const p = s.later; s.later = null; this.hold = true; this.sim.save(); return void p.then(t => { this.hold = false; if (!this.sim.shells.has(this)) return; if (t) this.write(t + '\n'); this.draw(); }); } if (s.push) { const p = s.push; s.push = null; this.sim.save(); return this.open(p.dev, { remote: true, user: p.user }); } this.sim.save(); if (!this.sim.shells.has(this)) return; if (s.tui) { s.tui.size = this.size; return this.write(s.tui.draw()); } if (s.gui) { const g = s.gui; s.gui = null; this.draw(); return this.sim.onGui(this.home, g); } if (s.done) return this.pop(); this.draw();
  }
  input(data) {
    if (this.hold) return; if (this.raw) { const { c, tel } = this.raw; if (data.includes('\x1d')) { c.on.close(); return c.end(); } if (!tel) { data = data.replace(/\r/g, '\n'); this.write(data); } return c.send(new TextEncoder().encode(data)); }
    const m = this.top.tui; if (m) { for (const k of data.match(/\x1b\[[A-Z]|[\s\S]/g) || []) { m.key(k); if (m.done) break; } if (m.done) { this.top.tui = null; this.write('\x1b[0m\x1b[2J\x1b[H\x1b[?25h'); this.sim.save(); return this.draw(); } this.sim.save(); return this.write(m.draw()); }
    const seq = { '\x1b[A': () => this.recall(-1), '\x1b[B': () => this.recall(1), '\x1b[C': () => { if (this.pos < this.line.length) { this.pos++; this.redraw(); } }, '\x1b[D': () => { if (this.pos) { this.pos--; this.redraw(); } }, '\x1b[H': () => { this.pos = 0; this.redraw(); }, '\x1b[F': () => { this.pos = this.line.length; this.redraw(); }, '\x1b[3~': () => { this.line = this.line.slice(0, this.pos) + this.line.slice(this.pos + 1); this.redraw(); } };
    if (seq[data]) return seq[data](); data = data.replace(/\x1b\[20[01]~/g, ''); if (data[0] === '\x1b') return; data = data.replace(/\r\n/g, '\r').replace(/\n/g, '\r'); const pasted = data.length > 1;
    for (const c of data) {
      if (!this.sim.shells.has(this)) return; const s = this.top;
      if (c === '\r') this.enter(); else if (c === '\x7f' || c === '\b') { if (this.pos) { this.line = this.line.slice(0, this.pos - 1) + this.line.slice(this.pos); this.pos--; this.redraw(); } } else if (c === '\x03') { this.write('^C\n'); if (s.wait) s.wait = null; else if (s.mode && !['user', 'priv'].includes(s.mode)) { s.mode = 'priv'; s.ctx = {}; } this.draw(); } else if (c === '\x1a') { if (s.mode && !['user', 'priv'].includes(s.mode)) { s.mode = 'priv'; s.ctx = {}; this.write('^Z\n'); this.draw(); } } else if (c === '\x01') { this.pos = 0; this.redraw(); } else if (c === '\x05') { this.pos = this.line.length; this.redraw(); } else if (c === '\x15') { this.line = this.line.slice(this.pos); this.pos = 0; this.redraw(); } else if (c === '\x17') { const k = this.line.slice(0, this.pos).replace(/\S+\s*$/, ''); this.line = k + this.line.slice(this.pos); this.pos = k.length; this.redraw(); } else if (c === '\x0c') { this.write('\x1b[2J\x1b[H'); this.redraw(); }
      else if (c === '\t') { if (!pasted) { this.line = s.complete(this.line); this.pos = this.line.length; this.redraw(); } } else if (c === '?' && !pasted && !s.wait && s.help(this.line) !== null && !/^\s*(banner|description|do\s+ping)/i.test(this.line)) { this.write(`?\n${s.help(this.line)}\n`); this.redraw(); }
      else if (c >= ' ') { this.line = this.line.slice(0, this.pos) + c + this.line.slice(this.pos); this.pos++; if (s.secret) continue; if (this.pos === this.line.length) this.write(c); else this.redraw(); }
    }
  }
}
