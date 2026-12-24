/**
 * HTTP client for the EVE-NG REST API (cookie session, JSend-style JSON).
 * EVE-NG allows ONE active session per user, so all traffic goes through one dedicated service account and one cookie.
 * Start/stop/wipe are GET requests that change state: they are never retried.
 */
import http from 'node:http';
import https from 'node:https';
import { AppError } from '../errors.js';
import { log } from '../log.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
const TLS = /CERT|SSL|TLS|SELF_SIGNED|UNABLE_TO|ALTNAME/;

export class EveClient {
  constructor({ baseUrl, username, password, tlsMode = 'verify', ca = null, timeout = 15000 }) {
    this.base = new URL(baseUrl); this.username = username; this.password = password; this.timeout = timeout;
    this.cookies = new Map(); this.loggedIn = false; this.loginJob = null;
    this.agent = this.base.protocol === 'https:'
      ? new https.Agent({ keepAlive: true, maxSockets: 6, rejectUnauthorized: tlsMode !== 'insecure', ...(ca ? { ca } : {}) })
      : new http.Agent({ keepAlive: true, maxSockets: 6 });
  }
  destroy() { this.agent.destroy(); }

  raw(method, path, body, wait = this.timeout) {
    return new Promise((resolve, reject) => {
      const data = body === undefined ? null : Buffer.from(JSON.stringify(body));
      const headers = { Accept: 'application/json' };
      if (data) { headers['Content-Type'] = 'application/json'; headers['Content-Length'] = data.length; }
      if (this.cookies.size) headers.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join('; ');
      const lib = this.base.protocol === 'https:' ? https : http;
      const prefix = this.base.pathname.replace(/\/$/, '');
      const req = lib.request({ protocol: this.base.protocol, hostname: this.base.hostname, port: this.base.port || undefined, method, path: `${prefix}/api${path}`, headers, agent: this.agent }, res => {
        for (const c of res.headers['set-cookie'] || []) { const [kv] = c.split(';'), i = kv.indexOf('='); if (i > 0) this.cookies.set(kv.slice(0, i).trim(), kv.slice(i + 1)); }
        const chunks = []; let size = 0;
        res.on('data', c => { size += c.length; if (size > 20e6) req.destroy(new Error('response too large')); else chunks.push(c); });
        res.on('end', () => { clearTimeout(timer); resolve({ http: res.statusCode, text: Buffer.concat(chunks).toString('utf8'), location: res.headers.location }); });
        res.on('error', bad);
      });
      const bad = e => { clearTimeout(timer); reject(e.timedOut ? new AppError('EVE_TIMEOUT', 504, { seconds: wait / 1000 }) : TLS.test(e.code || '') ? new AppError('EVE_TLS', 502, {}, e.message) : new AppError('EVE_UNREACHABLE', 502, { host: this.base.host }, e.code || e.message)); };
      const timer = setTimeout(() => req.destroy(Object.assign(new Error('timeout'), { timedOut: true })), wait);
      req.on('error', bad); if (data) req.write(data); req.end();
    });
  }

  parse(res, path) {
    if (res.http >= 300 && res.http < 400) throw new AppError('EVE_REDIRECT', 502, { to: String(res.location || '').slice(0, 200) });
    let j; try { j = JSON.parse(res.text); } catch { throw new AppError('EVE_BAD_RESPONSE', 502, { status: res.http }); }
    const code = Number(j.code || res.http), msg = String(j.message || '').slice(0, 300);
    if (j.status === 'success' && code < 300) return j;
    if (j.status === 'unauthorized' || code === 401 || code === 412) throw new AppError('EVE_AUTH', 502, {}, msg);
    if (j.status === 'forbidden' || code === 403) throw new AppError('EVE_FORBIDDEN', 502, {}, msg);
    if (code === 404) throw new AppError('EVE_NOT_FOUND', 404, { path: decodeURIComponent(path) }, msg);
    if (/60027|not valid|unsupported/i.test(msg)) throw new AppError('EVE_UNSUPPORTED', 501, {}, msg);
    throw new AppError('EVE_ERROR', 502, {}, msg || `HTTP ${res.http}`);
  }

  login() {
    if (!this.loginJob) this.loginJob = (async () => {
      this.cookies.clear(); this.loggedIn = false;
      const res = await this.raw('POST', '/auth/login', { username: this.username, password: this.password, html5: '-1' }); // -1 = native consoles, so node URLs are telnet://
      try { this.parse(res, '/auth/login'); } catch (e) { if (['EVE_ERROR', 'EVE_FORBIDDEN', 'EVE_AUTH'].includes(e.code)) throw new AppError('EVE_AUTH', 502, {}, e.detail); throw e; }
      this.loggedIn = true; log.info('eve.login', { host: this.base.host });
    })().finally(() => { this.loginJob = null; });
    return this.loginJob;
  }

  /** @param safe true only for reads without side effects: those are retried on network trouble. */
  async call(method, path, body, { safe = false, timeout } = {}) {
    let relogged = false;
    for (let attempt = 0; ; attempt++) {
      const t0 = Date.now();
      try {
        if (!this.loggedIn) await this.login();
        const j = this.parse(await this.raw(method, path, body, timeout), path);
        log.info('eve.call', { method, path, ms: Date.now() - t0 }); return j;
      } catch (e) {
        if (e.code === 'EVE_AUTH' && this.loggedIn && !relogged) { relogged = true; this.loggedIn = false; continue; } // EVE rejected the call without running it
        log.warn('eve.fail', { method, path, code: e.code, detail: e.detail, ms: Date.now() - t0 });
        if (safe && attempt < 2 && (e.code === 'EVE_UNREACHABLE' || e.code === 'EVE_TIMEOUT')) { await sleep(250 * 2 ** attempt); continue; }
        throw e;
      }
    }
  }
  read(path) { return this.call('GET', path, undefined, { safe: true }); }
}
