import express from 'express';
import http from 'node:http';
import https from 'node:https';
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import { openDb } from './db.js';
import { makeBox, hashPassword, checkPassword, token, sha, id as newId } from './crypto.js';
import { AppError, fail } from './errors.js';
import { log } from './log.js';
import { Runtime } from './runtime.js';
import { ConsoleHub } from './consoles.js';
import { clean, checkName, empty, fromUnl, toUnl } from './topology.js';
import { checkImage } from './images.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEEK = 7 * 864e5;

export function createApp(conf) {
  const db = openDb(conf.dataDir), box = makeBox(conf.dataDir, conf.secret), rt = new Runtime(db, box, conf.runtime), hub = new ConsoleHub(conf.consoles);
  const app = express(), secure = conf.cookieSecure ?? !!conf.tls; app.disable('x-powered-by'); if (conf.trustProxy) app.set('trust proxy', conf.trustProxy);
  const users = () => db.get('SELECT count(*) AS n FROM users').n; let setupCode = users() ? null : token(9);
  if (setupCode && conf.onSetupCode) conf.onSetupCode(setupCode);

  /* ---- session ---- */
  const cookieName = secure ? '__Host-sid' : 'sid';
  const readUser = req => { const m = new RegExp('(?:^|; )' + cookieName + '=([\\w-]+)').exec(req.headers.cookie || ''); return m ? db.get('SELECT u.id, u.username, u.role, s.hash AS sid FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.hash = ? AND s.expires > ?', sha(m[1]), Date.now()) : undefined; };
  const setCookie = (res, v, age) => res.setHeader('Set-Cookie', `${cookieName}=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure ? '; Secure' : ''}`);
  const open = (res, uid) => { const t = token(); db.run('DELETE FROM sessions WHERE expires < ?', Date.now()); db.run('INSERT INTO sessions VALUES (?,?,?)', sha(t), uid, Date.now() + WEEK); setCookie(res, t, WEEK / 1000); };
  const sameOrigin = req => { const o = req.headers.origin; if (!o) return true; try { return new URL(o).host === ((conf.trustProxy && req.headers['x-forwarded-host']) || req.headers.host); } catch { return false; } };
  const password = p => { const v = String(p || ''); if (v.length < 10 || v.length > 200) fail('PASSWORD_WEAK', 422); return v; };
  const username = u => { const v = String(u || '').trim(); if (!/^[A-Za-z0-9._@-]{2,64}$/.test(v)) fail('USERNAME_INVALID', 422); return v; };

  app.use((req, res, next) => {
    res.setHeader('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self' ws: wss:; frame-src https://www.youtube-nocookie.com; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
    res.setHeader('X-Content-Type-Options', 'nosniff'); res.setHeader('Referrer-Policy', 'no-referrer'); if (secure) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
    next();
  });
  const api = express.Router(); app.use('/api', api); api.use(express.json({ limit: '8mb' }));
  api.use((req, res, next) => { res.setHeader('Cache-Control', 'no-store'); if (req.method !== 'GET' && !sameOrigin(req)) fail('BAD_ORIGIN', 403); req.user = readUser(req); next(); });

  const tries = new Map(), hit = k => { const now = Date.now(), t = (tries.get(k) || []).filter(x => x > now - 9e5); if (t.length >= 10) fail('TOO_MANY_TRIES', 429); t.push(now); tries.set(k, t); if (tries.size > 5000) tries.clear(); };
  api.get('/me', (req, res) => res.json({ setup: !!setupCode, user: req.user ? { id: req.user.id, username: req.user.username, role: req.user.role } : null }));
  api.post('/setup', (req, res) => {
    if (!setupCode) fail('SETUP_DONE', 409); hit('setup'); if (String(req.body.code || '').trim() !== setupCode) fail('SETUP_CODE', 403);
    const u = { id: newId(), username: username(req.body.username) }; db.run('INSERT INTO users VALUES (?,?,?,?,?)', u.id, u.username, hashPassword(password(req.body.password)), 'admin', Date.now());
    setupCode = null; open(res, u.id); db.audit(u, 'user.setup'); res.json({ ok: true });
  });
  const dummy = hashPassword(token());
  api.post('/login', (req, res) => {
    const name = String(req.body.username || '').slice(0, 64), k = req.ip + '|' + name.toLowerCase(); hit(k); const u = db.get('SELECT * FROM users WHERE username = ?', name), ok = checkPassword(String(req.body.password || '').slice(0, 200), u ? u.password : dummy) && u;
    db.audit({ username: name }, 'login', { outcome: ok ? 'ok' : 'denied' }); if (!ok) fail('LOGIN_FAILED', 401); tries.delete(k); open(res, u.id); res.json({ ok: true });
  });
  api.use((req, res, next) => { if (!req.user) fail('NOT_SIGNED_IN', 401); next(); });
  const admin = (req, res, next) => { if (req.user.role !== 'admin') fail('ADMIN_ONLY', 403); next(); };
  const audited = (action, fn) => async (req, res) => { const o = { lab: req.params.id && req.lab ? req.lab.name : null, target: req.params.node || null }; try { const r = await fn(req, res); const bad = r && r.ok === false; db.audit(req.user, action, { ...o, target: req.auditTarget || o.target, outcome: bad ? 'partial' : 'ok' }); res.json(r ?? { ok: true }); } catch (e) { db.audit(req.user, action, { ...o, target: req.auditTarget || o.target, outcome: 'failed', detail: e.code || 'INTERNAL' }); throw e; } };

  api.post('/logout', (req, res) => { db.run('DELETE FROM sessions WHERE hash = ?', req.user.sid); hub.dropWhere(k => k.endsWith('|' + req.user.id)); setCookie(res, '', 0); res.json({ ok: true }); });
  api.post('/password', audited('user.password', (req, res) => { hit('pw' + req.user.id); const u = db.get('SELECT * FROM users WHERE id = ?', req.user.id); if (!checkPassword(String(req.body.current || ''), u.password)) fail('LOGIN_FAILED', 403); db.run('UPDATE users SET password = ? WHERE id = ?', hashPassword(password(req.body.password)), u.id); db.run('DELETE FROM sessions WHERE user_id = ?', u.id); open(res, u.id); }));

  /* ---- users ---- */
  api.get('/users', (req, res) => res.json(db.all(`SELECT id, username${req.user.role === 'admin' ? ', role, created' : ''} FROM users ORDER BY username`)));
  api.post('/users', admin, audited('user.create', req => { const name = req.auditTarget = username(req.body.username); if (db.get('SELECT 1 FROM users WHERE username = ?', name)) fail('USERNAME_TAKEN', 409); db.run('INSERT INTO users VALUES (?,?,?,?,?)', newId(), name, hashPassword(password(req.body.password)), req.body.role === 'admin' ? 'admin' : 'user', Date.now()); }));
  const lastAdmin = u => u.role === 'admin' && db.get("SELECT count(*) AS n FROM users WHERE role = 'admin'").n < 2;
  const someone = req => { const u = db.get('SELECT * FROM users WHERE id = ?', req.params.uid); if (!u) fail('USER_NOT_FOUND', 404); req.auditTarget = u.username; return u; };
  api.patch('/users/:uid', admin, audited('user.edit', req => { const u = someone(req); if (req.body.role && req.body.role !== u.role) { if (lastAdmin(u)) fail('LAST_ADMIN', 409); db.run('UPDATE users SET role = ? WHERE id = ?', req.body.role === 'admin' ? 'admin' : 'user', u.id); } if (req.body.password) { db.run('UPDATE users SET password = ? WHERE id = ?', hashPassword(password(req.body.password)), u.id); db.run('DELETE FROM sessions WHERE user_id = ?', u.id); hub.dropWhere(k => k.endsWith('|' + u.id)); } }));
  api.delete('/users/:uid', admin, audited('user.delete', req => { const u = someone(req); if (lastAdmin(u) || u.id === req.user.id) fail('LAST_ADMIN', 409); if (db.get('SELECT 1 FROM labs WHERE owner_id = ?', u.id)) fail('USER_HAS_LABS', 409); db.run('DELETE FROM users WHERE id = ?', u.id); hub.dropWhere(k => k.endsWith('|' + u.id)); }));

  /* ---- labs ---- */
  const level = (user, lab) => user.role === 'admin' || lab.owner_id === user.id ? 'owner' : (db.get('SELECT level FROM lab_access WHERE lab_id = ? AND user_id = ?', lab.id, user.id) || {}).level || null;
  const RANK = { view: 1, edit: 2, owner: 3 };
  const need = min => (req, res, next) => { const lab = rt.lab(req.params.id), l = level(req.user, lab); if (!l) fail('LAB_NOT_FOUND', 404); if (RANK[l] < RANK[min]) fail('LAB_READ_ONLY', 403); req.lab = lab; req.level = l; next(); };
  const view = (lab, l) => ({ id: lab.id, name: lab.name, description: lab.description, topology: lab.topology, rev: lab.rev, updated: lab.updated, level: l, owner: (db.get('SELECT username FROM users WHERE id = ?', lab.owner_id) || {}).username, eve: lab.eve ? { path: lab.eve.path, at: lab.eve.at || null, synced: lab.eve.rev === lab.rev, ifs: lab.eve.ifs || {} } : null });
  const insert = (user, name, description, topology) => { const i = newId(), t = Date.now(); db.run('INSERT INTO labs (id, name, description, owner_id, topology, created, updated) VALUES (?,?,?,?,?,?,?)', i, checkName(name), String(description || '').slice(0, 2000), user.id, JSON.stringify(clean(topology)), t, t); return { id: i }; };
  api.get('/labs', (req, res) => res.json(db.all('SELECT l.*, u.username AS owner FROM labs l JOIN users u ON u.id = l.owner_id ORDER BY l.updated DESC').map(l => ({ l, lv: level(req.user, l) })).filter(o => o.lv).map(({ l, lv }) => { const t = JSON.parse(l.topology); return { id: l.id, name: l.name, description: l.description, owner: l.owner, updated: l.updated, level: lv, deployed: !!l.eve, running: l.running, nodes: t.nodes.map(n => ({ x: n.x, y: n.y, role: n.role, id: n.id })), links: t.links.filter(k => k.a.node && k.b.node).map(k => [k.a.node, k.b.node]) }; })));
  api.post('/labs', audited('lab.create', req => { req.auditTarget = req.body.name; return insert(req.user, req.body.name, req.body.description, req.body.topology || empty()); }));
  api.post('/labs/import', audited('lab.import', req => {
    const text = String(req.body.text || ''), file = req.auditTarget = String(req.body.filename || '').slice(0, 100); if (!text) fail('IMPORT_INVALID', 422); let o;
    if (/^\s*</.test(text)) o = fromUnl(text); else { let j; try { j = JSON.parse(text); } catch { fail('IMPORT_INVALID', 422); } o = { name: j.name || file, description: j.description, topology: j.topology, lost: [] }; }
    o.name = String(o.name).replace(/[^\p{L}\p{N} ._()-]/gu, ' ').trim().slice(0, 80) || 'Imported lab'; return { ...insert(req.user, o.name, o.description, o.topology), lost: o.lost };
  }));
  api.get('/labs/:id', need('view'), (req, res) => res.json(view(req.lab, req.level)));
  api.put('/labs/:id', need('edit'), (req, res) => {
    if (rt.locks.has(req.lab.id)) fail('LAB_BUSY', 409); if (Number(req.body.rev) !== req.lab.rev) fail('LAB_CONFLICT', 409); const b = req.body, t = b.topology ? clean(b.topology) : req.lab.topology;
    db.run('UPDATE labs SET name = ?, description = ?, topology = ?, rev = rev + 1, updated = ? WHERE id = ?', b.name !== undefined ? checkName(b.name) : req.lab.name, b.description !== undefined ? String(b.description).slice(0, 2000) : req.lab.description, JSON.stringify(t), Date.now(), req.lab.id); res.json({ rev: req.lab.rev + 1 });
  });
  api.post('/labs/:id/duplicate', need('view'), audited('lab.duplicate', req => insert(req.user, (req.lab.name.slice(0, 70) + ' (2)'), req.lab.description, req.lab.topology)));
  api.delete('/labs/:id', need('owner'), audited('lab.delete', async req => { if (req.lab.eve && req.query.keep !== '1') await rt.removeRemote(req.lab.id); hub.dropWhere(k => k.startsWith(req.lab.id + '|')); db.run('DELETE FROM labs WHERE id = ?', req.lab.id); }));
  api.get('/labs/:id/export', need('view'), (req, res) => {
    const l = req.lab, unl = req.query.format === 'unl', base = l.name.replace(/[^\w-]+/g, '-') || 'lab'; db.audit(req.user, 'lab.export', { lab: l.name });
    res.setHeader('Content-Type', unl ? 'application/xml' : 'application/json'); res.setHeader('Content-Disposition', `attachment; filename="${base}.${unl ? 'unl' : 'json'}"`);
    res.send(unl ? toUnl(l, (l.eve || {}).ifs) : JSON.stringify({ format: 'ccna-web-env/1', name: l.name, description: l.description, topology: l.topology }, null, 2));
  });
  api.get('/labs/:id/access', need('owner'), (req, res) => res.json(db.all('SELECT a.user_id AS id, u.username, a.level FROM lab_access a JOIN users u ON u.id = a.user_id WHERE lab_id = ?', req.lab.id)));
  api.put('/labs/:id/access', need('owner'), audited('lab.share', req => {
    const u = db.get('SELECT * FROM users WHERE id = ?', String(req.body.user)); if (!u) fail('USER_NOT_FOUND', 404); req.auditTarget = u.username; const lv = req.body.level;
    if (lv === 'view' || lv === 'edit') db.run('INSERT INTO lab_access VALUES (?,?,?) ON CONFLICT DO UPDATE SET level = excluded.level', req.lab.id, u.id, lv); else db.run('DELETE FROM lab_access WHERE lab_id = ? AND user_id = ?', req.lab.id, u.id);
    if (lv !== 'edit') hub.dropWhere(k => k.startsWith(req.lab.id + '|') && k.endsWith('|' + u.id));
  }));
  api.get('/labs/:id/state', need('view'), async (req, res) => res.json(await rt.state(req.lab.id)));
  api.get('/labs/:id/drift', need('view'), async (req, res) => res.json(await rt.drift(req.lab.id)));
  api.post('/labs/:id/validate', need('view'), async (req, res) => res.json(await rt.validate(req.lab)));
  api.post('/labs/:id/push', need('edit'), audited('lab.push', req => rt.push(req.lab.id, req.user, req.body.force === true)));
  api.post('/labs/:id/pull', need('edit'), audited('lab.pull', async req => { const l = await rt.pull(req.lab.id); return view(l, req.level); }));
  const actions = ['start', 'stop', 'restart', 'wipe'];
  api.post('/labs/:id/:action', need('edit'), (req, res, next) => actions.includes(req.params.action) ? audited('lab.' + req.params.action, r => rt.act(r.lab.id, r.params.action))(req, res) : next());
  api.post('/labs/:id/nodes/:node/:action', need('edit'), (req, res, next) => { if (!actions.includes(req.params.action)) return next(); req.auditTarget = (req.lab.topology.nodes.find(n => n.id === req.params.node) || {}).name; return audited('node.' + req.params.action, r => rt.act(r.lab.id, r.params.action, [r.params.node]))(req, res); });

  /* ---- EVE-NG ---- */
  api.get('/eve/health', async (req, res) => { const h = await rt.health(); if (req.user.role !== 'admin') delete h.host; res.json(h); });
  api.get('/eve/templates', async (req, res) => { if (req.query.refresh === '1') rt.refreshTemplates(); res.json(await rt.templates()); });
  api.get('/eve/networks', async (req, res) => res.json(await rt.cached('nettypes', 300000, () => rt.adapter().networkTypes())));
  api.put('/eve/templates/:tpl', admin, audited('template.map', req => { const t = req.auditTarget = String(req.params.tpl).slice(0, 80), icon = ['router', 'switch', 'firewall', 'server', 'pc'].includes(req.body.icon) ? req.body.icon : null; db.run('INSERT INTO templates VALUES (?,?,?) ON CONFLICT(template) DO UPDATE SET label = excluded.label, icon = excluded.icon', t, String(req.body.label || '').trim().slice(0, 60) || null, icon); }));
  api.post('/eve/templates/:tpl/test', admin, audited('image.test', async req => { req.auditTarget = `${req.params.tpl} ${req.body.image || ''}`.trim(); return rt.testImage(String(req.params.tpl), req.body.image ? String(req.body.image) : ''); }));
  api.post('/eve/image-check', admin, async (req, res) => { let t = null; try { t = await rt.templates(); } catch (e) { if (!(e instanceof AppError)) throw e; } res.json(checkImage(req.body, t)); });
  api.get('/settings', admin, (req, res) => res.json(rt.publicSettings()));
  api.put('/settings', admin, audited('settings.save', req => rt.saveSettings(req.body)));
  api.post('/settings/test', admin, audited('settings.test', req => rt.test(req.body)));
  api.get('/audit', admin, (req, res) => res.json(db.all('SELECT * FROM audit WHERE id < ? ORDER BY id DESC LIMIT 100', Number(req.query.before) || Number.MAX_SAFE_INTEGER)));
  api.get('/starters', (req, res) => res.json(readdirSync(join(ROOT, 'web/starters')).filter(f => f.endsWith('.json')).sort().map(f => ({ key: f.slice(0, -5), ...JSON.parse(readFileSync(join(ROOT, 'web/starters', f), 'utf8')) }))));
  api.use(() => fail('NOT_FOUND', 404));

  for (const [p, d] of [['/vendor/xterm', 'node_modules/@xterm/xterm'], ['/vendor/fit', 'node_modules/@xterm/addon-fit'], ['/vendor/yaml', 'node_modules/js-yaml']]) app.use(p, express.static(join(ROOT, d), { index: false, maxAge: '1d' }));
  app.use(express.static(join(ROOT, 'web'), { setHeaders: r => r.setHeader('Cache-Control', 'no-cache') }));
  app.use((e, req, res, next) => { // eslint-disable-line no-unused-vars
    if (res.headersSent) return res.destroy(); if (e instanceof AppError) return res.status(e.status).json({ error: e.toJSON() });
    if (e.type === 'entity.too.large') return res.status(413).json({ error: { code: 'TOO_LARGE' } }); if (e.type === 'entity.parse.failed') return res.status(400).json({ error: { code: 'BAD_REQUEST' } });
    log.error('unhandled', { path: req.path, detail: e.message, stack: e.stack }); res.status(500).json({ error: { code: 'INTERNAL' } });
  });

  /* ---- console WebSocket: signed-in user, same origin, edit right on that lab ---- */
  const server = conf.tls ? https.createServer(conf.tls, app) : http.createServer(app), wss = new WebSocketServer({ noServer: true, maxPayload: 65536 });
  server.on('upgrade', (req, sock, head) => {
    const no = (c, t) => { sock.end(`HTTP/1.1 ${c} ${t}\r\nConnection: close\r\n\r\n`); }; sock.on('error', () => {});
    try {
      const u = new URL(req.url, 'http://x'), m = /^\/api\/console\/([\w-]+)\/([\w-]+)$/.exec(u.pathname); if (!m) return no(404, 'Not Found'); if (!req.headers.origin || !sameOrigin(req)) return no(403, 'Forbidden');
      const user = readUser(req); if (!user) return no(401, 'Unauthorized'); const row = db.get('SELECT * FROM labs WHERE id = ?', m[1]), l = row && level(user, row), node = row && JSON.parse(row.topology).nodes.find(n => n.id === m[2]);
      if (!node || !l || RANK[l] < RANK.edit) return no(403, 'Forbidden');
      wss.handleUpgrade(req, sock, head, ws => {
        ws.alive = true; ws.on('pong', () => { ws.alive = true; }); const key = `${m[1]}|${m[2]}|${user.id}`, name = { lab: row.name, target: node.name }; if (!hub.sessions.has(key)) db.audit(user, 'console.open', name);
        hub.attach(ws, key, Number(u.searchParams.get('since')) || 0, u.searchParams.get('session'), async () => { try { return await rt.consoleTarget(m[1], m[2]); } catch (e) { db.audit(user, 'console.open', { ...name, outcome: 'failed', detail: e.code || 'INTERNAL' }); throw e; } });
      });
    } catch (e) { log.error('ws', { detail: e.message }); no(500, 'Error'); }
  });
  const beat = setInterval(() => { for (const c of wss.clients) { if (!c.alive) { c.terminate(); continue; } c.alive = false; c.ping(); } }, 25000); beat.unref();
  return { app, server, db, rt, hub, setupCode: () => setupCode, close: async () => { clearInterval(beat); hub.close(); for (const c of wss.clients) c.terminate(); rt.reset(); server.closeAllConnections?.(); await new Promise(r => server.close(r)); db.close(); } };
}
