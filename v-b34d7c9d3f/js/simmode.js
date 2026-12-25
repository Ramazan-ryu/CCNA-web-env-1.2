/** Simulation mode: shows how packets travel, step by step, with a list of events and the layers of each packet. */
import { h, s, btn, fill, select } from './dom.js';
import { t } from './i18n.js';
import { describe, short } from './sim/engine.js';
import { HOST } from './sim/sim.js';

const TINT = { ARP: '#d9a400', ICMP: '#2f9e5b', ICMPv6: '#2f9e5b', DHCP: '#b04fd0', DNS: '#d6577f', HTTP: '#2f7fd0', HTTPS: '#2f7fd0', TCP: '#6d7f8c', UDP: '#6d7f8c', TFTP: '#c06a1f', RADIUS: '#a3211c' };
export class Player {
  /** @param on { at(id) -> { x, y }, bend(linkId) -> { x, y }, nodes(), fx, close() } */
  constructor(sim, on) {
    Object.assign(this, { sim, on, steps: [], i: -1, run: false, speed: 1, pick: null, raf: 0, from: '', to: '', kind: 'ping' }); this.list = h('ol', { class: 'events' }); this.detail = h('div', { class: 'pdu' }); this.bar = h('div', { class: 'simctl' }); this.el = h('section', { class: 'simbox', 'aria-label': t('play.title') }, this.bar, h('div', { class: 'simcols' }, this.list, this.detail)); this.seen = sim.net.seq; this.draw();
  }
  /** Takes over what happened in the network since last time. Events at the same moment make one step. */
  pull(play) {
    const l = this.sim.net.log.filter(e => e.n > this.seen && (e.kind === 'hop' || e.kind === 'drop' || e.kind === 'storm')); this.seen = this.sim.net.seq; if (!l.length) return; const fresh = []; let last = null;
    for (const e of l) { const p = this.sim.place(e), k = e.flow + '|' + e.t + '|' + e.kind; if (e.kind === 'hop' && (!p.from || !p.to || p.from === p.to)) continue; const f = e.kind === 'hop' ? e.frame : e.pkt && e.pkt.type ? e.pkt : e.pkt && { type: 'ipv4', src: '', dst: '', data: e.pkt }, x = { e, ...p, d: f && f.data ? describe(f) : { proto: '', src: '', dst: '', info: '' }, frame: f && f.data ? f : null }; if (last && last.k === k) last.l.push(x); else fresh.push(last = { k, drop: e.kind !== 'hop', l: [x] }); }
    const was = this.steps.length; this.steps.push(...fresh); if (this.steps.length > 600) { const cut = this.steps.length - 600; this.steps.splice(0, cut); this.i = Math.max(-1, this.i - cut); } if (play && fresh.length) { this.i = this.steps.length - fresh.length - 1; this.run = true; } this.draw(); if (this.run && !this.raf && (was !== this.steps.length || play)) this.next();
  }
  send() {
    const sim = this.sim, a = sim.dev(this.from), b = sim.dev(this.to); if (!a || !b || a === b) return; this.pull(); const ip = (Object.values(b.ifs).find(i => i.ip && i.up) || Object.values(b.ifs).find(i => i.ip) || {}).ip; if (!ip) { this.msg = t('play.noIp', { name: b.name }); return this.draw(); } this.msg = '';
    if (this.kind === 'ping') { const r = sim.net.ping(a, ip, { count: 1 })[0]; this.msg = t(r.ok ? 'play.ok' : 'play.bad'); } else { const r = sim.net.tcp(a, ip, { web: 80, telnet: 23, ssh: 22 }[this.kind], this.kind === 'web' ? 'GET /' : null); this.msg = t(r.state === 'open' ? 'play.ok' : 'play.bad'); } this.pull(true);
  }
  next() { if (this.i >= this.steps.length - 1) { this.run = false; return this.draw(); } this.i++; this.pick = 0; this.show(); }
  back() { this.stop(); if (this.i < 0) return; this.i--; this.pick = 0; this.draw(); }
  stop() { this.run = false; cancelAnimationFrame(this.raf); this.raf = 0; this.on.fx.replaceChildren(); this.draw(); }
  show() {
    cancelAnimationFrame(this.raf); const st = this.steps[this.i], fx = this.on.fx, calm = matchMedia('(prefers-reduced-motion: reduce)').matches, len = (st.drop ? 700 : 620) / this.speed, t0 = performance.now(); if (!st) return; this.draw();
    const g = st.l.map(x => { const e = s('g', { transform: 'translate(-9999 0)', class: 'pkt' + (st.drop ? ' lost' : ''), style: `--p:${TINT[x.d.proto] || '#6d7f8c'}` }, st.drop ? s('path', { d: 'M-11-11 11 11M11-11-11 11' }) : [s('rect', { x: -17, y: -12, width: 34, height: 24, rx: 4 }), s('path', { d: 'M-15-9 0 3 15-9' }), s('text', { y: 28 }, x.d.proto)]); return { e, x }; }); fx.replaceChildren(...g.map(q => q.e));
    const go = now => {
      const p = Math.min(1, (now - t0) / len), k = calm ? (p < .5 ? 0 : 1) : p < .5 ? 2 * p * p : 1 - (2 - 2 * p) ** 2 / 2; for (const { e, x } of g) { const a = this.on.at(st.drop ? x.at : x.from), b = this.on.at(x.to); if (!a) { e.remove(); continue; } if (st.drop || !b) { e.setAttribute('transform', `translate(${a.x} ${a.y - 40}) scale(${.7 + .5 * Math.sin(Math.min(1, p * 2) * Math.PI / 2)})`); continue; } const m = x.link ? this.on.bend(x.link) : { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, cx = 2 * m.x - (a.x + b.x) / 2, cy = 2 * m.y - (a.y + b.y) / 2, q = 1 - k; e.setAttribute('transform', `translate(${q * q * a.x + 2 * q * k * cx + k * k * b.x} ${q * q * a.y + 2 * q * k * cy + k * k * b.y})`); }
      if (p < 1) this.raf = requestAnimationFrame(go); else { this.raf = 0; if (this.run) this.next(); }
    }; this.raf = requestAnimationFrame(go);
  }
  layers(x) {
    const f = x.frame, p = f && f.data, name = id => { const d = id && this.sim.dev(id); return d ? d.name : ''; }, L = []; if (x.e.kind !== 'hop') L.push([t('play.why'), x.e.info]); if (!f) return L; const port = (d, i) => { const v = this.sim.net.get(d); return v && i ? `${v.name} ${HOST(v.kind) ? '' : short(i)}`.trim() : ''; };
    if (p.l4) { const l = p.l4; L.push([t('play.l7'), [x.d.proto, x.d.info].join(' ')], [t('play.l4'), `${p.proto.toUpperCase()} ${l.sport} → ${l.dport}${l.flags ? `, ${l.flags}` : ''}`]); } if (p.proto) L.push([t('play.l3'), `${p.src} → ${p.dst}, TTL ${p.ttl}${p.dscp ? `, DSCP ${p.dscp}` : ''}${p.proto === 'icmp' ? `, ${x.d.proto} ${x.d.info}` : ''}`]); else if (f.type === 'arp' || f.type === 'nd') L.push([t('play.l3'), `${x.d.proto}: ${x.d.info}`]);
    if (f.src) L.push([t('play.l2'), `${f.src} → ${f.dst}${f.vlan != null ? `, VLAN ${f.vlan}` : ''}`]); if (x.e.kind === 'hop') L.push([t('play.l1'), `${port(x.e.from, x.e.fi) || name(x.from)} → ${port(x.e.to, x.e.ti) || name(x.to)}`]); return L;
  }
  draw() {
    const opts = this.on.nodes().map(n => [n.id, n.name]); if (!opts.some(o => o[0] === this.from)) this.from = (opts.find(o => HOST((this.sim.dev(o[0]) || {}).kind)) || opts[0] || [''])[0]; if (!opts.some(o => o[0] === this.to) || this.to === this.from) this.to = (opts.filter(o => o[0] !== this.from && HOST((this.sim.dev(o[0]) || {}).kind)).at(-1) || opts.find(o => o[0] !== this.from) || [''])[0];
    const sel = (k, l, label) => select(l, this[k], { id: 'play' + k, 'aria-label': label, onchange: e => { this[k] = e.target.value; } }), n = this.steps.length, had = document.activeElement && this.el.contains(document.activeElement) && document.activeElement.id;
    fill(this.bar, h('form', { class: 'simsend', onsubmit: e => { e.preventDefault(); this.send(); } }, sel('kind', [['ping', 'Ping'], ['web', 'HTTP'], ['telnet', 'Telnet'], ['ssh', 'SSH']], t('play.what')), sel('from', opts, t('play.from')), h('span', { 'aria-hidden': 'true' }, '→'), sel('to', opts, t('play.to')), h('button', { class: 'btn primary', type: 'submit', id: 'playsend' }, t('play.send'))),
      h('div', { class: 'row' }, btn(t('play.back'), () => this.back(), { ic: 'prev', only: true, id: 'playback', disabled: this.i < 0 }), btn(t(this.run ? 'play.pause' : 'play.play'), () => { if (this.run) return this.stop(); if (this.i >= n - 1) this.i = -1; this.run = true; this.next(); }, { ic: this.run ? 'pause' : 'play', only: true, id: 'playgo', disabled: !n }), btn(t('play.step'), () => { this.run = false; if (this.i < n - 1) this.next(); }, { ic: 'next', only: true, id: 'playstep', disabled: this.i >= n - 1 }), select([['.4', '0.4×'], ['1', '1×'], ['2', '2×'], ['4', '4×']], String(this.speed).replace(/^0/, ''), { id: 'playspeed', 'aria-label': t('play.speed'), onchange: e => { this.speed = +e.target.value; } }), btn(t('play.clear'), () => { this.steps = []; this.i = -1; this.stop(); }, { ic: 'trash', only: true, id: 'playclear', disabled: !n }), h('span', { class: 'muted', role: 'status' }, this.msg || (n ? `${Math.max(0, this.i + 1)} / ${n}` : '')), btn(t('close'), () => this.on.close(), { ic: 'close', only: true, kind: 'ghost', id: 'playclose' })));
    fill(this.list, n ? this.steps.map((st, i) => h('li', { class: (i === this.i ? 'on ' : '') + (st.drop ? 'drop' : '') }, h('button', { type: 'button', onclick: () => { this.run = false; this.i = i; this.pick = 0; this.show(); } }, h('i', { style: `background:${st.drop ? 'var(--bad)' : TINT[st.l[0].d.proto] || '#6d7f8c'}` }), h('b', {}, st.drop ? t('play.stop') : st.l[0].d.proto), h('span', {}, st.drop ? (this.sim.dev(st.l[0].at) || { name: '' }).name : st.l.map(x => `${(this.sim.dev(x.from) || { name: '?' }).name} → ${(this.sim.dev(x.to) || { name: '?' }).name}`).slice(0, 3).join(', ') + (st.l.length > 3 ? ` +${st.l.length - 3}` : ''))))) : h('li', { class: 'muted' }, t('play.empty'))); const cur = this.list.querySelector('.on'); if (cur) this.list.scrollTop = cur.offsetTop - this.list.clientHeight / 2;
    const st = this.steps[this.i], x = st && st.l[Math.min(this.pick || 0, st.l.length - 1)]; fill(this.detail, x ? [st.l.length > 1 && h('div', { class: 'row' }, st.l.slice(0, 8).map((q, i) => h('button', { type: 'button', class: 'btn', 'aria-pressed': String(i === (this.pick || 0)), onclick: () => { this.pick = i; this.draw(); } }, (this.sim.dev(q.to || q.at) || { name: '?' }).name))), h('dl', {}, this.layers(x).flatMap(([k, v]) => [h('dt', {}, k), h('dd', {}, v)]))] : h('p', { class: 'muted' }, t('play.pick'))); if (had) document.getElementById(had)?.focus();
  }
  destroy() { cancelAnimationFrame(this.raf); this.on.fx.replaceChildren(); this.el.remove(); }
}
