/* The Subnetting page: arithmetic, exercises, planner and the lab made from a plan */
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { num, ip, maskOf, prefixOf, parse, facts, split, plan, need, make, right, kindOf, labOf, usable, TYPES, LEVELS } from '../web/js/subnet.js';
import { Sim } from '../web/js/sim/sim.js';
import { tidy } from '../web/js/offline.js';
/* a second way to the same numbers, on strings of bits */
const bin = s => s.split('.').map(x => (+x).toString(2).padStart(8, '0')).join(''), dot = b => b.match(/.{8}/g).map(x => parseInt(x, 2)).join('.');
test('network, broadcast, hosts and mask agree with a calculation on bits', () => {
  for (let i = 0; i < 3000; i++) { const a = Math.floor(Math.random() * 2 ** 32), p = Math.floor(Math.random() * 33), f = facts(a, p), b = bin(ip(a)); assert.equal(ip(f.net), dot(b.slice(0, p).padEnd(32, '0'))); assert.equal(ip(f.bc), dot(b.slice(0, p).padEnd(32, '1'))); assert.equal(ip(f.mask), dot('1'.repeat(p).padEnd(32, '0'))); assert.equal(ip(f.wild), dot('0'.repeat(p).padEnd(32, '1'))); assert.equal(prefixOf(f.mask), p); if (p > 0) assert.ok(f.lo <= f.o && f.o <= f.hi && f.lo === (f.net >>> (32 - 8 * f.k) & 255), `${ip(a)}/${p}`); }
  const f = facts(num('192.168.10.77'), 26); assert.deepEqual([f.net, f.bc, f.first, f.last].map(ip), ['192.168.10.64', '192.168.10.127', '192.168.10.65', '192.168.10.126']); assert.equal(f.hosts, 62); assert.deepEqual([usable(31), usable(32), usable(30)], [2, 1, 2]);
});
test('input in different forms', () => {
  assert.equal(parse('10.1.2.3/8').p, 8); assert.equal(parse(' 10.1.2.3 255.255.240.0 ').p, 20); assert.equal(parse('10.1.2.3 /20').p, 20); for (const x of ['10.1.2/8', '10.1.2.300/8', '10.1.2.3/33', '10.1.2.3 255.0.255.0', '10.1.2.3', '']) assert.equal(parse(x), null, x);
  assert.deepEqual(['10.9.9.9', '172.31.0.1', '172.32.0.1', '8.8.8.8', '224.0.0.5', '127.0.0.1', '169.254.1.1', '100.64.0.1', '255.255.255.255'].map(x => kindOf(num(x))), ['private', 'private', 'public', 'public', 'multi', 'loop', 'link', 'cgn', 'reserved']);
});
test('every exercise accepts its own answer, has a unique one and explains itself in all languages', () => {
  const texts = ['en', 'fr', 'de', 'ru', 'tr', 'az', 'it'].map(l => JSON.parse(readFileSync(`web/locales/${l}.json`, 'utf8')));
  for (const type of TYPES) for (const level of Object.keys(LEVELS)) for (let i = 0; i < 400; i++) {
    const e = make(type, level); assert.equal(e.type, type); for (const f of e.f) { assert.equal(right(f, f.a), true, JSON.stringify(e)); assert.notEqual(right(f, f.t === 'ip' ? '1.2.3.4' : f.t === 'yes' ? 'maybe' : '0'), true, JSON.stringify(e)); }
    for (const [k, v] of [e.q, ...e.x]) for (const t of texts) { const s = t['sub.' + k]; assert.ok(s, k); for (const m of s.match(/\{\w+\}/g) || []) assert.ok(m.slice(1, -1) in v, `${k} ${m}`); } for (const f of e.f) assert.ok(texts[0]['sub.' + f.k], f.k); for (const t of texts) assert.ok(t['sub.t.' + type] && t['sub.' + level]);
    if (type === 'need') { const { b, s, h } = e.q[1], ok = []; for (let p = b; p <= 30; p++) if (2 ** (p - b) >= s && usable(p) >= h) ok.push('/' + p); assert.deepEqual(ok, [e.f[0].a], JSON.stringify(e.q)); }
    if (type === 'net') { const a = num(e.q[1].ip), f = facts(a, e.q[1].p); assert.ok(a > f.net && a < f.bc); } if (type === 'same') { const { a, c, p } = e.q[1]; assert.notEqual(a, c); assert.equal((num(a) & maskOf(p)) === (num(c) & maskOf(p)) ? 'yes' : 'no', e.f[0].a); }
  }
  assert.equal(right({ t: 'prefix', a: '/26' }, '26'), true); assert.equal(right({ t: 'prefix', a: '/26' }, '255.255.255.192'), true); assert.equal(right({ t: 'int', a: '16382' }, '16 382'), true); assert.equal(right({ t: 'ip', a: '1.1.1.1' }, 'abc'), null); assert.equal(right({ t: 'bits', a: '00001010' }, '1010'), true);
});
test('the planner puts the largest network first, without overlaps', () => {
  const r = plan(num('192.168.1.0'), 24, [{ name: 'Link', hosts: 2 }, { name: 'Sales', hosts: 100 }, { name: 'IT', hosts: 50 }, { name: 'Guests', hosts: 20 }]); assert.deepEqual(r.rows.map(x => `${x.name} ${ip(x.net)}/${x.p}`), ['Sales 192.168.1.0/25', 'IT 192.168.1.128/26', 'Guests 192.168.1.192/27', 'Link 192.168.1.224/30']); assert.equal(r.free, 28);
  assert.equal(plan(num('192.168.1.0'), 24, [{ name: 'A', hosts: 200 }, { name: 'B', hosts: 60 }]).bad.name, 'B'); assert.deepEqual([1, 2, 3, 6, 7, 126, 127, 254].map(need), [30, 30, 29, 29, 28, 25, 24, 24]);
  for (let i = 0; i < 300; i++) { const w = Array.from({ length: 5 }, (_, k) => ({ name: 'N' + k, hosts: 1 + Math.floor(Math.random() * 400) })), q = plan(num('10.0.0.0'), 20, w); q.rows.forEach((x, k) => { assert.equal(x.net % (2 ** (32 - x.p)), 0); assert.ok(usable(x.p) >= x.hosts && (x.p === 30 || usable(x.p + 1) < x.hosts)); if (k) assert.ok(q.rows[k - 1].net + 2 ** (32 - q.rows[k - 1].p) <= x.net); }); }
  assert.equal(split(num('10.0.0.0'), 8, 24).n, 65536); assert.equal(split(num('10.0.0.0'), 8, 24).list.length, 256);
});
test('the lab made from a plan works at once', () => {
  const r = plan(num('192.168.1.0'), 24, [100, 50, 20, 10, 2, 2].map((hosts, i) => ({ name: 'Net ' + i, hosts }))), T = tidy(JSON.parse(JSON.stringify(labOf(r.rows)))), s = new Sim(() => {}, () => {}); assert.ok(T); s.sync(T); const d = n => s.dev(T.nodes.find(x => x.name === n).id); for (let i = 2; i <= 6; i++) assert.ok(s.net.ping(d('PC1'), Object.values(d('PC' + i).ifs).find(x => x.ip).ip, { count: 2 }).at(-1).ok, 'PC' + i);
});
