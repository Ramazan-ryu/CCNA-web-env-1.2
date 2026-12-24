/** The screens of simulated computers and phones: windows over the drawing, with a desktop, apps and a dial pad. */
import { h, btn, fill, icon, whenIdle } from './dom.js';
import { t } from './i18n.js';
import { addresses, services, wifi, thingState } from './simpanel.js';

const APPS = { pc: ['ip', 'term', 'web', 'iot', 'serial'], laptop: ['wifi', 'ip', 'term', 'web', 'iot', 'serial'], server: ['ip', 'term', 'svc', 'web'], phone: ['wifi', 'ip', 'web', 'iot'] }, IC = { ip: 'net', term: 'terminal', web: 'globe', iot: 'lamp', serial: 'cable', wifi: 'wifi', svc: 'gear' };
export class Desk {
  /** @param on { node(id), terminal(node), serial(node) } what a window can ask the editor for */
  constructor(root, sim, on) { Object.assign(this, { root, sim, on, wins: new Map() }); }
  open(n, app = null, data = {}) {
    let w = this.wins.get(n.id); if (!w) { const el = h('section', { class: 'win', role: 'dialog', 'aria-label': n.name, tabindex: -1 }), k = this.wins.size; w = { id: n.id, el, app, data: { url: '', srv: '', dial: '' } }; this.wins.set(n.id, w); const small = /phone/.test(n.role), x = 240 + k * (small ? 336 : 60); el.style.left = Math.min(x, Math.max(8, innerWidth - (small ? 330 : 480))) + 'px'; el.style.top = 170 + (small ? 0 : k * 30) + 'px'; el.addEventListener('pointerdown', () => this.front(el)); el.addEventListener('keydown', e => { if (e.key === 'Escape') { e.stopPropagation(); this.close(n.id); } }); }
    if (app) w.app = app; Object.assign(w.data, data); if (!w.el.isConnected) this.root.append(w.el); this.front(w.el); this.draw(w); w.el.focus(); if (w.app === 'web' && data.url) this.go(w);
  }
  front(el) { this.z = (this.z || 6) + 1; el.style.zIndex = this.z; }
  close(id) { const w = this.wins.get(id); if (w) { w.el.remove(); this.wins.delete(id); } }
  /** Follows changes in the network. A field someone is typing in stays untouched. */
  refresh() { whenIdle(this, () => this.update()); }
  update() { for (const w of this.wins.values()) { const n = this.on.node(w.id), f = document.activeElement; if (!n || !this.sim.dev(w.id).on) this.close(w.id); else if (!(w.el.contains(f) && /INPUT|SELECT|TEXTAREA/.test(f.tagName))) this.draw(w); else w.el.querySelector('.winbar').replaceWith(this.status(this.sim.dev(w.id))); } }
  status(d) { const i = d.ifs.FastEthernet0; return h('footer', { class: 'winbar' }, icon(i.up ? 'check' : 'close', 16), h('span', {}, i.up ? i.ip || t('desk.noIp') : t('desk.noLink')), h('time', {}, new Date().toTimeString().slice(0, 5))); }
  destroy() { for (const id of [...this.wins.keys()]) this.close(id); }
  app(w, a) { const n = this.on.node(w.id); if (a === 'term') return this.on.terminal(n); if (a === 'serial') return this.on.serial(n); w.app = a; this.draw(w); w.el.querySelector('.winbody input, .winbody select, .winbody button')?.focus(); }
  draw(w) {
    const n = this.on.node(w.id), d = this.sim.dev(w.id), r = n.role, os = r === 'phone' || r === 'ipphone' ? r : (n.sim && n.sim.os) || 'linux', keep = w.el.contains(document.activeElement), bar = h('header', { class: 'wintop' }, w.app && r !== 'ipphone' && btn(t('desk.back'), () => { w.app = null; this.draw(w); }, { ic: 'back', only: true, kind: 'ghost' }), h('b', {}, n.name), h('span', {}, w.app ? t('app2.' + w.app) : ''), btn(t('close'), () => this.close(w.id), { ic: 'close', only: true, kind: 'ghost' }));
    bar.addEventListener('pointerdown', e => { if (e.target.closest('button')) return; const x = e.clientX - w.el.offsetLeft, y = e.clientY - w.el.offsetTop, mv = v => { w.el.style.left = Math.min(innerWidth - 80, Math.max(-200, v.clientX - x)) + 'px'; w.el.style.top = Math.min(innerHeight - 40, Math.max(0, v.clientY - y)) + 'px'; }; bar.setPointerCapture(e.pointerId); bar.addEventListener('pointermove', mv); bar.addEventListener('lostpointercapture', () => bar.removeEventListener('pointermove', mv), { once: true }); });
    w.el.className = 'win ' + os; const status = this.status(d);
    fill(w.el, bar, h('div', { class: 'winbody' + (w.app || r === 'ipphone' ? '' : ' home') }, r === 'ipphone' ? this.phone(w, n, d) : w.app ? this.page(w, n) : APPS[r].map(a => h('button', { type: 'button', class: 'appicon', onclick: () => this.app(w, a) }, icon(IC[a], 34), h('span', {}, t('app2.' + a))))), status); if (keep && !w.el.contains(document.activeElement)) w.el.focus();
  }
  page(w, n) { return { ip: () => addresses(this.sim, n, 'w'), wifi: () => wifi(this.sim, n, 'w'), svc: () => services(this.sim, n, 'w'), web: () => this.web(w), iot: () => this.iot(w) }[w.app](); }
  go(w) { w.data.res = this.sim.browse(w.id, w.data.url); this.draw(w); }
  web(w) {
    const u = h('input', { id: 'u' + w.id, value: w.data.url, placeholder: 'http://192.168.1.5', spellcheck: 'false', autocapitalize: 'none', 'aria-label': t('desk.address') }), r = w.data.res;
    return [h('form', { class: 'urlbar', onsubmit: e => { e.preventDefault(); w.data.url = u.value.trim(); u.blur(); this.go(w); } }, u, h('button', { class: 'btn', type: 'submit' }, t('desk.go'))), r && (r.err ? h('p', { class: 'form-error' }, t('desk.err.' + r.err)) : h('iframe', { class: 'site', sandbox: '', title: w.data.url, srcdoc: `<!DOCTYPE html><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:"><style>body{font:16px/1.5 system-ui;margin:16px;background:#fff;color:#111}</style>${r.body}` }))];
  }
  iot(w) {
    const s = h('input', { id: 's' + w.id, value: w.data.srv, placeholder: '192.168.1.5', spellcheck: 'false', 'aria-label': t('thing.server') }), r = w.data.srv ? this.sim.things(w.id, w.data.srv) : null;
    return [h('form', { class: 'urlbar', onsubmit: e => { e.preventDefault(); w.data.srv = s.value.trim(); s.blur(); this.draw(w); } }, s, h('button', { class: 'btn', type: 'submit' }, t('desk.connect'))), !r ? h('p', { class: 'muted' }, t('thing.intro')) : r.err ? h('p', { class: 'form-error' }, t('desk.err.' + (r.err === 'refused' ? 'noiot' : r.err))) : r.list.length ? h('ul', { class: 'things' }, r.list.map(x => h('li', { class: x.on ? 'on' : '' }, icon(x.type, 26), h('b', {}, x.name), h('span', {}, thingState(x)), !['temp', 'motion'].includes(x.type) && btn(t('thing.switch'), () => this.sim.thing(x.id, { on: !x.on }))))) : h('p', { class: 'muted' }, t('thing.empty'))];
  }
  phone(w, n, d) {
    const no = d.host.number, c = this.sim.calls.get(n.id), s = this.sim, other = c && c.other && s.dev(c.other), who = other && other.host.number, say = !no ? t('call.unreg') : !c ? t('call.ready') : { dial: () => t('call.dial', { n: c.number }), ring: () => t('call.ring', { n: who }), talk: () => t(c.voice ? 'call.talk' : 'call.mute', { n: who }), fail: () => t('call.' + c.err, { n: c.number }) }[c.state](), end = c && c.state !== 'fail', out = h('output', { class: 'lcd' }, h('b', {}, no || '----'), h('span', {}, say), h('i', {}, w.data.dial));
    const press = k => { if (end) return; if (c) s.hang(n.id); w.data.dial = (w.data.dial + k).slice(0, 16); this.draw(w); }; w.el.onkeypress = e => { if (/^[\d*#]$/.test(e.key)) press(e.key); };
    return [out, h('div', { class: 'pad' }, [...'123456789*0#'].map(k => btn(k, () => press(k), { disabled: !!end }))), h('div', { class: 'row' }, c && c.state === 'ring' ? btn(t('call.answer'), () => s.answer(n.id), { ic: 'phone', kind: 'primary' }) : btn(t('call.call'), () => { const v = w.data.dial; w.data.dial = ''; if (v) s.dial(n.id, v); }, { ic: 'phone', kind: 'primary', disabled: !!end || !w.data.dial }), end ? btn(t('call.end'), () => s.hang(n.id), { ic: 'close', kind: 'danger' }) : btn(t('call.clear'), () => { w.data.dial = ''; if (c) s.hang(n.id); this.draw(w); }, { ic: 'back', only: true }))];
  }
}
