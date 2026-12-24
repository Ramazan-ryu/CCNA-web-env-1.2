import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import WebSocket from 'ws';
import { createApp } from '../server/app.js';
import { setSink } from '../server/log.js';
import { fakeEve } from './fake-eve.js';

const logs = []; setSink(l => logs.push(l));
const wait = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 5000) { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error('timed out waiting: ' + fn); await wait(30); } }

async function world(t, eveOpt, setup = true) {
  const dir = mkdtempSync(join(tmpdir(), 'cwe-')), eve = await fakeEve(eveOpt); let code;
  const app = createApp({ dataDir: dir, onSetupCode: c => { code = c; }, runtime: { startTimeout: 700, poll: 25, statusPatience: 200 }, consoles: { linger: 400 } });
  await new Promise(r => app.server.listen(0, '127.0.0.1', r)); const base = `http://127.0.0.1:${app.server.address().port}`;
  t.after(async () => { await app.close(); eve.close(); rmSync(dir, { recursive: true, force: true }); });
  const client = () => { let cookie = ''; const f = async (method, path, body, headers = {}) => { const r = await fetch(base + '/api' + path, { method, headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), cookie, ...headers }, body: body ? JSON.stringify(body) : undefined }); const sc = r.headers.get('set-cookie'); if (sc) cookie = sc.split(';')[0]; const text = await r.text(); let j; try { j = JSON.parse(text); } catch { j = text; } return { status: r.status, body: j, code: j && j.error && j.error.code, headers: r.headers }; }; f.cookie = () => cookie; return f; };
  const admin = client(); assert.equal((await admin('POST', '/setup', { code, username: 'root', password: 'correct horse' })).status, 200);
  if (setup) assert.equal((await admin('PUT', '/settings', { baseUrl: eve.url, username: 'svc', password: 'evepass' })).status, 200);
  const user = async name => { await admin('POST', '/users', { username: name, password: 'battery staple', role: 'user' }); const c = client(); assert.equal((await c('POST', '/login', { username: name, password: 'battery staple' })).status, 200); c.id = (await c('GET', '/me')).body.user.id; return c; };
  return { dir, eve, app, base, admin, client, user, code };
}
const vios = (id, name, x = 0, o = {}) => ({ id, name, role: 'router', x, y: 40, template: 'vios', type: 'qemu', image: 'vios-159', ram: 512, cpu: 1, ethernet: 4, console: 'telnet', ...o });
const topo = () => ({ nodes: [vios('a', 'R1'), vios('b', 'R2', 200)], nets: [{ id: 'w', name: 'Mgmt', type: 'pnet0', x: 100, y: 200 }], links: [{ id: 'l1', kind: 'ethernet', a: { node: 'a', port: 0 }, b: { node: 'b', port: 1 } }, { id: 'l2', kind: 'ethernet', a: { node: 'a', port: 2 }, b: { net: 'w' } }], labels: [] });
const make = async (c, t = topo(), name = 'Lab one') => { const r = await c('POST', '/labs', { name, topology: t }); assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body.id; };
const remote = w => [...w.eve.st.labs.values()][0];
const save = async (c, id, fn) => { const l = (await c('GET', '/labs/' + id)).body; fn(l.topology); const r = await c('PUT', '/labs/' + id, { rev: l.rev, topology: l.topology }); assert.equal(r.status, 200); };

