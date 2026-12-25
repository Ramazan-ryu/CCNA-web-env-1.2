/** Backup gateways: HSRP, VRRP and GLBP, and the tracking of interfaces. Several routers share one virtual address, so computers keep their gateway when a router fails.
 *  Like the rest of the control plane the roles are worked out after each change, without visible hello packets. */
import { IP, HOOK, isSwitch, isIos, short } from './engine.js';
import { C, ERR, MORE } from './ios.js';
const pad = (x, n) => String(x ?? '').padEnd(n), hex = (n, k = 2) => n.toString(16).padStart(k, '0'), KINDS = ['hsrp', 'vrrp', 'glbp'], ord = d => Object.values(d.ifs), T = (...k) => ({ track: [], ...Object.assign({}, ...k) });
const routed = i => !(i.l2 && ['eth', 'po'].includes(i.kind));

/* ---------- tracked objects ---------- */
const objUp = (d, t) => { const i = t && d.ifs[t.if]; return !!i && i.up && (t.what !== 'ip routing' || !!i.ip); };
/** What a router loses while something it watches is down */
const lost = (d, h) => (h.track || []).reduce((a, t) => a + ((t.obj !== undefined ? !d.c.track || !d.c.track[t.obj] || objUp(d, d.c.track[t.obj]) : d.ifs[t.if] && d.ifs[t.if].up) ? 0 : t.dec), 0);
const prioOf = (k, d, i, h) => k === 'vrrp' && h.ip === i.ip ? 255 : Math.max(k === 'vrrp' ? 1 : 0, (h.prio ?? 100) - (k === 'glbp' ? 0 : lost(d, h)));
const weight = (d, h) => Math.max(0, (h.weight ?? 100) - lost(d, h)), macOf = { hsrp: (g, i) => i.hsrpV === 2 ? '0000.0c9f.f' + hex(g, 3) : '0000.0c07.ac' + hex(g), vrrp: g => '0000.5e00.01' + hex(g), glbp: (g, n) => `0007.b4${hex(g >> 8)}.${hex(g & 255)}${hex(n)}` };
const NAMES = { hsrp: ['Active', 'Standby', 'Listen'], vrrp: ['Master', 'Backup', 'Backup'], glbp: ['Active', 'Standby', 'Listen'] };
const same = (k, a, b, g) => { const x = a[k][g], y = b[k][g]; return !!y && !!y.ip && !!b.ip && (x.auth || '') === (y.auth || '') && (k !== 'hsrp' || (a.hsrpV || 1) === (b.hsrpV || 1)); };

