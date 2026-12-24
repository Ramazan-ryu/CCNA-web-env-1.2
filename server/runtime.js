/** Everything that involves the running EVE-NG server: connection, lab state, start/stop, image checks. */
import { AppError } from './errors.js';
import { log } from './log.js';
import { EveAdapter } from './eve/adapter.js';
import { push, pull, readRemote, quickSig } from './eve/sync.js';
import { validate } from './topology.js';
import { id as newId } from './crypto.js';

const sleep = ms => new Promise(r => setTimeout(r, ms));
export const DEFAULTS = { baseUrl: '', username: '', password: '', tlsMode: 'verify', ca: '', edition: 'auto', consoleHost: '', folder: '/NetLab', timeout: 15, maxRunningLabs: 1, maxRunningNodes: 20, maxNodesPerLab: 60 };

export class Runtime {
  constructor(db, box, opt = {}) { this.db = db; this.box = box; this.startTimeout = opt.startTimeout || 90000; this.poll = opt.poll || 1500; this.statusPatience = opt.statusPatience; this.eve = null; this.ops = new Map(); this.locks = new Map(); this.cache = new Map(); this.startLock = Promise.resolve(); }

  /* ---- connection ---- */
  settings() { return { ...DEFAULTS, ...this.db.setting('eve', {}) }; }
  publicSettings() { const { password, ...r } = this.settings(); return { ...r, hasPassword: !!password }; }
  mergeSettings(p) {
    const cur = this.settings(), o = { ...cur }, bad = f => { throw new AppError('SETTING_INVALID', 422, { field: f }); };
    if (p.baseUrl !== undefined) { let u; try { u = new URL(p.baseUrl); } catch { bad('baseUrl'); } if (!/^https?:$/.test(u.protocol) || u.username || u.password || u.search) bad('baseUrl'); o.baseUrl = u.origin + u.pathname.replace(/\/(legacy|api)(\/.*)?$/, '').replace(/\/+$/, ''); } // people paste the page they see, such as /legacy/ or /#!/login; the API is at the root
    for (const [k, max] of [['username', 100], ['consoleHost', 255], ['ca', 20000]]) if (p[k] !== undefined) o[k] = String(p[k]).trim().slice(0, max);
    if (o.consoleHost && !/^[A-Za-z0-9.:_-]+$/.test(o.consoleHost)) bad('consoleHost');
    if (o.ca && !/-----BEGIN CERTIFICATE-----/.test(o.ca)) bad('ca');
    if (p.folder !== undefined) { const f = '/' + String(p.folder).split('/').map(x => x.trim()).filter(Boolean).join('/'); if (!/^\/[/A-Za-z0-9_\s-]*$/.test(f)) bad('folder'); o.folder = f; }
    if (p.tlsMode !== undefined) o.tlsMode = ['verify', 'insecure'].includes(p.tlsMode) ? p.tlsMode : bad('tlsMode');
    if (p.edition !== undefined) o.edition = ['auto', 'community', 'pro'].includes(p.edition) ? p.edition : bad('edition');
    for (const [k, lo, hi] of [['timeout', 3, 120], ['maxRunningLabs', 1, 1000], ['maxRunningNodes', 1, 10000], ['maxNodesPerLab', 1, 500]]) if (p[k] !== undefined) { const v = Number(p[k]); if (!Number.isInteger(v) || v < lo || v > hi) bad(k); o[k] = v; }
    /* a new server address must come with its password, so a saved one is never sent somewhere else */
    if (p.password) o.password = this.box.seal(String(p.password)); else if (cur.password && o.baseUrl !== cur.baseUrl) { throw new AppError('SETTING_PASSWORD_AGAIN', 422); }
    return o;
  }
  saveSettings(p) { const o = this.mergeSettings(p); this.db.saveSetting('eve', o); this.reset(); return this.publicSettings(); }
  reset() { if (this.eve) this.eve.destroy(); this.eve = null; this.cache.clear(); }
  build(o) {
    if (!o.baseUrl || !o.username || !o.password) throw new AppError('EVE_NOT_CONFIGURED', 409);
    let password; try { password = this.box.open(o.password); } catch { throw new AppError('EVE_KEY_CHANGED', 500); }
    return new EveAdapter({ baseUrl: o.baseUrl, username: o.username, password, tlsMode: o.tlsMode, ca: o.ca || null, edition: o.edition, consoleHost: o.consoleHost || null, timeout: o.timeout * 1000, statusPatience: this.statusPatience });
  }
  adapter() { return this.eve ||= this.build(this.settings()); }
  async test(p) { const eve = this.build(this.mergeSettings(p)); try { await eve.client.login(); return { ...(await eve.health()), templates: (await eve.templates()).length }; } finally { eve.destroy(); } }
  async health() {
    const o = this.settings(); if (!o.baseUrl || !o.username || !o.password) return { state: 'unconfigured' };
    return this.cached('health', 4000, async () => { try { return { state: 'ok', host: new URL(o.baseUrl).host, tls: o.baseUrl.startsWith('https:') ? o.tlsMode : 'none', ...(await this.adapter().health()), at: Date.now() }; } catch (e) { if (!(e instanceof AppError)) throw e; return { state: 'error', error: e.toJSON(), at: Date.now() }; } });
  }
  cached(key, ms, fn) { const c = this.cache.get(key); if (c && c.until > Date.now()) return c.p; const p = fn(); this.cache.set(key, { p, until: Date.now() + ms }); p.catch(() => { if ((this.cache.get(key) || {}).p === p) this.cache.delete(key); }); return p; }

