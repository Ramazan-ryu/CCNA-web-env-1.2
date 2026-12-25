/* NetLab engine: a frame-level network simulator.
 * Data plane: every frame hops link by link (switching, ARP/ND, routing, NAT, ACL, DHCP, DNS, TCP).
 * Control plane: STP, EtherChannel, DTP, OSPF, HSRP are recomputed after each change. */

/* ---------- addresses ---------- */
const V4RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
const isV4 = s => { const m = V4RE.exec(s || ''); return !!m && m.slice(1).every(o => +o <= 255); };
function v6big(s) {
  if (!s || !/^[0-9a-f:]+$/i.test(s) || !s.includes(':') || /:::/.test(s)) return null;
  const halves = s.split('::'); if (halves.length > 2) return null;
  const a = halves[0] ? halves[0].split(':') : [], b = halves.length > 1 && halves[1] ? halves[1].split(':') : [];
  const n = a.length + b.length;
  if (halves.length === 1 ? n !== 8 : n > 7) return null;
  const all = [...a, ...Array(8 - n).fill('0'), ...b];
  let r = 0n;
  for (const h of all) { if (!/^[0-9a-f]{1,4}$/i.test(h)) return null; r = (r << 16n) | BigInt('0x' + h); }
  return r;
}
const isV6 = s => v6big(s) !== null;
const fam = s => s.includes(':') ? 6 : 4;
const cache = new Map();
function big(s) {
  let v = cache.get(s);
  if (v === undefined) {
    v = isV4(s) ? s.split('.').reduce((a, o) => (a << 8n) | BigInt(+o), 0n) : v6big(s);
    if (cache.size > 5000) cache.clear();
    cache.set(s, v);
  }
  return v;
}
function str(n, f) {
  if (f === 4) return [24n, 16n, 8n, 0n].map(k => Number((n >> k) & 255n)).join('.');
  const h = []; for (let i = 7n; i >= 0n; i--) h.push(((n >> (i * 16n)) & 0xffffn).toString(16).toUpperCase());
  let best = [-1, 0];
  for (let i = 0; i < 8; i++) { let j = i; while (j < 8 && h[j] === '0') j++; if (j - i > best[1] && j - i > 1) best = [i, j - i]; }
  if (best[0] < 0) return h.join(':');
  return h.slice(0, best[0]).join(':') + '::' + h.slice(best[0] + best[1]).join(':');
}
const bits = f => f === 4 ? 32 : 128;
const canon = s => str(big(s), fam(s));
const hostBits = (len, f) => (1n << BigInt(bits(f) - len)) - 1n;
const netOf = (ip, len) => { const f = fam(ip), b = big(ip); return str(b & ~hostBits(len, f) , f); };
const inNet = (ip, net, len) => fam(ip) === fam(net) && (big(ip) >> BigInt(bits(fam(ip)) - len)) === (big(net) >> BigInt(bits(fam(net)) - len));
const bcast = (ip, len) => str(big(ip) | hostBits(len, 4), 4);
const mask = len => str(0xffffffffn & ~hostBits(len, 4), 4);
const wild = len => str(hostBits(len, 4), 4);
function maskLen(m) { if (!isV4(m)) return null; const b = big(m).toString(2).padStart(32, '0'); return /^1*0*$/.test(b) ? b.replace(/0/g, '').length : null; }
const cmpIp = (a, b) => { const x = big(a), y = big(b); return x < y ? -1 : x > y ? 1 : 0; };
const wildMatch = (ip, base, w) => ((big(ip) ^ big(base)) & ~big(w) & 0xffffffffn) === 0n;
const IP = { isV4, isV6, fam, big, str, canon, netOf, inNet, bcast, mask, wild, maskLen, cmp: cmpIp, wildMatch, bits };

/* ---------- hardware ---------- */
const range = (n, f) => Array.from({ length: n }, (_, i) => f(i));
const KINDS = {
  router:   { label: 'Router', prefix: 'R', ports: range(4, i => ['GigabitEthernet0/' + i, 'eth']) },
  switch:   { label: 'Switch', prefix: 'S', ports: [...range(24, i => ['FastEthernet0/' + (i + 1), 'eth']), ...range(2, i => ['GigabitEthernet0/' + (i + 1), 'eth'])] },
  l3switch: { label: 'Multilayer switch', prefix: 'MLS', ports: range(24, i => ['GigabitEthernet1/0/' + (i + 1), 'eth']) },
  pc:       { label: 'PC', prefix: 'PC', ports: [['FastEthernet0', 'eth']] },
  laptop:   { label: 'Laptop', prefix: 'Laptop', ports: [['FastEthernet0', 'eth']] },
  server:   { label: 'Server', prefix: 'Server', ports: [['FastEthernet0', 'eth']] },
  phone:    { label: 'Smartphone', prefix: 'Phone', ports: [['FastEthernet0', 'eth']] },
  iot:      { label: 'IoT device', prefix: 'Thing', ports: [['FastEthernet0', 'eth']] },
  printer:  { label: 'Printer', prefix: 'PRN', ports: [['FastEthernet0', 'eth']] },
  wlc:      { label: 'Wi-Fi controller', prefix: 'WLC', ports: [['FastEthernet0', 'eth']] },
  ipphone:  { label: 'IP phone', prefix: 'IPPhone', ports: [['FastEthernet0', 'eth'], ['PC', 'eth']] },
  hub:      { label: 'Hub', prefix: 'Hub', ports: range(8, i => ['Port' + i, 'eth']) },
};
const HOSTS = ['wlc', 'printer', 'pc', 'laptop', 'server', 'phone', 'iot', 'ipphone'], isHost = d => HOSTS.includes(d.kind);
const SERVE = { 123: 1, 161: 1, 162: 1, 53: 1, 67: 0, 69: 1, 514: 1, 1812: 1, 5246: 1 }; // UDP services a computer can offer
const isSwitch = d => d.kind === 'switch' || d.kind === 'l3switch';
const isIos = d => d.kind === 'router' || isSwitch(d);
const short = n => n.replace('Tunnel', 'Tu').replace('Management', 'Ma').replace('TenGigabitEthernet', 'Te').replace('GigabitEthernet', 'Gi').replace('FastEthernet', 'Fa').replace('Ethernet', 'Et').replace('Serial', 'Se').replace('Loopback', 'Lo').replace('Vlan', 'Vl').replace('Port-channel', 'Po');
const BCAST = 'ffff.ffff.ffff';
const BW = i => i.kind === 'serial' ? 1544 : i.name.startsWith('Ten') ? 10000000 : i.name.startsWith('Fast') ? 100000 : i.kind === 'loop' ? 8000000 : i.kind === 'tun' ? 100 : 1000000;

const newSw = () => ({ mode: 'dynamic auto', access: 1, native: 1, allowed: null, nonegotiate: false, voice: null, portfast: false, bpduguard: false, stpCost: null,
  ps: { on: false, max: 1, violation: 'shutdown', sticky: false, macs: [], count: 0 } });
const newConf = kind => ({
  hostname: null, ipRouting: kind === 'router', v6Routing: false, vlans: { 1: { name: 'default' } }, statics: [], ospf: {}, acls: {},
  nat: { statics: [], pools: {}, rules: [] }, dhcp: { pools: {}, excluded: [] }, users: {}, enableSecret: null, enablePassword: null,
  lines: { con: {}, vty: {} }, banner: null, domain: null, domainLookup: true, rsa: 0, sshVersion: null, stp: { mode: 'pvst', prio: {}, off: {}, pfDefault: false, guardDefault: false },
  gateway: null, nameServers: [], cdp: true, lldp: false, passEnc: false, misc: [], cme: { on: false, src: null, maxE: 0, maxDn: 0, auto: [], dns: {}, phones: {} }, inspect: {},
});
const newRt = () => ({ mac: new Map(), arp: new Map(), nat: [], bind: new Map(), rib: [], stp: {}, ospf: {}, hsrp: {}, pend: new Map(), reg: new Map(), sess: new Map(), snoop: new Map(), fwlog: [], log: [], bootAt: Date.now() });

/** Where packets for nowhere go: a route to Null0 drops them */
const NULL0 = { name: 'Null0', kind: 'null', up: true, ip: null, v6: [], members: [], hsrp: {} };
/** Parts that live in other files (routing.js, vpn.js, asa.js) put themselves here */
export const HOOK = { igp: [], bgp: null, tunnels: null, far: null, wrap: null, unwrap: null, ike: null, clear: null, asa: null, mac: null, load: null, mark: null, queue: null, udp: {}, trap: null };
class Net {
  constructor() {
    this.devs = new Map(); this.links = []; this.notes = []; this.log = []; this.queue = [];
    this.now = 0; this.seq = 0; this.ids = 0; this.macs = 0; this.waiters = []; this.maxLog = 3000; this.caps = new Map(); this.rand = Math.random; this.lag = 0; this.lossy = false; this.storm = false;
    this.outbox = []; this.onSyslog = null; this.onChange = null; this.sig = ''; this.batch = 0; this.flow = 0;
  }
  /* ---------- topology ---------- */
  newMac() { const n = (++this.macs * 0x11 + 0x1000).toString(16).padStart(6, '0'); return '0050.' + (n.slice(0, 2) + '7a').slice(0, 4) + '.' + n.slice(2); }
  get(id) { return this.devs.get(id); }
  byName(n) { for (const d of this.devs.values()) if (d.name.toLowerCase() === String(n).toLowerCase()) return d; return null; }
  freeName(kind) { const p = KINDS[kind].prefix; let i = 1; while (this.byName(p + i)) i++; return p + i; }
  /* the same drawn port always gets the same address, so saved labs, sticky MACs and phone registrations stay valid */
  macOf(seed) { let a = 0x811c9dc5; for (const c of seed) a = Math.imul(a ^ c.charCodeAt(0), 0x01000193); a ^= a >>> 16; a = Math.imul(a, 0x85ebca6b); a ^= a >>> 13; a = Math.imul(a, 0xc2b2ae35); a = (a ^ a >>> 16) >>> 0; const h = a.toString(16).padStart(8, '0'); return `0050.${h.slice(0, 4)}.${h.slice(4)}`; }
  makeIf(d, name, kind) {
    const i = { name, kind, dev: d.id, mac: d.seed ? this.macOf(d.seed + '|' + name) : this.newMac(), shutdown: false, desc: '', ip: null, len: 0, dhcp: false, v6: [], v6on: false, link: null, up: false, err: null, l2: false,
      helper: [], aclIn: null, aclOut: null, insIn: null, insOut: null, nat: null, encap: null, native: false, ospf: null, ospfCost: null, ospfPrio: 1, ospfNet: null, hello: null, dead: null, hsrp: {}, ch: null, po: null, members: [],
      serialEncap: 'hdlc', bandwidth: null, clock: null, cdp: true, rx: 0, tx: 0, sw: newSw(), speed: null, duplex: null, trunk: false };
    d.ifs[name] = i; return i;
  }
  add(kind, name, x = 0, y = 0, on = true, seed = null) {
    if (!KINDS[kind]) throw new Error('unknown kind ' + kind);
    const d = { id: 'd' + (++this.ids), seed, kind, name: name || this.freeName(kind), x, y, on, ifs: {}, c: newConf(kind), rt: newRt(), startup: null, tz: null };
    this.initIfs(d);
    if (isHost(d)) d.host = { gw: null, dns: null, mode: 'static', gw6: null,
      svc: { http: kind === 'server', dns: false, dhcp: false, iot: false }, files: {}, logs: [], jobs: [], texts: [], voip: { on: false, srv: '' }, phone: { dnd: false, fwd: '' }, fw: { on: false, ping: true, ports: [] }, aaa: { key: '', users: [] }, mailsrv: { domain: '', users: [], box: [] }, wlc: kind === 'wlc' ? { wlans: [], radius: { ip: '', key: '' } } : null, page: '<h1>' + d.name + '</h1>\n<p>It works. This page came over the simulated network.</p>', records: [], pools: [] };
    this.devs.set(d.id, d); this.changed(); return d;
  }
  initIfs(d) {
    for (const [n, k] of KINDS[d.kind].ports) { const i = d.ifs[n] || this.makeIf(d, n, k); if (isSwitch(d)) i.l2 = true; if (d.kind === 'router') i.shutdown = true; }
    if (isSwitch(d) && !d.ifs.Vlan1) this.makeIf(d, 'Vlan1', 'svi').shutdown = true;
  }
  /* wipe the configuration, keep the cabling */
  reset(d) {
    for (const n of Object.keys(d.ifs)) {
      const o = d.ifs[n];
      if (o.kind === 'eth' || o.kind === 'serial') { delete d.ifs[n]; const i = this.makeIf(d, n, o.kind); i.mac = o.mac; i.link = o.link; } else delete d.ifs[n];
    }
    const order = KINDS[d.kind].ports.map(p => p[0]); const old = d.ifs; d.ifs = {}; for (const n of [...order, ...Object.keys(old)]) if (old[n]) d.ifs[n] = old[n];
    d.c = newConf(d.kind); d.rt = newRt(); for (const i of Object.values(d.ifs)) { if (isSwitch(d)) i.l2 = true; else if (d.kind === 'router') i.shutdown = true; } if (isSwitch(d)) this.makeIf(d, 'Vlan1', 'svi').shutdown = true;
  }
  remove(id) { for (const l of this.links.filter(l => l.a.dev === id || l.b.dev === id)) this.unlink(l.id, true); this.devs.delete(id); this.changed(); }
  freePorts(d, serial) { return Object.values(d.ifs).filter(i => !i.link && (i.kind === 'eth' || i.kind === 'serial') && (serial === undefined || (i.kind === 'serial') === serial)); }
  link(aDev, aIf, bDev, bIf) {
    const a = aDev.ifs[aIf], b = bDev.ifs[bIf];
    if (!a || !b) throw new Error('No such port');
    if (aDev === bDev) throw new Error('Pick two different devices');
    if (a.link || b.link) throw new Error('That port is already in use');
    if ((a.kind === 'serial') !== (b.kind === 'serial')) throw new Error('A serial port only connects to another serial port');
    const l = { id: 'l' + (++this.ids), a: { dev: aDev.id, if: aIf }, b: { dev: bDev.id, if: bIf }, serial: a.kind === 'serial' };
    this.links.push(l); a.link = b.link = l; this.changed(); return l;
  }
  unlink(id, quiet) {
    const l = this.links.find(l => l.id === id); if (!l) return;
    for (const e of [l.a, l.b]) { const d = this.get(e.dev); if (d && d.ifs[e.if]) { d.ifs[e.if].link = null; d.ifs[e.if].air = undefined; } }
    this.links = this.links.filter(x => x !== l); if (!quiet) this.changed();
  }
  peer(i) { const l = i.link; if (!l) return null; const e = l.a.dev === i.dev && l.a.if === i.name ? l.b : l.a; const d = this.get(e.dev); return d ? { d, i: d.ifs[e.if] } : null; }
  power(d, on) { d.on = on; if (!on) d.rt = newRt(); this.changed(); }
  changed() { if (this.batch) return; this.recompute(); if (this.onChange) this.onChange(); }
  quietly(fn) { this.batch++; try { fn(); } finally { this.batch--; } this.changed(); }
  syslog(d, msg) { if (!d.on) return; const t = this.clock(d).toTimeString().slice(0, 8); if (HOOK.trap && isIos(d)) HOOK.trap(this, d, msg); d.rt.log.push('*' + t + ': ' + msg); if (d.rt.log.length > 200) d.rt.log.shift(); if (this.onSyslog && !this.batch) this.onSyslog(d, msg); if (isIos(d) && this.outbox.length < 100) for (const x of d.c.misc) { const m = /^logging (?:host )?(\d+\.\d+\.\d+\.\d+)$/.exec(x); if (m) this.outbox.push([d, m[1], msg]); } }
  /** Log messages leave once the network has settled. Messages about sending messages are not sent, or it would never end. */
  post() { if (this.posting) return; this.posting = true; const l = this.outbox.splice(0); for (const [d, ip, m, trap] of l) if (this.devs.has(d.id) && d.on) this.udp(d, ip, trap ? 162 : 514, trap || { syslog: m }); this.outbox.length = 0; this.posting = false; }