HOOK.fhrp = (net, all) => {
  for (const d of all) if (isIos(d) && d.c.track) { const was = d.rt.track || {}, now = {}; for (const [n, t] of Object.entries(d.c.track)) { now[n] = objUp(d, t); if (n in was && was[n] !== now[n]) net.syslog(d, `%TRACKING-5-STATE: ${n} interface ${short(t.if)} ${t.what} ${now[n] ? 'Down->Up' : 'Up->Down'}`); } d.rt.track = now; }
  for (const k of KINDS) {
    const done = new Set();
    for (const d of all) for (const i of ord(d)) for (const g of Object.keys(i[k])) {
      const key = i.name + '|' + g, id = d.id + key, store = d.rt[k]; if (done.has(id)) continue; done.add(id);
      if (!i.up || !i.ip || !i[k][g].ip) { store[key] = { state: 'Init', prio: prioOf(k, d, i, i[k][g]), fw: [] }; continue; }
      const near = net.neighbors(d, i).filter(n => n.i[k] && n.i[k][g] && n.i[k][g].ip && n.i.ip), grp = [{ d, i }, ...near.filter(n => same(k, i, n.i, g))]; for (const n of near) if (!grp.includes(n)) { const w = store[key] || {}; if (!w.bad) net.syslog(d, `%${k.toUpperCase()}-4-BADAUTH: Another ${k.toUpperCase()} router for group ${g} on ${i.name}, ${n.i.ip}, uses a different password or version`); n.bad = true; }
      const bad = near.some(n => n.bad);
      for (const n of grp) { done.add(n.d.id + n.i.name + '|' + g); n.key = n.i.name + '|' + g; n.h = n.i[k][g]; n.p = prioOf(k, n.d, n.i, n.h); n.was = n.d.rt[k][n.key] || {}; }
      grp.sort((a, b) => b.p - a.p || IP.cmp(b.i.ip, a.i.ip)); const N = NAMES[k], prev = grp.filter(n => n.was.state === N[0]);
      /* the one in charge stays, unless a router with a higher priority may push it out */
      let act = grp[0]; if (prev.length === 1) act = grp.find(n => n.p > prev[0].p && (n.p === 255 && k === 'vrrp' || (n.h.preempt ?? k === 'vrrp'))) || prev[0]; const sb = grp.find(n => n !== act) || null;
      for (const n of grp) {
        const state = n === act ? N[0] : n === sb ? N[1] : N[2]; n.d.rt[k][n.key] = { state, prio: n.p, active: act.i.ip, standby: sb ? sb.i.ip : null, actPrio: act.p, bad: n.d === d && bad, vip: act.h.ip, fw: [], rr: n.was.rr || 0, known: n.was.known, since: n.was.state === state ? n.was.since : Date.now(), changes: (n.was.changes || 0) + (n.was.state === state ? 0 : 1) };
        if (n.was.state !== state) net.syslog(n.d, k === 'hsrp' ? `%HSRP-5-STATECHANGE: ${n.i.name} Grp ${g} state ${n.was.state || 'Init'} -> ${state}` : k === 'vrrp' ? `%VRRP-6-STATECHANGE: ${short(n.i.name)} Grp ${g} state ${n.was.state || 'Init'} -> ${state}` : `%GLBP-6-STATECHANGE: ${n.i.name} Grp ${g} state ${n.was.state || 'Init'} -> ${state}`);
      }
      if (k === 'glbp') forwarders(net, g, [act, ...grp.filter(n => n !== act)]);
    }
    for (const d of all) for (const x of Object.keys(d.rt[k])) { const [n, g] = x.split('|'); if (!d.ifs[n] || !d.ifs[n][k][g]) delete d.rt[k][x]; }
  }
};
/** GLBP: up to four routers forward at the same time, each with its own virtual MAC address. When one fails, another takes its address over too. */
function forwarders(net, g, grp) {
  const who = n => n.d.id + '|' + n.i.name, list = []; for (const n of grp) for (const f of n.was.known || []) if (!list.some(x => x.n === f.n || x.by === f.by)) list.push({ ...f });
  for (const n of grp) if (!list.some(f => f.by === who(n))) { let k = [1, 2, 3, 4].find(x => !list.some(f => f.n === x)); if (!k) { const old = list.find(f => !grp.some(m => who(m) === f.by)); if (!old) continue; k = old.n; list.splice(list.indexOf(old), 1); } list.push({ n: k, by: who(n) }); }
  /* below its lower limit a router gives its address away, and takes it back at the upper limit */
  for (const n of grp) { n.w = weight(n.d, n.h); const low = n.h.lower ?? 1, up = n.h.upper ?? n.h.weight ?? 100; n.fit = n.was.unfit ? n.w >= up : n.w >= low; n.d.rt.glbp[n.key].unfit = !n.fit; n.d.rt.glbp[n.key].weight = n.w; }
  const spare = grp.filter(n => n.fit).sort((a, b) => b.w - a.w || IP.cmp(b.i.ip, a.i.ip))[0]; list.sort((a, b) => a.n - b.n);
  const fw = list.map(f => { const own = grp.find(n => who(n) === f.by), n = own && own.fit ? own : spare || own || grp[0]; return { n: f.n, mac: macOf.glbp(+g, f.n), dev: n.d.id, ip: n.i.ip, w: n.w, own: n === own }; });
  for (const n of grp) { const r = n.d.rt.glbp[n.key], was = n.was.fw || []; r.fw = fw; r.known = list; for (const f of fw) { const a = was.find(x => x.n === f.n), on = f.dev === n.d.id, o = !!a && a.dev === n.d.id; if (on !== o) net.syslog(n.d, `%GLBP-6-FWDSTATECHANGE: ${n.i.name} Grp ${g} Fwd ${f.n} state ${o ? 'Active' : 'Listen'} -> ${on ? 'Active' : 'Listen'}`); } }
}
/** The virtual addresses this interface answers for now: { g, ip, mac }. "quiet" ones belong to it but another router answers the ARP questions. */
HOOK.vips = (net, d, i) => {
  const o = []; for (const k of ['hsrp', 'vrrp']) for (const g in i[k]) { const r = d.rt[k][i.name + '|' + g]; if (r && r.state === NAMES[k][0]) o.push({ g: +g, ip: i[k][g].ip, mac: macOf[k](+g, i) }); }
  for (const g in i.glbp) { const r = d.rt.glbp[i.name + '|' + g]; if (!r || r.state === 'Init') continue; const h = i.glbp[g]; if (r.state === 'Active') o.push({ g: +g, ip: h.ip, mac: '', pick: who => share(r, h, who) }); for (const f of r.fw) if (f.dev === d.id) o.push({ g: +g, ip: h.ip, mac: f.mac, quiet: true }); }
  return o;
};
/** Which router the next computer gets */
function share(r, h, who) {
  const own = r.fw.filter(f => f.own), L = own.length ? own : r.fw, m = h.lb || 'round-robin'; if (m === 'none') return (L.find(f => f.ip === r.active) || L[0]).mac;
  if (m === 'host-dependent') return L[parseInt(String(who).replace(/\W/g, '').slice(-4), 16) % L.length].mac;
  if (m === 'weighted') { const all = L.reduce((a, f) => a + Math.max(1, f.w), 0); let x = (r.rr++ * 0.618034 % 1) * all; for (const f of L) if ((x -= Math.max(1, f.w)) < 0) return f.mac; }
  return L[r.rr++ % L.length].mac;
}

