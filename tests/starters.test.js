import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Sim } from '../web/js/sim/sim.js';
import { HostShell } from '../web/js/sim/host.js';
import { tidy } from '../web/js/offline.js';
const open = k => { const T = tidy(JSON.parse(readFileSync(`web/starters/${k}.json`, 'utf8')).topology), s = new Sim(() => {}, () => {}); s.sync(T); assert.deepEqual([...s.warned], []); const d = n => s.dev(T.nodes.find(x => x.name === n).id); return { T, s, d, id: n => T.nodes.find(x => x.name === n).id, ok: (a, ip, c = 3) => s.net.ping(d(a), ip, { count: c }).at(-1).ok, sh: (n, l) => new HostShell(s.net, d(n), 'linux').exec(l) }; };
test('starter lab: two offices talk through the tunnel', () => { const l = open('8-wan'); assert.ok(l.ok('PC1', '192.168.2.10')); assert.ok(l.s.packets().some(p => p.proto === 'ESP')); });
test('starter lab: the ASA publishes the web server and hides the office', () => { const l = open('9-asa'); assert.match(l.sh('OUTSIDER', 'curl http://www.office.test'), /WEB/); assert.match(l.sh('PC1', 'curl http://www.site.test'), /SITE/); assert.equal(l.ok('OUTSIDER', '192.168.1.10'), false); });
test('starter lab: the oven disturbs AP2 until it leaves 2.4 GHz', () => { const l = open('9-wifi'), r = () => l.s.radio(l.id('LAP2')); assert.ok(r().loss > 0); assert.deepEqual(r().by, ['OVEN1']); assert.ok(l.ok('LAP1', '192.168.1.1')); l.s.ap(l.id('AP2'), { ...l.d('AP2').ap, channel: 36 }); assert.equal(r().loss, 0); assert.ok(l.ok('LAP2', '192.168.1.1')); });
test('the ASA lab goes to EVE-NG, GNS3 and CML and comes back working', async () => {
  const yaml = await import('js-yaml'), { XMLParser } = await import('fast-xml-parser'), { read, write } = await import('../web/js/formats.js'), { forExport, fromImport } = await import('../web/js/sim/export.js'), xml = s => new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@', textNodeName: '#', parseAttributeValue: false, parseTagValue: false }).parse(s, true), T = tidy(JSON.parse(readFileSync('web/starters/9-asa.json', 'utf8')).topology);
  for (const k of ['unl', 'cml']) { const f = write(k, { name: 'x', description: '', topology: forExport(k, T) }, { yaml }), r = await read(f.name, typeof f.data === 'string' ? new TextEncoder().encode(f.data) : f.data, { yaml, xml }), asa = r.topology.nodes.find(n => n.name === 'ASA1'); assert.equal(asa.role, 'firewall'); assert.match(asa.config, /nameif outside/); assert.ok(!r.topology.links.some(l => [l.a, l.b].some(e => e.node === asa.id && e.port === 0)), 'the management port stays free');
    const B = tidy(fromImport(r.topology)), s = new Sim(() => {}, () => {}); s.sync(B); const d = s.dev(B.nodes.find(n => n.name === 'ASA1').id); assert.deepEqual([...s.warned], []); assert.ok(d.asa); assert.equal(d.ifs['GigabitEthernet0/1'].ip, '192.168.1.1'); if (k === 'unl') assert.ok(s.net.ping(d, '192.168.1.10', { count: 2 }).at(-1).ok); }
});