  /* ---------- control plane ---------- */
  recompute() {
    const before = new Map(); const nbBefore = new Map(), adjBefore = new Map();
    for (const d of this.devs.values()) { for (const i of Object.values(d.ifs)) before.set(i, i.up); nbBefore.set(d, d.rt.ospfNb || []); adjBefore.set(d, d.rt.adj || new Map()); }
    const all = [...this.devs.values()];
    for (const d of all) for (const i of Object.values(d.ifs)) { i.po = null; i.members = []; i.trunk = false; i.up = this.physUp(d, i); }
    for (const d of all) if (d.kind === 'ipphone') { const p = this.peer(d.ifs.FastEthernet0); d.rt.vv = p && isSwitch(p.d) && p.i.l2 && p.i.sw.mode !== 'trunk' && p.i.sw.voice || null; }
    this.bpduGuard(all);
    this.bundle(all);
    for (const d of all) if (isSwitch(d)) for (const p of this.swPorts(d)) p.trunk = p.up && this.dtp(d, p);
    this.stp(all);
    for (const d of all) for (const i of Object.values(d.ifs)) {
      if (i.kind === 'svi') { const v = +i.name.slice(4); i.up = d.on && !i.shutdown && !!d.c.vlans[v] && this.swPorts(d).some(p => p.up && this.carries(d, p, v) && this.fwd(d, p, v)); }
      else if (i.kind === 'loop') i.up = d.on && !i.shutdown;
      else if (i.kind === 'sub') { const p = d.ifs[i.name.split('.')[0]]; i.up = d.on && !i.shutdown && !!p && p.up && !p.shutdown; }
    }
    this.hsrp(all);
    this.routes(all); if (HOOK.load) HOOK.load(this, all);
    const sig = JSON.stringify(all.map(d => [d.id, d.on, Object.values(d.ifs).filter(i => i.up).map(i => [i.name, i.ip, i.len, i.l2, i.trunk, i.sw.access, i.sw.native, i.sw.allowed, i.sw.voice, i.v6, i.encap]), Object.entries(d.rt.stp).map(([v, s]) => [v, Object.entries(s.ports).map(([n, p]) => n + p.state)]), Object.entries(d.rt.hsrp).map(([k, h]) => k + h.state)]));
    if (sig !== this.sig) { this.sig = sig; for (const d of all) { d.rt.mac.clear(); d.rt.arp.clear(); } }
    for (const d of all) if (isIos(d) && d.on) {
      for (const i of Object.values(d.ifs)) if (before.has(i) && before.get(i) !== i.up) {
        if (i.kind === 'eth' || i.kind === 'serial') this.syslog(d, i.shutdown ? `%LINK-5-CHANGED: Interface ${i.name}, changed state to administratively down` : `%LINK-3-UPDOWN: Interface ${i.name}, changed state to ${i.up ? 'up' : 'down'}`);
        this.syslog(d, `%LINEPROTO-5-UPDOWN: Line protocol on Interface ${i.name}, changed state to ${i.up ? 'up' : 'down'}`);
      }
      const was = nbBefore.get(d), is = d.rt.ospfNb || [];
      for (const n of is) if (n.state === 'FULL' && !was.some(w => w.rid === n.rid && w.ifc === n.ifc && w.state === 'FULL')) this.syslog(d, `%OSPF-5-ADJCHG: Process ${n.pid}, Nbr ${n.rid} on ${n.ifc} from LOADING to FULL, Loading Done`);
      for (const w of was) if (w.state === 'FULL' && !is.some(n => w.rid === n.rid && w.ifc === n.ifc && n.state === 'FULL')) this.syslog(d, `%OSPF-5-ADJCHG: Process ${w.pid}, Nbr ${w.rid} on ${w.ifc} from FULL to DOWN, Neighbor Down: Dead timer expired`);
      const a0 = adjBefore.get(d), a1 = d.rt.adj || new Map(); for (const [k, m] of a1) if (!a0.has(k)) this.syslog(d, m[0]); for (const [k, m] of a0) if (!a1.has(k)) this.syslog(d, m[1]);
    }
  }
  /** Routing tables. Tunnels, BGP and redistribution lean on routes that come from each other, so those labs are computed until nothing moves. */
  routes(all) {
    const ios = all.filter(d => d.on && isIos(d)), deep = ios.some(d => Object.values(d.ifs).some(i => i.kind === 'tun') || (d.c.rp && (d.c.rp.bgp || d.c.rp.mix)) || Object.values(d.c.ospf).some(o => Object.keys(o.redist).some(k => k !== 'static' && k !== 'connected' && o.redist[k])));
    for (const d of all) { d.rt.rib = []; d.rt.dyn = []; d.rt.bgpR = []; d.rt.adj = new Map(); } let last = '';
    for (let k = 0; k < (deep ? 9 : 1); k++) {
      for (const d of all) d.rt.adj = new Map(); if (HOOK.tunnels) HOOK.tunnels(this, ios); for (const d of all) { this.connected(d); d.rt.dyn = []; d.rt.bgpR = []; }
      this.ospf(all); this.ospf(all, 6); for (const f of HOOK.igp) f(this, ios); for (const d of all) this.buildRib(d);
      if (deep && HOOK.bgp) { HOOK.bgp(this, ios); for (const d of ios) if (d.rt.bgpR.length) this.buildRib(d); }
      if (deep) { const sig = JSON.stringify(ios.map(d => [Object.values(d.ifs).filter(i => i.kind === 'tun').map(i => i.up), d.rt.rib.map(r => [r.net, r.len, r.code, r.metric, r.nhs.map(n => [n.nh, n.ifc.name])])])); if (sig === last) break; last = sig; }
    }
  }
  /** Follows the routing tables from one device to an address. Returns the device that owns it and the number of hops. */
  walk(d, dst, pkt = null, trail = null) {
    let at = d, from = null; this.dry = true;
    try { for (let n = 0; n < 32; n++) {
      if (at !== d || n) { if (this.isLocal(at, null, dst)) return { d: at, hops: n, i: from }; if (!(isIos(at) ? at.c.ipRouting : at.host && at.host.forward)) return null; } else if (this.isLocal(at, null, dst)) return { d: at, hops: 0, i: null };
      const r = this.route(at, dst); if (!r || ['loop', 'null'].includes(r.ifc.kind)) return null; const nh = r.nh || dst, x = this.neighbors(at, r.ifc).find(x => this.owns(x.d, x.i, nh) || this.hsrpActive(x.d, x.i).some(h => h.ip === nh)); if (!x) return null;
      if (pkt && fam(dst) === 4) { if (at !== d && isIos(at) && (at.asa ? HOOK.asa && !HOOK.asa.pass(this, at, from, r.ifc, pkt) : r.ifc.aclOut && !this.acl(at, r.ifc.aclOut, pkt))) return null; if (isIos(x.d) && !x.d.asa && x.i.aclIn && !this.acl(x.d, x.i.aclIn, pkt)) return null; }
      if (trail) trail.push({ d: at, l: r.ifc, from }); at = x.d; from = x.i;
    } return null; } finally { this.dry = false; }
  }
  physUp(d, i) {
    if (i.kind !== 'eth' && i.kind !== 'serial') return false;
    if (!d.on || i.shutdown || i.err) return false;
    const p = this.peer(i); if (!p || !p.d.on || p.i.shutdown || p.i.err || (i.link.q && i.link.q.off)) return false;
    return i.kind !== 'serial' || i.serialEncap === p.i.serialEncap;
  }
  /* physical far ends reachable from a port, looking through hubs */
  far(i, seen = new Set()) {
    const p = this.peer(i); if (!p || !i.up) return [];
    if (p.d.kind !== 'hub') return [p];
    if (seen.has(p.d.id)) return []; seen.add(p.d.id);
    return Object.values(p.d.ifs).filter(o => o !== p.i && o.link).flatMap(o => this.far(o, seen));
  }
  bpduGuard(all) {
    for (const d of all) if (isSwitch(d)) for (const i of Object.values(d.ifs)) {
      if (!i.up || !i.l2) continue;
      const g = i.sw.bpduguard || (d.c.stp.guardDefault && (i.sw.portfast || d.c.stp.pfDefault));
      if (g && this.far(i).some(p => isSwitch(p.d) && p.i.l2)) {
        i.err = 'bpduguard'; i.up = false; const p = this.peer(i); if (p) p.i.up = false;
        this.syslog(d, `%SPANTREE-2-BLOCK_BPDUGUARD: Received BPDU on port ${short(i.name)} with BPDU Guard enabled. Disabling port.`);
        this.syslog(d, `%PM-4-ERR_DISABLE: bpduguard error detected on ${short(i.name)}, putting ${short(i.name)} in err-disable state`);
      }
    }
  }
  bundle(all) {
    const ok = (a, b) => (a === 'on' && b === 'on') || (/active|passive/.test(a) && /active|passive/.test(b) && (a === 'active' || b === 'active')) || (/desirable|auto/.test(a) && /desirable|auto/.test(b) && (a === 'desirable' || b === 'desirable'));
    for (const d of all) for (const i of Object.values(d.ifs)) {
      if (!i.ch || !i.up) continue;
      const po = d.ifs['Port-channel' + i.ch.group], p = this.peer(i);
      if (!po || po.shutdown || !p.i.ch || !ok(i.ch.mode, p.i.ch.mode)) continue;
      const ppo = p.d.ifs['Port-channel' + p.i.ch.group]; if (!ppo || ppo.shutdown || p.i.l2 !== i.l2) continue;
      const first = po.members[0];
      if (first) { const fp = this.peer(first); if (fp.d !== p.d || fp.i.ch.group !== p.i.ch.group || BW(first) !== BW(i)) continue; }
      po.members.push(i); i.po = po; po.up = true;
    }
  }
  swPorts(d) { return Object.values(d.ifs).filter(i => i.l2 && !i.po && (i.kind === 'eth' || i.kind === 'po')); }
  logical(i) { return i.po || i; }
  phys(p) { return p.kind === 'po' ? p.members[0] : p; }
  dtp(d, p) {
    const m = p.sw.mode; if (m === 'access') return false; if (m === 'trunk') return true;
    const f = this.peer(this.phys(p)); if (!f || !isSwitch(f.d) || !f.i.l2) return false;
    const o = this.logical(f.i).sw; if (p.sw.nonegotiate || o.nonegotiate) return false;
    return m === 'dynamic desirable' ? o.mode !== 'access' : (o.mode === 'trunk' || o.mode === 'dynamic desirable');
  }
  carries(d, p, v) { return !!d.c.vlans[v] && (p.trunk ? (!p.sw.allowed || p.sw.allowed.includes(v)) : this.acc(p) === v || this.voice(p, v)); }
  /* a switch port talks to the phone in the voice VLAN with tags, to the PC behind it without */
  voice(p, v) { if (p.trunk || p.sw.voice !== v || p.kind !== 'eth') return false; const f = this.peer(p); return !!f && f.d.kind === 'ipphone'; }
  outTag(p, v) { return v !== (p.trunk ? p.sw.native : this.acc(p)) ? v : null; }
  /** The VLAN of an access port: the one a RADIUS server gave, or the configured one */
  acc(p) { return (p.dot && p.dot.ok && p.dot.vlan) || p.sw.access; }
  /** An 802.1X port stays closed until the device behind it is known */
  locked(d, p) { const o = p.dot1x; return !!o && !p.trunk && !!d.c.x && !!d.c.x.dot1x && (o.mode === 'force-unauthorized' || (o.mode === 'auto' && !(p.dot && p.dot.ok))); }
  fwd(d, p, v) { const s = d.rt.stp[v]; if (!s) return true; const q = s.ports[p.name]; return !q || q.state === 'FWD'; }
  stp(all) {
    const sws = all.filter(d => isSwitch(d) && d.on); const vl = new Set();
    for (const d of all) d.rt.stp = {};
    for (const d of sws) for (const v of Object.keys(d.c.vlans)) vl.add(+v);
    for (const v of vl) {
      const br = sws.filter(d => d.c.vlans[v] && !d.c.stp.off[v]); if (!br.length) continue;
      const info = new Map();
      for (const d of br) {
        const prio = (d.c.stp.prio[v] ?? 32768) + v, mac = Object.values(d.ifs)[0].mac; let n = 0;
        info.set(d, { d, prio, mac, dist: Infinity, ports: this.swPorts(d).map(p => ({ p, id: ++n })).filter(o => o.p.up && this.carries(d, o.p, v)) });
      }
      const less = (a, b) => { for (let k = 0; k < a.length; k++) { if (a[k] < b[k]) return true; if (a[k] > b[k]) return false; } return false; };
      for (const s of info.values()) for (const o of s.ports) {
        o.own = s; const g = BW(this.phys(o.p)) >= 1000000, n = o.p.kind === 'po' ? o.p.members.length : 1;
        o.cost = o.p.sw.stpCost || (BW(this.phys(o.p)) >= 10000000 ? 2 : g ? (n > 1 ? 3 : 4) : (n > 1 ? 12 : 19));
        o.others = this.far(this.phys(o.p)).map(f => { const t = info.get(f.d); return t && t.ports.find(q => q.p === this.logical(f.i)); }).filter(Boolean);
      }
      for (const s of info.values()) for (const o of s.ports) o.others = [...new Set(o.others)];
      const left = new Set(info.values());
      while (left.size) {
        const comp = new Set([left.values().next().value]); for (const s of comp) for (const o of s.ports) for (const q of o.others) comp.add(q.own);
        let rootB = null; for (const s of comp) { left.delete(s); if (!rootB || less([s.prio, s.mac], [rootB.prio, rootB.mac])) rootB = s; }
        rootB.dist = 0; let moved = true;
        while (moved) { moved = false; for (const s of comp) for (const o of s.ports) for (const q of o.others) if (q.own !== s && q.own.dist + o.cost < s.dist) { s.dist = q.own.dist + o.cost; moved = true; } }
        for (const s of comp) {
          let rp = null, key = null;
          if (s !== rootB) for (const o of s.ports) for (const q of o.others) { if (q.own === s) continue; const k = [q.own.dist + o.cost, q.own.prio, q.own.mac, q.id, o.id]; if (!key || less(k, key)) { key = k; rp = o; } }
          const ports = {};
          for (const o of s.ports) {
            const mine = [s.dist, s.prio, s.mac, o.id], desig = o.others.every(q => less(mine, [q.own.dist, q.own.prio, q.own.mac, q.id]));
            const role = o === rp ? 'Root' : desig ? 'Desg' : 'Altn';
            ports[o.p.name] = { role, state: role === 'Altn' ? 'BLK' : 'FWD', cost: o.cost, id: o.id };
          }
          s.d.rt.stp[v] = { root: rootB.d.id, rootPrio: rootB.prio, rootMac: rootB.mac, prio: s.prio, mac: s.mac, cost: s.dist, rp: rp ? rp.p.name : null, ports };
        }
      }
    }
  }
  /* L3 interface that owns a frame arriving on a routed port */
  l3If(d, i, tag) {
    if (i.po) i = i.po;
    if (d.kind === 'router' || i.kind === 'po') {
      const subs = Object.values(d.ifs).filter(s => s.kind === 'sub' && s.name.startsWith(i.name + '.') && s.up);
      const s = subs.find(s => tag == null ? s.native : s.encap === tag && !s.native); if (s) return s;
    }
    return tag == null && i.up ? i : null;
  }
  /* every L3 interface in the same broadcast domain */
  neighbors(d, lif) {
    const out = [], seen = new Set(), todo = [];
    const emit = (i, tag) => { if (i && i.up) { const p = this.peer(i); if (p && p.i.up) todo.push([p.d, p.i, tag]); } };
    const flood = (s, v, not) => { for (const p of this.swPorts(s)) if (p !== not && p.up && this.carries(s, p, v) && this.fwd(s, p, v)) emit(this.phys(p), this.outTag(p, v)); };
    if (!lif.up) return out; if (lif.kind === 'tun') return HOOK.far ? HOOK.far(this, d, lif) : out;
    if (lif.kind === 'svi') { const v = +lif.name.slice(4); seen.add(d.id + '|' + v); flood(d, v, null); }
    else if (lif.kind === 'sub') { const p = d.ifs[lif.name.split('.')[0]]; emit(this.phys(p), lif.native ? null : lif.encap); }
    else if (lif.kind !== 'loop') emit(this.phys(lif), null);
    while (todo.length) {
      const [x, i, tag] = todo.pop();
      if (x.kind === 'hub') { const k = x.id + '|' + tag; if (seen.has(k)) continue; seen.add(k); for (const o of Object.values(x.ifs)) if (o !== i) emit(o, tag); continue; }
      if (i.l2) {
        const p = this.logical(i), v = this.ingress(p, tag); if (v == null || !this.carries(x, p, v) || !this.fwd(x, p, v)) continue;
        const k = x.id + '|' + v; if (seen.has(k)) continue; seen.add(k);
        const svi = x.ifs['Vlan' + v]; if (svi && svi.up) out.push({ d: x, i: svi });
        flood(x, v, p);
      } else { const l = this.l3If(x, i, tag); if (l && !(x === d && l === lif)) out.push({ d: x, i: l }); }
    }
    return out;
  }
  ingress(p, tag) { return p.trunk ? (tag == null ? p.sw.native : tag) : (tag == null || tag === this.acc(p) ? this.acc(p) : this.voice(p, tag) ? tag : null); }
  hsrp(all) {
    const done = new Set();
    for (const d of all) for (const i of Object.values(d.ifs)) for (const g of Object.keys(i.hsrp)) {
      const key = i.name + '|' + g, id = d.id + key; if (done.has(id)) continue; done.add(id);
      if (!i.up || !i.ip || !i.hsrp[g].ip) { d.rt.hsrp[key] = { state: 'Init', prio: this.hsrpPrio(d, i.hsrp[g]) }; continue; }
      const grp = [{ d, i }, ...this.neighbors(d, i).filter(n => n.i.hsrp[g] && n.i.hsrp[g].ip && n.i.ip)];
      for (const n of grp) { done.add(n.d.id + n.i.name + '|' + g); n.key = n.i.name + '|' + g; n.h = n.i.hsrp[g]; n.p = this.hsrpPrio(n.d, n.h); }
      grp.sort((a, b) => b.p - a.p || cmpIp(b.i.ip, a.i.ip));
      const prev = grp.filter(n => (n.d.rt.hsrp[n.key] || {}).state === 'Active');
      let act = grp[0]; if (prev.length === 1 && prev[0] !== act && (!act.h.preempt || act.p === prev[0].p)) act = prev[0];
      const sb = grp.find(n => n !== act);
      for (const n of grp) {
        const was = (n.d.rt.hsrp[n.key] || {}).state, state = n === act ? 'Active' : n === sb ? 'Standby' : 'Listen';
        n.d.rt.hsrp[n.key] = { state, prio: n.p, active: act.i.ip, standby: sb ? sb.i.ip : null };
        if (was !== state) this.syslog(n.d, `%HSRP-5-STATECHANGE: ${n.i.name} Grp ${g} state ${was || 'Init'} -> ${state}`);
      }
    }
    for (const d of all) for (const k of Object.keys(d.rt.hsrp)) { const [n, g] = k.split('|'); if (!d.ifs[n] || !d.ifs[n].hsrp[g]) delete d.rt.hsrp[k]; }
  }
  hsrpPrio(d, h) { let p = h.prio ?? 100; for (const t of h.track || []) if (!d.ifs[t.if] || !d.ifs[t.if].up) p -= t.dec; return p; }
  hsrpActive(d, i) { return Object.keys(i.hsrp).filter(g => (d.rt.hsrp[i.name + '|' + g] || {}).state === 'Active').map(g => ({ g: +g, ip: i.hsrp[g].ip, mac: '0000.0c07.ac' + (+g).toString(16).padStart(2, '0') })); }
  l3Ifs(d) { return Object.values(d.ifs).filter(i => i.up && !i.l2 && !i.po); }
  ll(i) { const h = i.mac.replace(/\./g, ''); const a = (parseInt(h.slice(0, 2), 16) ^ 2).toString(16).padStart(2, '0'); return canon(`fe80::${a}${h.slice(2, 4)}:${h.slice(4, 6)}ff:fe${h.slice(6, 8)}:${h.slice(8)}`); }
  connected(d) {
    const r = d.rt.conn = [];
    if (d.on && d.kind !== 'hub') for (const i of this.l3Ifs(d)) {
      if (i.ip) r.push({ fam: 4, net: netOf(i.ip, i.len), len: i.len, code: 'C', ad: 0, metric: 0, nhs: [{ ifc: i }] }, ...(i.len < 32 && isIos(d) ? [{ fam: 4, net: i.ip, len: 32, code: 'L', ad: 0, metric: 0, nhs: [{ ifc: i }] }] : []));
      for (const a of i.v6) r.push({ fam: 6, net: netOf(a.ip, a.len), len: a.len, code: 'C', ad: 0, metric: 0, nhs: [{ ifc: i }] }, ...(a.len < 128 ? [{ fam: 6, net: a.ip, len: 128, code: 'L', ad: 0, metric: 0, nhs: [{ ifc: i }] }] : []));
    }
  }
  /** OSPF for IPv4 (v = 4) and OSPFv3 for IPv6 (v = 6): the same algorithm with other addresses */
  ospf(all, v = 4) {
    const R = [], six = v === 6, K = six ? 'ospf3' : 'ospf', set = i => six ? i.o3 || {} : { cost: i.ospfCost, prio: i.ospfPrio, net: i.ospfNet, hello: i.hello, dead: i.dead, on: i.ospf }, prio = i => set(i).prio ?? 1, addr = i => six ? this.ll(i) : i.ip, nets = (i, loop) => six ? i.v6.map(a => [a.ip, loop ? 128 : a.len]) : [[i.ip, loop ? 32 : i.len]];
    for (const d of all) {
      d.rt[K] = {}; d.rt[K + 'Nb'] = []; d.rt[K + 'Routes'] = []; const conf = six ? (d.c.rp || {}).ospf3 || {} : d.c.ospf; if (!d.on || !(six ? d.c.v6Routing : d.c.ipRouting)) continue;
      for (const pid of Object.keys(conf)) {
        const o = conf[pid], ifs = [];
        for (const i of this.l3Ifs(d)) {
          if (six ? !i.v6on : !i.ip) continue; let area = null; const I = set(i);
          if (I.on && I.on.pid === +pid) area = I.on.area; else if (!six) { const n = o.networks.find(n => wildMatch(i.ip, n.ip, n.wild)); if (n) area = n.area; }
          if (area === null) continue;
          const type = i.kind === 'loop' ? (I.net || 'loopback') : I.net || (i.kind === 'serial' || i.kind === 'tun' ? 'point-to-point' : 'broadcast');
          const pas = o.passiveDefault ? !o.noPassive.includes(i.name) : o.passive.includes(i.name);
          ifs.push({ i, area, type, passive: pas || i.kind === 'loop', cost: I.cost || (i.kind === 'loop' ? 1 : Math.max(1, Math.floor((o.refBw || 100) * 1000 / (i.bandwidth || (i.kind === 'svi' ? 1000000 : BW(i.members[0] || i)))))), hello: I.hello || 10, dead: I.dead || (I.hello || 10) * 4, nb: [] });
        }
        let rid = o.rid;
        if (!rid) { const lo = Object.values(d.ifs).filter(i => i.kind === 'loop' && i.up && i.ip), src = lo.length ? lo : this.l3Ifs(d).filter(i => i.ip); rid = src.map(i => i.ip).sort(cmpIp).pop(); }
        if (!rid) continue;
        const r = { d, pid: +pid, o, rid, ifs, areas: [...new Set(ifs.map(x => x.area))], adj: [] }; d.rt[K][pid] = r; R.push(r);
      }
    }
    const find = (d, i) => { for (const r of R) if (r.d === d) { const x = r.ifs.find(x => x.i === i); if (x) return { r, x }; } return null; };
    for (const r of R) for (const x of r.ifs) {
      if (x.passive) continue;
      for (const n of this.neighbors(r.d, x.i)) {
        const t = find(n.d, n.i); if (!t || t.x.passive || t.x.area !== x.area || t.x.hello !== x.hello || t.x.dead !== x.dead || t.r.rid === r.rid || (!six && (t.x.i.len !== x.i.len || !inNet(t.x.i.ip, x.i.ip, x.i.len)))) continue;
        x.nb.push(t);
      }
      if (x.type === 'broadcast') {
        const el = [{ rid: r.rid, p: prio(x.i), ip: addr(x.i) }, ...x.nb.map(t => ({ rid: t.r.rid, p: prio(t.x.i), ip: addr(t.x.i) }))].filter(e => e.p > 0).sort((a, b) => b.p - a.p || cmpIp(b.rid, a.rid));
        x.dr = el[0] || null; x.bdr = el[1] || null;
      }
    }
    for (const r of R) for (const x of r.ifs) for (const t of x.nb) {
      const role = e => x.dr && x.dr.rid === e ? 'DR' : x.bdr && x.bdr.rid === e ? 'BDR' : 'DROTHER';
      const p2p = x.type !== 'broadcast', full = p2p || role(r.rid) !== 'DROTHER' || role(t.r.rid) !== 'DROTHER';
      if (six && full) r.d.rt.adj.set(`o3|${r.pid}|${t.r.rid}|${x.i.name}`, [`%OSPFv3-5-ADJCHG: Process ${r.pid}, Nbr ${t.r.rid} on ${x.i.name} from LOADING to FULL, Loading Done`, `%OSPFv3-5-ADJCHG: Process ${r.pid}, Nbr ${t.r.rid} on ${x.i.name} from FULL to DOWN, Neighbor Down: Dead timer expired`]);
      r.d.rt[K + 'Nb'].push({ pid: r.pid, rid: t.r.rid, prio: p2p ? 0 : prio(t.x.i), state: full ? 'FULL' : '2WAY', role: p2p ? '-' : role(t.r.rid), addr: addr(t.x.i), ifc: x.i.name, area: x.area, dead: x.dead });
      if ((x.type === 'broadcast') === (t.x.type === 'broadcast') && (p2p || x.dr)) r.adj.push({ to: t.r, area: x.area, cost: x.cost, hop: { nh: addr(t.x.i), ifc: x.i } });
    }
    /* SPF per area, then summaries through area 0 */
    const merge = (tab, key, e) => {
      const c = tab.get(key);
      if (!c || e.rank < c.rank || (e.rank === c.rank && e.cost < c.cost)) tab.set(key, { ...e, hops: [...e.hops] });
      else if (e.rank === c.rank && e.cost === c.cost) for (const h of e.hops) if (!c.hops.some(k => k.nh === h.nh && k.ifc === h.ifc)) c.hops.push(h);
    };
    for (const r of R) {
      r.spf = {}; r.tab = new Map();
      for (const a of r.areas) {
        const dist = new Map([[r, { cost: 0, hops: [] }]]), done = new Set();
        for (;;) {
          let u = null; for (const [k, v] of dist) if (!done.has(k) && (!u || v.cost < dist.get(u).cost)) u = k;
          if (!u) break; done.add(u); const du = dist.get(u);
          for (const e of u.adj) { if (e.area !== a) continue; const c = du.cost + e.cost, hops = u === r ? [e.hop] : du.hops, o = dist.get(e.to);
            if (!o || c < o.cost) dist.set(e.to, { cost: c, hops: [...hops] }); else if (c === o.cost && !done.has(e.to)) for (const h of hops) if (!o.hops.some(k => k.nh === h.nh && k.ifc === h.ifc)) o.hops.push(h); }
        }
        r.spf[a] = dist;
        for (const [t, v] of dist) {
          for (const x of t.ifs) if (x.area === a) for (const [ip, l] of nets(x.i, x.type === 'loopback')) merge(r.tab, netOf(ip, l) + '/' + l, { rank: 0, code: 'O', cost: v.cost + x.cost, hops: v.hops, area: a });
          if (t.o.defaultOrig || Object.values(t.o.redist).some(Boolean)) merge(r.tab, 'asbr:' + t.rid, { rank: 0, code: 'O', cost: v.cost, hops: v.hops, area: a });
        }
      }
    }
    const abr = r => r.areas.length > 1 && r.areas.includes(0);
    const spread = (area, filter) => {
      const adv = R.filter(b => abr(b) && b.areas.includes(area)).map(b => [b, [...b.tab].filter(([, e]) => filter(b, e))]);
      for (const r of R) if (r.areas.includes(area) && !(area !== 0 && abr(r))) for (const [b, es] of adv) { if (b === r) continue; const v = r.spf[area].get(b); if (!v) continue; for (const [k, e] of es) merge(r.tab, k, { rank: 1, code: six ? 'OI' : 'O IA', cost: v.cost + e.cost, hops: v.hops, area }); }
    };
    spread(0, (b, e) => e.rank === 0 && e.area !== 0);
    for (const a of new Set(R.flatMap(r => r.areas))) if (a !== 0) spread(a, (b, e) => e.area !== a);
    for (const r of R) {
      const ext = new Map();
      for (const t of R) {
        if (t === r) continue; const p = r.tab.get('asbr:' + t.rid); if (!p) continue;
        const pre = [];
        if (t.o.defaultOrig && (t.o.defaultOrig === 'always' || t.d.c.statics.some(s => s.fam === v && s.len === 0 && this.resolveStatic(t.d, s)))) pre.push([six ? '::/0' : '0.0.0.0/0', 1, six ? 'OE2' : 'O*E2']); const E2 = six ? 'OE2' : 'O E2';
        if (t.o.redist.static) for (const s of t.d.c.statics) if (s.fam === v && s.len && this.resolveStatic(t.d, s)) pre.push([s.net + '/' + s.len, 20, E2]);
        if (t.o.redist.connected) for (const c of t.d.rt.conn) if (c.fam === v && c.code === 'C') pre.push([c.net + '/' + c.len, 20, E2]);
        if (HOOK.redist) for (const k of ['rip', 'eigrp', 'bgp']) if (t.o.redist[k]) for (const e of HOOK.redist(this, t.d, k, t.o.redist[k], v)) if (e.len) pre.push([e.net + '/' + e.len, t.o.redist[k].metric ? t.o.redist[k].metric[0] : k === 'bgp' ? 1 : 20, E2]);
        for (const [k, m, code] of pre) { const c = ext.get(k); if (!c || m < c.cost || (m === c.cost && p.cost < c.fwd)) ext.set(k, { rank: 2, code, cost: m, fwd: p.cost, hops: [...p.hops] }); else if (m === c.cost && p.cost === c.fwd) c.hops.push(...p.hops); }
      }
      for (const [k, e] of ext) merge(r.tab, k, e);
      for (const [k, e] of r.tab) if (!k.startsWith('asbr') && e.hops.length) { const [net, len] = k.split('/'); r.d.rt[K + 'Routes'].push({ fam: v, net, len: +len, code: e.code, ad: 110, metric: e.cost, nhs: e.hops }); }
    }
  }
  resolveStatic(d, s, depth = 0) {
    if (s.ifc === 'Null0') return { nh: null, ifc: NULL0, direct: true }; if (s.ifc) { const i = d.ifs[s.ifc]; return i && i.up && !i.l2 ? { nh: s.nh || null, ifc: i, direct: !s.nh } : null; }
    const c = d.rt.conn.find(c => c.code === 'C' && c.fam === s.fam && inNet(s.nh, c.net, c.len)); if (c) return { nh: s.nh, ifc: c.nhs[0].ifc };
    if (depth > 4) return null;
    const via = [...d.c.statics.filter(o => o !== s && o.fam === s.fam && o.len && inNet(s.nh, o.net, o.len)).sort((a, b) => b.len - a.len)];
    for (const o of via) { const r = this.resolveStatic(d, o, depth + 1); if (r) return r.direct ? { nh: s.nh, ifc: r.ifc } : r; }
    const o = [...d.rt.ospfRoutes, ...(d.rt.ospf3Routes || []), ...(d.rt.dyn || [])].filter(o => o.fam === s.fam && o.len && inNet(s.nh, o.net, o.len)).sort((a, b) => b.len - a.len)[0];
    return o ? o.nhs[0] : null;
  }
  buildRib(d) {
    const cand = [...d.rt.conn];
    if (isHost(d)) {
      for (const i of Object.values(d.ifs)) for (const [f, gw] of [[4, d.host.gw], [6, d.host.gw6]]) if (gw && i.up) { const ok = f === 4 ? i.ip && inNet(gw, i.ip, i.len) : /^fe80/i.test(gw) || i.v6.some(a => inNet(gw, a.ip, a.len)); if (ok) cand.push({ fam: f, net: f === 4 ? '0.0.0.0' : '::', len: 0, code: 'S', ad: 1, metric: 0, nhs: [{ nh: gw, ifc: i }] }); }
    } else {
      if (!d.c.ipRouting && d.c.gateway) { const r = this.resolveStatic(d, { fam: 4, nh: d.c.gateway }); if (r) cand.push({ fam: 4, net: '0.0.0.0', len: 0, code: 'S*', ad: 1, metric: 0, nhs: [r] }); }
      for (const s of d.c.statics) { if (s.fam === 4 && !d.c.ipRouting) continue; const r = this.resolveStatic(d, s); if (r) cand.push({ fam: s.fam, net: s.net, len: s.len, code: s.len ? 'S' : 'S*', ad: s.ad, metric: 0, nhs: [s.nh && !s.ifc ? { ...r, show: s.nh } : r], direct: r.direct }); }
      for (const i of this.l3Ifs(d)) if (i.dhcp && i.dhcpGw && !i.dhcpNoGw) cand.push({ fam: 4, net: '0.0.0.0', len: 0, code: 'S*', ad: 254, metric: 0, nhs: [{ nh: i.dhcpGw, ifc: i }] });
      cand.push(...d.rt.ospfRoutes, ...d.rt.ospf3Routes, ...d.rt.dyn, ...d.rt.bgpR);
    }
    const best = new Map();
    for (const r of cand) { const k = r.net + '/' + r.len, c = best.get(k); if (!c || r.ad < c.ad) best.set(k, { ...r, nhs: [...r.nhs] }); else if (r.ad === c.ad && r.code === c.code && r.code[0] === 'S') c.nhs.push(...r.nhs); }
    d.rt.rib = [...best.values()].sort((a, b) => b.len - a.len);
  }
  route(d, dst, h = 0) { const f = fam(dst); for (const r of d.rt.rib) if (r.fam === f && inNet(dst, r.net, r.len)) { const n = r.nhs[h % r.nhs.length]; return { r, nh: n.nh || null, ifc: n.ifc }; } return null; }

