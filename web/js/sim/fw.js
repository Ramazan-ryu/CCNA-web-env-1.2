/**
 * The firewall behind the windows in simfw.js. It has no settings of its own: every change becomes ordinary commands,
 * so the command line, the windows and exported configurations always agree.
 */
import { IP, isIos, short } from './engine.js';
import { Session, ruleText, aclRule, running } from './ios.js';

const SET = 'FW', NAT = 'FW_NAT', key = n => 'FW_' + short(n).replace(/[^A-Za-z0-9]/g, '_'), SYS = 'SYSTEM';
export const listName = (d, n) => (d.ifs[n] && d.ifs[n].aclIn) || key(n);
export const interfaces = d => Object.values(d.ifs).filter(i => ['eth', 'sub', 'serial'].includes(i.kind) && !i.l2 && !(i.kind === 'serial' && !i.link && !i.ip)).sort((a, b) => a.name.localeCompare(b.name, 'en', { numeric: true })).map(i => ({ name: i.name, short: short(i.name), label: i.desc || short(i.name), desc: i.desc, on: !i.shutdown, up: i.up, ip: i.ip, len: i.len, dhcp: i.dhcp, vlan: i.encap, nat: i.nat, guard: !!(i.aclIn && d.c.acls[i.aclIn]), cable: !!i.link || i.kind === 'sub' }));
/** 'any', '10.0.0.5' or '10.0.0.0/24' to an address and wildcard mask, and back. null when it is not an address */
export function side(text) { const s = String(text || '').trim().toLowerCase(); if (!s || s === 'any') return { any: true }; const [ip, l] = s.split('/'), len = l === undefined ? 32 : /^\d{1,2}$/.test(l) ? +l : -1; return IP.isV4(ip) && len >= 0 && len <= 32 ? len === 0 ? { any: true } : { ip: IP.netOf(ip, len), wild: IP.wild(len) } : null; }
export const sideShow = s => { if (s.any) return 'any'; if (s.wild === '0.0.0.0') return s.ip; const l = IP.maskLen(s.wild.split('.').map(x => 255 - x).join('.')); return l === null ? `${s.ip} ${s.wild}` : `${s.ip}/${l}`; };
export const portShow = p => !p ? '' : p.op === 'eq' ? String(p.a) : p.op === 'range' ? `${p.a}-${p.b}` : `${{ gt: '>', lt: '<', neq: '≠' }[p.op]}${p.a}`;
export function port(text) { const s = String(text || '').trim(); if (!s) return undefined; const m = /^(\d{1,5})(?:\s*-\s*(\d{1,5}))?$/.exec(s); if (!m || +m[1] < 1 || +m[1] > 65535 || (m[2] && (+m[2] > 65535 || +m[2] < +m[1]))) return null; return m[2] ? { op: 'range', a: +m[1], b: +m[2] } : { op: 'eq', a: +m[1] }; }

/** Rules of one interface, in order. A remark belongs to the rule below it. */
export function rules(d, n) { const a = d.c.acls[listName(d, n)], out = []; let note = ''; for (const r of (a && a.rules) || []) { if (r.remark) { note = r.remark; continue; } out.push({ ...r, note, sys: note === SYS }); note = ''; } return out; }
const system = (d, n, pools = d.c.dhcp.pools) => { const i = d.ifs[n], out = []; if (i.dhcp) out.push(aclRule('extended', 'permit', 'udp any eq bootps any eq bootpc')); if (i.ip && Object.values(pools).some(p => p.net === IP.netOf(i.ip, i.len) && p.len === i.len)) out.push(aclRule('extended', 'permit', 'udp any eq bootpc any eq bootps')); return out.map(r => ({ ...r, note: SYS })); };
const plain = s => { const v = s.replace(/[\x00-\x1f\x7f]+/g, ' ').trim().slice(0, 80); return v === SYS ? v + '.' : v; };
/** Commands that give an interface exactly these rules. Everything else is blocked, answers pass. */
export function setRules(d, n, list, opt = {}) {
  const name = listName(d, n), all = [...(opt.sys || system(d, n)), ...list.filter(r => !r.sys).map(r => ({ ...r, note: plain(r.note || '') }))]; return [`no ip access-list extended ${name}`, `ip access-list extended ${name}`, ...all.flatMap(r => [...(r.note ? ['remark ' + r.note] : []), ruleText(r, 'extended')]), ...(all.length ? [] : ['remark ' + SYS, 'deny ip any any']), 'exit',
    ...['tcp', 'udp', 'icmp'].map(p => `ip inspect name ${SET} ${p} router-traffic`), `interface ${n}`, `ip access-group ${name} in`, `ip inspect ${SET} in`, 'exit', ...watch(d, n)];
}
/* answers are recognised only if every interface with an address remembers what went through it */
const watch = (d, but) => Object.values(d.ifs).filter(i => i.name !== but && !i.l2 && ['eth', 'sub'].includes(i.kind) && (i.ip || i.dhcp) && !i.insIn).flatMap(i => [`interface ${i.name}`, `ip inspect ${SET} in`, 'exit']);
export const unguard = (d, n) => [`interface ${n}`, `no ip access-group ${listName(d, n)} in`, 'exit', `no ip access-list extended ${listName(d, n)}`];
export const extended = (d, n) => { const a = d.c.acls[listName(d, n)]; return !a || a.type === 'extended'; };

