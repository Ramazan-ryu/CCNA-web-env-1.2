/** Commands for access control: IPv6 and VLAN access lists, logins checked by RADIUS or TACACS+ servers, and copies to a TFTP server. */
import { IP } from './engine.js';
import { C, ERR, MORE, load, running } from './ios.js';

export const X = s => (s.d ? s.d.c : s).x ||= { acl6: {}, maps: {}, filters: {}, aaa: false, login: {}, authz: false, servers: { radius: {}, tacacs: {} }, groups: {}, snoop: { on: false, vlans: [] }, dai: [] };
const ports = (w, k) => { const N = { www: 80, ftp: 21, 'ftp-data': 20, telnet: 23, smtp: 25, domain: 53, ssh: 22, tftp: 69, pop3: 110, ntp: 123, snmp: 161, https: 443 }; if (!['eq', 'neq', 'gt', 'lt', 'range'].includes(w[k])) return [null, k]; const n = v => N[v] ?? (/^\d+$/.test(v || '') && +v < 65536 ? +v : ERR('% Invalid input: a port number is expected.')); return w[k] === 'range' ? [{ op: 'range', a: n(w[k + 1]), b: n(w[k + 2]) }, k + 3] : [{ op: w[k], a: n(w[k + 1]) }, k + 2]; };

/* ---------- IPv6 access lists ---------- */
function rule6(action, text) {
  const w = text.trim().toLowerCase().split(/\s+/), r = { action }; let k = 0; r.proto = w[k++]; if (!['ipv6', 'tcp', 'udp', 'icmp'].includes(r.proto)) ERR('% Invalid input: start with ipv6, tcp, udp or icmp.');
  const side = () => { const x = w[k++]; if (x === undefined) ERR('% Incomplete command.'); if (x === 'any') return { any: true }; if (x === 'host') { const ip = w[k++]; return IP.isV6(ip || '') ? { ip: IP.canon(ip), len: 128 } : ERR('% Invalid input: an IPv6 address is expected.'); } const [a, l] = x.split('/'); return IP.isV6(a) && /^\d+$/.test(l || '') && +l <= 128 ? { ip: IP.netOf(a, +l), len: +l } : ERR('% Invalid input: write 2001:DB8::/64, host ADDRESS or any.'); };
  r.src = side(); if (/tcp|udp/.test(r.proto)) [r.sport, k] = ports(w, k); r.dst = side(); if (/tcp|udp/.test(r.proto)) [r.dport, k] = ports(w, k); if (r.proto === 'icmp' && /^echo-(request|reply)$/.test(w[k] || '')) r.icmp = w[k++] === 'echo-request' ? 'echo' : 'echo-reply'; if (/^log(-input)?$/.test(w[k] || '')) { r.log = true; k++; } if (w[k] === 'time-range' && w[k + 1]) { r.tr = text.trim().split(/\s+/)[k + 1]; k += 2; } if (k < w.length) ERR(`% Invalid input: "${w[k]}" is not understood here.`); return r;
}
const s6 = x => x.any ? 'any' : x.len === 128 ? 'host ' + x.ip : `${x.ip}/${x.len}`, p6 = p => p ? ` ${p.op} ${p.a}${p.op === 'range' ? ' ' + p.b : ''}` : '', text6 = r => r.remark ? 'remark ' + r.remark : `${r.action} ${r.proto} ${s6(r.src)}${p6(r.sport)} ${s6(r.dst)}${p6(r.dport)}${r.icmp ? ' ' + (r.icmp === 'echo' ? 'echo-request' : r.icmp) : ''}${r.log ? ' log' : ''}${r.tr ? ' time-range ' + r.tr : ''}`;
MORE.prompt.acl6 = '(config-ipv6-acl)#';
C('config', 'ipv6 access-list <n:word>', (s, a, no) => { if (no) { delete X(s).acl6[a.n]; return; } X(s).acl6[a.n] ||= []; s.mode = 'acl6'; s.ctx = { acl: a.n }; }, true);
C('acl6', '<k:permit|deny> <x:line>', (s, a, no) => { const l = X(s).acl6, r = rule6(a.k, a.x); if (no) l[s.ctx.acl] = l[s.ctx.acl].filter(o => text6(o) !== text6(r)); else l[s.ctx.acl].push(r); }, true); C('acl6', 'sequence <n:int:1-99999> <k:permit|deny> <x:line>', (s, a) => { X(s).acl6[s.ctx.acl].push(rule6(a.k, a.x)); }); C('acl6', 'remark <x:line>', (s, a) => { X(s).acl6[s.ctx.acl].push({ remark: a.x }); });
C('if', 'ipv6 traffic-filter <n:word> <d:in|out>', (s, a, no) => { for (const i of s.ifs()) i[a.d === 'in' ? 'acl6In' : 'acl6Out'] = no ? null : a.n; }, true);
C('user priv', 'show ipv6 access-list', s => Object.entries(X(s).acl6).map(([n, l]) => `IPv6 access list ${n}\n` + l.filter(r => !r.remark).map((r, i) => `    ${text6(r)}${r.hits ? ` (${r.hits} match${r.hits > 1 ? 'es' : ''})` : ''} sequence ${(i + 1) * 10}`).join('\n')).join('\n'));