/* ---------- commands ---------- */
const RANGE = { hsrp: 'int:0-4095', vrrp: 'int:1-255', glbp: 'int:0-1023' }, WORD = { hsrp: 'standby', vrrp: 'vrrp', glbp: 'glbp' };
for (const k of KINDS) {
  const W = WORD[k], F = (p, fn, no) => { const run = (s, a, n) => { for (const i of s.ifs()) { if (!routed(i)) ERR('% This is a switch port. Use the interface of a VLAN, or "no switchport" on a layer 3 switch.'); if (s.d.layer === 2) ERR('% This is a layer 2 switch, so it cannot be a gateway. Use a layer 3 switch or a router.'); const g = a.g ?? 0; if (k === 'hsrp' && g > 255 && i.hsrpV !== 2) ERR(`% Group ${g} needs "standby version 2"`); fn(i[k][g] ||= T(), a, n, i, s, g); } }; C('if', `${W} <g:${RANGE[k]}> ${p}`, run, no); if (k === 'hsrp') C('if', `${W} ${p}`, run, no); };
  F('ip <ip:ip>', (h, a, no, i, s, g) => { if (no) { delete i[k][g]; return; } if (!s.loading) { if (!i.ip || !IP.inNet(a.ip, i.ip, i.len)) { if (!h.ip) delete i[k][g]; ERR('% Address is not within a subnet on this interface'); } if (k !== 'vrrp' && a.ip === i.ip) { if (!h.ip) delete i[k][g]; ERR('% The virtual address must differ from the address of the interface'); } } h.ip = a.ip; }, true);
  F('priority <n:int:1-255>', (h, a) => { if (k === 'vrrp' && a.n === 255) ERR('% Priority 255 is reserved for the router that owns the address'); h.prio = a.n; }); F('priority', h => { delete h.prio; }, 'only'); F('priority <n:int:1-255>', h => { delete h.prio; }, 'only');
  F('preempt', (h, a, no) => { h.preempt = !no; if (no) delete h.delay; }, true); F('preempt delay minimum <n:int:0-3600>', (h, a) => { h.preempt = true; h.delay = a.n; });
  F('name <x:word>', (h, a, no) => { h.name = no ? '' : a.x; }, true); if (k === 'vrrp') F('description <x:line>', (h, a, no) => { h.name = no ? '' : a.x; }, true);
  F('authentication <x:word>', (h, a, no) => { h.auth = no ? '' : 'text ' + a.x; }, k === 'hsrp'); F('authentication text <x:word>', (h, a, no) => { h.auth = no ? '' : 'text ' + a.x; }, true); F('authentication md5 key-string <x:word>', (h, a, no) => { h.auth = no ? '' : 'md5 key-string ' + a.x; }, true); F('authentication', h => { h.auth = ''; }, 'only');
  if (k === 'vrrp') { F('timers advertise <a:int:1-255>', (h, a, no) => { h.timers = no ? null : [a.a]; }, true); F('timers learn', () => {}, true); } else { F('timers <a:int:1-254> <b:int:2-255>', (h, a, no) => { if (!no && a.b <= a.a) ERR('% The hold time must be longer than the hello time'); h.timers = no ? null : [a.a, a.b]; }, true); F('timers', h => { h.timers = null; }, 'only'); }
  const tr = (h, t, no) => { h.track = (h.track || []).filter(x => (x.obj ?? x.if) !== (t.obj ?? t.if)); if (!no) h.track.push(t); };
  if (k !== 'glbp') { F('track <o:int:1-1000>', (h, a, no) => tr(h, { obj: a.o, dec: 10 }, no), true); F('track <o:int:1-1000> decrement <n:int:1-255>', (h, a, no) => tr(h, { obj: a.o, dec: a.n }, no), true); }
  if (k === 'hsrp') { F('track <x:if>', (h, a, no) => tr(h, { if: a.x, dec: 10 }, no), true); F('track <x:if> <n:int:1-255>', (h, a, no) => tr(h, { if: a.x, dec: a.n }, no), true); }
  if (k === 'glbp') {
    F('weighting <n:int:1-254>', (h, a, no) => { h.weight = no ? undefined : a.n; h.lower = h.upper = undefined; }, true); F('weighting <n:int:1-254> lower <l:int:1-253>', (h, a) => { if (a.l >= a.n) ERR('% The lower limit must be below the weight'); Object.assign(h, { weight: a.n, lower: a.l, upper: undefined }); }); F('weighting <n:int:1-254> lower <l:int:1-253> upper <u:int:1-254>', (h, a) => { if (a.l >= a.u || a.u > a.n) ERR('% The limits must be: lower < upper <= weight'); Object.assign(h, { weight: a.n, lower: a.l, upper: a.u }); });
    F('weighting track <o:int:1-1000>', (h, a, no) => tr(h, { obj: a.o, dec: 10 }, no), true); F('weighting track <o:int:1-1000> decrement <n:int:1-255>', (h, a, no) => tr(h, { obj: a.o, dec: a.n }, no), true);
    F('load-balancing', (h, a, no) => { h.lb = no ? 'none' : 'round-robin'; }, true); F('load-balancing <x:host-dependent|round-robin|weighted>', (h, a, no) => { h.lb = no ? undefined : a.x; }, true); F('forwarder preempt', () => {}, true); F('forwarder preempt delay minimum <n:int:0-3600>', () => {});
  }
  C('if', `${W} <g:${RANGE[k]}>`, (s, a) => { for (const i of s.ifs()) delete i[k][a.g]; }, 'only');
}
C('if', 'standby version <n:int:1-2>', (s, a, no) => { for (const i of s.ifs()) { const v = no ? 1 : a.n; if (v === 1 && Object.keys(i.hsrp).some(g => +g > 255)) ERR('% Version 1 knows groups 0 to 255 only'); i.hsrpV = v; } }, true);