  /* ---------- event loop ---------- */
  at(dt, fn) { const e = { t: this.now + dt, n: ++this.seq, fn }; let i = this.queue.length; while (i && (this.queue[i - 1].t > e.t)) i--; this.queue.splice(i, 0, e); }
  run(until = Infinity) { let n = 0; while (this.queue.length && this.queue[0].t <= until) { const e = this.queue.shift(); this.now = Math.max(this.now, e.t); e.fn(); if (++n > 4000) { this.queue = []; this.storm = true; this.note(null, 'storm', 'Broadcast storm: frames are looping without end. Check for a switching loop.'); break; } } }
  note(d, kind, info, pkt) { this.push({ kind, dev: d ? d.id : null, info, pkt }); }
  push(e) { if (this.mute) return; e.n = ++this.seq; e.t = this.now; e.flow = this.flow; const c = e.link && this.caps.size && this.caps.get(e.link); if (c && c.length < 5000) c.push(e); this.log.push(e); if (this.log.length > this.maxLog) this.log.splice(0, this.log.length - this.maxLog); }
  drop(d, why, pkt) { this.note(d, 'drop', why, pkt); }

  /* ---------- layer 1/2 ---------- */
  tx(d, i, f) {
    if (!i || !i.up || !d.on) return; const p = this.peer(i); if (!p) return; i.tx++;
    this.push({ kind: 'hop', from: d.id, fi: i.name, to: p.d.id, ti: p.i.name, link: i.link.id, frame: f });
    const q = i.link.q; if (q && q.loss && this.rand() * 100 < q.loss) return this.at(1, () => this.push({ kind: 'drop', dev: p.d.id, link: i.link.id, lost: true, info: `Lost on the cable from ${d.name} to ${p.d.name} (${q.loss}% loss)`, pkt: f }));
    this.at(1 + (q ? Math.max(0, (q.delay || 0) + (q.jitter ? (this.rand() * 2 - 1) * q.jitter : 0)) * 4 : 0), () => this.rx(p.d, p.i, f));
  }
  rx(d, i, f) {
    if (!d.on || !i.up) return; i.rx++;
    if (d.kind === 'hub') { // "air" is the VLAN of a Wi-Fi client, null without one. Its frames get the tag on the cable; cables have no "air"
      const v = i.air !== undefined ? i.air : f.vlan ?? null; for (const o of Object.values(d.ifs)) if (o !== i && (o.air === undefined || o.air === v)) this.tx(d, o, i.air === undefined && o.air === undefined ? f : { ...f, vlan: o.air === undefined ? v : null }); return;
    }
    if (d.kind === 'ipphone') { // a phone is a small switch: one port to the wall, one to a PC
      const nic = d.ifs.FastEthernet0; if (i !== nic) return this.tx(d, nic, f); if (f.vlan === d.rt.vv) this.l3Rx(d, nic, { ...f, vlan: null }); if (f.vlan == null && f.dst !== nic.mac) this.tx(d, d.ifs.PC, f); return;
    }
    if (i.l2) return this.swRx(d, i, f);
    const l = this.l3If(d, i, f.vlan); if (!l) return this.drop(d, `Tagged VLAN ${f.vlan} frame arrived on ${short(i.name)}, and nothing here is configured for that VLAN`, f);
    this.l3Rx(d, l, f);
  }
  swRx(d, i, f) {
    if (f.type === 'eapol') return; const p = this.logical(i), v = this.ingress(p, f.vlan);
    if (v == null) return this.drop(d, `Access port ${short(p.name)} dropped a frame tagged VLAN ${f.vlan}`, f);
    if (!this.carries(d, p, v)) return this.drop(d, d.c.vlans[v] ? `VLAN ${v} is not allowed on ${short(p.name)}` : `VLAN ${v} does not exist on ${d.name}`, f);
    if (!this.fwd(d, p, v)) return this.drop(d, `${short(p.name)} is blocked by spanning tree in VLAN ${v}`, f);
    if (this.locked(d, p)) return this.drop(d, `802.1X keeps ${short(p.name)} closed: ${p.dot && p.dot.why || 'nobody has signed in'}`, f);
    if (i.macIn && f.type !== 'ipv4' && HOOK.mac && !HOOK.mac(d, i.macIn, f)) return this.drop(d, `MAC access list ${i.macIn} on port ${short(i.name)} denied a frame from ${f.src}`, f);
    const ps = p.sw.ps;
    if (ps.on && !p.trunk && !ps.macs.some(m => m.mac === f.src)) {
      if (ps.macs.length < ps.max) { ps.macs.push({ mac: f.src, type: ps.sticky ? 'SecureSticky' : 'SecureDynamic' }); }
      else {
        ps.count += ps.violation === 'protect' ? 0 : 1; ps.last = f.src; this.drop(d, `Port security violation on ${short(p.name)} by ${f.src}`, f);
        if (ps.violation === 'shutdown') { p.err = 'psecure-violation'; this.syslog(d, `%PM-4-ERR_DISABLE: psecure-violation error detected on ${short(p.name)}, putting ${short(p.name)} in err-disable state`); this.syslog(d, `%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address ${f.src} on port ${p.name}.`); this.changed(); }
        else if (ps.violation === 'restrict') this.syslog(d, `%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address ${f.src} on port ${p.name}.`);
        return;
      }
    }
    /* access list on the port itself, then the VLAN access map */
    if (f.type === 'ipv4' && i.aclIn && !this.acl(d, i.aclIn, f.data)) return this.drop(d, `Access list ${i.aclIn} on port ${short(i.name)} denied ${f.data.src} to ${f.data.dst}`, f.data);
    d.rt.mac.set(v + '|' + f.src, p.name);
    if (d.c.x && !this.vlanMap(d, v, f)) return;
    if (d.c.x && !this.guarded(d, p, v, f)) return;
    const g = { ...f, vlan: null }, svi = d.ifs['Vlan' + v], l3 = svi && svi.up;
    const multi = f.dst === BCAST || /^(0100|3333)/.test(f.dst);
    if (l3 && (multi || f.dst === svi.mac || this.hsrpActive(d, svi).some(h => h.mac === f.dst))) { this.l3Rx(d, svi, g); if (!multi) return; }
    this.swOut(d, v, g, p, multi);
  }
  vlanMap(d, v, f) {
    const pkt = f.data, four = f.type === 'ipv4', who = four ? `${pkt.src} to ${pkt.dst}` : `a frame from ${f.src}`;
    const x = d.c.x, name = x && Object.keys(x.filters).find(n => x.filters[n].includes(v)), map = name && x.maps[name]; if (!map || !map.length) return true;
    if (!four && !map.some(e => e.mac)) return true; for (const e of map) if ((!e.match.length && !e.mac) || (four ? e.match.some(a => d.c.acls[a] && this.acl(d, a, pkt)) : (e.mac || []).some(a => HOOK.mac && HOOK.mac(d, a, f)))) { if (e.action === 'drop') this.drop(d, `VLAN access map ${name} dropped ${who} in VLAN ${v}`, pkt); return e.action !== 'drop'; }
    this.drop(d, `VLAN access map ${name} has no entry for ${who}`, pkt); return false;
  }
  /* DHCP snooping lets server answers in on trusted ports only and notes who got which address; ARP inspection compares with those notes */
  guarded(d, p, v, f) {
    const x = d.c.x, u = f.type === 'ipv4' && f.data.proto === 'udp' && f.data.l4; if (x.snoop.on && x.snoop.vlans.includes(v) && u) {
      if (u.sport === 67 && u.dport === 68) { if (!p.snoopTrust) { this.drop(d, `DHCP snooping dropped an answer from a DHCP server on untrusted port ${short(p.name)}`, f.data); return false; } const m = u.data; if (m.type === 'ACK') { const at = d.rt.mac.get(v + '|' + m.mac); if (at && !d.ifs[at].snoopTrust) d.rt.snoop.set(m.mac + '|' + v, { ip: m.ip, port: at }); } }
    }
    if (f.type === 'arp' && x.dai.includes(v) && !p.daiTrust && f.data.sip) { const b = d.rt.snoop.get(f.data.smac + '|' + v); if (!b || b.ip !== f.data.sip) { this.drop(d, `ARP inspection dropped ${f.data.sip} is at ${f.data.smac} on ${short(p.name)}: no DHCP lease matches`, null); return false; } }
    return true;
  }
  acl6(d, name, p) {
    const l = d.c.x && d.c.x.acl6[name]; if (!l || !l.some(r => !r.remark)) return true; const side = (s, ip) => s.any || inNet(ip, s.ip, s.len), port = (q, v) => !q || (q.op === 'eq' ? v === q.a : q.op === 'neq' ? v !== q.a : q.op === 'gt' ? v > q.a : q.op === 'lt' ? v < q.a : v >= q.a && v <= q.b);
    for (const r of l) { if (r.remark || (r.tr && !this.during(d, r.tr)) || (r.proto !== 'ipv6' && r.proto !== p.proto) || !side(r.src, p.src) || !side(r.dst, p.dst) || (p.l4 && (!port(r.sport, p.l4.sport) || !port(r.dport, p.l4.dport))) || (r.icmp && r.icmp !== p.icmp.type)) continue; r.hits = (r.hits || 0) + 1; return r.action === 'permit'; } return false;
  }
  swOut(d, v, f, from, multi) {
    const known = !multi && d.rt.mac.get(v + '|' + f.dst);
    if (known) { const o = d.ifs[known]; if (o === from) return; if (o && o.up) return this.swTx(d, o, v, f); }
    for (const o of this.swPorts(d)) if (o !== from && o.up && this.carries(d, o, v) && this.fwd(d, o, v)) this.swTx(d, o, v, f);
  }
  swTx(d, p, v, f) {
    if (this.locked(d, p)) return;
    let i = p; if (p.kind === 'po') { const h = parseInt(f.src.slice(-1), 16) ^ parseInt(f.dst.slice(-1), 16); i = p.members[h % p.members.length]; p.tx++; }
    this.tx(d, i, { ...f, vlan: this.outTag(p, v) });
  }
  l3Tx(d, l, dst, type, data, src) {
    const f = { src: src || l.mac, dst, vlan: null, type, data };
    if (l.kind === 'svi') return this.swOut(d, +l.name.slice(4), f, null, dst === BCAST);
    if (l.kind === 'sub') return this.tx(d, this.phys(d.ifs[l.name.split('.')[0]]), { ...f, vlan: l.native ? null : l.encap });
    this.tx(d, this.phys(l), d.kind === 'ipphone' ? { ...f, vlan: d.rt.vv } : f);
  }