/* ---------- numbering, VLAN access maps ---------- */
C('config', 'ip access-list resequence <n:word> <a:int:1-99999> <b:int:1-99999>', (s, a) => { const l = s.d.c.acls[a.n] || ERR('% Access list does not exist'); let q = a.a; for (const r of l.rules) if (!r.remark) { r.seq = q; q += a.b; } });
const onSwitch = s => s.d.kind === 'switch' || ERR('% This command is only for switches'); MORE.prompt.vmap = '(config-access-map)#';
const openMap = (s, n, q) => { onSwitch(s); const m = X(s).maps[n] ||= []; let e = m.find(x => x.seq === q); if (!e) { e = { seq: q, match: [], action: 'forward' }; m.push(e); m.sort((a, b) => a.seq - b.seq); } s.mode = 'vmap'; s.ctx = { e }; };
C('config', 'vlan access-map <n:word>', (s, a, no) => { if (no) { delete X(s).maps[a.n]; return; } openMap(s, a.n, Math.max(0, ...(X(s).maps[a.n] || []).map(e => e.seq)) + 10); }, true); C('config', 'vlan access-map <n:word> <q:int:1-65535>', (s, a, no) => { if (no) { X(s).maps[a.n] = (X(s).maps[a.n] || []).filter(e => e.seq !== a.q); return; } openMap(s, a.n, a.q); }, true);
C('vmap', 'match ip address <x:line>', (s, a) => { s.ctx.e.match = [...new Set([...s.ctx.e.match, ...a.x.split(/\s+/)])]; }); C('vmap', 'action <a:drop|forward>', (s, a) => { s.ctx.e.action = a.a; });
C('config', 'vlan filter <n:word> vlan-list <v:vl>', (s, a, no) => { onSwitch(s); const l = a.v.split(',').flatMap(p => { const [x, y = x] = p.split('-').map(Number); return Array.from({ length: y - x + 1 }, (_, i) => x + i); }), f = X(s).filters, old = f[a.n] || []; f[a.n] = no ? old.filter(v => !l.includes(v)) : [...new Set([...old, ...l])].sort((x, y) => x - y); if (!f[a.n].length) delete f[a.n]; }, true);
C('user priv', 'show vlan access-map', s => Object.entries(X(s).maps).map(([n, m]) => m.map(e => `Vlan access-map "${n}" ${e.seq}\n  Match clauses:${e.match.length ? '\n    ip address: ' + e.match.join(' ') : ''}\n  Action:\n    ${e.action}`).join('\n')).join('\n')); C('user priv', 'show vlan filter', s => Object.entries(X(s).filters).map(([n, v]) => `VLAN Map ${n} is filtering VLANs:\n  ${v.join(',')}`).join('\n'));