test('setup, sessions, roles and lab access', async t => {
  const w = await world(t, {}, false), anon = w.client();
  assert.equal((await anon('GET', '/labs')).code, 'NOT_SIGNED_IN'); assert.equal((await anon('POST', '/setup', { code: w.code, username: 'x2', password: 'aaaaaaaaaaaa' })).code, 'SETUP_DONE');
  const ann = await w.user('ann'), bob = await w.user('bob'), id = await make(ann);
  assert.equal((await ann('GET', '/settings')).code, 'ADMIN_ONLY'); assert.equal((await bob('GET', '/labs/' + id)).code, 'LAB_NOT_FOUND'); assert.equal((await bob('GET', '/labs')).body.length, 0);
  await ann('PUT', `/labs/${id}/access`, { user: bob.id, level: 'view' }); assert.equal((await bob('GET', '/labs/' + id)).body.level, 'view');
  assert.equal((await bob('PUT', '/labs/' + id, { rev: 1, name: 'x' })).code, 'LAB_READ_ONLY'); assert.equal((await bob('POST', `/labs/${id}/start`)).code, 'LAB_READ_ONLY');
  assert.equal((await ann('PUT', '/labs/' + id, { rev: 1, name: 'New' })).status, 200); assert.equal((await ann('PUT', '/labs/' + id, { rev: 1, name: 'Old' })).code, 'LAB_CONFLICT');
  assert.equal((await ann('POST', '/labs', { name: 'x', topology: topo() }, { Origin: 'http://evil.test' })).code, 'BAD_ORIGIN');
  assert.equal((await ann('POST', `/labs/${id}/start`)).code, 'LAB_NOT_ON_EVE'); assert.equal((await ann('GET', '/eve/health')).body.state, 'unconfigured');
  for (let i = 0; i < 10; i++) await anon('POST', '/login', { username: 'ann', password: 'nope' }); assert.equal((await anon('POST', '/login', { username: 'ann', password: 'battery staple' })).code, 'TOO_MANY_TRIES');
  await ann('POST', '/logout'); assert.equal((await ann('GET', '/labs')).code, 'NOT_SIGNED_IN');
});

test('EVE-NG password never reaches browser, disk in clear text, or logs; address change needs it again', async t => {
  const w = await world(t), s = await w.admin('GET', '/settings'); assert.equal(s.body.hasPassword, true); assert.ok(!JSON.stringify(s.body).includes('evepass')); await w.admin('GET', '/eve/health');
  for (const f of ['app.db', 'app.db-wal']) if (existsSync(join(w.dir, f))) assert.ok(!readFileSync(join(w.dir, f)).includes('evepass'));
  assert.ok(!logs.join('\n').includes('evepass')); assert.equal((await w.admin('PUT', '/settings', { baseUrl: 'http://attacker.test' })).code, 'SETTING_PASSWORD_AGAIN'); assert.equal((await w.admin('POST', '/settings/test', { baseUrl: 'http://attacker.test' })).code, 'SETTING_PASSWORD_AGAIN');
  assert.equal(w.eve.st.html5, '-1');
});

test('a pasted page address is reduced to the server address', async t => {
  const w = await world(t); for (const tail of ['/legacy/', '/legacy/topology', '/#!/login', '/']) { const r = await w.admin('PUT', '/settings', { baseUrl: w.eve.url + tail }); assert.equal(r.body.baseUrl, w.eve.url, tail); } w.app.rt.cache.clear(); assert.equal((await w.admin('GET', '/eve/health')).body.state, 'ok');
});

test('health: version, only real metrics, bad password, offline, expired session', async t => {
  const w = await world(t); let h = (await w.admin('GET', '/eve/health')).body; assert.deepEqual([h.state, h.edition, h.metrics.mem, 'docker' in h.metrics], ['ok', 'community', 41, false]);
  w.eve.st.session = null; w.app.rt.cache.clear(); h = (await w.admin('GET', '/eve/health')).body; assert.equal(h.state, 'ok'); assert.equal(w.eve.st.logins, 2);
  assert.equal((await w.admin('POST', '/settings/test', { password: 'wrong' })).code, 'EVE_AUTH');
  w.eve.st.down = true; w.app.rt.cache.clear(); h = (await w.admin('GET', '/eve/health')).body; assert.equal(h.error.code, 'EVE_UNREACHABLE'); w.eve.st.down = false; w.app.rt.cache.clear(); assert.equal((await w.admin('GET', '/eve/health')).body.state, 'ok');
});

test('a hanging /status does not make the server look offline or block work', async t => {
  const w = await world(t, {}, false); w.eve.st.statusHangs = true; await w.admin('PUT', '/settings', { baseUrl: w.eve.url, username: 'svc', password: 'evepass' });
  const h = (await w.admin('GET', '/eve/health')).body; assert.deepEqual([h.state, h.version, h.edition, Object.keys(h.metrics).length], ['ok', null, 'unknown', 0]);
  const id = await make(w.admin); assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).body.ok, true); assert.equal((await w.admin('POST', `/labs/${id}/start`, {})).body.ok, true); assert.equal(w.eve.st.calls.filter(c => c.endsWith('/status')).length, 1);
});

