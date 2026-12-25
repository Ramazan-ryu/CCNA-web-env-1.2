/** The network card of a real Linux in the emulator. Its frames are read here and carried out by the simulated computer it runs on, so its pings, names,
 *  web pages and telnet sessions cross the drawn network. Connections can only start on the Linux side. */
import { Session, IP } from './sim/sim.js';
const HOST = [2, 0, 0, 0, 0, 1], u16 = n => [n >> 8 & 255, n & 255], u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], v4 = a => a.split('.').map(Number), ip = (b, i) => [b[i], b[i + 1], b[i + 2], b[i + 3]].join('.'), g16 = (b, i) => b[i] << 8 | b[i + 1], g32 = (b, i) => (b[i] * 2 ** 24) + (b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]), txt = s => [...new TextEncoder().encode(s)];
const sum = b => { let s = 0; for (let i = 0; i < b.length; i += 2) s += (b[i] << 8) + (b[i + 1] || 0); while (s >> 16) s = (s & 65535) + (s >> 16); return ~s & 65535; };
export class VmNet {
  /** send(bytes) gives a frame to the Linux; done() is called when the lab may have changed */
  constructor(sim, id, send, done = () => {}) { Object.assign(this, { sim, id, send, done, mac: [2, 0, 0, 0, 0, 2], tcp: new Map(), id16: 1 }); }
  get d() { return this.sim.dev(this.id); }
  get card() { return Object.values(this.d.ifs).find(i => i.up && i.ip) || null; }
  eth(type, body) { const f = [...this.mac, ...HOST, ...u16(type), ...body]; while (f.length < 60) f.push(0); this.send(new Uint8Array(f)); }
  ip(src, dst, proto, body, ttl = 64) { const h = [0x45, 0, ...u16(body.length + 20), ...u16(this.id16++ & 65535), 0x40, 0, ttl, proto, 0, 0, ...v4(src), ...v4(dst)], c = sum(h); h[10] = c >> 8; h[11] = c & 255; this.eth(0x800, [...h, ...body]); }
  l4(src, dst, proto, body, at) { const c = sum([...v4(src), ...v4(dst), 0, proto, ...u16(body.length), ...body]) || 65535; body[at] = c >> 8; body[at + 1] = c & 255; this.ip(src, dst, proto, body); }
  udp(src, dst, sp, dp, data) { this.l4(src, dst, 17, [...u16(sp), ...u16(dp), ...u16(data.length + 8), 0, 0, ...data], 6); }
  icmp(src, dst, type, code, rest, ttl) { const b = [type, code, 0, 0, ...rest], c = sum(b); b[2] = c >> 8; b[3] = c & 255; this.ip(src, dst, 1, b, ttl); }
  /** A frame from the Linux */
  frame(f) {
    const b = Array.from(f); this.mac = b.slice(6, 12); const type = g16(b, 12), p = b.slice(14); if (!this.d || !this.d.on) return;
    if (type === 0x806) { const to = ip(p, 24), me = ip(p, 14); if (g16(p, 6) === 1 && to !== me && me !== '0.0.0.0') this.eth(0x806, [0, 1, 8, 0, 6, 4, 0, 2, ...HOST, ...v4(to), ...this.mac, ...v4(me)]); return; }
    if (type !== 0x800) return; const h = (p[0] & 15) * 4, src = ip(p, 12), dst = ip(p, 16), ttl = p[8], len = g16(p, 2), d = p.slice(h, len), head = p.slice(0, h + 8); if (p[9] === 17) this.onUdp(src, dst, ttl, d, head); else if (p[9] === 1 && d[0] === 8) this.probe(src, dst, ttl, head, r => this.icmp(r.from, src, 0, 0, d.slice(4), r.ttl)); else if (p[9] === 6) this.onTcp(src, dst, d);
  }
  probe(src, dst, ttl, head, ok) { const r = this.sim.net.ping(this.d, dst, { count: 1, ttl })[0]; setTimeout(() => { if (r.ok) ok(r); else if (r.from) { const [t, c] = { 'ttl-exceeded': [11, 0], unreachable: [3, 0], 'host-unreachable': [3, 1], prohibited: [3, 13] }[r.type] || [3, 1]; this.icmp(r.from, src, t, c, [0, 0, 0, 0, ...head]); } else if (r.type === 'no-route') this.icmp(src, src, 3, 0, [0, 0, 0, 0, ...head]); }, (r.ms || 0) / 4); this.done(); }
  onUdp(src, dst, ttl, d, head) {
    const sp = g16(d, 0), dp = g16(d, 2), m = d.slice(8); if (dp === 67) return this.dhcp(m);
    if (dp === 53) { let i = 12, n = []; while (m[i] && i < m.length) { n.push(String.fromCharCode(...m.slice(i + 1, i + 1 + m[i]))); i += m[i] + 1; } const q = m.slice(12, i + 5), a = g16(m, i + 1) === 1, r = this.sim.net.udp(this.d, dst, 53, { dns: 'query', q: n.join('.') }); this.done(); if (r.state === 'refused') return this.icmp(dst, src, 3, 3, [0, 0, 0, 0, ...head]); if (!r.data) return; const got = r.data.a; this.udp(dst, src, 53, sp, [m[0], m[1], 0x81, got ? 0x80 : 0x83, 0, 1, 0, got && a ? 1 : 0, 0, 0, 0, 0, ...q, ...(got && a ? [0xc0, 12, 0, 1, 0, 1, 0, 0, 0, 60, 0, 4, ...v4(got)] : [])]); return; }
    if (dp === 514) { this.sim.net.udp(this.d, dst, 514, { syslog: String.fromCharCode(...m).replace(/^<\d+>/, '').slice(0, 500) }); return this.done(); }
    if (dp >= 33434 && dp < 33700) return this.probe(src, dst, ttl, head, () => this.icmp(dst, src, 3, 3, [0, 0, 0, 0, ...head])); const r = this.sim.net.udp(this.d, dst, dp, {}); if (r.state === 'refused') this.icmp(dst, src, 3, 3, [0, 0, 0, 0, ...head]);
  }
  /** The Linux gets the address of the simulated computer, and keeps asking, so a change reaches it within a minute */
  dhcp(m) { const c = this.card, h = this.d.host; let i = 240, kind = 1; while (m[i] !== 255 && i < m.length) { if (m[i] === 53) kind = m[i + 2]; i += m[i] ? m[i + 1] + 2 : 1; } if (!c || !(kind === 1 || kind === 3)) return; const gw = h.gw, me = gw || c.ip.replace(/\d+$/, x => x === '254' ? '253' : '254'), o = [53, 1, kind === 1 ? 2 : 5, 54, 4, ...v4(me), 51, 4, 0, 0, 0, 60, 1, 4, ...v4(IP.mask(c.len)), ...(gw ? [3, 4, ...v4(gw)] : []), ...(h.dns ? [6, 4, ...v4(h.dns)] : []), 255]; this.udp(me, '255.255.255.255', 67, 68, [2, 1, 6, 0, ...m.slice(4, 8), 0, 0, 0x80, 0, 0, 0, 0, 0, ...v4(c.ip), ...v4(me), 0, 0, 0, 0, ...m.slice(28, 44), ...Array(192).fill(0), 99, 130, 83, 99, ...o]); }
  /* ---------- TCP: a very small server side ---------- */
  seg(c, flags, data = []) { this.l4(c.dst, c.src, 6, [...u16(c.dp), ...u16(c.sp), ...u32(c.seq), ...u32(c.ack), 0x50, flags, 0xff, 0xff, 0, 0, 0, 0, ...data], 16); c.seq = (c.seq + data.length + (flags & 3 ? 1 : 0)) >>> 0; }
  say(c, text) { const b = txt(text); for (let i = 0; i < b.length; i += 1400) this.seg(c, 24, b.slice(i, i + 1400)); }
  onTcp(src, dst, d) {
    const sp = g16(d, 0), dp = g16(d, 2), seq = g32(d, 4), fl = d[13], data = d.slice((d[12] >> 4) * 4), key = `${sp}|${dst}|${dp}`; let c = this.tcp.get(key); if (fl & 4) { this.tcp.delete(key); return; }
    if (fl & 2) { c = { src, dst, sp, dp, seq: 1000, ack: (seq + 1) >>> 0, text: '' }; const r = this.sim.net.tcp(this.d, dst, dp, null); this.done(); if (r.state === 'open') { c.dev = r.dev; this.tcp.set(key, c); this.seg(c, 18); } else if (r.state === 'refused') { c.seq = 0; this.seg(c, 20); } return; }
    if (!c) return; if (seq !== c.ack) { if (data.length) this.seg(c, 16); return; } if (!c.up) { c.up = true; if (dp === 23 && c.dev && !c.dev.host) { c.shell = new Session(this.sim.net, c.dev, { remote: true }); this.say(c, (c.shell.hello || '') .replace(/\n/g, '\r\n') + '\r\n' + (c.shell.done ? '' : c.shell.prompt())); if (c.shell.done) { this.seg(c, 17); return; } } }
    if (data.length) { c.ack = (c.ack + data.length) >>> 0; this.seg(c, 16); c.text += String.fromCharCode(...data.filter(x => x < 240)); this.talk(c); } if (fl & 1) { c.ack = (c.ack + 1) >>> 0; this.seg(c, c.fin ? 16 : 17); this.tcp.delete(key); }
  }
  talk(c) {
    if (c.shell) { let i; while ((i = c.text.search(/[\r\n]/)) >= 0) { const l = c.text.slice(0, i); c.text = c.text.slice(i + (c.text.slice(i, i + 2) === '\r\n' ? 2 : 1)).replace(/^\0/, ''); const out = c.shell.exec(l); this.sim.save(); if (c.shell.push) { c.shell.push = null; this.say(c, '% Use a second telnet from Linux instead.\r\n'); } this.say(c, (out ? out + '\n' : '').replace(/\n/g, '\r\n') + (c.shell.done ? '' : c.shell.prompt())); if (c.shell.done) { c.fin = true; return this.seg(c, 17); } } return; }
    const m = /^([A-Z]+) (\S+)[^\n]*\r?\n[\s\S]*?\r?\n\r?\n/.exec(c.text); if (!m) { if (c.text.length > 20000) c.text = ''; return; } const r = [80, 443].includes(c.dp) ? this.sim.net.tcp(this.d, c.dst, c.dp, `${m[1]} ${m[2].slice(0, 200)}`) : null, body = (r && r.res && r.res.body) || ''; this.done(); this.say(c, `HTTP/1.1 ${body ? '200 OK' : '404 Not Found'}\r\nServer: ccna-web-lab\r\nContent-Type: text/html\r\nContent-Length: ${txt(body).length}\r\nConnection: close\r\n\r\n${m[1] === 'HEAD' ? '' : body}`); c.fin = true; this.seg(c, 17);
  }
}
