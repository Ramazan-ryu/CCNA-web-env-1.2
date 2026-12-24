import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { EXPORTS } from '../web/js/formats.js';
const read = l => JSON.parse(readFileSync(`web/locales/${l}.json`, 'utf8')), en = read('en'), src = d => readdirSync(d, { recursive: true }).filter(f => f.endsWith('.js')).map(f => readFileSync(`${d}/${f}`, 'utf8')).join('\n');
test('all languages have the same keys and placeholders', () => { for (const l of ['fr', 'de', 'ru', 'tr', 'az', 'it']) { const o = read(l); assert.deepEqual(Object.keys(o).sort(), Object.keys(en).sort(), l); for (const k in en) { assert.ok(o[k], `${l} ${k}`); assert.deepEqual((o[k].match(/\{\w+\}/g) || []).sort(), (en[k].match(/\{\w+\}/g) || []).sort(), `${l} ${k}`); } } });
test('every text key and error code used in the code is translated', () => {
  const web = src('web/js'), srv = src('server'), need = new Set([...web.matchAll(/\bt\('([\w.-]+[\w])'/g)].map(m => m[1])), missing = [];
  for (const m of web.matchAll(/'((?:ed|sync|static|labs|health|img|set|user|gate|node|console|share|nav|audit|theme|sim|io|pt|cable|port|wifi|desk|call|thing|pal)\.[\w.-]*\w)'/g)) need.add(m[1]);
  for (const m of srv.matchAll(/(?:fail|AppError)\('([A-Z_]+)'/g)) need.add('err.' + m[1]); for (const m of srv.matchAll(/code: '([A-Z_]+)'/g)) need.add('err.' + m[1]); for (const m of srv.matchAll(/add\('(?:error|warn|info)', '([A-Z_]+)'/g)) need.add('err.' + m[1]); for (const m of srv.matchAll(/'((?:START|STOP|CONSOLE)_[A-Z_]+)'/g)) need.add('err.' + m[1]);
  for (const m of srv.matchAll(/audited\('([\w.]+\w)'/g)) need.add('act.' + m[1]); for (const a of ['start', 'stop', 'restart', 'wipe']) { need.add('act.lab.' + a); need.add('act.node.' + a); }
  for (const k of ['up', 'down', 'off', 'block', 'svc.http', 'svc.dns', 'svc.dhcp', 'col.from', 'col.to', 'col.what']) need.add('sim.' + k); for (const k of ['pc', 'server', 'router', 'switch', 'firewall', 'laptop', 'phone', 'ipphone', 'ap']) need.add('role.' + k); for (const k of ['lamp', 'fan', 'door', 'siren', 'motion', 'temp']) need.add('thing.' + k); for (const k of ['ip', 'term', 'web', 'iot', 'serial', 'wifi', 'svc']) need.add('app2.' + k); for (const k of ['url', 'dns', 'refused', 'noiot', 'timeout', 'unreachable']) need.add('desk.err.' + k); for (const k of ['auto', 'straight', 'cross', 'fiber', 'serial', 'console']) need.add('cable.' + k); for (const k of ['unreg', 'self', 'nonum', 'busy']) need.add('call.' + k); need.add('sim.svc.iot'); for (const k of EXPORTS) { need.add('io.' + k); need.add('io.' + k + '.text'); } for (const m of src('web/js').matchAll(/FormatError\('([A-Z_0-9]+)'/g)) need.add('err.' + m[1]);
  for (const f of readdirSync('web/starters')) { need.add('starter.' + f.slice(0, -5)); need.add('starter.' + f.slice(0, -5) + '.text'); }
  for (const k of need) if (!(k in en) && !['guide.step', 'err.ETIMEDOUT'].includes(k)) missing.push(k); assert.deepEqual(missing, []);
});