test('VPCS has exactly one port, though its template does not say so', async t => {
  const w = await world(t), pc = (id, name) => ({ id, name, role: 'pc', x: 0, y: 0, template: 'vpcs', type: 'vpcs', ethernet: 4 }), v = (await w.admin('GET', '/eve/templates')).body.find(x => x.id === 'vpcs'); assert.deepEqual([v.defaults.ethernet, v.needsImage, v.status], [1, false, 'listed']);
  const id = await make(w.admin, { nodes: [pc('a', 'PC1'), pc('b', 'PC2')], links: [{ id: 'l', kind: 'ethernet', a: { node: 'a', port: 0 }, b: { node: 'b', port: 1 } }] }); assert.ok((await w.admin('POST', `/labs/${id}/validate`, {})).body.issues.some(i => i.code === 'LINK_PORT_RANGE'));
});

test('templates report missing, listed, and verified only after a real start', async t => {
  const w = await world(t), get = async id => (await w.admin('GET', '/eve/templates')).body.find(x => x.id === id);
  assert.equal((await get('viosl2')).status, 'missing'); assert.equal((await get('vios')).status, 'listed');
  let r = await w.admin('POST', '/eve/templates/vios/test', { image: 'vios-159' }); assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.equal((await get('vios')).images[0].status, 'verified'); assert.equal(w.eve.st.labs.size, 0);
  r = await w.admin('POST', '/eve/templates/vios/test', { image: 'vios-broken' }); assert.equal(r.body.ok, false); assert.equal((await get('vios')).images[1].status, 'failed'); assert.equal(w.eve.st.labs.size, 0);
  await w.admin('PUT', '/eve/templates/vios', { label: 'Core router', icon: 'router' }); assert.equal((await get('vios')).label, 'Core router');
});

test('push builds nodes, cables and networks; repeat is a no-op; edits are applied', async t => {
  const w = await world(t), id = await make(w.admin); let r = await w.admin('POST', `/labs/${id}/push`, {}); assert.equal(r.body.ok, true, JSON.stringify(r.body)); const L = remote(w);
  assert.deepEqual(Object.values(L.nodes).map(n => n.name), ['R1', 'R2']); const net = L.nodes[1].if[0]; assert.ok(net); assert.equal(L.nodes[2].if[1], net); assert.equal(L.nets[net].visibility, 0); assert.equal(L.nets[L.nodes[1].if[2]].type, 'pnet0');
  assert.equal((await w.admin('GET', '/labs/' + id)).body.eve.ifs.a.ethernet[0], 'Gi0/0');
  r = await w.admin('POST', `/labs/${id}/push`, {}); assert.deepEqual(r.body.steps, []); assert.equal((await w.admin('GET', `/labs/${id}/drift`)).body.state, 'same');
  await save(w.admin, id, t => { t.links = [{ id: 'l3', kind: 'ethernet', a: { node: 'a', port: 3 }, b: { node: 'b', port: 3 } }]; t.nets = []; t.nodes[1].name = 'Edge'; t.nodes[1].config = 'hostname Edge'; });
  r = await w.admin('POST', `/labs/${id}/push`, {}); assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.deepEqual(Object.keys(L.nodes[1].if), ['3']); assert.equal(Object.keys(L.nets).length, 1); assert.equal(L.nodes[2].name, 'Edge'); assert.equal(L.nodes[2].cfg, 'hostname Edge');
});

test('IOL numbering and serial cables', async t => {
  const w = await world(t), n = (id, name) => ({ id, name, role: 'router', x: 0, y: 0, template: 'iol', type: 'iol', image: 'l3-adventerprise.bin', ram: 256, ethernet: 1, serial: 1 });
  const id = await make(w.admin, { nodes: [n('a', 'R1'), n('b', 'R2')], links: [{ id: 'e', kind: 'ethernet', a: { node: 'a', port: 48 }, b: { node: 'b', port: 0 } }, { id: 's', kind: 'serial', a: { node: 'a', port: 1 }, b: { node: 'b', port: 17 } }] });
  let r = await w.admin('POST', `/labs/${id}/push`, {}); assert.equal(r.body.ok, true, JSON.stringify(r.body)); const L = remote(w); assert.deepEqual(L.nodes[1].ser[1], [2, 17]); assert.deepEqual(L.nodes[2].ser[17], [1, 1]); assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).body.steps.length, 0);
  r = await w.admin('GET', `/labs/${id}/export?format=unl`); assert.match(r.body, /name="e0\/3"/); assert.match(r.body, /name="s1\/1" remote_id="1"/);
  r = await w.admin('POST', `/labs/${id}/pull`, {}); assert.equal(r.body.topology.links.length, 2); assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).body.steps.length, 0);
});

