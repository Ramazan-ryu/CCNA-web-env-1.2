/** Turns simulated frames into bytes and writes them as a .pcap file that Wireshark opens. */
import { IP } from './engine.js';
const mac = m => (m === '*' ? '000000000000' : String(m).replace(/\./g, '')).padStart(12, '0').match(/../g).map(x => parseInt(x, 16)), u16 = n => [n >> 8 & 255, n & 255], u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], v4 = a => String(a || '0.0.0.0').split('.').map(Number), v6 = a => { const n = IP.big(a || '::'), o = []; for (let i = 15; i >= 0; i--) o.push(Number(n >> BigInt(i * 8) & 255n)); return o; }, txt = s => [...new TextEncoder().encode(String(s))], six = a => String(a).includes(':');
const sum = b => { let s = 0; for (let i = 0; i < b.length; i += 2) s += (b[i] << 8) + (b[i + 1] || 0); while (s >> 16) s = (s & 65535) + (s >> 16); return ~s & 65535; };
const name = n => [...String(n).split('.').filter(Boolean).flatMap(p => { const b = txt(p).slice(0, 63); return [b.length, ...b]; }), 0];
function dhcp(m) {
  const T = { DISCOVER: 1, OFFER: 2, REQUEST: 3, ACK: 5 }, o = [53, 1, T[m.type] || 1], opt = (c, a) => { if (a) o.push(c, 4, ...v4(a)); }; if (m.op === 'reply') { opt(54, m.server); o.push(51, 4, ...u32(86400)); if (m.len) opt(1, IP.mask(m.len)); opt(3, m.gw); opt(6, m.dns); opt(150, m.tftp); } else if (m.want) opt(50, m.want);
  return [m.op === 'reply' ? 2 : 1, 1, 6, 0, ...u32(m.xid), 0, 0, 0x80, 0, 0, 0, 0, 0, ...v4(m.op === 'reply' ? m.ip : null), 0, 0, 0, 0, ...v4(m.giaddr), ...mac(m.mac), ...Array(202).fill(0), 99, 130, 83, 99, ...o, 255];
}
const dns = (x, id) => { const q = name(x.q), r = x.dns === 'response'; return [...u16(id), ...(r ? [0x81, x.a ? 0x80 : 0x83] : [1, 0]), 0, 1, 0, r && x.a ? 1 : 0, 0, 0, 0, 0, ...q, 0, 1, 0, 1, ...(r && x.a ? [0xc0, 12, 0, 1, 0, 1, 0, 0, 14, 16, 0, 4, ...v4(x.a)] : [])]; };
/* what a program would say on the wire, in short; passwords are left out */
function words(l, inner) {
  if (l.data && l.data.esp) return esp({ esp: l.data.esp, inner }); if (l.data && l.data.ike) return [...(l.data.ck ? u32(l.data.ck) : [0, 0, 0, 0]), 0, 0, 0, 0, ...Array(8).fill(0), ...(/^[IA]\d/.test(l.data.ike) ? [33, 32, l.data.ike[0] === 'I' ? 34 : 35] : [1, 16, l.data.ike[0] === 'Q' ? 32 : 2]), 0, 0, 0, 0, 0, 0, 0, 0, 28];
  const x = l.data || {}, port = [l.sport, l.dport]; if (x.op) return dhcp(x); if (x.dns) return dns(x, l.sport === 53 ? l.dport : l.sport); if (x.syslog) return txt(`<189>${x.syslog}`); if (x.tftp) return x.name ? [0, x.tftp === 'put' ? 2 : 1, ...txt(x.name), 0, ...txt('octet'), 0] : [0, 4, 0, 0];
  if (x.req !== undefined) return typeof x.req === 'string' && port.includes(80) ? txt(`${x.req.trim()} HTTP/1.1\r\nHost: lab\r\n\r\n`) : txt('[simulated request]\r\n'); if (x.res) return x.res.status ? (b => txt(`HTTP/1.1 200 OK\r\nContent-Type: text/html\r\nContent-Length: ${b.length}\r\n\r\n`).concat(b))(txt(x.res.body || '').slice(0, 1200)) : txt('[simulated answer]\r\n'); return [];
}
/* the inside of an encrypted packet stays unreadable: only its length is right */
const esp = p => { const n = ip(p.inner).length, o = [...u32(p.esp.spi), 0, 0, 0, 1]; let x = p.esp.spi | 1; for (let i = 0; i < n + 28; i++) { x = Math.imul(x, 1103515245) + 12345 >>> 0; o.push(x >>> 16 & 255); } return o; };
const FLAG = { SYN: 2, 'SYN-ACK': 18, ACK: 16, 'PSH-ACK': 24, 'FIN-ACK': 17, RST: 20 }, ICMP4 = { echo: [8, 0], 'echo-reply': [0, 0], unreachable: [3, 0], 'host-unreachable': [3, 1], 'port-unreachable': [3, 3], prohibited: [3, 13], 'ttl-exceeded': [11, 0] }, ICMP6 = { echo: [128, 0], 'echo-reply': [129, 0], unreachable: [1, 0], 'host-unreachable': [1, 3], 'port-unreachable': [1, 4], prohibited: [1, 1], 'ttl-exceeded': [3, 0] };
function ip(p) {
  const s = six(p.dst), src = s ? v6(p.src) : v4(p.src), dst = s ? v6(p.dst) : v4(p.dst); let proto, b; const fake = n => s ? [...src, ...dst, ...u32(b.length), 0, 0, 0, n] : [...src, ...dst, 0, n, ...u16(b.length)];
  if (p.proto === 'icmp') { proto = s ? 58 : 1; const c = p.icmp, [t, k] = (s ? ICMP6 : ICMP4)[c.type] || [0, 0], o = c.orig; b = [t, k, 0, 0, ...(o ? [0, 0, 0, 0, ...(s ? [] : [0x45, 0, 0, 28, 0, 0, 0, 0, 64, { icmp: 1, tcp: 6, udp: 17 }[o.proto] || 1, 0, 0, ...v4(o.src), ...v4(o.dst), ...(o.proto === 'icmp' ? [8, 0, 0, 0, ...u16(o.id & 65535), 0, 1] : [...u16(o.id), ...u16(o.dport || 0), 0, 8, 0, 0])])] : [...u16(c.id & 65535), ...u16(c.seq || 1), ...txt('abcdefghijklmnopqrstuvwabcdefghi')])]; const x = sum(s ? [...fake(58), ...b] : b); b[2] = x >> 8; b[3] = x & 255; }
  else if (p.proto === 'udp') { proto = 17; const d = words(p.l4, p.inner); b = [...u16(p.l4.sport), ...u16(p.l4.dport), ...u16(d.length + 8), 0, 0, ...d]; const x = sum([...fake(17), ...b]) || 65535; b[6] = x >> 8; b[7] = x & 255; }
  else if (p.proto === 'gre') { proto = 47; b = [p.gkey ? 0x20 : 0, 0, ...(six(p.inner.dst) ? [0x86, 0xdd] : [8, 0]), ...(p.gkey ? u32(p.gkey) : []), ...ip(p.inner)]; }
  else if (p.proto === 'esp') { proto = 50; b = esp(p); }
  else { proto = 6; const d = words(p.l4), f = FLAG[p.l4.flags] || 16, first = p.l4.flags === 'SYN' || p.l4.flags === 'SYN-ACK'; b = [...u16(p.l4.sport), ...u16(p.l4.dport), ...u32(first ? 1000 : 1001), ...u32(p.l4.flags === 'SYN' ? 0 : 1001), 0x50, f, 0xff, 0xff, 0, 0, 0, 0, ...d]; const x = sum([...fake(6), ...b]); b[16] = x >> 8; b[17] = x & 255; }
  if (s) return [0x60 | (p.dscp || 0) >> 2, ((p.dscp || 0) & 3) << 6, 0, 0, ...u16(b.length), proto, p.ttl & 255, ...src, ...dst, ...b]; const h = [0x45, (p.dscp || 0) << 2, ...u16(b.length + 20), 0, 0, 0x40, 0, p.ttl & 255, proto, 0, 0, ...src, ...dst], x = sum(h); h[10] = x >> 8; h[11] = x & 255; return [...h, ...b];
}
function nd(a, smac) { const ask = a.op === 'request', b = [ask ? 135 : 136, 0, 0, 0, ask ? 0 : 0x60, 0, 0, 0, ...v6(ask ? a.tip : a.sip), ask ? 1 : 2, 1, ...mac(a.smac)], src = v6(a.sip), dst = ask ? [0xff, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 1, 0xff, ...v6(a.tip).slice(13)] : v6(a.tip), x = sum([...src, ...dst, ...u32(b.length), 0, 0, 0, 58, ...b]); b[2] = x >> 8; b[3] = x & 255; return [0x60, 0, 0, 0, ...u16(b.length), 58, 255, ...src, ...dst, ...b]; }
/** One frame as bytes, with its VLAN tag */
export function bytes(f) {
  const a = f.data, [type, body] = f.type === 'eapol' ? [0x888e, [1, a.op === 'start' ? 1 : 0, 0, a.op === 'start' ? 0 : 5, ...(a.op === 'start' ? [] : [/success/.test(a.op) ? 3 : /failure/.test(a.op) ? 4 : /request/.test(a.op) ? 1 : 2, 1, 0, 5, 1])]] : f.type === 'arp' ? [0x806, [0, 1, 8, 0, 6, 4, 0, a.op === 'request' ? 1 : 2, ...mac(a.smac), ...v4(a.sip), ...mac(a.tmac || '0'), ...v4(a.tip)]] : f.type === 'nd' ? [0x86dd, nd(a)] : [f.type === 'ipv6' ? 0x86dd : 0x800, ip(a)];
  const b = [...mac(f.dst), ...mac(f.src), ...(f.vlan != null ? [0x81, 0, ...u16(f.vlan)] : []), ...u16(type), ...body]; while (b.length < 60) b.push(0); return b;
}
/** list: [{ t: milliseconds, frame }] */
export function pcap(list) {
  const le = (n, k) => Array.from({ length: k }, (_, i) => Math.floor(n / 256 ** i) & 255), out = [0xd4, 0xc3, 0xb2, 0xa1, 2, 0, 4, 0, ...le(0, 8), ...le(65535, 4), ...le(1, 4)];
  for (const { t, frame } of list) { const b = bytes(frame); out.push(...le(Math.floor(t / 1000), 4), ...le(Math.floor(t % 1000 * 1000), 4), ...le(b.length, 4), ...le(b.length, 4)); for (const x of b) out.push(x); } return new Uint8Array(out);
}
