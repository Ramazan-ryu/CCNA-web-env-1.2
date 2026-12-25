/** IPv4 subnetting: the arithmetic, the exercises and the planner behind the Subnetting page. No DOM, so all of it is tested. */
export const num = s => { const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(String(s).trim()); if (!m) return null; const o = m.slice(1).map(Number); return o.some(x => x > 255) ? null : ((o[0] << 24 | o[1] << 16 | o[2] << 8 | o[3]) >>> 0); };
export const ip = n => [24, 16, 8, 0].map(k => n >>> k & 255).join('.');
export const maskOf = p => p ? (0xffffffff << (32 - p)) >>> 0 : 0;
export const prefixOf = m => { for (let p = 0; p <= 32; p++) if (maskOf(p) === m) return p; return null; };
export const size = p => 2 ** (32 - p), usable = p => p >= 31 ? size(p) : size(p) - 2;
const KIND = [['10.0.0.0', 8, 'private'], ['172.16.0.0', 12, 'private'], ['192.168.0.0', 16, 'private'], ['127.0.0.0', 8, 'loop'], ['169.254.0.0', 16, 'link'], ['100.64.0.0', 10, 'cgn'], ['192.0.2.0', 24, 'doc'], ['198.51.100.0', 24, 'doc'], ['203.0.113.0', 24, 'doc'], ['224.0.0.0', 4, 'multi'], ['240.0.0.0', 4, 'reserved'], ['0.0.0.0', 8, 'reserved']];
export const kindOf = a => (KIND.find(([n, p]) => (a & maskOf(p)) >>> 0 === num(n)) || [0, 0, 'public'])[2];
/** "192.168.10.77/26", "192.168.10.77 /26" or "192.168.10.77 255.255.255.192" */
export function parse(text) { const m = /^\s*([\d.]+)\s*(?:\/\s*(\d{1,2})|\s+([\d.]+))\s*$/.exec(text); if (!m) return null; const a = num(m[1]), p = m[2] !== undefined ? +m[2] : num(m[3]) === null ? null : prefixOf(num(m[3])); return a === null || p === null || p > 32 ? null : { a, p }; }
export function facts(a, p) {
  const mask = maskOf(p), net = (a & mask) >>> 0, last = net + size(p) - 1, k = Math.max(1, Math.ceil(p / 8)), v = mask >>> (32 - 8 * k) & 255, block = 256 - v, o = a >>> (32 - 8 * k) & 255, lo = o - o % block;
  return { p, mask, net, bc: last, first: p >= 31 ? net : net + 1, last: p >= 31 ? last : last - 1, hosts: usable(p), wild: (~mask) >>> 0, k, v, block, o, lo, hi: lo + block - 1, next: last + 1 };
}
/** The networks of length p inside net/base */
export const split = (net, base, p, max = 256) => ({ n: 2 ** (p - base), list: Array.from({ length: Math.min(max, 2 ** (p - base)) }, (_, i) => net + i * size(p)) });
export const need = hosts => { let h = 2; while (2 ** h - 2 < hosts) h++; return 32 - h; };
/** Networks of different sizes: the largest first, one right behind the other */
export function plan(net, base, wants) {
  const end = net + size(base); let at = net; const rows = wants.map((w, i) => ({ ...w, i, p: need(w.hosts) })).sort((a, b) => a.p - b.p || b.hosts - a.hosts || a.i - b.i);
  for (const r of rows) { if (r.p < base || at + size(r.p) > end) return { rows: rows.filter(x => x.net !== undefined), bad: r }; r.net = at; at += size(r.p); } return { rows, free: end - at };
}