  /* ---- templates and images ---- */
  async templates() {
    const eve = this.adapter(), list = await this.cached('templates', 300000, () => eve.templates());
    const own = new Map(this.db.all('SELECT * FROM templates').map(r => [r.template, r])), checks = this.db.all('SELECT * FROM image_checks');
    const details = await this.cached('details', 300000, async () => {
      const out = new Map(), todo = list.filter(t => !t.missing);
      await Promise.all(Array.from({ length: 4 }, async () => { while (todo.length) { const t = todo.shift(); try { out.set(t.id, await eve.template(t.id)); } catch (e) { if (['EVE_UNREACHABLE', 'EVE_TIMEOUT', 'EVE_AUTH'].includes(e.code)) throw e; out.set(t.id, { error: e.code || 'INTERNAL' }); } } }));
      return out;
    });
    return list.map(t => {
      const d = details.get(t.id) || {}, o = own.get(t.id) || {};
      const images = (d.images || []).map(name => { const c = checks.find(c => c.template === t.id && c.image === name); return { name, status: !c ? 'listed' : c.ok ? 'verified' : 'failed', at: c ? c.at : null, detail: c ? c.detail : null }; });
      const nc = d.needsImage === false && checks.find(c => c.template === t.id && c.image === '');
      const status = t.missing ? 'missing' : d.error ? 'error' : d.needsImage && !images.length ? 'missing' : images.some(i => i.status === 'verified') || (nc && nc.ok) ? 'verified' : images.some(i => i.status === 'failed') || (nc && !nc.ok) ? 'failed' : 'listed';
      return { id: t.id, description: t.description, type: d.type || null, status, needsImage: d.needsImage ?? true, images, defaults: d.defaults || {}, label: o.label || null, icon: o.icon || null, error: d.error || null };
    });
  }
  refreshTemplates() { this.cache.delete('templates'); this.cache.delete('details'); }
  mark(template, image, ok, detail = null) { this.db.run('INSERT INTO image_checks VALUES (?,?,?,?,?) ON CONFLICT(template, image) DO UPDATE SET ok = excluded.ok, detail = excluded.detail, at = excluded.at', template, image || '', ok ? 1 : 0, detail, Date.now()); }
  /** Proves an image works: creates a one-node lab, starts it, waits for "running", then removes everything again. */
  async testImage(template, image) {
    return this.serialStart(async () => {
      const eve = this.adapter(), d = await eve.template(template); if (d.needsImage && !d.images.includes(image)) throw new AppError('IMAGE_MISSING', 404, { image });
      await this.capacity(null, 1); await eve.ensureFolder(this.settings().folder);
      const path = await eve.createLab(this.settings().folder, { name: 'image-check-' + newId() }); let id = null, ok = false, detail = null;
      try {
        id = await eve.addNode(path, { name: 'check', x: 100, y: 100, template, type: d.type, ...d.defaults, image: image || null }, []);
        await eve.nodeAction(path, id, 'start'); const end = Date.now() + this.startTimeout;
        while (Date.now() < end && !ok) { await sleep(this.poll); ok = EveAdapter.running(((await eve.nodes(path)).find(n => n.id === id) || {}).status); }
        if (ok) { await sleep(this.poll * 2); ok = EveAdapter.running(((await eve.nodes(path)).find(n => n.id === id) || {}).status); } // still up a moment later
        if (!ok) detail = 'START_NOT_CONFIRMED';
      } catch (e) { if (!(e instanceof AppError)) throw e; detail = e.detail || e.code; if (['EVE_UNREACHABLE', 'EVE_TIMEOUT', 'EVE_AUTH'].includes(e.code)) throw e; }
      finally { if (id) { await eve.nodeAction(path, id, 'stop').catch(() => {}); for (let k = 0; k < 10; k++) { await sleep(this.poll); const n = await eve.nodes(path).catch(() => []); if (!n.some(x => EveAdapter.running(x.status))) break; } } await eve.deleteLab(path).catch(e => log.warn('image.cleanup', { path, code: e.code })); }
      this.mark(template, image, ok, detail); return { ok, detail };
    });
  }

