import test from 'node:test';
import assert from 'node:assert/strict';
import * as F from '../web/js/sim/fw.js';
import { Session, running } from '../web/js/sim/ios.js';
import { HostShell } from '../web/js/sim/host.js';
import { forExport } from '../web/js/sim/export.js';
import { Sim } from '../web/js/sim/sim.js';

function lab() {
  const H = (name, ip, gw, role = 'pc') => ({ id: name, name, role, x: 0, y: 0, sim: ip ? { os: 'linux', mode: 'static', ip, len: 24, gw, svc: { http: role === 'server' } } : { os: 'linux', mode: 'dhcp' } }), L = (a, p, b, q) => ({ id: a + b, kind: 'ethernet', a: { node: a, port: p }, b: { node: b, port: q } });
  const T = { nets: [], labels: [], nodes: [{ id: 'FW', name: 'FW', role: 'firewall', x: 0, y: 0, ethernet: 4 }, { id: 'ISP', name: 'ISP', role: 'router', x: 0, y: 0, ethernet: 4 }, H('PC'), H('WEB', '10.9.0.10', '10.9.0.1', 'server'), H('NET', '198.51.100.10', '198.51.100.1', 'server'), H('EVIL', '198.51.100.66', '198.51.100.1')], links: [L('FW', 0, 'ISP', 0), L('FW', 1, 'PC', 0), L('FW', 2, 'WEB', 0), { ...L('ISP', 1, 'NET', 0) }, L('ISP', 2, 'EVIL', 0)] };
  const s = new Sim(() => { s.collect(T); }, () => {}); s.sync(T); const run = (n, t) => { const c = new Session(s.net, s.dev(n)); c.mode = 'priv'; let o; for (const l of t.split('\n')) { o = c.exec(l); assert.doesNotMatch(o, /\^|^% (Inv|Inc|Amb)/, l); } s.save(); return o; };
  run('ISP', 'conf t\ninterface g0/0\nip address 203.0.113.1 255.255.255.0\nno shutdown\ninterface g0/1\nip address 198.51.100.1 255.255.255.128\nno shutdown\ninterface g0/2\nip address 198.51.100.129 255.255.255.128\nno shutdown'); s.net.quietly(() => { const e = s.dev('EVIL'); e.ifs.FastEthernet0.ip = '198.51.100.166'; e.ifs.FastEthernet0.len = 25; e.host.gw = '198.51.100.129'; const n = s.dev('NET'); n.ifs.FastEthernet0.len = 25; });
  const d = s.dev('FW'), go = c => assert.equal(F.apply(s, 'FW', c), null), sh = (n, l) => new HostShell(s.net, s.dev(n), 'linux').exec(l); return { T, s, d, go, sh, run, ok: (a, ip) => s.net.ping(s.dev(a), ip, { count: 1 })[0].ok, web: (a, ip, p = 80) => s.net.tcp(s.dev(a), ip, p, 'GET /').state };
}
const Q = { wan: 'GigabitEthernet0/0', wanDhcp: false, wanIp: '203.0.113.2', wanLen: 24, gw: '203.0.113.1', lan: 'GigabitEthernet0/1', lanIp: '192.168.1.1', lanLen: 24, dhcp: true, dns: '8.8.8.8' };
test('quick setup: the office reaches the Internet, nobody gets in, answers do', () => {
  const l = lab(); l.go(F.quick(l.d, Q)); assert.equal(l.s.dev('PC').ifs.FastEthernet0.ip, '192.168.1.100'); assert.ok(l.ok('PC', '198.51.100.10')); assert.equal(l.web('PC', '198.51.100.10'), 'open'); assert.equal(l.ok('EVIL', '203.0.113.2'), false); assert.equal(l.web('EVIL', '203.0.113.2', 23), 'unreachable'); assert.ok(l.d.rt.fwlog.some(x => !x.ok && x.src === '198.51.100.166' && x.dport === 23)); assert.match(l.run('FW', 'ping 198.51.100.10'), /!!!!!/); assert.match(l.sh('PC', 'traceroute 198.51.100.10'), /203\.0\.113\.1[\s\S]*198\.51\.100\.10/);
  assert.match(l.run('FW', 'show ip inspect sessions'), /192\.168\.1\.100:\d+\)=>\(198\.51\.100\.10:80\) tcp/); assert.deepEqual(F.dhcpNow(l.d, Q.lan), { name: 'FW_Gi0_1', from: '192.168.1.100', to: '192.168.1.200', dns: '8.8.8.8' }); assert.equal(F.natNow(l.d), Q.wan); assert.equal(l.d.startup, running(l.s.net, l.d));
  const T = JSON.parse(JSON.stringify(l.T)), z = new Sim(() => {}, () => {}); z.sync(T); assert.equal(z.warned.size, 0, JSON.stringify([...z.warned.values()])); assert.equal(running(z.net, z.dev('FW')), running(l.s.net, l.d)); assert.equal(F.rules(z.dev('FW'), Q.lan).filter(r => !r.sys)[0].note, 'LAN to everywhere');
});
test('DMZ web server: port forwarding, a rule, and no way from the DMZ into the office', () => {
  const l = lab(), dmz = 'GigabitEthernet0/2'; l.go(F.quick(l.d, Q)); l.go(F.setInterface(dmz, { desc: 'DMZ', ip: '10.9.0.1', len: 24, on: true })); l.go(F.follow(l.d, dmz)); assert.ok(l.ok('PC', '10.9.0.10')); assert.ok(l.ok('WEB', '192.168.1.100'), 'unprotected interface lets everything through'); l.go(F.setRules(l.d, dmz, [])); assert.equal(l.ok('WEB', '192.168.1.100'), false); assert.ok(l.ok('PC', '10.9.0.10'));
  assert.equal(l.web('EVIL', '203.0.113.2', 8080), 'unreachable'); l.go(F.addForward(l.d, { proto: 'tcp', gport: 8080, ip: '10.9.0.10', lport: 80, allow: true, note: 'Web' })); assert.equal(l.web('EVIL', '203.0.113.2', 8080), 'open'); assert.equal(l.web('EVIL', '203.0.113.2', 80), 'unreachable'); l.go(F.dropForward(F.forwards(l.d)[0])); assert.notEqual(l.web('EVIL', '203.0.113.2', 8080), 'open');
});
test('rules are ordered, counted, and a missing rule can be made from the log', () => {
  const l = lab(); l.go(F.quick(l.d, Q)); const mine = F.rules(l.d, Q.lan).filter(r => !r.sys), block = { action: 'deny', proto: 'tcp', src: F.side('any'), dst: F.side('198.51.100.10'), dport: F.port('80'), log: true, note: 'No web' }; l.go(F.setRules(l.d, Q.lan, [...mine, block])); assert.equal(l.web('PC', '198.51.100.10'), 'open'); l.go(F.setRules(l.d, Q.lan, [block, ...mine])); assert.equal(l.web('PC', '198.51.100.10'), 'unreachable'); assert.ok(l.ok('PC', '198.51.100.10')); assert.equal(F.rules(l.d, Q.lan).find(r => r.note === 'No web').hits, 1); assert.match(l.run('FW', 'show logging'), /IPACCESSLOGP: list FW_Gi0_1 denied tcp/); assert.match(running(l.s.net, l.d), /remark No web\n \d+ deny tcp any host 198\.51\.100\.10 eq www log/); l.go(F.unguard(l.d, Q.lan)); assert.equal(F.interfaces(l.d)[1].guard, false); assert.equal(l.web('PC', '198.51.100.10'), 'open');
});
test('notes in any language stay in the lab and become plain letters for real programs', () => {
  const l = lab(); l.go(F.quick(l.d, Q)); const r = note => ({ action: 'permit', proto: 'icmp', src: F.side(''), dst: F.side(''), note }); l.go(F.setRules(l.d, Q.wan, [r('Пинг снаружи?'), r('SYSTEM'), r('a\nno ip routing')])); assert.deepEqual(F.rules(l.d, Q.wan).filter(x => !x.sys).map(x => x.note), ['Пинг снаружи?', 'SYSTEM.', 'a no ip routing']); assert.ok(l.ok('EVIL', '203.0.113.2')); l.s.collect(l.T); const z = new Sim(() => {}, () => {}); z.sync(JSON.parse(JSON.stringify(l.T))); assert.equal(F.rules(z.dev('FW'), Q.wan)[0].note, 'Пинг снаружи?');
  for (const k of ['eve', 'gns3', 'cml']) { const c = forExport(k, l.T).nodes.find(n => n.id === 'FW').config; assert.match(c, /remark \?{4} /); assert.doesNotMatch(c, /[^\x00-\x7e]/); }
  assert.match(l.sh('EVIL', 'telnet 203.0.113.2 22'), /Trying 203\.0\.113\.2/); assert.match(l.sh('PC', 'telnet 198.51.100.10 80'), /Connected/);
});
test('addresses, ports and mistakes', () => {
  assert.deepEqual(F.side('10.0.0.7/24'), { ip: '10.0.0.0', wild: '0.0.0.255' }); assert.equal(F.sideShow(F.side('10.0.0.7/24')), '10.0.0.0/24'); assert.equal(F.sideShow(F.side('')), 'any'); for (const x of ['10.0.0', 'x', '1.1.1.1/33']) assert.equal(F.side(x), null); assert.deepEqual(F.port('20-21'), { op: 'range', a: 20, b: 21 }); assert.equal(F.port(''), undefined); for (const x of ['0', '70000', '9-3', 'a']) assert.equal(F.port(x), null); const l = lab(); assert.match(F.apply(l.s, 'FW', ['interface g0/1', 'ip address 10.0.0.0 255.255.255.0']), /Bad mask/);
});
