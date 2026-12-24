/** Keeps the simulated network equal to the drawing, and gives every device a terminal. */
import { Net, IP, KINDS, isHost, describe, short } from './engine.js';
import { Session, running, load, reload, ifName } from './ios.js';
import { HostShell } from './host.js';
export { IP };
export const HOST = role => role === 'pc' || role === 'server';
const KIND = { router: 'router', firewall: 'router', switch: 'switch', server: 'server', pc: 'pc' }, NIC = 'FastEthernet0';
/** The ports a drawn device has here: { id, kind, name }. Ids are the ones the drawing uses, so labs from EVE-NG, GNS3 and CML keep their cabling. */
export function simPorts(n, links = []) {
  const out = [], add = (id, name, kind = 'ethernet') => out.push({ id, kind, name }), count = Math.max(4, Math.min(32, n.ethernet || 4));
  if (HOST(n.role)) add(0, n.sim && n.sim.os === 'windows' ? 'Ethernet0' : 'eth0');
  else if (n.type === 'iol') { const e = n.ethernet ?? 1; for (let g = 0; g < e + (n.serial || 0); g++) for (let p = 0; p < 4; p++) add(g + p * 16, `${g < e ? 'Ethernet' : 'Serial'}${g}/${p}`, g < e ? 'ethernet' : 'serial'); }
  else if (n.type === 'dynamips') { add(0, 'FastEthernet0/0'); add(1, 'FastEthernet0/1'); }
  else if (n.role === 'switch') { if (!n.type) KINDS.switch.ports.forEach(([p], i) => add(i, p)); else for (let i = 0; i < count; i++) add(i, `GigabitEthernet${i >> 2}/${i & 3}`); }
  else for (let i = 0; i < count; i++) add(i, 'GigabitEthernet0/' + i);
  const own = (n.sim && n.sim.ports) || configPorts(n.config); if (!HOST(n.role) && !n.type && own.length && ((n.sim && n.sim.model) || own.some(p => !out.some(o => o.name === p)))) { out.length = 0; let i = 0; for (const p of own) if (!/^Serial/.test(p)) add(i++, p); for (const p of own) if (/^Serial/.test(p)) add(i++, p, 'serial'); }
  for (const l of links) for (const e of [l.a, l.b]) if (e.node === n.id && !out.some(p => p.id === e.port && p.kind === l.kind)) add(e.port, HOST(n.role) ? 'eth' + e.port : l.kind === 'serial' ? `Serial${e.port >> 4}/${e.port % 16}` : n.type === 'dynamips' ? `FastEthernet${e.port >> 4}/${e.port % 16}` : `GigabitEthernet${n.role === 'switch' ? 1 : 0}/${e.port}`, l.kind);
  return out;
}
/** Physical ports named in a configuration, so that a lab from a program with other port names keeps them */
function configPorts(c) {
  const out = new Set(); for (const m of String(c || '').matchAll(/^\s*int\w* +(?:range +)?([a-z]+ *\d.*)$/gmi)) for (const p of m[1].split(',')) { const q = /^\s*([a-z]+ *(?:\d+\/)+)(\d+)(?:\.\d+)?\s*(?:- *(?:[a-z]+ *(?:\d+\/)+)?(\d+))?\s*$/i.exec(p); if (q) for (let i = +q[2]; i <= Math.min(+(q[3] || q[2]), +q[2] + 63); i++) { const f = ifName(q[1].replace(/\s/g, '') + i); if (f && /^(Gig|Fast|Eth|Ser)/.test(f)) out.add(f); } }
  return [...out].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, 64);
}
const pt = n => n.sim && n.sim.model ? { model: n.sim.model, ...(n.sim.modules ? { modules: n.sim.modules } : {}) } : {}; // Packet Tracer model, kept for the way back
/** Address settings inside a VPCS or Linux start script */
export function hostScript(text) {
  const g = r => (r.exec(text) || [])[1], c = g(/^\s*(?:ip|ip addr(?:ess)? add|ifconfig eth0)\s+(\d+\.\d+\.\d+\.\d+\/\d+)/m), m = /^\s*ifconfig eth0 (?:up )?(\d+\.\d+\.\d+\.\d+) netmask (\S+)/m.exec(text); if (/^\s*(ip dhcp|dhcp|dhclient|udhcpc)\b/m.test(text)) return { mode: 'dhcp' }; if (!c && !m) return {};
  const [ip, len] = c ? c.split('/') : [m[1], IP.maskLen(m[2])]; return { ip, len: +len, gw: g(/^\s*ip \d+\.\d+\.\d+\.\d+\/\d+\s+(\d+\.\d+\.\d+\.\d+)/m) || g(/^\s*(?:ip route add (?:default|0\.0\.0\.0\/0) via|route add default gw)\s+(\d+\.\d+\.\d+\.\d+)/m), dns: g(/^\s*(?:ip dns|echo "?nameserver)\s+(\d+\.\d+\.\d+\.\d+)/m) };
}

export class Sim {
  constructor(onConfig, onState) { Object.assign(this, { net: new Net(), map: new Map(), links: new Map(), onConfig, onState, shells: new Set(), warned: new Map(), snap: new Map() }); this.net.onSyslog = (d, m) => { for (const s of this.shells) if (s.top.d === d && !s.top.remote && !d.host) s.notice(m); }; }
  dev(id) { const m = this.map.get(id); return m && m.d; }
  sync(T) {
    const fresh = []; this.net.quietly(() => {
      const ids = new Set([...T.nodes, ...T.nets].map(o => o.id)); for (const [id, m] of this.map) if (!ids.has(id) || m.role !== (T.nodes.find(n => n.id === id) || { role: 'net' }).role) { this.net.remove(m.d.id); this.map.delete(id); for (const [k, l] of this.links) if (l.a === id || l.b === id) this.links.delete(k); for (const s of [...this.shells]) if (s.home === id) s.end(); }
      for (const n of T.nodes) { let m = this.map.get(n.id); if (!m) { const d = this.net.add(KIND[n.role], n.name); m = { d, role: n.role }; this.map.set(n.id, m); fresh.push([n, m]); } m.d.name = n.name; if (isHost(m.d)) continue; const want = simPorts(n, T.links); if (fresh.length && fresh.at(-1)[1] === m) for (const i of Object.values(m.d.ifs)) if (i.kind === 'eth' && !want.some(p => p.name === i.name)) delete m.d.ifs[i.name];
        for (const p of want) if (!m.d.ifs[p.name]) { const i = this.net.makeIf(m.d, p.name, p.kind === 'serial' ? 'serial' : 'eth'); if (m.d.kind === 'switch') i.l2 = p.kind !== 'serial'; else i.shutdown = true; } }
      for (const o of T.nets) if (!this.map.has(o.id)) this.map.set(o.id, { d: this.net.add('hub', o.name), role: 'net' });
      const sig = l => JSON.stringify([l.a, l.b]), live = new Map(T.links.map(l => [l.id, l])); for (const [k, v] of this.links) if (!live.has(k) || v.sig !== sig(live.get(k))) { this.net.unlink(v.l.id, true); this.links.delete(k); }
      for (const l of T.links) { if (this.links.has(l.id)) continue; const end = e => { const id = e.node ?? e.net, d = this.dev(id); if (!d) return null; if (e.net !== undefined) { let i = Object.values(d.ifs).find(i => !i.link); if (!i) i = this.net.makeIf(d, 'Port' + Object.keys(d.ifs).length, 'eth'); return [d, i.name]; } const n = T.nodes.find(n => n.id === id), p = HOST(n.role) ? NIC : (simPorts(n, T.links).find(p => p.id === e.port && p.kind === l.kind) || {}).name; return p && d.ifs[p] && !d.ifs[p].link ? [d, p] : null; }, a = end(l.a), b = end(l.b); if (a && b && a[0] !== b[0]) this.links.set(l.id, { l: this.net.link(...a, ...b), sig: sig(l), a: l.a.node ?? l.a.net, b: l.b.node ?? l.b.net }); }
      for (const [n, m] of fresh) this.boot(n, m);
    });
    for (const [n, m] of fresh) if (isHost(m.d) && m.d.host.mode === 'dhcp') this.net.dhcp(m.d, m.d.ifs[NIC]); else if (!isHost(m.d)) for (const i of Object.values(m.d.ifs)) if (i.dhcp && i.up) this.net.dhcp(m.d, i);
    for (const [n] of fresh) this.snap.set(n.id, JSON.stringify(this.state(n))); this.onState();
  }
  boot(n, m) {
    const d = m.d, s = n.sim || (isHost(m.d) && n.config ? hostScript(n.config) : {}); if (!isHost(d)) { d.startup = s.startup === null ? null : typeof s.startup === 'string' ? s.startup : n.config || null; const bad = n.config ? load(this.net, d, n.config) : []; if (bad.length) this.warned.set(n.id, bad); else this.warned.delete(n.id); return; }
    const h = d.host, i = d.ifs[NIC]; h.mode = s.mode === 'dhcp' ? 'dhcp' : 'static'; if (h.mode === 'static' && IP.isV4(s.ip) && s.len > 0 && s.len <= 32) { i.ip = s.ip; i.len = s.len; } if (IP.isV4(s.gw)) h.gw = s.gw; if (IP.isV4(s.dns)) h.dns = s.dns; if (IP.isV6(s.ip6)) { i.v6 = [{ ip: IP.canon(s.ip6), len: s.len6 || 64 }]; i.v6on = true; } if (IP.isV6(s.gw6)) h.gw6 = IP.canon(s.gw6);
    h.svc = { http: d.kind === 'server', dns: false, dhcp: false, ...(s.svc || {}) }; h.records = (s.records || []).filter(r => r.name && IP.isV4(r.ip)); if (s.pool && IP.isV4(s.pool.start) && i.ip) h.pools = [{ name: 'lan', net: IP.netOf(i.ip, i.len), len: i.len, start: s.pool.start, max: s.pool.max || 50, gw: s.pool.gw || h.gw, dns: s.pool.dns || h.dns }]; else h.pools = [];
  }
  /** What is stored with the drawing, so that a lab opens as it was left */
  state(n) {
    const d = this.dev(n.id); if (!isHost(d)) { const c = running(this.net, d); const own = (n.sim && n.sim.ports) || configPorts(n.config), std = simPorts({ ...n, config: null, sim: null }).map(p => p.name); return { config: c, sim: { startup: d.startup === c ? true : d.startup, ...(!n.type && own.some(p => !std.includes(p)) || (n.sim && n.sim.model) ? { ports: own } : {}), ...pt(n) } }; } const h = d.host, i = d.ifs[NIC], v = i.v6[0], p = h.pools[0], auto = h.mode === 'dhcp';
    return { config: null, sim: { os: (n.sim && n.sim.os) || 'linux', mode: h.mode, ip: auto ? null : i.ip, len: auto ? 0 : i.len, gw: auto ? null : h.gw, dns: auto ? null : h.dns, ip6: v ? v.ip : null, len6: v ? v.len : 0, gw6: h.gw6, svc: { ...h.svc }, records: h.records, pool: p ? { start: p.start, max: p.max } : null, ...pt(n) } };
  }
  /** Writes changed device settings into the drawing. An imported configuration stays untouched until something changes it. */
  collect(T) { let hit = false; for (const n of T.nodes) { if (!this.map.has(n.id)) continue; const st = this.state(n), k = JSON.stringify(st); if (k !== this.snap.get(n.id)) { this.snap.set(n.id, k); Object.assign(n, st); hit = true; } } return hit; }
  configure(id, sim) { const m = this.map.get(id); this.net.quietly(() => { const i = m.d.ifs[NIC]; i.ip = null; i.len = 0; i.v6 = []; Object.assign(m.d.host, { gw: null, dns: null, gw6: null }); this.boot({ id, sim }, m); }); const got = m.d.host.mode === 'dhcp' ? this.net.dhcp(m.d, m.d.ifs[NIC]) : null; this.save(id); return got; }
  save() { this.onConfig(); this.onState(); }
  power(id, on) { const d = this.dev(id); this.net.quietly(() => { if (on && !isHost(d)) this.net.reset(d); d.on = on; if (!on) for (const s of [...this.shells]) if (s.home === id) s.end(); }); if (on && !isHost(d) && d.startup) load(this.net, d, d.startup); if (on && isHost(d) && d.host.mode === 'dhcp') this.net.dhcp(d, d.ifs[NIC]); this.save(); }
  wipe(id) { const d = this.dev(id); if (isHost(d)) return; d.startup = null; reload(this.net, d); this.save(); }
  unsaved(id) { const d = this.dev(id); return !isHost(d) && d.on && d.startup !== running(this.net, d); }
  /** State of both cable ends: up, down, or block when spanning tree holds the port */
  linkState(id) { const l = this.links.get(id); return l ? [l.l.a, l.l.b].map(e => { const d = this.net.get(e.dev), i = d.ifs[e.if]; if (!i.up) return 'down'; const n = (i.po || i).name || i.name, v = Object.values(d.rt.stp).map(t => t.ports[n]).filter(Boolean); return v.length && v.every(p => p.state === 'BLK') ? 'block' : 'up'; }) : ['down', 'down']; }
  ports(id) { const d = this.dev(id); return Object.values(d.ifs).filter(i => i.kind !== 'svi' || !i.shutdown || i.ip).map(i => ({ name: i.name, short: short(i.name), state: i.shutdown ? 'off' : i.err ? 'down' : i.up ? 'up' : 'down', ip: i.ip ? `${i.ip}/${i.len}` : '', used: !!i.link })); }
  config(id) { return running(this.net, this.dev(id)); }
  packets(n = 300) { return this.net.log.slice(-n).map(e => ({ n: e.n, from: e.from ? this.net.get(e.from)?.name : e.dev ? this.net.get(e.dev)?.name : '', to: e.to ? this.net.get(e.to)?.name : '', drop: e.kind !== 'hop', ...(e.kind === 'hop' ? { ...describe(e.frame), vlan: e.frame.vlan } : { proto: '', src: '', dst: '', info: e.info }) })); }
  shell(id, os, write, onEnd) { return new Shell(this, id, os, write, onEnd); }
}

/** Line editor on top of the command interpreters: history, cursor keys, Tab, "?", passwords and remote logins. */
class Shell {
  constructor(sim, id, os, write, onEnd) { Object.assign(this, { sim, home: id, os, write: s => write(s.replace(/\r?\n/g, '\r\n')), onEnd, line: '', pos: 0, h: -1, stack: [] }); sim.shells.add(this); this.open(sim.dev(id), {}); }
  get top() { return this.stack.at(-1); }
  open(d, o) { const s = d.host ? new HostShell(this.sim.net, d, this.os) : new Session(this.sim.net, d, o); this.stack.push(s); if (this.stack.length === 1 && !d.host) this.write(`${d.name} console. Simulated device, Cisco-style commands. Press ? for help.\n\n`); this.write(s.hello || ''); if (s.done) return this.pop(); this.draw(); }
  pop() { const s = this.stack.pop(); if (this.stack.length) { this.write(`\n[Connection to ${s.d.name} closed]\n`); this.draw(); } else { this.open(this.sim.dev(this.home), {}); } }
  end() { this.sim.shells.delete(this); this.onEnd(); }
  draw() { const s = this.top; this.line = ''; this.pos = 0; this.h = -1; this.write(s.prompt()); }
  redraw() { const s = this.top; this.write(`\r\x1b[K${s.prompt().split('\n').pop()}${s.secret ? '' : this.line}`); const b = this.line.length - this.pos; if (b && !s.secret) this.write(`\x1b[${b}D`); }
  notice(m) { const l = this.line, p = this.pos; this.write(`\r\x1b[K${m}\n`); this.line = l; this.pos = p; this.redraw(); }
  recall(k) { const H = this.top.history; if (this.top.wait || !H.length) return; this.h = this.h < 0 ? (k < 0 ? H.length - 1 : -1) : this.h + k; if (this.h >= H.length || this.h < 0) { this.h = this.h < 0 && k < 0 ? 0 : -1; } this.line = this.h < 0 ? '' : H[this.h]; this.pos = this.line.length; this.redraw(); }
  enter() {
    const s = this.top, l = this.line; this.write('\n'); let out; try { out = s.exec(l); } catch (e) { console.error(e); out = '% Internal error in the simulator.'; } if (s.clear) { s.clear = false; this.write('\x1b[2J\x1b[H'); } if (out) this.write(out + '\n'); this.line = ''; this.pos = 0; if (s.push) { const p = s.push; s.push = null; this.sim.save(); return this.open(p.dev, { remote: true, user: p.user }); } this.sim.save(); if (!this.sim.shells.has(this)) return; if (s.done) return this.pop(); this.draw();
  }
  input(data) {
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
