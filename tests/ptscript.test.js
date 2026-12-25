import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { toScript, fromScript, indent } from '../web/js/ptscript.js';
import { Sim } from '../web/js/sim/sim.js';
import { tidy } from '../web/js/offline.js';

const starter = k => tidy(JSON.parse(readFileSync(`web/starters/${k}.json`, 'utf8')).topology), up = T => { const s = new Sim(() => {}, () => {}); s.sync(T); return s; }, id = (T, n) => T.nodes.find(o => o.name === n).id, ok = (s, T, a, ip) => s.net.ping(s.dev(id(T, a)), ip, { count: 1 })[0].ok;
/** Runs the code the way the extension does: only its documented functions exist, and ports must exist on the model. */
export function fakePt(code) {
  const PORTS = { 2911: ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'], '5506-X': Array.from({ length: 8 }, (_, i) => 'GigabitEthernet1/' + (i + 1)), 'PC-PT': ['FastEthernet0'], 'Server-PT': ['FastEthernet0'] }, sw = [...Array.from({ length: 24 }, (_, i) => 'FastEthernet0/' + (i + 1)), 'GigabitEthernet0/1', 'GigabitEthernet0/2']; PORTS['2960-24TT'] = PORTS['3560-24PS'] = sw;
  const d = new Map(), links = [], cfg = {}, ip = {}, f = { addDevice(n, m, x, y) { assert.ok(PORTS[m], m); assert.ok(!d.has(n) && x > 0 && y > 0); d.set(n, new Set(PORTS[m])); }, addModule(n, s, m) { const k = s.split('/'); if (m === 'HWIC-2T') { d.get(n).add(`Serial0/${k[1]}/0`).add(`Serial0/${k[1]}/1`); } else if (m === 'HWIC-1GE-SFP') d.get(n).add('cage' + k[1]); else if (m === 'GLC-TE') { assert.ok(d.get(n).delete('cage' + k[1])); d.get(n).add(`GigabitEthernet0/${k[1]}/0`); } else assert.fail(m); }, addLink(a, p, b, q, t) { assert.ok(d.get(a).delete(p), `${a} ${p}`); assert.ok(d.get(b).delete(q), `${b} ${q}`); links.push([a, p, b, q, t]); }, configureIosDevice(n, c) { assert.ok(d.has(n)); cfg[n] = c; }, configurePcIp(n, ...a) { ip[n] = a; }, configurePcIpv6() {} };
  f.ipc = { network: () => ({ getDevice: n => d.has(n) ? { skipBoot() {}, enterCommand(c, m) { assert.equal(m, ''); (cfg[n] ||= []).push(c); }, getPort: () => ({ getLink: () => 1 }) } : null }), appWindow: () => ({ showMessageBox() {} }) };
  new Function(...Object.keys(f), code)(...Object.values(f)); return { d, links, cfg, ip };
}
test('code for Packet Tracer uses only ports that exist, for every starter lab', () => { for (const f of readdirSync('web/starters')) { if (/home|wifi/.test(f)) continue; // the stand-in below knows no Wi-Fi models, devices.test.js covers them
    const T = starter(f.slice(0, -5)), r = toScript({ name: 'x', topology: T }), p = fakePt(r.code); assert.equal(p.d.size, T.nodes.length + T.nets.length, f); assert.equal(p.links.length, T.links.length, f); assert.doesNotMatch(r.code, /\/\//); } });
test('a configured lab goes to Packet Tracer code and back, and still works', () => {
  const T = starter('0-first'), r = toScript({ name: 'x', topology: T }), p = fakePt(r.code); assert.deepEqual(p.ip.PC1, [false, '192.168.1.10', '255.255.255.0', '192.168.1.1', '192.168.2.10']); assert.match(p.cfg.R1, /^enable\nconfigure terminal\nhostname R1\ninterface GigabitEthernet0\/0\n[\s\S]*ip address 192\.168\.1\.1 255\.255\.255\.0\nno shutdown\nexit\n/); assert.match(r.notes.join(), /SRV1: DNS www\.lab\.test=192\.168\.2\.10/);
  const b = fromScript(r.code), B = tidy(b.topology), s = up(B); assert.deepEqual(b.lost, []); assert.equal(s.warned.size, 0, JSON.stringify([...s.warned.values()])); assert.ok(ok(s, B, 'PC1', '192.168.2.10')); s.collect(B); assert.equal(toScript({ topology: tidy(B) }).code.split('\n').filter(l => /^add/.test(l)).join('\n').replace(/\d+, \d+\)/g, ')'), r.code.split('\n').filter(l => /^add/.test(l)).join('\n').replace(/\d+, \d+\)/g, ')'));
});
test('extra router ports become expansion cards, layer 3 switches a 3560', () => {
  const T = tidy({ nodes: [{ id: 'r', name: 'R1', role: 'router', ethernet: 6, x: 0, y: 0, config: 'hostname R1\n!\ninterface GigabitEthernet0/4\n ip address 10.4.0.1 255.255.255.0\n!\ninterface GigabitEthernet0/5\n shutdown\n!\nend\n' }, { id: 's', name: 'S1', role: 'switch', x: 0, y: 100, config: 'hostname S1\n!\nip routing\n!\nvlan 10\n name A\n!\ninterface FastEthernet0/1\n switchport mode trunk\n!\ninterface Vlan10\n ip address 10.0.0.1 255.255.255.0\n!\nbanner motd ^CHi #1\nthere^C\nend\n' }], links: [{ id: 'l', a: { node: 'r', port: 4 }, b: { node: 's', port: 0 } }] }), r = toScript({ topology: T }), p = fakePt(r.code);
  assert.match(r.code, /addModule\("R1", "0\/0", "HWIC-1GE-SFP"\);\naddModule\("R1", "0\/0\/0", "GLC-TE"\);/); assert.deepEqual(p.links[0], ['R1', 'GigabitEthernet0/0/0', 'S1', 'FastEthernet0/1', 'straight']); assert.match(p.cfg.R1, /interface GigabitEthernet0\/0\/0\nip address 10\.4\.0\.1/); assert.match(r.code, /"S1", "3560-24PS"/); assert.match(p.cfg.S1, /switchport trunk encapsulation dot1q\nswitchport mode trunk/); assert.match(p.cfg.S1, /interface Vlan10\nip address 10\.0\.0\.1 255\.255\.255\.0\nno shutdown/); assert.match(p.cfg.S1, /banner motd #Hi 1 there#/);
});
const EXPORT = `/* Exported by PTBuilder. */
addDevice("Router 0", "ISR4331", 412, 120);
addDevice("SW-A", "2960-24TT", 300, 260);
addDevice("SW-B", "3560-24PS", 520, 260);
addDevice("PC0", "PC-PT", 240, 400);
addDevice("Laptop0", "Laptop-PT", 560, 400);
addDevice("AP", "AccessPoint-PT", 700, 400);
addDevice("Power Distribution Device0", "Power Distribution Device", 0, 0);
addModule("Router 0", "0/1", "NIM-2T");
addLink("Router 0", "GigabitEthernet0/0/0", "SW-A", "GigabitEthernet0/1", "straight");
addLink("SW-A", "GigabitEthernet0/2", "SW-B", "GigabitEthernet0/2", "cross");
addLink("PC0", "FastEthernet0", "SW-A", "FastEthernet0/1", "straight");
addLink("Laptop0", "FastEthernet0", "SW-B", "FastEthernet0/5", "straight");
addLink("AP", "Port 0", "SW-B", "FastEthernet0/9", "straight");
configureIosDevice("Router 0", "no service timestamps log datetime msec\\nhostname R0\\ninterface GigabitEthernet0/0/0\\nno ip address\\nduplex auto\\nspeed auto\\nno shutdown\\ninterface GigabitEthernet0/0/0.10\\nencapsulation dot1Q 10\\nip address 10.0.10.1 255.255.255.0\\nno shutdown\\ninterface GigabitEthernet0/0/0.20\\nencapsulation dot1Q 20\\nip address 10.0.20.1 255.255.255.0\\nno shutdown\\ninterface Vlan1\\nno ip address\\nshutdown\\nrouter ospf 1\\nlog-adjacency-changes\\nnetwork 10.0.0.0 0.0.255.255 area 0\\nip classless\\nip flow-export version 9\\nbanner motd ^C\\nKeep out\\n^C\\nline con 0\\nline vty 0 4\\nlogin");
configureIosDevice("SW-A", "hostname SW-A\\nspanning-tree mode pvst\\nspanning-tree extend system-id\\ninterface FastEthernet0/1\\nswitchport access vlan 10\\nswitchport mode access\\nno shutdown\\ninterface GigabitEthernet0/1\\nswitchport mode trunk\\nno shutdown\\ninterface GigabitEthernet0/2\\nswitchport mode trunk\\nno shutdown");
configureIosDevice("SW-B", "hostname SW-B\\ninterface FastEthernet0/5\\nswitchport access vlan 20\\nswitchport mode access\\nswitchport nonegotiate\\nno shutdown\\ninterface GigabitEthernet0/2\\nswitchport trunk encapsulation dot1q\\nswitchport mode trunk\\nno shutdown");
configurePcIp("PC0", false, "10.0.10.5", "255.255.255.0", "10.0.10.1");
configurePcIp("Laptop0", false, "10.0.20.5", "255.255.255.0", "10.0.20.1", "10.0.20.1");`;
test('a network exported from Packet Tracer runs here and keeps its models', () => {
  const r = fromScript(EXPORT), T = tidy(r.topology), s = up(T); assert.deepEqual(r.renamed, ['Router 0 > Router-0']); assert.deepEqual(r.lost, []); assert.equal(T.nodes.find(n => n.name === 'AP').role, 'ap'); assert.equal(s.warned.size, 0, JSON.stringify([...s.warned.values()])); assert.equal(T.links.length, 5); assert.ok(ok(s, T, 'PC0', '10.0.20.5')); assert.match(s.config(id(T, 'Router-0')), /banner motd \^CKeep out\^C/);
  s.collect(T); const back = toScript({ topology: tidy(T) }).code; for (const m of ['"ISR4331"', '"3560-24PS"', '"Laptop-PT"', 'addModule("Router-0", "0/1", "NIM-2T")', '"GigabitEthernet0/0/0", "SW-A", "GigabitEthernet0/1"']) assert.ok(back.includes(m), m);
});
test('pasted code is only read, never run', () => { globalThis.hacked = 0; const r = fromScript('hacked = 1;\naddDevice("A", "2911", 1, 1);\naddDevice("B", "2911", hacked = 1, 1);\nalert("x");\nfor (;;) {}'); assert.equal(globalThis.hacked, 0); assert.equal(r.topology.nodes.length, 1); assert.deepEqual(r.lost, ['addDevice', 'alert']); for (const x of ['', 'hello', 'x(1);']) assert.throws(() => fromScript(x), { code: 'IMPORT_PT_CODE' }); assert.match(indent('interface g0/0\nip address 1.1.1.1 255.0.0.0\nip route 0.0.0.0 0.0.0.0 1.1.1.2'), /interface g0\/0\n ip address .*\n!\nip route/); });

test('an ASA is typed in line by line and comes back working', () => {
  const T = starter('9-asa'), r = toScript({ name: 'x', topology: T }), p = fakePt(r.code), c = p.cfg.ASA1; assert.deepEqual(c.slice(0, 4), ['enable', '', 'configure terminal', 'n']); assert.ok(c.includes('interface GigabitEthernet1/1') && c.includes('nameif outside') && c.includes('nat (inside,outside) dynamic interface')); assert.ok(!c.some(l => /GigabitEthernet0/.test(l)));
  const B = tidy(fromScript(r.code).topology), s = up(B); assert.deepEqual([...s.warned], []); const a = B.nodes.find(n => n.name === 'ASA1'); assert.ok(a.sim.asa); assert.ok(ok(s, B, 'PC1', '203.0.113.50')); assert.ok(!ok(s, B, 'OUTSIDER', '192.168.1.10'));
});