  /* ---- labs ---- */
  lab(id) { const r = this.db.get('SELECT * FROM labs WHERE id = ?', id); if (!r) throw new AppError('LAB_NOT_FOUND', 404); return { ...r, topology: JSON.parse(r.topology), eve: r.eve ? JSON.parse(r.eve) : null }; }
  saveMap(id, map) { this.db.run('UPDATE labs SET eve = ? WHERE id = ?', map ? JSON.stringify(map) : null, id); }
  lock(id, fn) { if (this.locks.has(id)) throw new AppError('LAB_BUSY', 409); this.locks.set(id, true); return (async () => { try { return await fn(); } finally { this.locks.delete(id); } })(); }
  serialStart(fn) { const p = this.startLock.then(fn, fn); this.startLock = p.catch(() => {}); return p; }

  async validate(lab) {
    const out = validate(lab.topology, this.settings()); let online = true;
    try {
      const tpl = new Map((await this.templates()).map(t => [t.id, t])), types = new Set((await this.cached('nettypes', 300000, () => this.adapter().networkTypes())).map(t => t.id)), h = await this.health();
      for (const n of lab.topology.nodes) {
        if (!n.template) continue; const t = tpl.get(n.template);
        if (!t) out.push({ level: 'error', code: 'TEMPLATE_UNKNOWN', ref: n.id, params: { name: n.name, template: n.template } });
        else if (t.status === 'missing') out.push({ level: 'error', code: 'TEMPLATE_NO_IMAGE', ref: n.id, params: { name: n.name, template: t.label || t.description } });
        else if (t.needsImage && n.image && t.images.length && !t.images.some(i => i.name === n.image)) out.push({ level: 'error', code: 'IMAGE_MISSING', ref: n.id, params: { name: n.name, image: n.image } });
        else if (t.needsImage && !n.image) out.push({ level: 'error', code: 'NODE_NO_IMAGE', ref: n.id, params: { name: n.name } });
        else if ((t.images.find(i => i.name === n.image) || {}).status === 'failed') out.push({ level: 'warn', code: 'IMAGE_FAILED_BEFORE', ref: n.id, params: { name: n.name, image: n.image } });
        if (n.console && n.console !== 'telnet') out.push({ level: 'warn', code: 'CONSOLE_PROTOCOL', ref: n.id, params: { name: n.name, protocol: n.console } });
      }
      for (const w of lab.topology.nets) if (!types.has(w.type)) out.push({ level: 'error', code: 'NET_TYPE_UNKNOWN', ref: w.id, params: { name: w.name, type: w.type } });
      if (h.state === 'ok' && h.metrics.mem >= 90) out.push({ level: 'warn', code: 'HOST_MEMORY_HIGH', ref: null, params: { mem: h.metrics.mem } });
    } catch (e) { if (!(e instanceof AppError)) throw e; online = false; out.push({ level: 'warn', code: 'CHECK_OFFLINE', ref: null, params: {}, cause: e.toJSON() }); }
    return { ok: !out.some(i => i.level === 'error'), online, issues: out };
  }

