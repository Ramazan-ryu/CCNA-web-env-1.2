import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

export function openDb(dataDir) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(join(dataDir, 'app.db'));
  db.exec(`
    PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;
    CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE NOT NULL, password TEXT NOT NULL, role TEXT NOT NULL CHECK (role IN ('admin','user')), created INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS sessions (hash TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS labs (id TEXT PRIMARY KEY, name TEXT NOT NULL, description TEXT NOT NULL DEFAULT '', owner_id TEXT NOT NULL REFERENCES users(id), topology TEXT NOT NULL, rev INTEGER NOT NULL DEFAULT 1,
      server_id TEXT NOT NULL DEFAULT 'default', eve TEXT, running INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL, updated INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS lab_access (lab_id TEXT NOT NULL REFERENCES labs(id) ON DELETE CASCADE, user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE, level TEXT NOT NULL CHECK (level IN ('view','edit')), PRIMARY KEY (lab_id, user_id));
    CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS templates (template TEXT PRIMARY KEY, label TEXT, icon TEXT);
    CREATE TABLE IF NOT EXISTS image_checks (template TEXT NOT NULL, image TEXT NOT NULL, ok INTEGER NOT NULL, detail TEXT, at INTEGER NOT NULL, PRIMARY KEY (template, image));
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY AUTOINCREMENT, at INTEGER NOT NULL, username TEXT, action TEXT NOT NULL, lab TEXT, target TEXT, outcome TEXT NOT NULL, detail TEXT);
  `);
  const cache = new Map();
  const q = sql => { let s = cache.get(sql); if (!s) cache.set(sql, s = db.prepare(sql)); return s; };
  return {
    get: (sql, ...a) => q(sql).get(...a), all: (sql, ...a) => q(sql).all(...a), run: (sql, ...a) => q(sql).run(...a),
    setting(key, fallback = null) { const r = q('SELECT value FROM settings WHERE key = ?').get(key); return r ? JSON.parse(r.value) : fallback; },
    saveSetting(key, value) { q('INSERT INTO settings VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(key, JSON.stringify(value)); },
    audit(user, action, { lab = null, target = null, outcome = 'ok', detail = null } = {}) { q('INSERT INTO audit (at, username, action, lab, target, outcome, detail) VALUES (?,?,?,?,?,?,?)').run(Date.now(), user ? user.username : null, action, lab, target, outcome, detail); },
    close: () => db.close(),
  };
}
