/** The network card of a real Linux in the emulator. Its frames are read here and carried out by the simulated computer it runs on, so its pings, names,
 *  web pages and telnet sessions cross the drawn network. The other way round, devices of the lab reach the programs that listen on the Linux.
 *  A private address, 169.254.77.1, belongs to this file alone: a small script in the Linux tells it which ports are open and keeps the files there. */
import { Session, IP } from './sim/sim.js';
const HOST = [2, 0, 0, 0, 0, 1], u16 = n => [n >> 8 & 255, n & 255], u32 = n => [n >>> 24 & 255, n >>> 16 & 255, n >>> 8 & 255, n & 255], v4 = a => a.split('.').map(Number), ip = (b, i) => [b[i], b[i + 1], b[i + 2], b[i + 3]].join('.'), g16 = (b, i) => b[i] << 8 | b[i + 1], g32 = (b, i) => (b[i] * 2 ** 24) + (b[i + 1] << 16 | b[i + 2] << 8 | b[i + 3]), txt = s => [...new TextEncoder().encode(s)], INSIDE = '169.254.77.1';
const sum = b => { let s = 0; for (let i = 0; i < b.length; i += 2) s += (b[i] << 8) + (b[i + 1] || 0); while (s >> 16) s = (s & 65535) + (s >> 16); return ~s & 65535; };
export class VmNet {
  /** send(bytes) gives a frame to the Linux; done() is called when the lab may have changed; files = { load(), save(bytes) } keeps the files */
  constructor(sim, id, send, done = () => {}, files = null) { Object.assign(this, { sim, id, send, done, files, mac: [2, 0, 0, 0, 0, 2], tcp: new Map(), id16: 1, ports: new Set(), ticks: 0, port: 40000 }); if (this.d) this.d.vm = this; }
  /** The Linux is off: nothing answers any more */
  stop() { for (const c of [...this.tcp.values()]) c.end(true); if (this.d && this.d.vm === this) delete this.d.vm; }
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
  /* ---------- TCP ---------- */
  onTcp(src, dst, d) {
    const sp = g16(d, 0), dp = g16(d, 2), fl = d[13], key = `${sp}|${dst}|${dp}`; let c = this.tcp.get(key); if (c) return c.in(d); if (!(fl & 2) || fl & 16) { if (!(fl & 4)) this.l4(dst, src, 6, [...u16(dp), ...u16(sp), ...d.slice(8, 12), ...u32(g32(d, 4) + 1), 0x50, 20, 0, 0, 0, 0, 0, 0], 16); return; }
    c = new Conn(this, dst, dp, src, sp); if (dst === INSIDE) { this.tcp.set(key, c); this.service(c, dp); return c.accept(d); }
    const r = this.sim.net.tcp(this.d, dst, dp, null); this.done(); if (r.state === 'refused') return c.refuse(d); if (r.state !== 'open') return; this.tcp.set(key, c);
    const vm = r.dev && r.dev.vm; if (vm && vm.ports.has(dp)) { const o = vm.open(dp, (this.card || {}).ip); o.on = { data: b => c.send(b), close: () => c.close() }; c.on = { data: b => o.send(b), close: () => o.close() }; } else this.serve(c, r.dev); c.accept(d);
  }
  /** Opens a connection to a program on the Linux. Set .on = { open, data, close } on the result. */
  open(port, from) { const g = (this.card || {}).ip || '169.254.77.2'; this.port = this.port > 60000 ? 40001 : this.port + 1; const c = new Conn(this, from && from !== g ? from : g.replace(/\d+$/, x => x === '254' ? '253' : '254'), this.port, g, port); this.tcp.set(c.key, c); c.syn(); return c; }
  /** Reads a page from a web server on the Linux */
  fetch(port, path, from, host = '') { return new Promise(done => { let got = []; const c = this.open(port, from), end = () => { clearTimeout(k); const t = new TextDecoder().decode(new Uint8Array(got)), i = t.search(/\r?\n\r?\n/); done(t ? { status: +(/^HTTP\/\S+ (\d+)/.exec(t) || [])[1] || 0, body: i < 0 ? t : t.slice(i).replace(/^\r?\n\r?\n/, '') } : null); }, k = setTimeout(() => { c.end(); end(); }, 6000); c.on = { open: () => c.send(txt(`GET ${path || '/'} HTTP/1.0\r\nHost: ${host || c.g}\r\nConnection: close\r\n\r\n`)), data: b => { if (got.length < 400000) got = got.concat(Array.from(b)); }, close: end }; }); }
  /* what the script inside the Linux uses: 7001 takes the files, 7002 gives them back, 7003 names the open ports */
  service(c, port) {
    const got = []; if (port === 7001) c.on = { data: b => { got.push(b); }, close: () => { const n = got.reduce((a, b) => a + b.length, 0), all = new Uint8Array(n); let i = 0; for (const b of got) { all.set(b, i); i += b.length; } if (this.files && n > 20 && n < 2e7) this.files.save(all); } };
    else if (port === 7002) c.on = { open: async () => { const f = this.files && await this.files.load(); if (f) c.send(f); c.close(); } };
    else if (port === 7003) c.on = { data: b => { got.push(b); }, close: () => { const t = got.map(b => String.fromCharCode(...b)).join(''), l = new Set(t.split(/\D+/).filter(Boolean).map(Number)), was = [...this.ports].join(); this.ports = l; this.ticks++; if (was !== [...l].join()) this.done(); } };
  }
  /** A simulated device answers: its command line by telnet, its web page by HTTP */
  serve(c, dev) {
    let text = '', shell = null; const say = t => c.send(txt(t)); c.on = {
      open: () => { if (c.ap === 23 && dev && !dev.host) { shell = new Session(this.sim.net, dev, { remote: true }); say((shell.hello || '').replace(/\n/g, '\r\n') + '\r\n' + (shell.done ? '' : shell.prompt())); if (shell.done) c.close(); } },
      data: b => {
        text += String.fromCharCode(...b.filter(x => x < 240)); if (shell) { let i; while (!shell.done && (i = text.search(/[\r\n]/)) >= 0) { const l = text.slice(0, i); text = text.slice(i + (text.slice(i, i + 2) === '\r\n' ? 2 : 1)).replace(/^\0/, ''); const out = shell.exec(l); this.sim.save(); if (shell.push) { shell.push = null; say('% Use a second telnet from Linux instead.\r\n'); } say((out ? out + '\n' : '').replace(/\n/g, '\r\n') + (shell.done ? '' : shell.prompt())); if (shell.done) c.close(); } return; }
        const m = /^([A-Z]+) (\S+)[^\n]*\r?\n[\s\S]*?\r?\n\r?\n/.exec(text); if (!m) { if (text.length > 20000) text = ''; return; } text = ''; const r = [80, 443].includes(c.ap) ? this.sim.net.tcp(this.d, c.a, c.ap, `${m[1]} ${m[2].slice(0, 200)}`) : null, body = (r && r.res && r.res.body) || ''; this.done(); say(`HTTP/1.1 ${body ? '200 OK' : '404 Not Found'}\r\nServer: ccna-web-lab\r\nContent-Type: text/html\r\nContent-Length: ${txt(body).length}\r\nConnection: close\r\n\r\n${m[1] === 'HEAD' ? '' : body}`); c.close();
      } };
  }
}
/** One TCP connection with the Linux: a is our end, g the Linux. Sends in small portions and again when no answer comes, because the network card of the emulator can overflow. */
class Conn {
  constructor(net, a, ap, g, gp) { Object.assign(this, { net, a, ap, g, gp, una: 0, nxt: 0, base: 1000 + (net.id16 * 7919 & 0xffffff), ack: 0, buf: [], size: 0, tries: 0, on: {} }); }
  get key() { return `${this.gp}|${this.a}|${this.ap}`; }
  seg(fl, at, data = []) { const s = (this.base + at) >>> 0; this.net.l4(this.a, this.g, 6, [...u16(this.ap), ...u16(this.gp), ...u32(s), ...u32(this.ack), 0x50, fl, 0x40, 0, 0, 0, 0, 0, ...data], 16); }
  refuse(d) { this.ack = (g32(d, 4) + 1) >>> 0; this.seg(20, -this.base); }
  accept(d) { this.ack = (g32(d, 4) + 1) >>> 0; this.state = 'accept'; this.seg(18, 0); this.arm(); }
  syn() { this.state = 'syn'; this.l0 = true; this.seg(2, 0); this.arm(); }
  arm() { clearTimeout(this.k); if (this.state !== 'end') this.k = setTimeout(() => this.again(), 400); }
  again() { if (++this.tries > 12) return this.end(true); if (this.state === 'syn') this.seg(2, 0); else if (this.state === 'accept') this.seg(18, 0); else if (this.nxt > this.una) { this.nxt = this.una; this.finSent = false; this.push(); } else { if (!this.over) this.tries = 0; return; } this.arm(); }
  send(b) { if (this.state === 'end' || this.fin) return; if (b.length) { this.buf.push(Uint8Array.from(b)); this.size += b.length; } if (this.state === 'up') this.push(); }
  close() { if (this.state === 'end' || this.fin) return; this.fin = true; if (this.state === 'up') this.push(); }
  /* bytes are numbered from 1, because the first number belongs to the opening of the connection */
  part(from, n) { const out = []; let i = 1 + (this.gone || 0); for (const b of this.buf) { if (i + b.length > from) for (let k = Math.max(0, from - i); k < b.length && out.length < n; k++) out.push(b[k]); if (out.length >= n) break; i += b.length; } return out; }
  push() { while (this.nxt - this.una < 4200) { const left = 1 + this.size - this.nxt; if (left > 0) { const d = this.part(this.nxt, 1400); this.seg(24, this.nxt, d); this.nxt += d.length; } else { if (this.fin && !this.finSent) { this.seg(17, this.nxt); this.nxt++; this.finSent = true; } break; } } if (this.nxt > this.una) this.arm(); }
  in(d) {
    const fl = d[13], seq = g32(d, 4), ack = (g32(d, 8) - this.base) >>> 0, data = d.slice((d[12] >> 4) * 4); if (fl & 4) return this.end(true);
    if (this.state === 'syn') { if ((fl & 18) !== 18) return; this.ack = (seq + 1) >>> 0; this.una = this.nxt = 1; this.state = 'up'; this.tries = 0; this.seg(16, 1); if (this.on.open) this.on.open(); return this.push(); }
    if (fl & 2) { if (this.state === 'accept') this.seg(18, 0); return; } if (this.state === 'accept' && fl & 16 && ack >= 1) { this.una = this.nxt = 1; this.state = 'up'; this.tries = 0; if (this.on.open) this.on.open(); }
    if (fl & 16 && ack > this.una && ack <= this.nxt + 5000) { this.una = ack; if (this.nxt < ack) this.nxt = ack; this.tries = 0; while (this.buf.length && 1 + (this.gone || 0) + this.buf[0].length <= this.una) this.gone = (this.gone || 0) + this.buf.shift().length; }
    if (data.length || fl & 1) { if (seq !== this.ack) return this.seg(16, this.nxt); if (data.length) { this.ack = (this.ack + data.length) >>> 0; if (this.on.data) this.on.data(data); } if (fl & 1) { this.ack = (this.ack + 1) >>> 0; if (!this.over) { this.over = true; this.seg(16, this.nxt); if (this.on.close) this.on.close(); if (this.ap !== 7002) this.close(); } } else if (this.state === 'up') this.seg(16, this.nxt); }
    if (this.state === 'up') this.push(); if (this.over && this.finSent && this.una >= this.nxt) this.end();
  }
  end(hard) { if (this.state === 'end') return; const was = this.over; this.state = 'end'; clearTimeout(this.k); this.net.tcp.delete(this.key); if (hard && !was && this.on.close) this.on.close(); }
}