/* ---------- layer 2 protection ---------- */
const vl = t => t.split(',').flatMap(p => { const [x, y = x] = p.split('-').map(Number); return Array.from({ length: y - x + 1 }, (_, i) => x + i); }), mix = (old, l, no) => no ? old.filter(v => !l.includes(v)) : [...new Set([...old, ...l])].sort((x, y) => x - y);
C('config', 'ip dhcp snooping', (s, a, no) => { onSwitch(s); X(s).snoop.on = !no; }, true); C('config', 'ip dhcp snooping vlan <v:vl>', (s, a, no) => { onSwitch(s); X(s).snoop.vlans = mix(X(s).snoop.vlans, vl(a.v), no); }, true); C('config', 'ip dhcp snooping information option', () => {}, true); C('config', 'ip arp inspection vlan <v:vl>', (s, a, no) => { onSwitch(s); X(s).dai = mix(X(s).dai, vl(a.v), no); }, true);
C('if', 'ip dhcp snooping trust', (s, a, no) => { X(s); for (const i of s.ifs()) i.snoopTrust = !no; }, true); C('if', 'ip arp inspection trust', (s, a, no) => { X(s); for (const i of s.ifs()) i.daiTrust = !no; }, true);
C('user priv', 'show ip dhcp snooping', s => { const x = X(s).snoop; return `Switch DHCP snooping is ${x.on ? 'enabled' : 'disabled'}\nDHCP snooping is configured on following VLANs:\n${x.vlans.join(',') || 'none'}\nInterface           Trusted\n${Object.values(s.d.ifs).filter(i => i.snoopTrust).map(i => i.name.padEnd(20) + 'yes').join('\n')}`; });
C('user priv', 'show ip dhcp snooping binding', s => 'MacAddress          IpAddress        VLAN  Interface\n' + [...s.d.rt.snoop].map(([k, b]) => { const [m, v] = k.split('|'); return m.padEnd(20) + b.ip.padEnd(17) + v.padEnd(6) + b.port; }).join('\n')); C('user priv', 'show ip arp inspection', s => `ARP inspection is on in VLANs: ${X(s).dai.join(',') || 'none'}\nTrusted: ${Object.values(s.d.ifs).filter(i => i.daiTrust).map(i => i.name).join(', ') || 'none'}`);
C('user priv', 'show ip interface <i:if>', (s, a) => { const i = s.d.ifs[a.i]; if (!i) return '% Invalid interface'; return `${i.name} is ${i.shutdown ? 'administratively down' : i.up ? 'up' : 'down'}, line protocol is ${i.up ? 'up' : 'down'}\n  ${i.ip ? `Internet address is ${i.ip}/${i.len}` : 'Internet protocol processing disabled'}\n  Outgoing access list is ${i.aclOut || 'not set'}\n  Inbound  access list is ${i.aclIn || 'not set'}`; });

/* ---------- AAA ---------- */
C('config', 'aaa new-model', (s, a, no) => { X(s).aaa = !no; }, true);
const needAaa = s => X(s).aaa || ERR('% Enter "aaa new-model" first.');
function methods(s, text) { const w = text.toLowerCase().split(/\s+/), out = []; for (let k = 0; k < w.length; k++) { if (w[k] === 'group') { const g = text.split(/\s+/)[++k]; if (!g) ERR('% Incomplete command.'); out.push('group ' + (/^(radius|tacacs\+)$/i.test(g) ? g.toLowerCase() : g)); } else if (['local', 'local-case', 'enable', 'line', 'none', 'if-authenticated'].includes(w[k])) out.push(w[k]); else ERR(`% Invalid input: "${w[k]}" is not a login method. Use group radius, group tacacs+, local, enable, line or none.`); } return out; }
C('config', 'aaa authentication login <n:word> <x:line>', (s, a) => { needAaa(s); X(s).login[a.n] = methods(s, a.x); }); C('config', 'aaa authentication login <n:word>', (s, a) => { delete X(s).login[a.n]; }, 'only');
C('config', 'aaa authorization exec default <x:line>', (s, a, no) => { needAaa(s); X(s).authz = no ? false : methods(s, a.x); }, true); C('config', 'aaa authorization exec default', s => { X(s).authz = false; }, 'only');
const note = (s, a, no, raw) => { const c = s.d.c; c.misc = c.misc.filter(x => x !== raw); if (!no) c.misc.push(raw); }; for (const p of ['aaa accounting <x:line>', 'aaa session-id common', 'aaa authentication enable <x:line>', 'aaa authorization network <x:line>', 'aaa authorization console']) C('config', p, note, true);
for (const k of ['radius', 'tacacs']) {
  const open = (s, n) => { s.mode = k; s.ctx = { srv: X(s).servers[k][n] ||= { ip: null, key: '' } }; }; MORE.prompt[k] = k === 'radius' ? '(config-radius-server)#' : '(config-server-tacacs)#';
  C('config', `${k} server <n:word>`, (s, a, no) => { if (no) { delete X(s).servers[k][a.n]; return; } open(s, a.n); }, true); C(k, 'address ipv4 <i:ip>', (s, a) => { s.ctx.srv.ip = a.i; }); C(k, 'key <x:line>', (s, a) => { s.ctx.srv.key = a.x.replace(/^[07] /, ''); }); if (k === 'radius') { C(k, 'address ipv4 <i:ip> auth-port <p:int:1-65535>', (s, a) => { s.ctx.srv.ip = a.i; }); C(k, 'address ipv4 <i:ip> auth-port <p:int:1-65535> acct-port <q:int:1-65535>', (s, a) => { s.ctx.srv.ip = a.i; }); }
  C('config', `${k}-server host <i:ip>`, (s, a, no) => { if (no) delete X(s).servers[k][a.i]; else X(s).servers[k][a.i] = { ip: a.i, key: X(s)[k + 'Key'] || '' }; }, true); C('config', `${k}-server host <i:ip> key <x:line>`, (s, a) => { X(s).servers[k][a.i] = { ip: a.i, key: a.x }; }); C('config', `${k}-server key <x:line>`, (s, a) => { X(s)[k + 'Key'] = a.x; for (const v of Object.values(X(s).servers[k])) v.key ||= a.x; });
}
C('config', 'aaa group server <k:radius|tacacs+> <n:word>', (s, a) => { needAaa(s); const g = X(s).groups[a.n] ||= { kind: a.k === 'radius' ? 'radius' : 'tacacs', list: [] }; s.mode = 'aaagroup'; s.ctx = { g }; }); MORE.prompt.aaagroup = '(config-sg)#'; C('aaagroup', 'server name <n:word>', (s, a, no) => { const g = s.ctx.g; g.list = g.list.filter(x => x !== a.n); if (!no) g.list.push(a.n); }, true); C('aaagroup', 'server <i:ip>', (s, a) => { s.ctx.g.list.push(a.i); });
C('line', 'login authentication <n:word>', (s, a, no) => { needAaa(s); s.d.c.lines[s.ctx.line].auth = no || a.n === 'default' ? null : a.n; }, true);
C('priv', 'show aaa servers', s => ['radius', 'tacacs'].flatMap(k => Object.entries(X(s).servers[k]).map(([n, v]) => `${k.toUpperCase()}: ${n}, host ${v.ip || 'not set'}, ${ask(s.net, s.d, k, v, '', '') === null ? 'no answer' : 'answers'}`)).join('\n') || 'No servers');