test('partial push failure keeps what worked and can be retried', async t => {
  const w = await world(t), id = await make(w.admin), eve = w.app.rt.adapter(), real = eve.addNode.bind(eve); const { AppError } = await import('../server/errors.js'); let n = 0;
  eve.addNode = (...a) => ++n === 2 ? Promise.reject(new AppError('EVE_ERROR', 502, {}, 'disk full')) : real(...a);
  let r = await w.admin('POST', `/labs/${id}/push`, {}); assert.equal(r.status, 200); assert.equal(r.body.ok, false); assert.deepEqual(r.body.steps.filter(s => !s.ok).map(s => [s.kind, s.error.code]), [['node', 'EVE_ERROR'], ['link', 'LINK_NODE_MISSING']]);
  r = await w.admin('POST', `/labs/${id}/push`, {}); assert.equal(r.body.ok, true, JSON.stringify(r.body)); assert.equal(Object.keys(remote(w).nodes).length, 2);
});

test('outside changes are noticed; the user chooses pull or overwrite', async t => {
  const w = await world(t), id = await make(w.admin); await w.admin('POST', `/labs/${id}/push`, {}); const L = remote(w); L.nodes[2].name = 'Renamed'; L.nodes[3] = { ...L.nodes[1], id: 3, name: 'Extra', if: {}, ser: {} };
  await wait(1100); assert.equal((await w.admin('GET', `/labs/${id}/state`)).body.changed, true); assert.equal((await w.admin('GET', `/labs/${id}/drift`)).body.state, 'changed'); assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).code, 'EVE_CHANGED');
  const p = (await w.admin('POST', `/labs/${id}/pull`, {})).body; assert.deepEqual(p.topology.nodes.map(n => n.name), ['R1', 'Renamed', 'Extra']); assert.equal(p.topology.nodes[0].id, 'a'); assert.equal(p.topology.links.length, 2);
  L.nodes[1].name = 'Again'; const r = await w.admin('POST', `/labs/${id}/push`, { force: true }); assert.equal(r.body.ok, true); assert.equal(L.nodes[1].name, 'R1');
  w.eve.st.labs.clear(); await wait(1100); assert.equal((await w.admin('GET', `/labs/${id}/state`)).body.lab, 'missing'); assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).body.ok, true);
});

test('start is confirmed by EVE-NG, never assumed; one bad node does not stop the rest', async t => {
  const w = await world(t), tp = topo(); tp.nodes.push(vios('c', 'Broken', 300, { image: 'vios-broken' }), vios('d', 'Refused', 400)); w.eve.st.failStart.add('Refused'); const id = await make(w.admin, tp); await w.admin('POST', `/labs/${id}/push`, {});
  const r = await w.admin('POST', `/labs/${id}/start`, {}); assert.equal(r.body.ok, false); assert.deepEqual(r.body.results.map(x => x.ok), [true, true, true, false]); const st = async () => (await w.admin('GET', `/labs/${id}/state`)).body;
  let s = await st(); assert.equal(s.nodes.c.state, 'starting'); assert.equal(s.nodes.d.state, 'error'); await until(async () => (await st()).nodes.a.state === 'running'); s = await until(async () => { const x = await st(); return x.nodes.c.state === 'error' && x; }); assert.equal(s.nodes.c.error.code, 'START_NOT_CONFIRMED'); assert.equal(s.nodes.a.console, true); assert.equal(s.nodes.c.console, false); assert.equal(s.lab, 'error');
  w.eve.st.failStart.clear(); assert.equal((await w.admin('POST', `/labs/${id}/nodes/d/start`, {})).body.ok, true); await until(async () => (await st()).nodes.d.state === 'running');
  await w.admin('POST', `/labs/${id}/nodes/a/restart`, {}); assert.match((await st()).nodes.a.state, /stopping|starting/); await until(async () => (await st()).nodes.a.state === 'running');
  assert.equal((await w.admin('POST', `/labs/${id}/nodes/a/wipe`, {})).body.results[0].error.code, 'NODE_RUNNING'); assert.equal((await w.admin('DELETE', `/labs/${id}`)).code, 'LAB_RUNNING');
  await w.admin('POST', `/labs/${id}/stop`, {}); await until(async () => Object.values((await st()).nodes).every(n => ['stopped', 'error'].includes(n.state))); assert.equal((await w.admin('DELETE', `/labs/${id}`)).status, 200); assert.equal(w.eve.st.labs.size, 0);
  const a = (await w.admin('GET', '/audit')).body.map(x => x.action + ':' + x.outcome); for (const k of ['lab.start:partial', 'node.restart:ok', 'lab.delete:failed', 'lab.delete:ok']) assert.ok(a.includes(k), k);
});

