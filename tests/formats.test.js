import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { deflateRawSync } from 'node:zlib';
import * as yaml from 'js-yaml';
import { XMLParser } from 'fast-xml-parser';
import { read, write, zip, unzip, EXPORTS } from '../web/js/formats.js';
import { forExport } from '../web/js/sim/export.js';
import { Sim, hostScript } from '../web/js/sim/sim.js';
import { tidy } from '../web/js/offline.js';
import { clean } from '../server/topology.js';

const xml = s => new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#', parseAttributeValue: false, parseTagValue: false }).parse(s, true), tools = { yaml, xml }, bytes = d => typeof d === 'string' ? new TextEncoder().encode(d) : d, text = d => new TextDecoder().decode(d);
const starter = k => JSON.parse(readFileSync(`web/starters/${k}.json`, 'utf8')).topology, first = () => ({ name: 'First network', description: 'a < b & "c"', topology: tidy({ ...starter('0-first'), labels: [{ id: 't1', text: 'Office <1>\nLine 2', x: 10, y: 10 }] }) });
const shape = t => t.links.map(l => [l.a, l.b].map(e => (t.nodes.find(n => n.id === e.node) || t.nets.find(n => n.id === e.net)).name).sort().join('-')).sort();
const out = (kind, lab) => write(kind, { ...lab, topology: forExport(kind, lab.topology) }, { yaml });