/** One question to one server. True or false is its answer, with the privilege level; null means there was none. */
export function ask(net, d, kind, srv, user, pass) {
  if (!srv.ip) return null; if (kind === 'radius') { const r = net.udp(d, srv.ip, 1812, { radius: 'request', user, pass, key: srv.key }); return r.data ? { ok: r.data.radius === 'accept', priv: r.data.priv, vlan: r.data.vlan } : null; }
  const r = net.tcp(d, srv.ip, 49, { user, pass, key: srv.key }); return r.state === 'open' && r.res && !r.res.err ? r.res : null;
}
/** Tries the login methods in order. The next one is used only when a method gives no answer. */
function check(s, l, user, pass) {
  const d = s.d, x = X(s); for (const m of x.login[l.auth || 'default'] || ['local']) {
    if (m === 'none') return { priv: 1 }; if (m === 'line') { if (!l.password) continue; return l.password === pass ? { priv: 1 } : false; } if (m === 'enable') { const e = d.c.enableSecret ?? d.c.enablePassword; if (e === null) continue; return e === pass ? { priv: 1 } : false; }
    if (m.startsWith('local')) { const u = Object.hasOwn(d.c.users, user) && d.c.users[user]; return u && u.secret === pass ? { priv: u.priv } : false; }
    const g = m.slice(6), kind = g === 'radius' ? 'radius' : g === 'tacacs+' ? 'tacacs' : (x.groups[g] || {}).kind; if (!kind) continue; const all = x.servers[kind], list = x.groups[g] ? x.groups[g].list.map(n => all[n] || Object.values(all).find(v => v.ip === n)).filter(Boolean) : Object.values(all);
    for (const v of list) { const r = ask(s.net, d, kind, v, user, pass); if (r) { s.net.syslog(d, `%SEC_LOGIN-${r.ok ? '5-LOGIN_SUCCESS: Login Success' : '4-LOGIN_FAILED: Login failed'} [user: ${user}] [server: ${v.ip}]`); return r.ok ? { priv: r.priv || 1 } : false; } }
  }
  return false;
}
MORE.login = (s, l, user) => {
  const x = s.d.c.x; if (!x || !x.aaa || (!s.remote && !x.login[l.auth || 'default'])) return false; if ((x.login[l.auth || 'default'] || [])[0] === 'none') return true; let u = user, tries = 0;
  const pw = () => s.ask('Password: ', v => { const r = check(s, l, u, v); if (r) { if (x.authz && s.remote && r.priv >= 15) s.mode = 'priv'; return; } if (++tries > 2) { s.done = true; return '% Authentication failed'; } if (user) pw(); else nm(); return '% Authentication failed\n'; }), nm = () => s.ask('Username: ', v => { u = v; pw(); }, true); if (user) pw(); else nm(); return true;
};

