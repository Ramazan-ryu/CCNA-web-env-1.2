import test from 'node:test';
import assert from 'node:assert/strict';
import { N, lab } from './kit.js';
const v6 = (l, n) => l.d(n).rt.rib.filter(r => r.fam === 6 && !'CL'.includes(r.code[0])).map(r => `${r.code} ${r.net}/${r.len}`).sort();
const ok6 = (l, a, ip) => l.net.ping(l.d(a), ip, { count: 2 }).at(-1).ok;
const three = () => lab([N('R1', 'router'), N('R2', 'router'), N('R3', 'router')], [['R1:0', 'R2:0'], ['R2:1', 'R3:0']]);
const addr = (l, r, list) => l.conf(r, 'ipv6 unicast-routing\n' + list.map(([i, a]) => `interface ${i}\nipv6 address ${a}\n${/^lo/.test(i) ? '' : 'no shutdown\n'}exit`).join('\n'));
test('EIGRP for IPv6: routes, summary, redistribution, saved configuration', () => {
  const l = three(); addr(l, 'R1', [['g0/0', '2001:db8:12::1/64'], ['lo1', '2001:db8:a:1::1/64'], ['lo2', '2001:db8:a:2::1/64']]); addr(l, 'R2', [['g0/0', '2001:db8:12::2/64'], ['g0/1', '2001:db8:23::2/64']]); addr(l, 'R3', [['g0/0', '2001:db8:23::3/64'], ['lo3', '2001:db8:c::1/64']]);
  l.conf('R1', 'ipv6 router eigrp 10\neigrp router-id 1.1.1.1\ninterface g0/0\nipv6 eigrp 10\ninterface lo1\nipv6 eigrp 10\ninterface lo2\nipv6 eigrp 10'); l.conf('R2', 'ipv6 router eigrp 10\neigrp router-id 2.2.2.2\ninterface g0/0\nipv6 eigrp 10\ninterface g0/1\nipv6 eigrp 10'); l.conf('R3', 'ipv6 route 2001:db8:99::/64 null0\nipv6 router eigrp 10\neigrp router-id 3.3.3.3\nredistribute static metric 100000 10 255 1 1500\ninterface g0/0\nipv6 eigrp 10\ninterface lo3\nipv6 eigrp 10');
  assert.deepEqual(v6(l, 'R1'), ['D 2001:DB8:23::/64', 'D 2001:DB8:C::/64', 'EX 2001:DB8:99::/64']); assert.ok(ok6(l, 'R1', '2001:db8:c::1')); assert.match(l.cli('R2', 'show ipv6 eigrp neighbors'), /FE80::/); assert.match(l.cli('R1', 'show ipv6 route eigrp'), /EX {2}2001:DB8:99::\/64 \[170\//);
  l.conf('R1', 'interface g0/0\nipv6 summary-address eigrp 10 2001:db8:a::/48'); assert.deepEqual(v6(l, 'R3').filter(x => /:A/.test(x)), ['D 2001:DB8:A::/48']); assert.ok(ok6(l, 'R3', '2001:db8:a:2::1'));
  const z = l.again(); assert.equal(z.dev('R3').rt.rib.filter(r => r.code === 'D' && r.fam === 6).length, 2);
});
test('BGP for IPv6: eBGP and iBGP, filters, aggregate, IPv4 stays apart', () => {
  const l = three(); addr(l, 'R1', [['g0/0', '2001:db8:12::1/64'], ['lo1', '2001:db8:a:1::1/64'], ['lo2', '2001:db8:a:2::1/64']]); addr(l, 'R2', [['g0/0', '2001:db8:12::2/64'], ['g0/1', '2001:db8:23::2/64']]); addr(l, 'R3', [['g0/0', '2001:db8:23::3/64'], ['lo3', '2001:db8:c::1/64']]);
  l.conf('R1', 'router bgp 100\nbgp router-id 1.1.1.1\nneighbor 2001:db8:12::2 remote-as 200\naddress-family ipv6\nneighbor 2001:db8:12::2 activate\nnetwork 2001:db8:a:1::/64\nnetwork 2001:db8:a:2::/64'); l.conf('R2', 'router bgp 200\nbgp router-id 2.2.2.2\nneighbor 2001:db8:12::1 remote-as 100\nneighbor 2001:db8:23::3 remote-as 200\naddress-family ipv6 unicast\nneighbor 2001:db8:12::1 activate\nneighbor 2001:db8:23::3 activate\nneighbor 2001:db8:23::3 next-hop-self'); l.conf('R3', 'router bgp 200\nbgp router-id 3.3.3.3\nneighbor 2001:db8:23::2 remote-as 200\naddress-family ipv6\nneighbor 2001:db8:23::2 activate\nnetwork 2001:db8:c::/64');
  assert.deepEqual(v6(l, 'R3'), ['B 2001:DB8:A:1::/64', 'B 2001:DB8:A:2::/64']); assert.equal(l.d('R3').rt.rib.find(r => r.code === 'B').ad, 200); assert.ok(l.net.ping(l.d('R3'), '2001:db8:a:1::1', { src: '2001:DB8:C::1', count: 2 }).at(-1).ok);
  assert.match(l.cli('R1', 'show bgp ipv6 unicast'), /2001:DB8:C::\/64 +2001:DB8:12::2 +0? +0 200 i/); assert.match(l.cli('R1', 'show bgp ipv6 unicast summary'), /2001:DB8:12::2.* 1$/m); assert.doesNotMatch(l.cli('R1', 'show ip bgp'), /2001/);
  l.conf('R1', 'router bgp 100\naddress-family ipv6\naggregate-address 2001:db8:a::/48 summary-only'); assert.deepEqual(v6(l, 'R3'), ['B 2001:DB8:A::/48']); l.conf('R2', 'ipv6 prefix-list NOA deny 2001:db8:a::/48 le 64\nipv6 prefix-list NOA permit ::/0 le 128\nrouter bgp 200\naddress-family ipv6\nneighbor 2001:db8:12::1 prefix-list NOA in'); assert.deepEqual(v6(l, 'R3'), []);
  assert.match(l.s.config('R2'), /address-family ipv6\n {2}neighbor 2001:DB8:12::1 activate\n {2}neighbor 2001:DB8:12::1 prefix-list NOA in/); l.again();
});
test('OSPFv3 takes over routes of EIGRP for IPv6', () => {
  const l = three(); addr(l, 'R1', [['g0/0', '2001:db8:12::1/64'], ['lo1', '2001:db8:a::1/64']]); addr(l, 'R2', [['g0/0', '2001:db8:12::2/64'], ['g0/1', '2001:db8:23::2/64']]); addr(l, 'R3', [['g0/0', '2001:db8:23::3/64']]);
  l.conf('R1', 'ipv6 router eigrp 1\neigrp router-id 1.1.1.1\ninterface g0/0\nipv6 eigrp 1\ninterface lo1\nipv6 eigrp 1'); l.conf('R2', 'ipv6 router eigrp 1\neigrp router-id 2.2.2.2\nredistribute ospf 1 metric 100000 10 255 1 1500\nipv6 router ospf 1\nrouter-id 2.2.2.2\nredistribute eigrp 1\ninterface g0/0\nipv6 eigrp 1\ninterface g0/1\nipv6 ospf 1 area 0'); l.conf('R3', 'ipv6 router ospf 1\nrouter-id 3.3.3.3\ninterface g0/0\nipv6 ospf 1 area 0');
  assert.deepEqual(v6(l, 'R3'), ['OE2 2001:DB8:12::/64', 'OE2 2001:DB8:A::/64']); assert.deepEqual(v6(l, 'R1'), ['EX 2001:DB8:23::/64']); assert.ok(ok6(l, 'R3', '2001:db8:a::1')); l.again();
});