/* ---------- exercises ---------- */
export const TYPES = ['bin', 'mask', 'block', 'net', 'same', 'count', 'need', 'vlsm', 'wild'], LEVELS = { easy: [24, 30], mid: [16, 30], hard: [8, 30] };
const bits8 = n => n.toString(2).padStart(8, '0');
/** One exercise: q = [text key, values], f = fields { k: caption key, a: answer, t: kind of answer }, x = steps of the solution [text key, values] */
export function make(type, level = 'easy', rnd = Math.random) {
  const int = (a, b) => a + Math.floor(rnd() * (b - a + 1)), pick = l => l[int(0, l.length - 1)]; if (!TYPES.includes(type)) type = pick(TYPES); const [lo, hi] = LEVELS[level] || LEVELS.easy;
  const home = () => ({ easy: () => (192 << 24 | 168 << 16 | int(0, 255) << 8) >>> 0, mid: () => (172 << 24 | int(16, 31) << 16) >>> 0, hard: () => int(1, 126) === 10 || rnd() < .6 ? (10 << 24) >>> 0 : (int(11, 100) << 24) >>> 0 }[level] || (() => 0))(), P = () => int(lo, hi), host = p => { const span = { easy: 8, mid: 16, hard: 24 }[level], b = home(), n = (b + int(0, 2 ** span - 1)) >>> 0, f = facts(n, p); return n === f.net || n === f.bc ? f.first + int(0, Math.min(40, f.hosts - 1)) : n; }, out = (q, f, x) => ({ type, level, q, f, x });
  const value = p => { const f = facts(0, p); return ['x.value', { p, k: f.k, v: f.v }]; };
  switch (type) {
    case 'bin': { const n = int(1, 254), b = bits8(n), sum = `${[...b].map((c, i) => c === '1' ? 2 ** (7 - i) : 0).filter(Boolean).join(' + ')} = ${n}`; return rnd() < .5 ? out(['q.bin', { n }], [{ k: 'c.binary', a: b, t: 'bits' }], [['x.sum', { sum, b }]]) : out(['q.dec', { b }], [{ k: 'c.number', a: String(n), t: 'int' }], [['x.sum', { sum, b }]]); }
    case 'mask': { const p = P(), m = ip(maskOf(p)), full = Math.floor(p / 8), r = p % 8; return rnd() < .5 ? out(['q.mask', { p }], [{ k: 'c.mask', a: m, t: 'ip' }], [r ? ['x.mask', { p, full, r, v: facts(0, p).v }] : ['x.maskfull', { p, full }], ['x.is', { a: '/' + p, b: m }]]) : out(['q.prefix', { mask: m }], [{ k: 'c.prefix', a: '/' + p, t: 'prefix' }], [r ? ['x.mask', { p, full, r, v: facts(0, p).v }] : ['x.maskfull', { p, full }], ['x.is', { a: m, b: '/' + p }]]); }
    case 'block': { const p = P(), f = facts(0, p); return out(['q.block', { p }], [{ k: 'c.block', a: String(f.block), t: 'int' }], [value(p), ['x.block', { v: f.v, b: f.block }]]); }
    case 'net': { const p = P(), a = host(p), f = facts(a, p); return out([rnd() < .5 ? 'q.net' : 'q.netmask', { ip: ip(a), p, mask: ip(f.mask) }], [['c.network', f.net], ['c.broadcast', f.bc], ['c.first', f.first], ['c.last', f.last]].map(([k, n]) => ({ k, a: ip(n), t: 'ip' })), solve(a, p)); }
    case 'same': { const p = P(), a = host(p), f = facts(a, p), yes = rnd() < .5; let c = yes ? f.first + int(0, f.hosts - 1) : f.bc + 2 + int(0, Math.max(0, Math.min(f.hosts, 200) - 2)); if (c === a) c = a === f.last ? a - 1 : a + 1; const g = facts(c, p); return out(['q.same', { a: ip(a), c: ip(c), p }], [{ k: 'c.answer', a: f.net === g.net ? 'yes' : 'no', t: 'yes' }], [value(p), ['x.block', { v: f.v, b: f.block }], ['x.same', { a: ip(a), na: ip(f.net), c: ip(c), nc: ip(g.net) }]]); }
    case 'count': { const b = { easy: 24, mid: 16, hard: 8 }[level] || 24, p = int(b + 1, Math.min(30, b + 12)), net = facts(home(), b).net, s = p - b, h = 32 - p; return out(['q.count', { net: ip(net), b, p }], [{ k: 'c.nets', a: String(2 ** s), t: 'int' }, { k: 'c.hosts', a: String(2 ** h - 2), t: 'int' }], [['x.nets', { p, b, s, n: 2 ** s }], ['x.hosts', { p, h, m: 2 ** h - 2 }]]); }
    case 'need': { const b = { easy: 24, mid: 16, hard: 8 }[level] || 24, p = int(b + 1, Math.min(29, b + 10)), net = facts(home(), b).net, s = p - b, h = 32 - p, S = int(2 ** (s - 1) + 1, 2 ** s), H = int(2 ** (h - 1) - 1, 2 ** h - 2); return out(['q.need', { net: ip(net), b, s: S, h: H }], [{ k: 'c.prefix', a: '/' + p, t: 'prefix' }], [['x.need', { h: H, hb: h, m: 2 ** h - 2, p }], ['x.nets', { p, b, s, n: 2 ** s }]]); }
    case 'vlsm': { const b = { easy: 24, mid: 22, hard: 20 }[level] || 24, net = facts(home(), b).net, wants = [32 - b - 1, 32 - b - 2, 32 - b - 3].map((h, i) => ({ name: 'ABC'[i], hosts: int(Math.max(3, 2 ** (h - 1) - 1), 2 ** h - 2) })), mix = wants.map(w => [rnd(), w]).sort((x, y) => x[0] - y[0]).map((x, i) => ({ name: 'ABC'[i], hosts: x[1].hosts })), r = plan(net, b, mix).rows, w = pick(r.slice(1)); return out(['q.vlsm', { net: ip(net), b, list: mix.map(m => `${m.name}: ${m.hosts}`).join(', '), name: w.name }], [{ k: 'c.network', a: ip(w.net), t: 'ip' }, { k: 'c.prefix', a: '/' + w.p, t: 'prefix' }], [['x.vlsm', {}], ...r.map(m => ['x.vrow', { name: m.name, h: m.hosts, m: usable(m.p), net: ip(m.net), p: m.p }])]); }
    default: { const p = P(), f = facts(0, p); return out(['q.wild', { p }], [{ k: 'c.wild', a: ip(f.wild), t: 'ip' }], [['x.is', { a: '/' + p, b: ip(f.mask) }], ['x.wild', { mask: ip(f.mask), wild: ip(f.wild) }]]); }
  }
}
/** The way from a host to its network, step by step */
export function solve(a, p) { const f = facts(a, p); return [['x.value', { p, k: f.k, v: f.v }], ['x.block', { v: f.v, b: f.block }], ['x.floor', { o: f.o, lo: f.lo, hi: f.hi, net: ip(f.net) }], ['x.bc', { bc: ip(f.bc), first: ip(f.first), last: ip(f.last) }]]; }
/** Is this what the person should have typed? null: it cannot be read at all */
export function right(f, text) {
  const s = String(text ?? '').trim(); if (!s) return false;
  if (f.t === 'ip') { const n = num(s); return n === null ? null : n === num(f.a); }
  if (f.t === 'prefix') { const m = num(s), p = m !== null ? prefixOf(m) : /^\/?\s*\d{1,2}$/.test(s) ? +s.replace('/', '') : null; return p === null ? null : '/' + p === f.a; }
  if (f.t === 'bits') { const b = s.replace(/\s/g, ''); return /^[01]{1,8}$/.test(b) ? b.padStart(8, '0') === f.a : null; }
  if (f.t === 'int') { const d = s.replace(/[\s,.'’]/g, ''); return /^\d+$/.test(d) ? d === f.a : null; }
  return s === f.a;
}

/** A lab for a plan: one router, and a switch with one computer for each network */
export function labOf(rows) {
  const n = rows.length, node = (name, role, x, y, config, sim) => ({ id: name, name, role, x, y, template: null, type: null, image: null, ethernet: Math.max(4, role === 'router' ? n : 4), serial: null, ram: null, cpu: null, config, sim, icon: null, nvram: null, idlepc: null, delay: 0, console: null, extra: {} }), X = i => 160 + i * 190;
  const r = node('R1', 'router', 160 + (n - 1) * 95, 80, `hostname R1\n!\n${rows.map((w, i) => `interface GigabitEthernet0/${i}\n description ${w.name}\n ip address ${ip(w.net + 1)} ${ip(maskOf(w.p))}\n no shutdown\n!\n`).join('')}end\n`, null), nodes = [r], links = [], link = (a, ap, b, bp) => links.push({ id: 'l' + (links.length + 1), kind: 'ethernet', cable: 'straight', a: { node: a, port: ap }, b: { node: b, port: bp } });
  rows.forEach((w, i) => { const s = `SW${i + 1}`, c = `PC${i + 1}`; nodes.push(node(s, 'switch', X(i), 230, `hostname ${s}\nend\n`, null), node(c, 'pc', X(i), 380, null, { os: 'windows', mode: 'static', ip: ip(w.net + 2), len: w.p, gw: ip(w.net + 1), dns: null, ip6: null, len6: 0, gw6: null, records: [], pool: null })); link('R1', i, s, 24); link(c, 0, s, 0); });
  return { nodes, nets: [], links, labels: [] };
}