const mk = (s, a, what) => { (s.d.c.track ||= {})[a.n] = { if: a.i, what }; s.mode = 'trk'; s.ctx = { track: a.n }; }; C('config', 'track <n:int:1-1000> interface <i:if> line-protocol', (s, a) => mk(s, a, 'line-protocol')); C('config', 'track <n:int:1-1000> interface <i:if> ip routing', (s, a) => mk(s, a, 'ip routing')); C('config', 'track <n:int:1-1000>', (s, a) => { if (s.d.c.track) delete s.d.c.track[a.n]; }, 'only');
MORE.prompt.trk = '(config-track)#'; C('trk', 'exit', s => { s.mode = 'config'; s.ctx = {}; }); C('trk', 'end', s => { s.mode = 'priv'; s.ctx = {}; }); for (const p of ['delay up <a:int:0-180>', 'delay down <a:int:0-180>', 'delay up <a:int:0-180> down <b:int:0-180>', 'delay down <a:int:0-180> up <b:int:0-180>']) C('trk', p, () => {}, true);

/* ---------- running configuration ---------- */
MORE.global.unshift(c => Object.entries(c.track || {}).flatMap(([n, t]) => [`track ${n} interface ${t.if} ${t.what}`, '!']));
MORE.ifc.push(i => {
  const o = []; if (i.hsrpV === 2) o.push('standby version 2');
  for (const k of KINDS) for (const [g, h] of Object.entries(i[k])) {
    const a = x => o.push(`${WORD[k]} ${g} ${x}`), t = x => `${x.obj ?? x.if} ${x.obj !== undefined ? 'decrement ' : ''}${x.dec}`; if (k === 'vrrp' && h.name) a('description ' + h.name); if (h.ip) a('ip ' + h.ip); if (h.timers) a(k === 'vrrp' ? 'timers advertise ' + h.timers[0] : 'timers ' + h.timers.join(' ')); if (h.prio !== undefined) a('priority ' + h.prio);
    if (k === 'vrrp' ? h.preempt === false : h.preempt) k === 'vrrp' ? o.push(`no vrrp ${g} preempt`) : a('preempt'); if (h.delay) a('preempt delay minimum ' + h.delay); if (h.auth) a('authentication ' + h.auth); if (k !== 'vrrp' && h.name) a('name ' + h.name);
    if (k === 'glbp') { if (h.weight !== undefined) a(`weighting ${h.weight}${h.lower ? ' lower ' + h.lower : ''}${h.upper ? ' upper ' + h.upper : ''}`); if (h.lb === 'none') o.push(`no glbp ${g} load-balancing`); else if (h.lb) a('load-balancing ' + h.lb); } for (const x of h.track || []) a(`${k === 'glbp' ? 'weighting ' : ''}track ${t(x)}`);
  } return o;
});