export const setInterface = (n, v) => [`interface ${n}`, ...(v.vlan ? [`encapsulation dot1q ${v.vlan}`] : []), v.desc ? 'description ' + v.desc : 'no description', ...(v.dhcp ? ['ip address dhcp'] : v.ip ? [`ip address ${v.ip} ${IP.mask(v.len)}`] : ['no ip address']), v.on ? 'no shutdown' : 'shutdown', 'exit'];

/** Internet sharing: everyone inside leaves with the address of the outside interface */
export const natNow = d => { const r = d.c.nat.rules.find(r => r.ifc); return r ? r.ifc : null; };
export function setNat(d, out, plan = {}) {
  const old = d.c.nat.rules.find(r => r.acl === NAT), ifs = Object.values(d.ifs).filter(i => !i.l2 && (i.kind === 'eth' || i.kind === 'sub')), at = i => plan[i.name] || (i.ip ? { ip: i.ip, len: i.len } : null), ins = out ? ifs.filter(i => i.name !== out && at(i)) : [];
  return [...(old ? [`no ip nat inside source list ${NAT} ${old.ifc ? 'interface ' + old.ifc : 'pool ' + old.pool}${old.overload ? ' overload' : ''}`] : []), ...(d.c.acls[NAT] ? [`no ip access-list standard ${NAT}`] : []), ...ifs.filter(i => i.nat || i.name === out || ins.includes(i)).flatMap(i => [`interface ${i.name}`, i.name === out ? 'ip nat outside' : ins.includes(i) ? 'ip nat inside' : 'no ip nat ' + i.nat, 'exit']),
    ...(out ? [`ip access-list standard ${NAT}`, ...ins.map(i => { const a = at(i); return `permit ${IP.netOf(a.ip, a.len)} ${IP.wild(a.len)}`; }), 'exit', `ip nat inside source list ${NAT} interface ${out} overload`] : [])];
}
export const forwards = d => d.c.nat.statics;
export function addForward(d, f) { const out = natNow(d), i = out && d.ifs[out]; if (!i || !i.ip) return null; const c = [`ip nat inside source static ${f.proto} ${f.ip} ${f.lport} ${i.ip} ${f.gport}`]; if (f.allow && i.aclIn) c.push(...setRules(d, out, [...rules(d, out), { action: 'permit', proto: f.proto, src: { any: true }, dst: { ip: i.ip, wild: '0.0.0.0' }, dport: { op: 'eq', a: f.gport }, note: f.note || '' }])); return c; }
export const dropForward = f => [`no ip nat inside source static ${f.proto ? `${f.proto} ${f.local} ${f.lport} ${f.global} ${f.gport}` : `${f.local} ${f.global}`}`];