  /* ---------- layer 3 ---------- */
  l3Rx(d, l, f) {
    const mine = f.dst === BCAST || f.dst === '*' || f.dst === l.mac || (f.type === 'nd' && f.dst.startsWith('3333.')) || this.hsrpActive(d, l).some(h => h.mac === f.dst);
    if (!mine || f.type === 'eapol') return;
    if (f.type === 'arp' || f.type === 'nd') return this.arpRx(d, l, f);
    this.ipIn(d, l, f.data);
  }
  owns(d, l, ip) { return l.ip === ip || l.v6.some(a => a.ip === ip) || (l.v6on && this.ll(l) === ip); }
  arpRx(d, l, f) {
    const a = f.data, v6 = f.type === 'nd';
    let mac = null;
    if (a.op === 'request') {
      const h = this.hsrpActive(d, l).find(h => h.ip === a.tip);
      if (this.owns(d, l, a.tip)) mac = l.mac; else if (h) mac = h.mac;
      else if (!v6 && l.nat === 'outside' && (d.c.nat.statics.some(s => s.global === a.tip) || d.rt.nat.some(n => n.ig === a.tip))) mac = l.mac;
      else if (!v6 && d.asa && HOOK.asa.proxy(d, l, a.tip)) mac = l.mac;
      else if (!v6 && isIos(d) && !d.asa && d.c.ipRouting && l.ip && !inNet(a.tip, l.ip, l.len)) { const r = this.route(d, a.tip); if (r && r.ifc !== l) mac = l.mac; }
      if (mac && a.sip) this.learn(d, l, a.sip, a.smac);
      if (mac) this.l3Tx(d, l, a.smac, f.type, { op: 'reply', sip: a.tip, smac: mac, tip: a.sip, tmac: a.smac }, mac);
    } else this.learn(d, l, a.sip, a.smac);
  }
  learn(d, l, ip, mac) {
    d.rt.arp.set(ip, { mac, ifc: l.name, t: Date.now() });
    const p = d.rt.pend.get(ip); if (p) { d.rt.pend.delete(ip); for (const fn of p) fn(mac); }
  }
  out(d, l, nh, pkt, fail, waited = false) {
    if (HOOK.queue && !waited && (l.spOut || l.load)) { const q = HOOK.queue(this, d, l, pkt, null); if (q.why) return this.drop(d, q.why, pkt); pkt = q.p; if (q.ms >= .25) return this.at(Math.round(q.ms * 4), () => this.out(d, l, nh, pkt, fail, true)); }
    const f = fam(pkt.dst), type = f === 4 ? 'ipv4' : 'ipv6';
    if (l.kind === 'serial') return this.l3Tx(d, l, '*', type, pkt);
    if (l.kind === 'loop' || l.kind === 'null') return; if ((l.kind === 'tun' || l.cmap) && HOOK.wrap && !pkt.sealed && HOOK.wrap(this, d, l, pkt, fail)) return;
    if (pkt.dst === '255.255.255.255' || (f === 4 && l.ip && l.len < 31 && pkt.dst === bcast(l.ip, l.len))) return this.l3Tx(d, l, BCAST, type, pkt);
    const e = d.rt.arp.get(nh); if (e && e.ifc === l.name) return this.l3Tx(d, l, e.mac, type, pkt);
    const send = mac => this.l3Tx(d, l, mac, type, pkt);
    const w = d.rt.pend.get(nh); if (w) { w.push(send); return; }
    d.rt.pend.set(nh, [send]);
    const sip = f === 4 ? l.ip : (l.v6.find(a => inNet(nh, a.ip, a.len)) || {}).ip || this.ll(l);
    this.l3Tx(d, l, f === 4 ? BCAST : '3333.ff' + big(nh).toString(16).slice(-6).padStart(6, '0').replace(/^(..)(....)$/, '$1.$2'), f === 4 ? 'arp' : 'nd', { op: 'request', sip, smac: l.mac, tip: nh, tmac: null });
    this.at(60 + this.lag, () => { if (d.rt.pend.has(nh) && d.rt.pend.get(nh)[0] === send) { d.rt.pend.delete(nh); this.drop(d, `No ${f === 4 ? 'ARP' : 'neighbor'} reply for ${nh} on ${short(l.name)}`, pkt); if (fail) fail(); } });
  }
  sendIp(d, pkt) {
    pkt.ttl = pkt.ttl || (isIos(d) ? 255 : 128);
    if (this.isLocal(d, null, pkt.dst)) { if (!pkt.src) pkt.src = pkt.dst; this.at(0, () => this.localIn(d, null, pkt)); return true; }
    const r = this.route(d, pkt.dst, this.hash(pkt));
    if (!r) { this.drop(d, `${d.name} has no route to ${pkt.dst}`, pkt); return false; }
    if (!pkt.src) pkt.src = fam(pkt.dst) === 4 ? r.ifc.ip : (r.ifc.v6.find(a => inNet(r.nh || pkt.dst, a.ip, a.len)) || r.ifc.v6[0] || { ip: this.ll(r.ifc) }).ip;
    if (isIos(d)) for (const [set, x] of Object.entries(d.c.inspect)) if (x.rt.includes(pkt.proto)) this.remember(d, set, pkt);
    this.out(d, r.ifc, r.nh || pkt.dst, pkt); return true;
  }
  hash(p) { return Number((big(p.src || '0.0.0.0') ^ big(p.dst)) & 0xffn); }
  isLocal(d, l, ip) {
    if (ip === '255.255.255.255') return !!l;
    if (l && l.ip && fam(ip) === 4 && l.len < 31 && ip === bcast(l.ip, l.len)) return true;
    return Object.values(d.ifs).some(i => i.up && !i.l2 && (this.owns(d, i, ip) || this.hsrpActive(d, i).some(h => h.ip === ip)));
  }
  icmpErr(d, l, pkt, type) {
    if (pkt.proto === 'icmp' && !/^echo/.test(pkt.icmp.type)) return; if (pkt.src === '0.0.0.0') return;
    const src = l ? (fam(pkt.src) === 4 ? l.ip : (l.v6[0] || { ip: this.ll(l) }).ip) : null;
    this.sendIp(d, { src, dst: pkt.src, proto: 'icmp', icmp: { type, orig: { src: pkt.src, dst: pkt.dst, proto: pkt.proto, id: this.sport(pkt), seq: pkt.icmp && pkt.icmp.seq, dport: pkt.l4 && pkt.l4.dport } } });
  }
  ipIn(d, l, pkt, opened = false) {
    if (d.asa && HOOK.asa) return HOOK.asa.in(this, d, l, pkt, opened); const v4 = fam(pkt.dst) === 4; if (l.cmap && !opened && HOOK.clear && !pkt.sealed && HOOK.clear(this, d, l, pkt)) return this.drop(d, `${pkt.src} to ${pkt.dst} arrived on ${short(l.name)} without encryption, but the crypto map asks for it`, pkt);
    const back = opened || v4 && d.rt.sess.size > 0 && this.session(d, l.nat === 'outside' ? this.natIn(d, pkt) : pkt);
    if (isIos(d) && l.aclIn && v4 && !back && !this.checked(d, l, l.aclIn, pkt)) { this.drop(d, `Access list ${l.aclIn} inbound on ${short(l.name)} denied ${pkt.src} to ${pkt.dst}`, pkt); return this.icmpErr(d, l, pkt, 'prohibited'); }
    if (isIos(d) && l.acl6In && !v4 && !this.acl6(d, l.acl6In, pkt)) { this.drop(d, `IPv6 access list ${l.acl6In} inbound on ${short(l.name)} denied ${pkt.src} to ${pkt.dst}`, pkt); return this.icmpErr(d, l, pkt, 'prohibited'); }
    if (l.spIn && HOOK.mark) { pkt = HOOK.mark(this, d, l, pkt); if (!pkt) return; } if (l.nat === 'outside') pkt = this.natIn(d, pkt); if (l.insIn && v4 && !back) this.remember(d, l.insIn, pkt);
    if (this.isLocal(d, l, pkt.dst)) return this.localIn(d, l, pkt);
    const v6 = fam(pkt.dst) === 6;
    if (!(isIos(d) && (v6 ? d.c.v6Routing : d.c.ipRouting)) && !(d.host && d.host.forward && !v6)) { if (pkt.dst !== '255.255.255.255' && isIos(d)) this.drop(d, `${d.name} is not routing${v6 ? ' IPv6 (ipv6 unicast-routing is off)' : ''}`, pkt); return; }
    if (/^(22[4-9]|23\d)\./.test(pkt.dst) || /^ff/i.test(pkt.dst)) return;
    if (pkt.ttl <= 1) { this.drop(d, `TTL expired at ${d.name}`, pkt); return this.icmpErr(d, l, pkt, 'ttl-exceeded'); }
    const r = this.route(d, pkt.dst, this.hash(pkt));
    if (!r) { this.drop(d, `${d.name} has no route to ${pkt.dst}`, pkt); return this.icmpErr(d, l, pkt, 'unreachable'); }
    if (r.r.nhs[0].ifc.kind === 'loop') return; if (r.ifc.kind === 'null') { this.drop(d, `${d.name} has a route to ${pkt.dst} that ends in Null0`, pkt); return this.icmpErr(d, l, pkt, 'unreachable'); }
    let q = { ...pkt, ttl: pkt.ttl - 1 };
    if (l.nat === 'inside' && r.ifc.nat === 'outside') { q = this.natOut(d, r.ifc, q); if (!q) return this.drop(d, 'NAT pool is exhausted', pkt); }
    if (r.ifc.insOut && !v6 && !back) this.remember(d, r.ifc.insOut, pkt);
    if (r.ifc.aclOut && !v6 && !back && !this.checked(d, r.ifc, r.ifc.aclOut, q)) { this.drop(d, `Access list ${r.ifc.aclOut} outbound on ${short(r.ifc.name)} denied ${q.src} to ${q.dst}`, pkt); return this.icmpErr(d, l, pkt, 'prohibited'); }
    if (r.ifc.acl6Out && v6 && !this.acl6(d, r.ifc.acl6Out, q)) { this.drop(d, `IPv6 access list ${r.ifc.acl6Out} outbound on ${short(r.ifc.name)} denied ${q.src} to ${q.dst}`, pkt); return this.icmpErr(d, l, pkt, 'prohibited'); }
    this.out(d, r.ifc, r.nh || q.dst, q, () => this.icmpErr(d, l, pkt, 'host-unreachable'));
  }
  /* ---------- stateful inspection: answers to an allowed connection pass without a rule ---------- */
  tuple(p) { const id = p.proto === 'icmp' ? p.icmp.id : 0; return p.proto === 'icmp' ? ['icmp', p.src, id, p.dst, id] : [p.proto, p.src, p.l4.sport, p.dst, p.l4.dport]; }
  remember(d, set, p) {
    const x = d.c.inspect[set]; if (!x || !x.on.includes(p.proto) || p.dst === '255.255.255.255' || (p.proto === 'icmp' ? p.icmp.type !== 'echo' : p.proto === 'tcp' && p.l4.flags !== 'SYN')) return;
    const k = this.tuple(p).join('|'); if (!d.rt.sess.has(k) && d.rt.sess.size > 499) d.rt.sess.delete(d.rt.sess.keys().next().value); d.rt.sess.set(k, { proto: p.proto, src: p.src, dst: p.dst, sport: p.l4 ? p.l4.sport : null, dport: p.l4 ? p.l4.dport : null, t: Date.now() });
  }
  session(d, p) {
    if (p.proto === 'icmp' && p.icmp.orig) { const o = p.icmp.orig; return d.rt.sess.has([o.proto, o.src, o.id, o.dst, o.proto === 'icmp' ? o.id : o.dport].join('|')); } if (p.proto === 'icmp' && p.icmp.type !== 'echo-reply') return false; if (!['icmp', 'tcp', 'udp'].includes(p.proto)) return false;
    const [a, b, c, e, f] = this.tuple(p); return d.rt.sess.has([a, e, f, b, c].join('|'));
  }
  /* an access list with a record of what it blocked */
  checked(d, l, name, p) {
    this.hit = null; const ok = this.acl(d, name, p), r = this.hit; if (ok && !(r && r.log)) return ok;
    d.rt.fwlog.push({ t: Date.now(), ifc: l.name, ok, proto: p.proto, src: p.src, dst: p.dst, sport: p.l4 ? p.l4.sport : null, dport: p.l4 ? p.l4.dport : null }); if (d.rt.fwlog.length > 200) d.rt.fwlog.shift(); if (r && r.log) this.syslog(d, `%SEC-6-IPACCESSLOGP: list ${name} ${ok ? 'permitted' : 'denied'} ${p.proto} ${p.src}${p.l4 ? `(${p.l4.sport})` : ''} -> ${p.dst}${p.l4 ? `(${p.l4.dport})` : ''}, 1 packet`); return ok;
  }
  acl(d, name, pkt, srcOnly) {
    const a = d.c.acls[name]; if (!a || !a.rules.some(r => !r.remark)) return true;
    const side = (s, ip) => s.any || wildMatch(ip, s.ip, s.wild);
    const port = (p, v) => !p || (v != null && (p.op === 'eq' ? v === p.a : p.op === 'neq' ? v !== p.a : p.op === 'gt' ? v > p.a : p.op === 'lt' ? v < p.a : v >= p.a && v <= p.b));
    for (const r of a.rules) {
      if (r.remark || (r.tr && !this.during(d, r.tr)) || !side(r.src, pkt.src)) continue;
      if (a.type === 'extended' && !srcOnly) {
        if (r.proto !== 'ip' && r.proto !== pkt.proto) continue;
        if (!side(r.dst, pkt.dst)) continue;
        if ((r.proto === 'tcp' || r.proto === 'udp') && (!port(r.sport, pkt.l4.sport) || !port(r.dport, pkt.l4.dport))) continue;
        if (r.established && !/ACK|RST/.test(pkt.l4.flags || '')) continue;
        if (r.icmp && r.icmp !== pkt.icmp.type) continue;
      }
      if (!this.dry) { r.hits = (r.hits || 0) + 1; this.hit = r; } return r.action === 'permit';
    }
    return false;
  }
  /** The clock of a device, and whether a time range of its configuration is running */
  clock(d) { return new Date(Date.now() + (d.rt.clk || 0)); }
  during(d, name) {
    const t = ((d.c.x || {}).times || {})[name], n = this.clock(d); if (!t || (!t.abs && !t.per.length)) return false; if (t.abs && ((t.abs.from && +n < t.abs.from) || (t.abs.to && +n > t.abs.to))) return false; if (!t.per.length) return true;
    const m = n.getHours() * 60 + n.getMinutes(), day = n.getDay(); return t.per.some(p => p.a <= p.b ? p.days.includes(day) && m >= p.a && m <= p.b : (p.days.includes(day) && m >= p.a) || (p.days.includes((day + 6) % 7) && m <= p.b));
  }
  /* ---------- NAT ---------- */
  sport(p) { return p.proto === 'icmp' ? (p.icmp.orig ? p.icmp.orig.id : p.icmp.id) : p.l4 ? p.l4.sport : 0; }
  natOut(d, o, p) {
    const port = this.sport(p), proto = p.proto, og = p.dst, ogp = p.l4 ? p.l4.dport : port;
    const set = (ig, igp) => proto === 'icmp' ? { ...p, src: ig, icmp: { ...p.icmp, id: igp } } : { ...p, src: ig, ...(p.l4 ? { l4: { ...p.l4, sport: igp } } : {}) };
    const st = d.c.nat.statics.find(s => s.local === p.src && (!s.proto || (s.proto === proto && s.lport === port)));
    if (st) { const gp = st.proto ? st.gport : port; if (!d.rt.nat.some(n => n.ig === st.global && n.proto === proto && n.igp === gp && n.og === og)) d.rt.nat.push({ proto, il: p.src, ilp: port, ig: st.global, igp: gp, og, ogp, st: true }); return set(st.global, gp); }
    for (const r of d.c.nat.rules) {
      if (!d.c.acls[r.acl] || !this.acl(d, r.acl, p, true)) continue;
      if (r.ifc && d.ifs[r.ifc] !== o) continue;
      let e = d.rt.nat.find(n => !n.st && n.il === p.src && n.proto === proto && n.ilp === port && n.og === og && n.ogp === ogp); if (e) return set(e.ig, e.igp);
      let ig, igp = port;
      if (r.overload) {
        if (r.ifc) ig = o.ip; else { const pl = d.c.nat.pools[r.pool]; if (!pl) return p; ig = pl.start; }
        while (d.rt.nat.some(n => n.ig === ig && n.proto === proto && n.igp === igp && n.il !== p.src)) igp++;
      } else {
        const own = d.rt.nat.find(n => !n.st && n.il === p.src); if (own) ig = own.ig;
        else { const pl = d.c.nat.pools[r.pool]; if (!pl) return p; for (let x = big(pl.start); x <= big(pl.end) && !ig; x++) if (!d.rt.nat.some(n => n.ig === str(x, 4))) ig = str(x, 4); }
        if (!ig) return null;
      }
      d.rt.nat.push({ proto, il: p.src, ilp: port, ig, igp, og, ogp }); return set(ig, igp);
    }
    return p;
  }
  natIn(d, p) {
    if (fam(p.dst) === 6) return p;
    const icmp = p.proto === 'icmp', port = icmp ? this.sport(p) : p.l4 ? p.l4.dport : 0, proto = icmp && p.icmp.orig ? p.icmp.orig.proto : p.proto;
    const set = (il, ilp) => icmp ? { ...p, dst: il, icmp: p.icmp.orig ? { ...p.icmp, orig: { ...p.icmp.orig, src: il, id: ilp } } : { ...p.icmp, id: ilp } } : { ...p, dst: il, ...(p.l4 ? { l4: { ...p.l4, dport: ilp } } : {}) };
    const st = d.c.nat.statics.find(s => s.global === p.dst && (!s.proto || (s.proto === proto && s.gport === port)));
    if (st) return set(st.local, st.proto ? st.lport : port);
    const e = d.rt.nat.find(n => !n.st && n.ig === p.dst && n.proto === proto && n.igp === port);
    return e ? set(e.il, e.ilp) : p;
  }
  /* ---------- local delivery ---------- */
  localIn(d, l, p) {
    const w = d.host && d.host.fw; if (w && w.on) { // the computer's own firewall: answers always pass
      const port = p.l4 && p.l4.dport, stop = p.proto === 'icmp' ? p.icmp.type === 'echo' && !w.ping : p.proto === 'tcp' ? p.l4.flags === 'SYN' && !w.ports.includes(port) : p.proto === 'udp' && SERVE[port] && !w.ports.includes(port); if (stop) return this.drop(d, `The firewall on ${d.name} blocked ${p.proto === 'icmp' ? 'a ping' : `${p.proto.toUpperCase()} port ${port}`} from ${p.src}`, p);
    }
    if (p.proto === 'icmp') {
      if (p.icmp.type === 'echo') { if (p.dst === '255.255.255.255') return; const rp = { src: p.dst, dst: p.src, proto: 'icmp', icmp: { type: 'echo-reply', id: p.icmp.id, seq: p.icmp.seq }, ...(p.dscp ? { dscp: p.dscp } : {}) }; if (l && l.ip && p.dst === bcast(l.ip, l.len) && l.len < 31) rp.src = l.ip; this.sendIp(d, rp); return; }
      return this.wake(d, l, p);
    }
    if (['gre', 'esp'].includes(p.proto)) return HOOK.unwrap && isIos(d) ? HOOK.unwrap(this, d, l, p) : undefined;
    if (p.proto === 'udp') {
      if (isIos(d) && HOOK.ike && p.l4.dport === 500) return HOOK.ike(this, d, l, p); if (isIos(d) && HOOK.unwrap && p.l4.dport === 4500 && p.l4.data && p.l4.data.esp) return HOOK.unwrap(this, d, l, { ...p, proto: 'esp', esp: p.l4.data.esp });
      if (p.l4.dport === 67) return this.dhcpServer(d, l, p); if (HOOK.udp[p.l4.dport] && HOOK.udp[p.l4.dport](this, d, l, p)) return;
      if (p.l4.dport === 53 && d.host && d.host.svc.dns) {
        const rec = d.host.records.find(r => r.name.toLowerCase() === p.l4.data.q.toLowerCase());
        return this.sendIp(d, { src: p.dst, dst: p.src, proto: 'udp', l4: { sport: 53, dport: p.l4.sport, data: { dns: 'response', q: p.l4.data.q, a: rec ? rec.ip : null } } });
      }
      if (d.host && this.service(d, l, p)) return;
      if (this.wake(d, l, p)) return;
      if (p.dst !== '255.255.255.255' && l && this.owns(d, l, p.dst)) this.icmpErr(d, l, p, 'port-unreachable');
      return;
    }
    if (p.proto === 'tcp') {
      const back = (flags, data) => this.sendIp(d, { src: p.dst, dst: p.src, proto: 'tcp', l4: { sport: p.l4.dport, dport: p.l4.sport, flags, data, dev: d.id } });
      if (p.l4.flags === 'SYN') return back(this.listens(d, p) ? 'SYN-ACK' : 'RST');
      if (p.l4.flags === 'PSH-ACK' && p.l4.data && p.l4.data.req) return back('PSH-ACK', { res: this.serve(d, p) });
      this.wake(d, l, p);
    }
  }
  /* one packet in, one packet out: TFTP, syslog, RADIUS and the Wi-Fi controller */
  service(d, l, p) {
    const h = d.host, m = p.l4.data || {}, port = p.l4.dport, back = data => { this.sendIp(d, { src: l && p.dst === bcast(l.ip || '0.0.0.0', l.len) ? l.ip : p.dst, dst: p.src, proto: 'udp', l4: { sport: port, dport: p.l4.sport, data } }); return true; };
    if (port === 69 && h.svc.tftp && m.tftp) { if (m.tftp === 'put') { h.files[m.name] = String(m.text).slice(0, 100000); return back({ tftp: 'ok' }); } return back(Object.hasOwn(h.files, m.name) ? { tftp: 'ok', text: h.files[m.name] } : { tftp: 'missing' }); }
    if (port === 514 && h.svc.syslog && m.syslog) { h.logs.push({ t: Date.now(), from: p.src, text: m.syslog }); if (h.logs.length > 300) h.logs.shift(); return true; }
    if (port === 1812 && h.svc.aaa && m.radius) { const r = this.account(d, m); if (r) return back({ radius: r.ok ? 'accept' : 'reject', priv: r.priv, ...(r.vlan ? { vlan: r.vlan } : {}) }); this.drop(d, `${d.name} ignored a RADIUS request from ${p.src}: the shared key is different`, p); return true; }
    if (port === 5246 && h.wlc && m.capwap) return back({ capwap: 'join', wlc: d.id }); return false;
  }
  account(d, q) { const a = d.host.aaa; if (q.key !== a.key) return null; const u = a.users.find(u => u.name === q.user && u.pass === q.pass); return u ? { ok: true, priv: u.priv, ...(u.vlan ? { vlan: u.vlan } : {}) } : { ok: false }; }
  /* a mail server for one domain */
  mail(d, q) {
    const m = d.host.mailsrv, find = a => { const [n, dom] = String(a).toLowerCase().split('@'); return !dom || dom === m.domain.toLowerCase() ? m.users.find(u => u.name.toLowerCase() === n) : undefined; };
    if (q.pop) { const u = m.users.find(u => u.name.toLowerCase() === String(q.pop.user).toLowerCase() && u.pass === q.pop.pass); return u ? { list: m.box.filter(x => x.box === u.name) } : { err: 'login' }; }
    if (!q.mail) return { ok: true }; const u = find(q.mail.to), dom = String(q.mail.to).split('@')[1]; if (!u) return dom && dom.toLowerCase() !== m.domain.toLowerCase() && !q.relayed ? { relay: dom } : { err: 'nouser' };
    m.box.push({ box: u.name, from: q.mail.from, to: q.mail.to, subj: q.mail.subj, text: q.mail.text, t: Date.now() }); if (m.box.length > 100) m.box.shift(); return { ok: true };
  }
  /** Sends one UDP message and waits for the answer */
  udp(d, dst, port, data) { return this.again(() => this.udpOnce(d, dst, port, data), r => r.state === 'timeout'); }
  udpOnce(d, dst, port, data) {
    this.flow++; const sport = 49152 + (++this.seq % 16000); let state = 'timeout', got = null; const w = { d, match: p => (p.proto === 'udp' && p.l4.dport === sport) || (p.proto === 'icmp' && p.icmp.orig && p.icmp.orig.id === sport), fn: p => { if (p.proto === 'icmp') state = p.icmp.type === 'port-unreachable' ? 'refused' : 'unreachable'; else { state = 'open'; got = p.l4.data; } } };
    this.waiters.push(w); if (!this.sendIp(d, { src: null, dst, proto: 'udp', l4: { sport, dport: port, data } })) state = 'unreachable'; this.run(); this.waiters.splice(this.waiters.indexOf(w), 1); return { state, data: got };
  }
  wake(d, l, p) { const w = this.waiters.find(w => w.d === d && w.match(p)); if (w) w.fn(p, l); return !!w; }
  listens(d, p) {
    const port = p.l4.dport;
    if (d.vm && d.vm.ports.has(port)) return true; if (d.host) return (d.host.svc.http && (port === 80 || port === 443)) || (d.host.svc.iot && port === 1883) || (d.host.svc.mail && (port === 25 || port === 110)) || (d.host.svc.aaa && port === 49) || (d.kind === 'printer' && port === 9100);
    if (d.asa) return HOOK.asa.listens(d, p); if (port === 2000) return d.c.cme.on && d.c.cme.src === p.dst;
    const v = d.c.lines.vty; if (port !== 22 && port !== 23) return false;
    if (v.accessClass && !this.acl(d, v.accessClass, p, true)) return false;
    const tr = v.transport || 'all'; if (port === 23) return tr === 'all' || tr.includes('telnet');
    return !!d.c.rsa && (tr === 'all' || tr.includes('ssh'));
  }
  /* call control: a phone registers by its MAC address and gets its number, then asks for other numbers */
  callManager(d, p, q) {
    const c = d.c.cme, reg = d.rt.reg; if (q.book) return { book: [...reg].map(([n, r]) => ({ n, name: (this.get(r.dev) || { name: '?' }).name })) }; if (q.dial) { const r = reg.get(q.dial); return { to: r && this.get(r.dev) ? r.dev : null }; }
    let e = Object.values(c.phones).find(e => e.mac === q.mac); if (!e) { const n = Array.from({ length: c.maxE }, (_, i) => i + 1).find(i => !c.phones[i]), taken = Object.values(c.phones).map(e => e.dn), dn = c.auto.flatMap(([a, b]) => range(b - a + 1, i => a + i)).find(i => c.dns[i] && !taken.includes(i)); if (!n || !dn) return { number: null }; e = c.phones[n] = { mac: q.mac, dn, type: '7960' }; }
    const number = e.dn && c.dns[e.dn] || null; for (const [k, r] of reg) if (r.dev === q.dev && k !== number) reg.delete(k); if (number) { if (!reg.has(number)) this.syslog(d, `%IPPHONE-6-REGISTER: ephone IP:${p.src} Socket:1 DeviceType:Phone has registered.`); reg.set(number, { dev: q.dev, ip: p.src, mac: q.mac }); } return { number };
  }
  serve(d, p) { const q = p.l4.data.req; if (d.vm && d.vm.ports.has(p.l4.dport)) return { vm: true }; if (p.l4.dport === 2000) return this.callManager(d, p, q); if (p.l4.dport === 1883) return { ok: true }; if (d.kind === 'printer') { if (q.print) { d.host.jobs.push({ ...q.print, t: Date.now() }); if (d.host.jobs.length > 30) d.host.jobs.shift(); } return { ok: true }; } if (d.host && [25, 110].includes(p.l4.dport)) return this.mail(d, q); if (d.host && p.l4.dport === 49) return this.account(d, q) || { err: 'key' }; return d.host ? { status: 200, body: d.host.page } : { ok: true }; }