/* ---------- copies on a TFTP server ---------- */
const tftp = (s, m, fn) => { const own = `${s.host()}-confg`.toLowerCase(); s.ask('Address or name of remote host []? ', ip => { const a = s.net.resolve(s.d, ip.trim() || '-'); if (!a) return '%Error: the server name or address is not known'; s.ask(m === 'put' ? `Destination filename [${own}]? ` : 'Source filename []? ', f => fn(a, (f.trim() || (m === 'put' ? own : '')).replace(/[^\w.-]/g, '_').slice(0, 60)), true); }, true); };
const bad = r => ({ timeout: '%Error opening tftp: (Timed out)', refused: '%Error opening tftp: (The TFTP service is off on this server)', unreachable: '%Error opening tftp: (Destination unreachable)' }[r.state]);
for (const [k, get] of [['running-config', s => running(s.net, s.d)], ['startup-config', s => s.d.startup]]) {
  C('priv', `copy ${k} tftp:`, s => { const text = get(s); if (!text) return '%Error: startup-config is not present'; tftp(s, 'put', (ip, name) => { const r = s.net.udp(s.d, ip, 69, { tftp: 'put', name, text }); return bad(r) || `!!\n${text.length} bytes copied to ${name} on ${ip}`; }); });
  C('priv', `copy tftp: ${k}`, s => { tftp(s, 'get', (ip, name) => { if (!name) return '%Error: no file name'; const r = s.net.udp(s.d, ip, 69, { tftp: 'get', name }); if (bad(r)) return bad(r); if (r.data.tftp !== 'ok') return `%Error opening tftp://${ip}/${name} (No such file)`; if (k === 'startup-config') { s.d.startup = r.data.text; return `Loading ${name} from ${ip}: !\n[OK - ${r.data.text.length} bytes]`; } const no = load(s.net, s.d, r.data.text); return `Loading ${name} from ${ip}: !\n[OK - ${r.data.text.length} bytes]${no.length ? '\n% Not understood: ' + no.slice(0, 5).join('; ') : ''}`; }); });
}

/* ---------- running configuration ---------- */
MORE.global.push(c => {
  const x = c.x, o = []; if (!x) return o; if (x.aaa) o.push('aaa new-model'); for (const [n, g] of Object.entries(x.groups)) o.push(`aaa group server ${g.kind === 'radius' ? 'radius' : 'tacacs+'} ${n}`, ...g.list.map(v => (IP.isV4(v) ? ' server ' : ' server name ') + v), '!'); for (const [n, m] of Object.entries(x.login)) o.push(`aaa authentication login ${n} ${m.join(' ')}`); if (x.authz) o.push(`aaa authorization exec default ${x.authz.join(' ')}`);
  for (const [k, l] of Object.entries(x.servers)) for (const [n, v] of Object.entries(l)) o.push(`${k} server ${n}`, ...(v.ip ? [` address ipv4 ${v.ip}${k === 'radius' ? ' auth-port 1812 acct-port 1813' : ''}`] : []), ...(v.key ? [' key ' + v.key] : []), '!');
  for (const [n, l] of Object.entries(x.acl6)) o.push('ipv6 access-list ' + n, ...l.map(r => ' ' + text6(r)), '!'); for (const [n, m] of Object.entries(x.maps)) for (const e of m) o.push(`vlan access-map ${n} ${e.seq}`, ...(e.match.length ? [' match ip address ' + e.match.join(' ')] : []), ...(e.mac ? [' match mac address ' + e.mac.join(' ')] : []), ' action ' + e.action, '!'); for (const [n, v] of Object.entries(x.filters)) o.push(`vlan filter ${n} vlan-list ${v.join(',')}`); if (x.snoop.on) o.push('ip dhcp snooping'); if (x.snoop.vlans.length) o.push('ip dhcp snooping vlan ' + x.snoop.vlans.join(',')); if (x.dai.length) o.push('ip arp inspection vlan ' + x.dai.join(',')); return o;
});
MORE.ifc.push(i => [...(i.snoopTrust ? ['ip dhcp snooping trust'] : []), ...(i.daiTrust ? ['ip arp inspection trust'] : []), ...(i.acl6In ? [`ipv6 traffic-filter ${i.acl6In} in`] : []), ...(i.acl6Out ? [`ipv6 traffic-filter ${i.acl6Out} out`] : [])]); MORE.line.push(l => l.auth ? [' login authentication ' + l.auth] : []);
