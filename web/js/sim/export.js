/** Prepares simulated devices for real programs: port names of the target, PC settings as start scripts. */
import { simPorts, HOST, PCS, airLinks } from './sim.js';
import { IP } from './engine.js';
const PHY = /(TenGigabitEthernet|GigabitEthernet|FastEthernet|Ethernet|Serial)\d+(?:\/\d+)+/g;
/** Added ports become the next ordinary ones: other programs give ports a number, not a name of our choice */
function usual(T) {
  const links = T.links.map(l => ({ ...l, a: { ...l.a }, b: { ...l.b } })), nodes = T.nodes.map(n => {
    if (!n.sim || !(n.sim.extra || []).length) return n; const old = simPorts(n, T.links), e = old.filter(p => p.kind === 'ethernet').length, m = { ...n, ethernet: e, serial: Math.max(2, old.length - e), sim: { ...n.sim, extra: undefined, ports: undefined }, config: null }, now = simPorts(m), map = new Map(), ids = new Map();
    for (const k of ['ethernet', 'serial']) { const b = now.filter(p => p.kind === k); old.filter(p => p.kind === k).forEach((p, i) => { if (b[i]) { map.set(p.name, b[i].name); ids.set(k + p.id, b[i].id); } }); }
    for (const l of links) for (const x of [l.a, l.b]) if (x.node === n.id && ids.has(l.kind + x.port)) x.port = ids.get(l.kind + x.port); return { ...m, config: typeof n.config === 'string' ? n.config.replace(PHY, x => map.get(x) || x) : n.config };
  }); return { ...T, nodes, links };
}
/** Other programs know routers, switches and computers. Access points and IP phones become bridges, so everything stays connected. */
function plain(T) {
  const like = { laptop: 'pc', phone: 'pc', iot: 'pc', wlc: 'server', printer: 'pc' }, flat = new Set(T.nodes.filter(n => ['ap', 'ipphone'].includes(n.role)).map(n => n.id)), nets = [...T.nets, ...T.nodes.filter(n => flat.has(n.id)).map(n => ({ id: n.id, name: n.name, type: 'bridge', x: n.x, y: n.y }))];
  const nodes = T.nodes.filter(n => !flat.has(n.id)).map(n => ({ ...n, role: like[n.role] || n.role, ...(PCS(n.role) ? { ethernet: simPorts(n, T.links).length } : like[n.role] ? { ethernet: 1 } : {}) })), by = new Map(nodes.map(n => [n.id, n])), own = n => !['iol', 'dynamips'].includes(n.type);
  const links = [...T.links.filter(l => l.kind !== 'console').map(l => ({ ...l, a: { ...l.a }, b: { ...l.b } })), ...airLinks(T).map(([n, a], i) => ({ id: 'air' + i, kind: 'ethernet', a: { node: n, port: 0 }, b: { net: a } }))]; for (const l of links) for (const k of ['a', 'b']) if (flat.has(l[k].node)) l[k] = { net: l[k].node };
  /* a serial cable between plain routers becomes an Ethernet cable on a free port */
  for (const l of links) if (l.kind === 'serial' && [l.a, l.b].every(e => by.has(e.node) && own(by.get(e.node)))) { for (const e of [l.a, l.b]) { const n = by.get(e.node), was = (simPorts(n, T.links).find(p => p.kind === 'serial' && p.id === e.port) || {}).name, used = links.flatMap(x => x === l || x.kind !== 'ethernet' ? [] : [x.a, x.b]).filter(x => x.node === n.id).map(x => x.port); let p = 0; while (used.includes(p)) p++; const now = (simPorts({ ...n, ethernet: Math.max(n.ethernet || 4, p + 1) }).find(x => x.kind === 'ethernet' && x.id === p) || {}).name; if (typeof n.config === 'string' && was && now) n.config = n.config.split(/^!$/m).filter(b => !new RegExp(`^\\s*interface ${now}\\s*$`, 'm').test(b)).join('!').replaceAll(was, now).replace(/^ (clock rate|encapsulation ppp).*\n/gm, ''); e.port = p; } l.kind = 'ethernet'; }
  return { ...T, nodes, nets, links: links.filter(l => !(l.a.net !== undefined && l.b.net !== undefined)).map(({ cable, ...l }) => l) };
}
/* real devices take only plain letters in their notes */
const IOSISH = n => typeof n.config === 'string' && ['router', 'switch', 'firewall'].includes(n.role);
const isAsav = n => n.role === 'firewall' && n.sim && n.sim.asa, move = (T, ids, by) => T.links.map(l => { const e = x => ids.has(x.node) ? { ...x, port: x.port + by } : x; return l.kind === 'ethernet' ? { ...l, a: e(l.a), b: e(l.b) } : l; });
/* a virtual ASA has its management port first, so every other port moves on by one */
const mgmt = T => { const ids = new Set(T.nodes.filter(isAsav).map(n => n.id)); return ids.size ? { ...T, links: move(T, ids, 1), nodes: T.nodes.map(n => ids.has(n.id) ? { ...n, ethernet: Math.min(32, (n.ethernet ?? 4) + 1) } : n) } : T; };
/** A lab from another program for the simulator: a virtual ASA becomes a simulated one */
export function fromImport(T) {
  const asa = T.nodes.filter(n => n.role === 'firewall' && !n.sim && (/asa/i.test(`${n.template || ''} ${n.type || ''}`) || /^ nameif /m.test(n.config || ''))), ids = new Set(asa.filter(n => !T.links.some(l => l.kind === 'ethernet' && [l.a, l.b].some(e => e.node === n.id && e.port === 0))).map(n => n.id));
  return asa.length ? { ...T, links: move(T, ids, -1), nodes: T.nodes.map(n => asa.includes(n) ? { ...n, template: null, type: null, image: null, ethernet: Math.max(1, (n.ethernet ?? 4) - (ids.has(n.id) ? 1 : 0)), sim: { startup: null, asa: true } } : n) } : T;
}
export function forExport(kind, topology) {
  if (kind === 'json') return topology; topology = { ...topology, nodes: topology.nodes.map(n => IOSISH(n) ? { ...n, config: n.config.replace(/^( *(?:description|remark|banner)\b.*)$/gm, l => l.replace(/[^\x20-\x7e]/g, '?')) } : n) }; if (!['pt', 'ptb'].includes(kind)) topology = mgmt(plain(usual(topology))); const cml = kind === 'cml', eve = kind === 'eve' || kind === 'unl';
  return { ...topology, nodes: topology.nodes.map(n => {
    const s = n.sim; if (!s) return n; const used = topology.links.flatMap(l => [l.a, l.b]).filter(e => e.node === n.id).length;
    if (HOST(n.role)) {
      const dhcp = s.mode === 'dhcp'; if (n.config || (!s.ip && !dhcp) || used > 1 || kind === 'pt') return n;
      if (cml) return { ...n, config: `# this is a shell script which will be sourced at boot\nhostname ${n.name}\n# configurable user account\nUSERNAME=cisco\nPASSWORD=cisco\n${dhcp ? 'udhcpc -i eth0\n' : `ifconfig eth0 ${s.ip} netmask ${IP.mask(s.len)} up\n${s.gw ? `route add default gw ${s.gw}\n` : ''}${s.dns ? `echo "nameserver ${s.dns}" > /etc/resolv.conf\n` : ''}`}` };
      return n.role === 'pc' && kind !== 'pt' ? { ...n, config: `set pcname ${n.name}\n${dhcp ? 'ip dhcp\n' : `ip ${s.ip}/${s.len}${s.gw ? ' ' + s.gw : ''}\n${s.dns ? `ip dns ${s.dns}\n` : ''}`}` } : n;
    }
    if (s.asa && kind !== 'pt') return n; const role = n.role === 'firewall' ? 'router' : n.role; /* the simple firewall is configured like a router */ if (!n.config) return { ...n, role };
    const from = simPorts(n, topology.links), last = Math.max(3, ...topology.links.flatMap(l => [l.a, l.b]).filter(e => e.node === n.id).map(e => from.findIndex(p => p.id === e.port))), count = eve ? Math.max(n.ethernet ?? 4, last + 1) : cml ? Math.ceil((last + 1) / 4) * 4 : 99;
    const map = new Map(); from.forEach((p, i) => { if (p.kind === 'serial') { if (n.type || kind === 'pt') map.set(p.name, p.name); } else if (eve && n.template) map.set(p.name, p.name); else if (i < count) map.set(p.name, cml ? `Ethernet${i >> 2}/${i & 3}` : eve && role === 'switch' ? `GigabitEthernet${i >> 2}/${i & 3}` : p.name); });
    let c = n.config.split(/^!$/m).filter(b => { const m = /^\s*interface (\S+)/.exec(b); PHY.lastIndex = 0; const p = m && PHY.exec(m[1]); return !p || map.has(p[0]); }).join('!').replace(PHY, x => map.get(x) || x);
    if (role === 'switch' && (cml || eve)) c = c.replace(/^ switchport mode trunk$/gm, ' switchport trunk encapsulation dot1q\n switchport mode trunk');
    return { ...n, role, config: c };
  }) };
}
