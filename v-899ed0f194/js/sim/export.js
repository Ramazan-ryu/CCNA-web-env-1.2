/** Prepares simulated devices for real programs: port names of the target, PC settings as start scripts. */
import { simPorts, HOST } from './sim.js';
import { IP } from './engine.js';
const PHY = /(GigabitEthernet|FastEthernet|Ethernet|Serial)\d+(?:\/\d+)+/g;
export function forExport(kind, topology) {
  if (kind === 'json') return topology; const cml = kind === 'cml', eve = kind === 'eve' || kind === 'unl';
  return { ...topology, nodes: topology.nodes.map(n => {
    const s = n.sim; if (!s) return n; const used = topology.links.flatMap(l => [l.a, l.b]).filter(e => e.node === n.id).length;
    if (HOST(n.role)) {
      const dhcp = s.mode === 'dhcp'; if (n.config || (!s.ip && !dhcp) || used > 1) return n;
      if (cml) return { ...n, config: `# this is a shell script which will be sourced at boot\nhostname ${n.name}\n# configurable user account\nUSERNAME=cisco\nPASSWORD=cisco\n${dhcp ? 'udhcpc -i eth0\n' : `ifconfig eth0 ${s.ip} netmask ${IP.mask(s.len)} up\n${s.gw ? `route add default gw ${s.gw}\n` : ''}${s.dns ? `echo "nameserver ${s.dns}" > /etc/resolv.conf\n` : ''}`}` };
      return n.role === 'pc' && kind !== 'pt' ? { ...n, config: `set pcname ${n.name}\n${dhcp ? 'ip dhcp\n' : `ip ${s.ip}/${s.len}${s.gw ? ' ' + s.gw : ''}\n${s.dns ? `ip dns ${s.dns}\n` : ''}`}` } : n;
    }
    const role = n.role === 'firewall' ? 'router' : n.role; /* a simulated firewall is configured like a router */ if (!n.config) return { ...n, role };
    const from = simPorts(n, topology.links), last = Math.max(3, ...topology.links.flatMap(l => [l.a, l.b]).filter(e => e.node === n.id).map(e => from.findIndex(p => p.id === e.port))), count = eve ? Math.max(n.ethernet ?? 4, last + 1) : cml ? Math.ceil((last + 1) / 4) * 4 : 99;
    const map = new Map(); from.forEach((p, i) => { if (p.kind === 'serial' || (eve && n.template)) map.set(p.name, p.name); else if (i < count) map.set(p.name, cml ? `Ethernet${i >> 2}/${i & 3}` : eve && role === 'switch' ? `GigabitEthernet${i >> 2}/${i & 3}` : p.name); });
    let c = n.config.split(/^!$/m).filter(b => { const m = /^\s*interface (\S+)/.exec(b); PHY.lastIndex = 0; const p = m && PHY.exec(m[1]); return !p || map.has(p[0]); }).join('!').replace(PHY, x => map.get(x) || x);
    if (role === 'switch' && (cml || eve)) c = c.replace(/^ switchport mode trunk$/gm, ' switchport trunk encapsulation dot1q\n switchport mode trunk');
    return { ...n, role, config: c };
  }) };
}