test('every format keeps devices and cables, for every starter lab', async () => {
  for (const f of readdirSync('web/starters')) { const lab = { name: f.slice(0, -5), description: 'x', topology: tidy(starter(f.slice(0, -5))) }; for (const k of EXPORTS.filter(k => f === '6-home.json' ? k === 'json' : !['pt', 'ptb'].includes(k))) { // Wi-Fi and smart things exist only here and in Packet Tracer
       const w = out(k, lab), r = await read(w.name, bytes(w.data), tools); assert.deepEqual(r.topology.nodes.map(n => [n.name, n.role]).sort(), lab.topology.nodes.map(n => [n.name, n.role]).sort(), `${f} ${k}`); assert.deepEqual(shape(r.topology), shape(lab.topology), `${f} ${k}`); assert.ok(tidy(r.topology), k); assert.ok(clean(r.topology)); assert.deepEqual(r.lost, []); } }
});
test('a configured lab still works after going through EVE-NG and CML files', async () => {
  for (const k of ['eve', 'unl', 'cml', 'json']) { const w = out(k, first()), r = await read(w.name, bytes(w.data), tools), s = new Sim(() => {}, () => {}), T = tidy(r.topology); s.sync(T); assert.equal(s.warned.size, 0, k + JSON.stringify([...s.warned.values()])); const id = n => T.nodes.find(x => x.name === n).id, pc = s.dev(id('PC1')); assert.equal(pc.ifs.FastEthernet0.ip, '192.168.1.10', k); assert.ok(s.net.ping(pc, '192.168.1.1', { count: 1 })[0].ok, k); assert.ok(s.net.ping(s.dev(id('PC2')), '192.168.2.1', { count: 1 })[0].ok, k); }
});
test('port names and trunk lines fit the target', () => {
  const T = tidy(starter('1-vlans')), sw = T.nodes.find(n => n.name === 'SW1'); Object.assign(sw, { config: 'hostname SW1\n!\ninterface FastEthernet0/1\n switchport mode trunk\n!\ninterface FastEthernet0/24\n shutdown\n!\nend', sim: { startup: null } }); const c = k => forExport(k, T).nodes.find(n => n.name === 'SW1').config;
  assert.match(c('eve'), /interface GigabitEthernet0\/0\n switchport trunk encapsulation dot1q\n switchport mode trunk/); assert.match(c('cml'), /interface Ethernet0\/0/); assert.doesNotMatch(c('cml'), /0\/24/); assert.match(c('pt'), /interface FastEthernet0\/1\n switchport mode trunk/); assert.equal(c('json'), sw.config);
});
test('Packet Tracer kit lists models, ports and addresses, and .pkt is refused plainly', async () => {
  const f = await unzip(out('pt', first()).data, () => true), plan = text(f[0].data); assert.match(plan, /R1 +2911/); assert.match(plan, /R1 GigabitEthernet0\/0 {2}<-> {2}SW1 FastEthernet0\/1/); assert.match(plan, /PC1 +192\.168\.1\.10\/24 {3}gateway 192\.168\.1\.1/); assert.ok(f.some(x => x.name === 'configs/R1.txt' && /192\.168\.2\.1/.test(text(x.data))));
  for (const n of ['a.pkt', 'B.PKA']) await assert.rejects(read(n, bytes('x'), tools), { code: 'IMPORT_PKT' });
});
test('GNS3 project carries PC settings and reads device configs', async () => {
  const w = out('gns3project', first()), f = await unzip(w.data, () => true); assert.match(text(f.find(x => /vpcs/.test(x.name)).data), /ip 192\.168\.1\.10\/24 192\.168\.1\.1/); const r = await read(w.name, w.data, tools); assert.match(r.topology.nodes.find(n => n.name === 'PC1').config, /192\.168\.1\.10/);
  const j = { name: 'x', revision: 9, type: 'topology', topology: { nodes: [{ node_id: 'aa-1', name: 'R 1', node_type: 'iou', x: 0, y: 0, properties: { path: 'l3.bin' } }], links: [], drawings: [] } }, z = zip([{ name: 'project.gns3', data: JSON.stringify(j) }, { name: 'project-files/iou/aa-1/startup-config.cfg', data: 'hostname R9' }]), q = await read('x.gns3project', z, tools); assert.equal(q.topology.nodes[0].config, 'hostname R9'); assert.deepEqual(q.renamed, ['R 1 > R-1']);
});
test('compressed, hostile and foreign files', async () => {
  const d = Buffer.from(out('unl', first()).data), raw = deflateRawSync(d), z = Buffer.from(zip([{ name: 'a.unl', data: raw }])); z.writeUInt16LE(8, 8); z.writeUInt16LE(8, z.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 10); assert.equal((await read('a.zip', new Uint8Array(z), tools)).topology.nodes.length, 5);
  const bomb = Buffer.from(zip([{ name: 'a.unl', data: deflateRawSync(Buffer.alloc(30e6)) }])); bomb.writeUInt16LE(8, 8); bomb.writeUInt16LE(8, bomb.lastIndexOf(Buffer.from([0x50, 0x4b, 1, 2])) + 10); await assert.rejects(read('a.zip', new Uint8Array(bomb), tools), { code: 'TOO_LARGE' });
  await assert.rejects(read('a.unl', bytes('<!DOCTYPE x [<!ENTITY a "b">]><lab name="x"/>'), tools), { code: 'IMPORT_INVALID' }); for (const [n, s] of [['a.json', '{'], ['a.yaml', 'a: [']]) await assert.rejects(read(n, bytes(s), tools), { code: 'IMPORT_INVALID' }); for (const [n, s] of [['a.json', '{"a":1}'], ['a.txt', 'hello'], ['a.zip', zip([{ name: 'readme.txt', data: 'x' }])]]) await assert.rejects(read(n, bytes(s), tools), { code: 'IMPORT_UNKNOWN' });
  await assert.rejects(read('a.gns3', bytes('{"revision":4,"type":"topology","topology":{"nodes":[],"computes":[]}}'), tools), { code: 'IMPORT_GNS3_OLD' }); const t = tidy({ nodes: [{ id: 'a', name: 'P', role: 'pc', extra: JSON.parse('{"__proto__":"x","ok":"1"}'), sim: { os: 'mac', ip: { a: 1 }, len: 'x', records: [null, { name: 1 }], svc: 5, evil: 1 } }], links: [] }); assert.deepEqual(t.nodes[0].extra, { ok: '1' }); assert.equal(t.nodes[0].sim.ip, null); assert.equal('evil' in t.nodes[0].sim, false);
  assert.deepEqual(hostScript('set pcname A\nip dhcp\n'), { mode: 'dhcp' }); assert.equal(hostScript('ifconfig eth0 10.0.0.5 netmask 255.255.255.0 up\nroute add default gw 10.0.0.1').len, 24);
});