test('Community runs one lab at a time; node limit is enforced', async t => {
  const w = await world(t); await w.admin('PUT', '/settings', { maxRunningLabs: 5, maxRunningNodes: 3 }); const one = await make(w.admin), two = await make(w.admin, topo(), 'Lab two'); for (const i of [one, two]) assert.equal((await w.admin('POST', `/labs/${i}/push`, {})).body.ok, true);
  await w.admin('POST', `/labs/${one}/start`, {}); await until(async () => (await w.admin('GET', `/labs/${one}/state`)).body.lab === 'running'); let r = await w.admin('POST', `/labs/${two}/start`, {}); assert.equal(r.code, 'ONE_LAB_ON_COMMUNITY'); assert.equal(r.body.error.params.lab, 'Lab one');
  await w.admin('PUT', '/settings', { edition: 'pro' }); r = await w.admin('POST', `/labs/${two}/start`, {}); assert.equal(r.code, 'LIMIT_NODES'); await w.admin('POST', `/labs/${one}/stop`, {}); assert.ok(w.eve.st.calls.some(c => c.endsWith('/stop/stopmode=3')));
});

test('validation gives actionable issues and blocks the push', async t => {
  const w = await world(t), tp = topo(); tp.nodes.push(vios('c', 'R1', 0, { image: 'gone' }), vios('d', 'bad name', 0, { template: 'viosl2', image: null }), vios('e', 'X', 0, { template: null }), vios('f', 'Y', 0, { template: 'nope' })); tp.nets[0].type = 'pnet9'; tp.links.push({ id: 'z', kind: 'ethernet', a: { node: 'a', port: 0 }, b: { node: 'c', port: 9 } });
  const id = await make(w.admin, tp), c = (await w.admin('POST', `/labs/${id}/validate`, {})).body.issues.map(i => i.code); for (const k of ['NAME_DUPLICATE', 'NAME_INVALID', 'NODE_NO_TEMPLATE', 'TEMPLATE_UNKNOWN', 'TEMPLATE_NO_IMAGE', 'IMAGE_MISSING', 'NET_TYPE_UNKNOWN', 'LINK_PORT_USED', 'LINK_PORT_RANGE']) assert.ok(c.includes(k), k);
  assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).code, 'VALIDATION_FAILED'); assert.equal(w.eve.st.labs.size, 0);
});

test('console: real bytes, telnet negotiation, replay after a drop, access control', async t => {
  const w = await world(t), id = await make(w.admin); await w.admin('POST', `/labs/${id}/push`, {}); await w.admin('POST', `/labs/${id}/nodes/a/start`, {}); await until(async () => (await w.admin('GET', `/labs/${id}/state`)).body.nodes.a.state === 'running');
  const dial = (c, node, q = '', origin = w.base) => { const ws = new WebSocket(`${w.base.replace('http', 'ws')}/api/console/${id}/${node}${q}`, { headers: { cookie: c.cookie(), ...(origin ? { origin } : {}) } }), o = { ws, bytes: Buffer.alloc(0), msgs: [], code: null }; ws.on('message', (d, b) => { if (b) o.bytes = Buffer.concat([o.bytes, d]); else o.msgs.push(JSON.parse(d)); }); ws.on('unexpected-response', (_, r) => { o.code = r.statusCode; }); ws.on('close', c => { o.closed = c; }); ws.on('error', () => {}); return o; };
  const c = dial(w.admin, 'a'); await until(() => c.bytes.includes('R1 con0 ready')); assert.ok(!c.bytes.includes(255)); c.ws.send(Buffer.from([0x73, 0x68, 0xff, 0x0d])); await until(() => c.bytes.subarray(-4).equals(Buffer.from([0x73, 0x68, 0xff, 0x0d])));
  const got = w.eve.st.consoles.get('R1').got; assert.ok(got.includes(Buffer.from([255, 253, 1]))); assert.ok(got.includes(Buffer.from([255, 252, 31])));
  const sess = c.msgs.find(m => m.type === 'session'), seen = sess.offset + c.bytes.length; c.ws.terminate(); await wait(50); for (const s of w.eve.st.consoles.get('R1').socks) s.write('while away'); await wait(50);
  const d = dial(w.admin, 'a', `?session=${sess.id}&since=${seen}`); await until(() => d.bytes.length); assert.equal(d.bytes.toString(), 'while away'); assert.equal(d.msgs[0].resumed, true);
  const bob = await w.user('bob'), e = dial(bob, 'a'); await until(() => e.code); assert.equal(e.code, 403); await w.admin('PUT', `/labs/${id}/access`, { user: bob.id, level: 'view' }); const f = dial(bob, 'a'); await until(() => f.code); assert.equal(f.code, 403);
  const x = dial(w.admin, 'a', '', 'http://evil.test'); await until(() => x.code); assert.equal(x.code, 403); await w.admin('PUT', `/labs/${id}/access`, { user: bob.id, level: 'edit' }); const g = dial(bob, 'a'); await until(() => g.bytes.length); await w.admin('PUT', `/labs/${id}/access`, { user: bob.id, level: null }); await until(() => g.closed);
  const s = dial(w.admin, 'b'); await until(() => s.closed); assert.equal(s.msgs.find(m => m.state === 'closed').error.code, 'NODE_NOT_RUNNING'); await w.admin('POST', `/labs/${id}/nodes/a/stop`, {}); await until(() => d.closed); assert.ok(d.msgs.some(m => m.state === 'closed')); assert.ok(!logs.join('').includes('while away'));
});