  /* ---------- DHCP ---------- */
  dhcpServer(d, l, p) {
    const m = p.l4.data; if (!m || !l) return;
    if (m.op === 'reply') { const o = this.l3Ifs(d).find(i => i.ip === m.giaddr); if (o) this.l3Tx(d, o, BCAST, 'ipv4', { src: o.ip, dst: '255.255.255.255', ttl: 255, proto: 'udp', l4: { sport: 67, dport: 68, data: m } }); return; }
    if (!m.giaddr && l.helper.length) { for (const h of l.helper) this.sendIp(d, { src: l.ip, dst: h, proto: 'udp', l4: { sport: 67, dport: 67, data: { ...m, giaddr: l.ip } } }); }
    const at = m.giaddr || l.ip; if (!at) return;
    const pools = d.host ? (d.host.svc.dhcp ? d.host.pools : []) : Object.entries(d.c.dhcp.pools).map(([name, q]) => ({ name, ...q }));
    const pool = pools.find(q => q.net && inNet(at, q.net, q.len)); if (!pool) return;
    const b = d.rt.bind; let ip = null; for (const [k, v] of b) if (v.mac === m.mac && inNet(k, pool.net, pool.len)) ip = k;
    if (!ip) {
      const ex = d.host ? [] : d.c.dhcp.excluded, own = new Set(Object.values(d.ifs).map(i => i.ip)), first = pool.start ? big(pool.start) : big(pool.net) + 1n, last = pool.max ? first + BigInt(pool.max) - 1n : big(bcast(pool.net, pool.len)) - 1n;
      for (let x = first; x <= last && x < big(bcast(pool.net, pool.len)); x++) { const s = str(x, 4); if (!b.has(s) && !own.has(s) && s !== pool.gw && s !== m.giaddr && !ex.some(e => cmpIp(s, e[0]) >= 0 && cmpIp(s, e[1]) <= 0)) { ip = s; break; } }
      if (!ip) return this.drop(d, `DHCP pool ${pool.name} has no free address`, p);
      b.set(ip, { mac: m.mac, t: Date.now() });
    }
    const r = { op: 'reply', type: m.type === 'DISCOVER' ? 'OFFER' : 'ACK', mac: m.mac, xid: m.xid, giaddr: m.giaddr, ip, len: pool.len, gw: pool.gw || null, dns: pool.dns || null, domain: pool.domain || null, tftp: pool.tftp || null, server: l.ip };
    if (m.giaddr) this.sendIp(d, { src: l.ip, dst: m.giaddr, proto: 'udp', l4: { sport: 67, dport: 67, data: r } });
    else this.l3Tx(d, l, BCAST, 'ipv4', { src: l.ip, dst: '255.255.255.255', ttl: 255, proto: 'udp', l4: { sport: 67, dport: 68, data: r } });
  }
  dhcp(d, i) { return this.again(() => this.dhcpOnce(d, i), r => !r && i.up); }
  dhcpOnce(d, i) {
    this.flow++; const xid = ++this.seq; let got = null, ack = null;
    i.ip = null; i.len = 0; i.dhcpGw = null; const main = !d.host || i.name === 'FastEthernet0' || !d.host.gw; if (d.host && main) { d.host.gw = null; d.host.dns = null; d.host.tftp = null; } this.changed();
    const send = (type, x) => this.l3Tx(d, i, BCAST, 'ipv4', { src: '0.0.0.0', dst: '255.255.255.255', ttl: 255, proto: 'udp', l4: { sport: 68, dport: 67, data: { op: 'request', type, mac: i.mac, xid, ...x } } });
    const w = { d, match: p => p.l4 && p.l4.dport === 68 && p.l4.data.xid === xid && p.l4.data.mac === i.mac, fn: p => { const m = p.l4.data; if (m.type === 'OFFER' && !got) { got = m; send('REQUEST', { want: m.ip }); } else if (m.type === 'ACK') ack = m; } };
    this.waiters.push(w); if (i.up) send('DISCOVER'); this.run(); this.waiters.splice(this.waiters.indexOf(w), 1);
    if (ack) { i.ip = ack.ip; i.len = ack.len; if (d.host) { if (main) d.host.gw = ack.gw; if (main || !d.host.dns) d.host.dns = ack.dns; d.host.server = ack.server; d.host.tftp = ack.tftp; } else i.dhcpGw = ack.gw; }
    else if (d.host && i.up) { const h = parseInt(i.mac.slice(-4), 16); i.ip = `169.254.${(h >> 8) % 254 + 1}.${h & 255 || 1}`; i.len = 16; }
    this.changed(); return ack;
  }
  /* ---------- probes used by the CLI, the desktop apps and the lab checker ---------- */
  ping(d, dst, o = {}) {
    const res = []; dst = canon(dst);
    for (let k = 0; k < (o.count || 4); k++) {
      this.flow++; const id = (++this.seq % 60000) + 1024, t0 = this.now; let r = null;
      const w = { d, match: p => p.proto === 'icmp' && (p.icmp.orig ? p.icmp.orig.id === id : p.icmp.id === id && p.icmp.type === 'echo-reply'), fn: p => { if (!r) r = { ok: p.icmp.type === 'echo-reply', type: p.icmp.type, from: p.src, ttl: p.ttl, ms: this.now - t0 }; } };
      this.waiters.push(w);
      const sent = d.on && this.sendIp(d, { src: o.src || null, dst, ttl: o.ttl, proto: 'icmp', icmp: { type: 'echo', id, seq: k + 1 }, ...(o.dscp ? { dscp: o.dscp } : {}) });
      if (sent) this.run(); this.waiters.splice(this.waiters.indexOf(w), 1);
      res.push(r || { ok: false, type: sent ? 'timeout' : 'no-route' });
    }
    return res;
  }
  trace(d, dst) {
    const hops = [];
    for (let ttl = 1; ttl <= 30; ttl++) { const r = this.ping(d, dst, { count: 1, ttl })[0]; hops.push(r); if (r.ok || (r.type !== 'ttl-exceeded' && r.type !== 'timeout') || (r.type === 'timeout' && hops.length > 3 && hops.slice(-3).every(h => h.type === 'timeout'))) break; }
    return hops;
  }
  /** Quality of a cable: delay and jitter in milliseconds, loss in percent, off = unplugged for now */
  quality(id, q) { const l = this.links.find(l => l.id === id); if (!l) return; const was = !!(l.q && l.q.off); l.q = q && (q.delay || q.jitter || q.loss || q.off) ? q : null; const all = this.links.filter(l => l.q); this.lag = all.reduce((n, l) => n + ((l.q.delay || 0) + (l.q.jitter || 0)) * 8, 0); this.lossy = all.some(l => l.q.loss); if (was !== !!(l.q && l.q.off)) this.changed(); }
  /* real programs send again when nothing comes back */
  again(fn, silent) { let was = this.delayed, r = fn(); for (let k = 0; (this.lossy || this.qloss || this.delayed !== was) && k < 4 && silent(r); k++) { was = this.delayed; r = fn(); } return r; }
  tcp(d, dst, port, req) { return this.again(() => this.tcpOnce(d, dst, port, req), r => r.state === 'timeout' || (req && r.state === 'open' && !r.res)); }
  tcpOnce(d, dst, port, req) {
    this.flow++; const sport = 49152 + (++this.seq % 16000); let state = 'timeout', dev = null, res = null;
    const send = (flags, data) => this.sendIp(d, { src: null, dst, proto: 'tcp', l4: { sport, dport: port, flags, data } });
    const w = { d, match: p => (p.proto === 'tcp' && p.l4.dport === sport) || (p.proto === 'icmp' && p.icmp.orig && p.icmp.orig.id === sport), fn: p => {
      if (p.proto === 'icmp') { state = 'unreachable'; return; }
      if (p.l4.flags === 'RST') state = 'refused';
      else if (p.l4.flags === 'SYN-ACK') { state = 'open'; dev = p.l4.dev; send('ACK'); if (req) send('PSH-ACK', { req }); }
      else if (p.l4.data && p.l4.data.res) { res = p.l4.data.res; send('FIN-ACK'); } } };
    this.waiters.push(w); if (!send('SYN')) state = 'unreachable'; this.run(); this.waiters.splice(this.waiters.indexOf(w), 1);
    return { state, dev: dev && this.get(dev), res };
  }
  dns(d, name) { return this.again(() => this.dnsOnce(d, name), r => r === undefined) || null; }
  dnsOnce(d, name) {
    const srv = d.host ? d.host.dns : d.c.nameServers[0]; if (!srv) return null; this.flow++;
    const sport = 49152 + (++this.seq % 16000); let a;
    const w = { d, match: p => p.proto === 'udp' && p.l4.dport === sport, fn: p => { a = p.l4.data.a; } };
    this.waiters.push(w); this.sendIp(d, { src: null, dst: srv, proto: 'udp', l4: { sport, dport: 53, data: { dns: 'query', q: name } } }); this.run(); this.waiters.splice(this.waiters.indexOf(w), 1);
    return a;
  }
  resolve(d, s) { return isV4(s) || isV6(s) ? canon(s) : this.dns(d, s); }
}