/** DHCP for the network of one interface, as a range of addresses */
export function dhcpNow(d, n) {
  const i = d.ifs[n]; if (!i || !i.ip) return null; const net = IP.netOf(i.ip, i.len), e = Object.entries(d.c.dhcp.pools).find(([, p]) => p.net === net && p.len === i.len); if (!e) return null; const lo = IP.big(net) + 1n, hi = IP.big(IP.bcast(i.ip, i.len)) - 1n, out = x => d.c.dhcp.excluded.find(r => IP.big(r[0]) <= x && x <= IP.big(r[1]));
  let a = lo, b = hi, r; while (a < b && (r = out(a))) a = IP.big(r[1]) + 1n; while (b > a && (r = out(b))) b = IP.big(r[0]) - 1n; return { name: e[0], from: IP.str(a, 4), to: IP.str(b, 4), dns: e[1].dns || '' };
}
export function setDhcp(d, n, v, addr) {
  const i = addr || d.ifs[n], net = IP.netOf(i.ip, i.len), lo = IP.big(net) + 1n, hi = IP.big(IP.bcast(i.ip, i.len)) - 1n, old = Object.entries(d.c.dhcp.pools).filter(([, p]) => p.net === net && p.len === i.len).map(([k]) => k), c = [...old.map(k => `no ip dhcp pool ${k}`), ...d.c.dhcp.excluded.filter(r => IP.inNet(r[0], net, i.len)).map(r => `no ip dhcp excluded-address ${r[0]} ${r[1]}`)]; if (!v) return c;
  const s = x => IP.str(x, 4), a = IP.big(v.from), b = IP.big(v.to); if (a > lo) c.push(`ip dhcp excluded-address ${s(lo)} ${s(a - 1n)}`); if (b < hi) c.push(`ip dhcp excluded-address ${s(b + 1n)} ${s(hi)}`); c.push(`ip dhcp pool ${key(n)}`, `network ${net} ${IP.mask(i.len)}`, `default-router ${i.ip}`, ...(v.dns ? ['dns-server ' + v.dns] : []), 'exit'); return c;
}
/** A working firewall in one step: Internet on one side, the office on the other */
export function quick(d, v) {
  const lan = { ip: v.lanIp, len: v.lanLen }, net = IP.netOf(v.lanIp, v.lanLen), a = IP.big(net), top = IP.big(IP.bcast(v.lanIp, v.lanLen)), from = v.lanLen <= 25 ? a + 100n : a + 2n, to = v.lanLen <= 24 ? a + 200n : top - 1n, c = [...setInterface(v.wan, { desc: 'WAN', dhcp: v.wanDhcp, ip: v.wanIp, len: v.wanLen, on: true }), ...setInterface(v.lan, { desc: 'LAN', ...lan, on: true }), 'ip routing']; if (!v.wanDhcp && v.gw) c.push(`ip route 0.0.0.0 0.0.0.0 ${v.gw}`);
  if (v.dhcp) c.push(...setDhcp(d, v.lan, { from: IP.str(from, 4), to: IP.str(to, 4), dns: v.dns }, lan)); c.push(...setNat(d, v.wan, { [v.lan]: lan })); const boot = (x, y) => ({ ...aclRule('extended', 'permit', `udp any eq ${x} any eq ${y}`), note: SYS });
  c.push(...setRules(d, v.lan, [{ action: 'permit', proto: 'ip', src: { ip: net, wild: IP.wild(v.lanLen) }, dst: { any: true }, note: 'LAN to everywhere' }], { sys: v.dhcp ? [boot('bootpc', 'bootps')] : [] }), ...setRules(d, v.wan, [], { sys: v.wanDhcp ? [boot('bootps', 'bootpc')] : [] })); return c;
}
/** Keeps what depends on an interface in step with it: DHCP system rules and shared Internet */
export function follow(d, n) { return [...(d.c.inspect[SET] ? watch(d) : []), ...(d.ifs[n] && d.ifs[n].aclIn && extended(d, n) ? setRules(d, n, rules(d, n)) : []), ...(d.c.nat.rules.some(r => r.acl === NAT) ? setNat(d, natNow(d)) : [])]; }
export const defaultGw = d => (d.c.statics.find(s => s.fam === 4 && s.len === 0) || {}).nh || (Object.values(d.ifs).find(i => i.dhcpGw) || {}).dhcpGw || '';

/** Types the commands into the firewall and saves. Returns the first refusal, or null. */
export function apply(sim, id, cmds, keep = false) { const d = sim.dev(id); if (!isIos(d) || !d.on) return 'off'; let bad = null; const s = new Session(sim.net, d); s.mode = 'config'; sim.net.quietly(() => { for (const c of cmds) { const o = s.exec(c); if (/^\s*\^|^%(?!DHCP)|^Bad /m.test(o) && !/^no /.test(c) && !bad) bad = `${c}: ${o.trim().split('\n').pop()}`; } }); if (!keep) d.startup = running(sim.net, d); for (const i of Object.values(d.ifs)) if (i.dhcp && i.up && !i.ip) sim.net.dhcp(d, i); sim.save(); return bad; }