test('.unl and JSON round trips; hostile XML is refused', async t => {
  const w = await world(t, {}, false), tp = topo(); tp.nodes[0].config = 'hostname R1\n! ünïcode'; const id = await make(w.admin, tp), xml = (await w.admin('GET', `/labs/${id}/export?format=unl`)).body; const r = await w.admin('POST', '/labs/import', { text: xml, filename: 'a.unl' }); assert.equal(r.status, 200, JSON.stringify(r.body));
  const o = (await w.admin('GET', '/labs/' + r.body.id)).body.topology; assert.deepEqual(o.nodes.map(n => [n.name, n.template, n.image, n.x, n.ethernet]), [['R1', 'vios', 'vios-159', 0, 4], ['R2', 'vios', 'vios-159', 200, 4]]); assert.equal(o.nodes[0].config, tp.nodes[0].config); assert.equal(o.links.length, 2); assert.equal(o.nets[0].type, 'pnet0');
  const j = await w.admin('GET', `/labs/${id}/export?format=json`); assert.equal((await w.admin('POST', '/labs/import', { text: JSON.stringify(j.body), filename: 'a.json' })).status, 200);
  assert.equal((await w.admin('POST', '/labs/import', { text: '<!DOCTYPE x [<!ENTITY a "b">]><lab name="x"/>', filename: 'x' })).code, 'IMPORT_INVALID'); assert.equal((await w.admin('POST', '/labs/import', { text: '{"topology":{"nodes":[],"links":[{"id":"x","a":{"node":"q"},"b":{"node":"q"}}]}}' })).code, 'TOPOLOGY_INVALID');
});

test('image guide checks names and writes commands', async t => {
  const w = await world(t), ck = async b => (await w.admin('POST', '/eve/image-check', b)).body; let r = await ck({ kind: 'qemu', folder: 'vios-1.0', files: ['virtioa.qcow2'] }); assert.equal(r.ok, true); assert.ok(r.commands.at(-1).endsWith('fixpermissions'));
  r = await ck({ kind: 'qemu', folder: 'zzz-1', files: ['disk.vmdk'] }); assert.deepEqual(r.issues.filter(i => i.level === 'error').map(i => i.code), ['IMG_FOLDER_PREFIX', 'IMG_CONVERT', 'IMG_FIRST_DISK']); r = await ck({ kind: 'qemu', folder: "a-$(id)'", files: ['hda.qcow2'] }); assert.equal(r.commands.length, 0);
});

test('works with releases that return node ids', async t => { const w = await world(t, { version: '6.4.0-1-PRO', returnIds: true }), id = await make(w.admin); assert.equal((await w.admin('POST', `/labs/${id}/push`, {})).body.ok, true); assert.equal((await w.admin('GET', '/eve/health')).body.edition, 'pro'); });
