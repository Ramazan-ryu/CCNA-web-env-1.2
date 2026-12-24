/**
 * Console gateway: browser WebSocket <-> TCP telnet console of a real EVE-NG node.
 * Bytes go through untouched apart from telnet negotiation. Nothing typed or shown is logged.
 * The TCP side outlives a dropped browser connection for a while, so a reconnect replays what was missed.
 */
import net from 'node:net';
import { id as newId } from './crypto.js';
import { log } from './log.js';

const IAC = 255, DONT = 254, DO = 253, WONT = 252, WILL = 251, SB = 250, SE = 240, ECHO = 1, SGA = 3, BINARY = 0;

export class Telnet {
  constructor(reply) { this.reply = reply; this.st = 0; this.cmd = 0; this.seen = new Set(); }
  decode(buf) {
    const out = [];
    for (const b of buf) {
      if (this.st === 0) { if (b === IAC) this.st = 1; else out.push(b); }
      else if (this.st === 1) { if (b === IAC) { out.push(b); this.st = 0; } else if (b >= WILL && b <= DONT) { this.cmd = b; this.st = 2; } else this.st = b === SB ? 3 : 0; }
      else if (this.st === 2) { this.answer(this.cmd, b); this.st = 0; }
      else if (this.st === 3) { if (b === IAC) this.st = 4; }
      else this.st = b === SE ? 0 : 3;
    }
    return Buffer.from(out);
  }
  answer(cmd, opt) {
    const k = cmd + ':' + opt; if (this.seen.has(k)) return; this.seen.add(k); // answer once, so two peers never loop
    if (cmd === WILL) this.reply(Buffer.from([IAC, [ECHO, SGA, BINARY].includes(opt) ? DO : DONT, opt]));
    else if (cmd === DO) this.reply(Buffer.from([IAC, [SGA, BINARY].includes(opt) ? WILL : WONT, opt]));
  }
  static encode(buf) { if (!buf.includes(IAC)) return buf; const o = []; for (const b of buf) { o.push(b); if (b === IAC) o.push(IAC); } return Buffer.from(o); }
}

const KEEP = 256 * 1024;
export class ConsoleHub {
  constructor({ linger = 120000, connectTimeout = 8000 } = {}) { this.linger = linger; this.connectTimeout = connectTimeout; this.sessions = new Map(); }

  /** @param open async () => ({host, port}); asked again for every new TCP connection, so node state is checked first */
  async attach(ws, key, since, sid, open) {
    const say = m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); };
    let s = this.sessions.get(key);
    if (!s) {
      s = { id: newId(), key, clients: new Set(), sock: null, buf: Buffer.alloc(0), end: 0, timer: null, state: 'connecting' }; this.sessions.set(key, s);
      this.dial(s, open);
    }
    s.clients.add(ws); clearTimeout(s.timer);
    const from = sid === s.id && since >= s.end - s.buf.length && since <= s.end ? since : s.end - s.buf.length;
    say({ type: 'session', id: s.id, offset: from, resumed: sid === s.id }); say({ type: 'state', state: s.state });
    const missed = s.buf.subarray(s.buf.length - (s.end - from)); if (missed.length) ws.send(missed, { binary: true });
    ws.on('message', (d, bin) => { if (bin && s.state === 'open' && d.length <= 65536) s.sock.write(Telnet.encode(d)); });
    const bye = () => { s.clients.delete(ws); if (!s.clients.size && this.sessions.get(key) === s) { clearTimeout(s.timer); s.timer = setTimeout(() => this.drop(s), this.linger); s.timer.unref(); } };
    ws.on('close', bye); ws.on('error', bye);
  }
  tell(s, m) { const t = JSON.stringify(m); for (const c of s.clients) if (c.readyState === 1) c.send(t); }
  async dial(s, open) {
    try {
      const { host, port } = await open(); if (this.sessions.get(s.key) !== s) return;
      const sock = s.sock = net.connect({ host, port }); sock.setNoDelay(true); sock.setKeepAlive(true, 30000);
      const tn = new Telnet(b => sock.write(b)), t = setTimeout(() => sock.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), this.connectTimeout);
      let err = null;
      sock.on('connect', () => { clearTimeout(t); s.state = 'open'; this.tell(s, { type: 'state', state: 'open' }); });
      sock.on('data', d => {
        const o = tn.decode(d); if (!o.length) return;
        s.buf = Buffer.concat([s.buf, o]); s.end += o.length; if (s.buf.length > KEEP) s.buf = Buffer.from(s.buf.subarray(s.buf.length - KEEP));
        for (const c of s.clients) if (c.readyState === 1) { if (c.bufferedAmount > 4e6) c.terminate(); else c.send(o, { binary: true }); }
      });
      sock.on('error', e => { err = e; });
      sock.on('close', () => { clearTimeout(t); log.info('console.closed', { key: s.key, reason: err ? err.code : 'remote' }); this.finish(s, err ? { code: s.state === 'connecting' ? 'CONSOLE_CONNECT' : 'CONSOLE_LOST', params: {}, detail: err.code } : { code: 'CONSOLE_ENDED', params: {}, detail: null }); });
    } catch (e) { this.finish(s, e.toJSON && e.code ? e.toJSON() : { code: 'INTERNAL', params: {}, detail: null }); }
  }
  finish(s, error) {
    if (this.sessions.get(s.key) !== s) return; this.sessions.delete(s.key); clearTimeout(s.timer);
    s.state = 'closed'; this.tell(s, { type: 'state', state: 'closed', error }); for (const c of s.clients) c.close(4000, 'console closed');
  }
  drop(s) { this.sessions.delete(s.key); clearTimeout(s.timer); if (s.sock) { s.sock.removeAllListeners('close'); s.sock.destroy(); } for (const c of s.clients) c.close(4000, 'closed'); }
  /** ends sessions whose key matches: a user lost access, or a lab was deleted */
  dropWhere(fn) { for (const s of [...this.sessions.values()]) if (fn(s.key)) this.drop(s); }
  close() { this.dropWhere(() => true); }
}