  async push(id, user, force) {
    return this.lock(id, async () => {
      const lab = this.lab(id), v = await this.validate(lab); if (!v.online) { await this.adapter().health(); }
      if (!v.ok) throw new AppError('VALIDATION_FAILED', 422, { issues: v.issues });
      const eve = this.adapter(); let map = lab.eve;
      if (map) { try { const r = await readRemote(eve, map.path); if (map.sig && r.sig !== map.sig && !force) throw new AppError('EVE_CHANGED', 409); } catch (e) { if (e.code !== 'EVE_NOT_FOUND') throw e; map = null; } }
      if (!map) {
        const folder = this.settings().folder; await eve.ensureFolder(folder);
        const name = (lab.name.normalize('NFKD').replace(/[^A-Za-z0-9_-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'lab') + '-' + lab.id;
        map = { path: `${folder === '/' ? '' : folder}/${name}.unl` };
        try { await eve.createLab(folder, { name, description: lab.description, author: user.username }); } catch (e) { let there = false; try { await eve.lab(map.path); there = true; } catch { /* the first error is the useful one */ } if (!there) throw e; }
        this.saveMap(id, map);
      }
      try { const r = await push(eve, lab.topology, map, () => this.saveMap(id, map)); map.rev = r.ok ? lab.rev : null; this.saveMap(id, map); this.cache.delete('state:' + id); return { ok: r.ok, steps: r.steps }; }
      catch (e) { this.saveMap(id, map); throw e; }
    });
  }
  async pull(id) {
    return this.lock(id, async () => {
      const lab = this.lab(id); if (!lab.eve) throw new AppError('LAB_NOT_ON_EVE', 409);
      const r = await pull(this.adapter(), lab.topology, lab.eve); r.map.rev = lab.rev + 1;
      this.db.run('UPDATE labs SET topology = ?, eve = ?, rev = rev + 1, updated = ? WHERE id = ?', JSON.stringify(r.topology), JSON.stringify(r.map), Date.now(), id); this.cache.delete('state:' + id); return this.lab(id);
    });
  }
  /** Compares every node, cable and network with the last sync. Slower than state(), so it runs on demand. */
  async drift(id) { const lab = this.lab(id); if (!lab.eve || !lab.eve.sig) return { state: 'local' }; if (this.locks.has(id)) return { state: 'busy' }; try { const r = await readRemote(this.adapter(), lab.eve.path); return { state: r.sig === lab.eve.sig ? 'same' : 'changed' }; } catch (e) { if (e.code === 'EVE_NOT_FOUND') return { state: 'missing' }; throw e; } }

  /** What EVE-NG says right now, plus operations we are still waiting on. Never guesses "running". */
  async state(id) {
    const lab = this.lab(id), base = { deployed: !!lab.eve, busy: this.locks.has(id), nodes: {}, lab: 'local', at: Date.now() };
    if (!lab.eve) return base;
    let live; try { live = await this.cached('state:' + id, 1000, () => this.adapter().nodes(lab.eve.path)); } catch (e) { if (!(e instanceof AppError)) throw e; return { ...base, lab: e.code === 'EVE_NOT_FOUND' ? 'missing' : 'unknown', error: e.toJSON(), nodes: Object.fromEntries(lab.topology.nodes.map(n => [n.id, { state: 'unknown' }])) }; }
    const by = new Map(live.map(n => [n.id, n])); let run = 0;
    for (const n of lab.topology.nodes) {
      const e = by.get((lab.eve.nodes || {})[n.id]); if (!e) { base.nodes[n.id] = { state: 'notdeployed' }; continue; }
      const up = EveAdapter.running(e.status), op = this.ops.get(id + ':' + n.id); if (up) run++;
      base.nodes[n.id] = { state: op && op.state !== 'error' ? op.state : up ? 'running' : op ? 'error' : 'stopped', console: up && /^telnet:/.test(e.url), protocol: (/^(\w+):/.exec(e.url) || [])[1] || null, error: op && op.error ? op.error : null };
    }
    if (lab.running !== run) this.db.run('UPDATE labs SET running = ? WHERE id = ?', run, id);
    const st = Object.values(base.nodes).map(n => n.state), any = v => st.includes(v);
    base.lab = any('starting') ? 'starting' : any('stopping') ? 'stopping' : any('error') ? 'error' : run && run === st.length ? 'running' : run ? 'partial' : 'stopped';
    base.changed = !!lab.eve.quick && !base.busy && quickSig(live) !== lab.eve.quick; return base;
  }

  async capacity(id, adding) {
    const eve = this.adapter(), o = this.settings(); let labs = 0, nodes = 0, other = null;
    for (const r of this.db.all('SELECT id, name, eve FROM labs WHERE eve IS NOT NULL AND (running > 0 OR id = ?)', id || '')) {
      let live; try { live = await eve.nodes(JSON.parse(r.eve).path); } catch (e) { if (e.code === 'EVE_NOT_FOUND') { this.db.run('UPDATE labs SET running = 0 WHERE id = ?', r.id); continue; } throw e; }
      const run = live.filter(n => EveAdapter.running(n.status)).length; this.db.run('UPDATE labs SET running = ? WHERE id = ?', run, r.id); nodes += run; if (run && r.id !== id) { labs++; other = r.name; }
    }
    /* Community console ports are 32768 + 128 x tenant + node id: two running labs of one account would share ports. */
    if (labs && await eve.edition() !== 'pro') throw new AppError('ONE_LAB_ON_COMMUNITY', 409, { lab: other });
    if (labs + 1 > o.maxRunningLabs) throw new AppError('LIMIT_LABS', 409, { max: o.maxRunningLabs });
    if (nodes + adding > o.maxRunningNodes) throw new AppError('LIMIT_NODES', 409, { max: o.maxRunningNodes, running: nodes, adding });
  }
  /** Returns one result per node. A failure on one node never stops the others. */
  async act(id, action, only = null) {
    const lab = this.lab(id); if (!lab.eve) throw new AppError('LAB_NOT_ON_EVE', 409); if (this.locks.has(id)) throw new AppError('LAB_BUSY', 409);
    const eve = this.adapter(), path = lab.eve.path, pick = lab.topology.nodes.filter(n => (!only || only.includes(n.id))); if (only && pick.length !== only.length) throw new AppError('NODE_NOT_FOUND', 404);
    const go = async () => {
      const live = new Map((await eve.nodes(path)).map(n => [n.id, n])), up = n => EveAdapter.running((live.get((lab.eve.nodes || {})[n.id]) || {}).status);
      if (action === 'start') await this.capacity(id, pick.filter(n => !up(n)).length);
      const results = [];
      for (const n of pick) {
        const eid = (lab.eve.nodes || {})[n.id], k = id + ':' + n.id, r = { node: n.id, name: n.name, ok: true }; results.push(r);
        if (!eid || !live.has(eid)) { Object.assign(r, { ok: false, error: { code: 'NODE_NOT_DEPLOYED', params: { name: n.name } } }); continue; }
        const cur = this.ops.get(k); if (cur && cur.state !== 'error') { Object.assign(r, { ok: false, error: { code: 'NODE_BUSY', params: { name: n.name } } }); continue; }
        if (action === 'wipe' && up(n)) { Object.assign(r, { ok: false, error: { code: 'NODE_RUNNING', params: { name: n.name } } }); continue; }
        if ((action === 'start' && up(n)) || (action === 'stop' && !up(n))) { this.ops.delete(k); r.skipped = true; continue; }
        try {
          if (action === 'restart') { if (up(n)) { this.ops.set(k, { state: 'stopping' }); await eve.nodeAction(path, eid, 'stop'); this.watch(k, path, eid, n, false, true); } else { this.ops.set(k, { state: 'starting' }); await eve.nodeAction(path, eid, 'start'); this.watch(k, path, eid, n, true); } continue; }
          if (action !== 'wipe') this.ops.set(k, { state: action === 'start' ? 'starting' : 'stopping' });
          await eve.nodeAction(path, eid, action); if (action !== 'wipe') this.watch(k, path, eid, n, action === 'start');
        } catch (e) { if (!(e instanceof AppError)) throw e; const er = e.toJSON(); this.ops.set(k, { state: 'error', error: er }); this.expire(k); Object.assign(r, { ok: false, error: er }); }
      }
      this.cache.delete('state:' + id); return { ok: results.every(r => r.ok), results };
    };
    return action === 'start' || action === 'restart' ? this.serialStart(go) : go();
  }
  /** EVE-NG can answer "started" for a node that never comes up, so the state is confirmed by polling. */
  async watch(k, path, eid, n, want, thenStart = false) {
    const op = this.ops.get(k), end = Date.now() + this.startTimeout; let err = null;
    while (Date.now() < end) {
      await sleep(this.poll); if (this.ops.get(k) !== op) return;
      try {
        const e = (await this.adapter().nodes(path)).find(x => x.id === eid); if (!e) { err = { code: 'NODE_NOT_DEPLOYED', params: { name: n.name } }; break; }
        if (EveAdapter.running(e.status) === want) {
          if (thenStart) { const o = { state: 'starting' }; this.ops.set(k, o); await this.adapter().nodeAction(path, eid, 'start'); return this.watch(k, path, eid, n, true); }
          this.ops.delete(k); if (want && e.template) this.mark(e.template, e.image, true); return;
        }
      } catch (e) { if (!(e instanceof AppError)) { log.error('watch', { detail: e.message }); err = { code: 'INTERNAL', params: {} }; break; } if (e.code === 'EVE_NOT_FOUND' || (thenStart && this.ops.get(k) !== op)) { err = e.toJSON(); break; } }
    }
    this.ops.set(k, { state: 'error', error: err || { code: want ? 'START_NOT_CONFIRMED' : 'STOP_NOT_CONFIRMED', params: { name: n.name } } }); this.expire(k);
  }
  /* an error stays visible for ten minutes or until the next action on that node */
  expire(k) { const o = this.ops.get(k); if (o) o.state = 'error'; setTimeout(() => { if (this.ops.get(k) === o) this.ops.delete(k); }, 600000).unref(); }

  async removeRemote(id) {
    return this.lock(id, async () => {
      const lab = this.lab(id); if (!lab.eve) return; const eve = this.adapter();
      try { if ((await eve.nodes(lab.eve.path)).some(n => EveAdapter.running(n.status))) throw new AppError('LAB_RUNNING', 409); await eve.deleteLab(lab.eve.path); } catch (e) { if (e.code !== 'EVE_NOT_FOUND') throw e; }
      this.saveMap(id, null); this.db.run('UPDATE labs SET running = 0 WHERE id = ?', id);
    });
  }
  async consoleTarget(id, nodeId) {
    const lab = this.lab(id), eid = lab.eve && (lab.eve.nodes || {})[nodeId]; if (!eid) throw new AppError('NODE_NOT_DEPLOYED', 409, { name: nodeId });
    const eve = this.adapter(), n = (await eve.nodes(lab.eve.path)).find(x => x.id === eid); if (!n) throw new AppError('NODE_NOT_DEPLOYED', 409, { name: nodeId });
    if (!EveAdapter.running(n.status)) throw new AppError('NODE_NOT_RUNNING', 409, { name: n.name }); return eve.consoleTarget(n);
  }
}