/* ---------- show ---------- */
const show = (p, fn) => C('user priv', 'show ' + p, fn), rows = (s, k, only) => ord(s.d).filter(i => !only || i.name === only).flatMap(i => Object.keys(i[k]).map(g => ({ i, g, h: i[k][g], r: s.d.rt[k][i.name + '|' + g] || { state: 'Init', fw: [] } }))), me = (i, ip, none = 'unknown') => ip === i.ip ? 'local' : ip || none, since = r => { const x = Math.max(0, Math.round((Date.now() - (r.since || Date.now())) / 1000)); return `${hex(0)}:${String(Math.floor(x / 60) % 60).padStart(2, '0')}:${String(x % 60).padStart(2, '0')}`; };
const tracked = (s, h) => (h.track || []).map(t => { const o = t.obj !== undefined ? (s.d.c.track || {})[t.obj] : { if: t.if, what: 'line-protocol' }; return `\n    Track ${t.obj !== undefined ? 'object ' + t.obj : 'interface ' + t.if} state ${o ? (t.obj !== undefined ? objUp(s.d, o) : !!s.d.ifs[t.if] && s.d.ifs[t.if].up) ? 'Up' : 'Down' : 'not configured'} decrement ${t.dec}`; }).join(''), none = (s, k) => `% ${k.toUpperCase()} is not configured on this device`;
show('standby brief', s => '                     P indicates configured to preempt.\n                     |\nInterface   Grp  Pri P State   Active          Standby         Virtual IP\n' + rows(s, 'hsrp').map(({ i, g, h, r }) => pad(short(i.name), 12) + pad(g, 5) + pad(r.prio ?? 100, 4) + pad(h.preempt ? 'P' : '', 2) + pad(r.state, 8) + pad(me(i, r.active), 16) + pad(me(i, r.standby), 16) + (h.ip || 'unknown')).join('\n'));
const standby = (s, n) => rows(s, 'hsrp', n).map(({ i, g, h, r }) => `${i.name} - Group ${g}${i.hsrpV === 2 ? ' (version 2)' : ''}\n  State is ${r.state}\n    ${r.changes || 0} state changes, last state change ${since(r)}\n  Virtual IP address is ${h.ip || 'unknown'}\n  Active virtual MAC address is ${r.state === 'Init' ? 'unknown' : macOf.hsrp(+g, i)}${r.state === 'Active' ? ' (MAC In Use)' : ''}\n  Hello time ${(h.timers || [3])[0]} sec, hold time ${(h.timers || [3, 10])[1]} sec${h.auth ? `\n  Authentication ${h.auth.startsWith('md5') ? 'MD5, key-string' : 'text, string "' + h.auth.slice(5) + '"'}` : ''}\n  Preemption ${h.preempt ? 'enabled' + (h.delay ? `, delay min ${h.delay} secs` : '') : 'disabled'}\n  Active router is ${me(i, r.active)}${r.active && r.active !== i.ip ? `, priority ${r.actPrio}` : ''}\n  Standby router is ${me(i, r.standby)}\n  Priority ${r.prio} (${h.prio === undefined ? 'default 100' : 'configured ' + h.prio})${tracked(s, h)}\n  Group name is "${h.name || `hsrp-${short(i.name)}-${g}`}" (${h.name ? 'cfgd' : 'default'})`).join('\n') || none(s, 'hsrp'); show('standby', s => standby(s)); show('standby <i:if>', (s, a) => standby(s, a.i));
show('vrrp brief', s => 'Interface          Grp Pri Time  Own Pre State   Master addr     Group addr\n' + rows(s, 'vrrp').map(({ i, g, h, r }) => pad(short(i.name), 19) + pad(g, 4) + pad(r.prio, 4) + pad((h.timers || [1])[0] * 3000 + Math.floor((256 - r.prio) * 1000 / 256), 6) + pad(h.ip === i.ip ? 'Y' : '', 4) + pad(h.preempt === false ? '' : 'Y', 4) + pad(r.state, 8) + pad(r.active || '0.0.0.0', 16) + (h.ip || 'no address')).join('\n'));
const vrrp = (s, n) => rows(s, 'vrrp', n).map(({ i, g, h, r }) => `${i.name} - Group ${g}${h.name ? '\n  ' + h.name : ''}\n  State is ${r.state}\n  Virtual IP address is ${h.ip || 'no address'}\n  Virtual MAC address is ${macOf.vrrp(+g)}\n  Advertisement interval is ${(h.timers || [1])[0]}.000 sec\n  Preemption ${h.preempt === false ? 'disabled' : 'enabled'}\n  Priority is ${r.prio}${r.prio === 255 ? ' (address owner)' : h.prio !== undefined && r.prio !== h.prio ? ` (cfgd ${h.prio})` : ''}${tracked(s, h)}${h.auth ? `\n  Authentication ${h.auth.startsWith('md5') ? 'MD5, key-string' : 'text "' + h.auth.slice(5) + '"'}` : ''}\n  Master Router is ${r.active || 'unknown'}${r.active === i.ip ? ' (local)' : ''}, priority is ${r.actPrio ?? 'unknown'}`).join('\n\n') || none(s, 'vrrp'); show('vrrp', s => vrrp(s)); show('vrrp interface <i:if>', (s, a) => vrrp(s, a.i));
show('glbp brief', s => 'Interface   Grp  Fwd Pri State    Address         Active router   Standby router\n' + rows(s, 'glbp').flatMap(({ i, g, h, r }) => [pad(short(i.name), 12) + pad(g, 5) + pad('-', 4) + pad(r.prio, 4) + pad(r.state, 9) + pad(h.ip, 16) + pad(me(i, r.active), 16) + me(i, r.standby), ...r.fw.map(f => pad(short(i.name), 12) + pad(g, 5) + pad(f.n, 4) + pad('-', 4) + pad(f.dev === s.d.id ? 'Active' : 'Listen', 9) + pad(f.mac, 16) + pad(f.dev === s.d.id ? 'local' : f.ip, 16) + '-')]).join('\n'));
const glbp = (s, n) => rows(s, 'glbp', n).map(({ i, g, h, r }) => `${i.name} - Group ${g}\n  State is ${r.state}\n    ${r.changes || 0} state changes, last state change ${since(r)}\n  Virtual IP address is ${h.ip || 'unknown'}\n  Hello time ${(h.timers || [3])[0]} sec, hold time ${(h.timers || [3, 10])[1]} sec${h.auth ? `\n  Authentication ${h.auth.startsWith('md5') ? 'MD5, key-string' : 'text'}` : ''}\n  Preemption ${h.preempt ? 'enabled' : 'disabled'}\n  Active is ${me(i, r.active)}\n  Standby is ${me(i, r.standby)}\n  Priority ${r.prio} (${h.prio === undefined ? 'default' : 'configured'})\n  Weighting ${r.weight ?? h.weight ?? 100} (${h.weight === undefined ? 'default 100' : 'configured ' + h.weight}), thresholds: lower ${h.lower ?? 1}, upper ${h.upper ?? h.weight ?? 100}${tracked(s, h)}\n  Load balancing: ${h.lb || 'round-robin'}\n  There are ${r.fw.length} forwarders (${r.fw.filter(f => f.dev === s.d.id).length} active)${r.fw.map(f => `\n  Forwarder ${f.n}\n    State is ${f.dev === s.d.id ? 'Active' : 'Listen'}\n    MAC address is ${f.mac}\n    Active is ${f.dev === s.d.id ? 'local' : f.ip}, weighting ${f.w}`).join('')}`).join('\n') || none(s, 'glbp'); show('glbp', s => glbp(s)); show('glbp <i:if>', (s, a) => glbp(s, a.i));
const tl = (s, n) => Object.entries(s.d.c.track || {}).filter(([k]) => !n || +k === n); show('track', s => tl(s).map(track(s)).join('\n') || 'No tracked objects.'); show('track <n:int:1-1000>', (s, a) => tl(s, a.n).map(track(s)).join('\n') || `% Track object ${a.n} does not exist`); show('track brief', s => 'Track   Object                         Parameter        Value\n' + tl(s).map(([n, t]) => pad(n, 8) + pad('interface ' + t.if, 31) + pad(t.what, 17) + (objUp(s.d, t) ? 'Up' : 'Down')).join('\n'));
function track(s) { return ([n, t]) => { const by = KINDS.flatMap(k => rows(s, k).filter(x => (x.h.track || []).some(y => y.obj === +n)).map(x => `    ${k.toUpperCase()} ${short(x.i.name)} ${x.g}`)); return `Track ${n}\n  Interface ${t.if} ${t.what}\n  ${t.what === 'ip routing' ? 'IP routing' : 'Line protocol'} is ${objUp(s.d, t) ? 'Up' : 'Down'}${by.length ? '\n  Tracked by:\n' + by.join('\n') : ''}`; }; }