/* one-line description of a frame, for the packet list */
function describe(f) {
  if (f.type === 'eapol') return { proto: '802.1X', src: f.src, dst: f.dst, info: 'EAP ' + f.data.op };
  if (f.type === 'arp' || f.type === 'nd') { const a = f.data, v6 = f.type === 'nd'; return { proto: v6 ? 'ICMPv6' : 'ARP', src: a.sip || f.src, dst: a.op === 'request' ? (v6 ? 'solicited-node' : 'Broadcast') : a.tip, info: a.op === 'request' ? (v6 ? `Neighbor solicitation for ${a.tip}` : `Who has ${a.tip}? Tell ${a.sip}`) : (v6 ? `Neighbor advertisement: ${a.sip} is at ${a.smac}` : `${a.sip} is at ${a.smac}`) }; }
  const p = f.data; let proto = p.proto.toUpperCase(), info = '';
  if (p.proto === 'icmp') { if (fam(p.dst) === 6) proto = 'ICMPv6'; info = { echo: 'Echo request', 'echo-reply': 'Echo reply', 'ttl-exceeded': 'Time to live exceeded', unreachable: 'Destination net unreachable', 'host-unreachable': 'Destination host unreachable', prohibited: 'Administratively prohibited', 'port-unreachable': 'Port unreachable' }[p.icmp.type] + (p.icmp.seq ? ` seq=${p.icmp.seq}` : '') + ` ttl=${p.ttl}`; }
  else if (p.proto === 'gre' || p.proto === 'esp') { const x = p.inner; info = p.proto === 'esp' ? `Encrypted, SPI 0x${p.esp.spi.toString(16).toUpperCase()}` : `Carries ${describe({ type: 'ipv4', data: x }).proto} ${x.src} to ${x.dst}`; }
  else {
    const l = p.l4, x = l.data || {};
    if (x.op) { proto = 'DHCP'; info = x.type[0] + x.type.slice(1).toLowerCase() + (x.ip ? ` ${x.ip}` : '') + (x.giaddr ? ` via relay ${x.giaddr}` : ''); }
    else if (x.tftp || x.syslog || x.radius || x.capwap) { proto = x.tftp ? 'TFTP' : x.syslog ? 'SYSLOG' : x.radius ? 'RADIUS' : 'CAPWAP'; info = x.tftp ? `${x.tftp} ${x.name || ''}` : x.syslog || x.radius || x.capwap; }
    else if (x.ntp) { proto = 'NTP'; info = x.ntp === 'query' ? 'Client asks for the time' : `Server answers, stratum ${x.stratum}`; } else if (x.snmp) { proto = 'SNMP'; info = x.snmp === 'trap' ? 'Trap ' + x.trap : x.snmp === 'reply' ? (x.err || `Answer with ${x.list.length} values`) : `${x.snmp} ${x.oid || ''}`; } else if (x.ike) { proto = 'ISAKMP'; info = x.text || x.ike; } else if (x.esp) { proto = 'ESP'; info = `Encrypted, inside UDP 4500, SPI 0x${x.esp.spi.toString(16).toUpperCase()}`; }
    else if (x.dns) { proto = 'DNS'; info = x.dns === 'query' ? `Query A ${x.q}` : `Response ${x.q} is ${x.a || 'not found'}`; }
    else { if (x.req || x.res) proto = { 80: 'HTTP', 443: 'HTTPS', 22: 'SSH', 23: 'Telnet', 2000: 'SCCP', 1883: 'IoT', 25: 'SMTP', 110: 'POP3', 49: 'TACACS+', 9100: 'PRINT' }[x.req ? l.dport : l.sport] || proto; info = `${l.sport} > ${l.dport} [${l.flags || ''}]` + (typeof x.req === 'string' ? ' ' + x.req : x.res && x.res.status ? ' 200 OK' : ''); }
  }
  if (p.dscp) info += ` DSCP ${p.dscp === 46 ? 'EF' : p.dscp}`; return { proto, src: p.src, dst: p.dst, info };
}

export { Net, IP, NULL0, KINDS, isHost, isSwitch, isIos, short, BW, describe, newSw };
