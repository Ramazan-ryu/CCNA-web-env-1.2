/** Several people work on one lab. The person who shares it invites the others one by one with a code; the browsers then talk to each other directly.
 *  What is sent: the changed parts of the lab, the place of each pointer, names. merge.js keeps the copies equal. */
import { h, btn, fill, field, toast, dialog, api, uid } from './dom.js';
import { t } from './i18n.js';
import { ICE, able, gathered, pack, unpack } from './rtc.js';
import { Merge } from './merge.js';
const MARK = 'LAB1.', HUES = ['#c8461f', '#1b6fc2', '#1b8a4b', '#8e44ad', '#b87503', '#c2185b'], PART = 12000, name0 = () => { try { return localStorage.getItem('ccna-name') || ''; } catch { return ''; } }, keep = n => { try { localStorage.setItem('ccna-name', n); } catch { /* private mode */ } };
let room = null; // one shared lab for the whole page
export const roomOf = id => room && room.lab === id ? room : null;
class Room {
  constructor(host, name) { Object.assign(this, { host, me: host ? 0 : uid(), name: name || t(host ? 'room.host' : 'room.guest'), lab: null, peers: new Set(), others: new Map(), merge: null, on: {}, box: null }); }
  /* ---------- lines ---------- */
  wire(p, c) {
    const x = { p, c, got: new Map(), id: null }; c.binaryType = 'arraybuffer'; c.onopen = () => { this.peers.add(x); if (this.host) this.welcome(x); else this.put(x, { t: 'hello', from: this.me, name: this.name }); this.show(); }; c.onclose = () => this.gone(x); p.onconnectionstatechange = () => { if (['failed', 'closed'].includes(p.connectionState)) this.gone(x, p.connectionState === 'failed' && !this.peers.has(x)); };
    c.onmessage = e => { const m = /^(\w+) (\d+) (\d+) ([\s\S]*)$/.exec(e.data); if (!m) return; const l = x.got.get(m[1]) || []; l[+m[2]] = m[4]; if (Object.keys(l).length < +m[3]) return void x.got.set(m[1], l); x.got.delete(m[1]); let o; try { o = JSON.parse(l.join('')); } catch { return; } this.take(x, o); }; return x;
  }
  put(x, o) { if (x.c.readyState !== 'open') return; const s = JSON.stringify(o), n = Math.max(1, Math.ceil(s.length / PART)), id = uid(); for (let i = 0; i < n; i++) x.c.send(`${id} ${i} ${n} ${s.slice(i * PART, (i + 1) * PART)}`); }
  all(o, but) { for (const x of this.peers) if (x !== but) this.put(x, o); }
  welcome(x) { const s = this.on.state && this.on.state(); if (s) this.put(x, { t: 'lab', name: s.name, description: s.description, topology: s.topology, off: s.off, people: this.people() }); }
  people() { return [{ id: this.me, name: this.name, hue: HUES[0] }, ...[...this.others].map(([id, o]) => ({ id, name: o.name, hue: o.hue }))]; }
  gone(x, never) { if (never && this.on.fail) this.on.fail(); if (!this.peers.delete(x)) return; try { x.p.close(); } catch { /* closed already */ } if (!this.host) { toast(t('room.lost'), 'error'); return this.leave(true); } const o = this.others.get(x.id); this.others.delete(x.id); if (o) toast(t('room.left', { name: o.name })); this.all({ t: 'people', people: this.people() }); this.show(); }
  take(x, m) {
    if (this.host && m.t === 'hello') { x.id = String(m.from).slice(0, 40); this.others.set(x.id, { name: String(m.name).slice(0, 30) || '?', hue: HUES[1 + this.others.size % (HUES.length - 1)] }); toast(t('room.joined', { name: this.others.get(x.id).name })); this.all({ t: 'people', people: this.people() }); return this.show(); } if (this.host && x.id === null) return;
    if (m.t === 'lab' && !this.host && !this.merge) return this.on.lab && this.on.lab(m); if (m.t === 'people' && !this.host) { this.set(m.people); return this.show(); } if (m.t === 'cur') { const from = this.host ? x.id : m.from, o = this.others.get(from); if (!o) return; Object.assign(o, { x: +m.x || 0, y: +m.y || 0 }); if (this.host) this.all({ ...m, from }, x); return this.on.cursor && this.on.cursor(); }
    if (m.t === 'ops' && this.merge && Array.isArray(m.ops)) { const ops = this.merge.remote({ ...m, from: this.host ? x.id : m.from }); if (ops.length && this.on.ops) this.on.ops(ops); }
  }
  set(l) { const old = this.others; this.others = new Map(); for (const p of l || []) if (p.id !== this.me) this.others.set(p.id, { ...(old.get(p.id) || {}), name: String(p.name).slice(0, 30), hue: HUES.includes(p.hue) ? p.hue : HUES[0] }); }
  show() { if (this.box) this.box(); if (this.on.people) this.on.people(); if (this.on.cursor) this.on.cursor(); }
  /** The editor is open: from now on changes travel */
  start(T, off, on) { Object.assign(this.on, on); this.merge ||= new Merge(this.host, this.me, T, off, m => this.all(m)); this.show(); }
  local(T, off) { if (this.merge) this.merge.local(T, off); }
  cursor(p) { const now = Date.now(); if (now - (this.at || 0) < 60 || !this.peers.size) return; this.at = now; this.all({ t: 'cur', from: this.me, x: Math.round(p.x), y: Math.round(p.y) }); }
  leave(quiet) { for (const x of this.peers) { x.c.onclose = null; x.p.onconnectionstatechange = null; try { x.p.close(); } catch { /* closed already */ } } this.peers.clear(); this.others.clear(); if (this.wait) this.wait.close(); const on = this.on; if (room === this) room = null; if (this.box) this.box(); if (on.people) on.people(); if (on.cursor) on.cursor(); if (!quiet) toast(t('room.ended')); }
}
const codeBox = (label, code) => [h('b', {}, label), h('textarea', { rows: 4, readonly: true, class: 'code', value: code, 'aria-label': label, onclick: e => e.target.select() }), h('p', {}, btn(t('copy'), async e => { try { await navigator.clipboard.writeText(code); toast(t('copied')); } catch { e.target.closest('.ppl').querySelector('.code').select(); } }, { ic: 'copy', kind: 'primary' }))], busy = k => h('p', { role: 'status' }, h('i', { class: 'spin' }), ' ', t(k)), area = label => h('textarea', { rows: 3, spellcheck: 'false', placeholder: MARK + '…', 'aria-label': label });
const person = o => h('li', {}, h('i', { class: 'who', style: `background:${o.hue}` }), o.name);
/** The person who owns the lab invites others. attach(room) connects the editor. */
export function shareBox(id, attach) {
  if (!able()) return toast(t('ppl.no'), 'error'); const body = h('div', { class: 'ppl' }); let step = null, code = '', pc = null, conn = null; const name = h('input', { value: name0(), maxlength: 30, placeholder: t('room.host') });
  const paint = () => { const r = roomOf(id); fill(body, h('p', {}, t('room.text')), !r && field(t('room.name'), name), r && [h('h3', {}, t('room.people', { n: r.others.size + 1 })), h('ul', { class: 'folk' }, r.people().map(person))], step === 'wait' ? busy('ppl.wait') : step === 'link' ? busy('ppl.link') : step === 'code' ? [codeBox(t('room.step1'), code), (() => { const a = area(t('ppl.step2')); return h('form', { onsubmit: async e => { e.preventDefault(); try { await pc.setRemoteDescription(await unpack(MARK, a.value, 'answer')); step = 'link'; paint(); } catch (x) { console.warn(x); toast(t('ppl.bad'), 'error'); } } }, field(t('ppl.step2'), a), h('button', { class: 'btn primary', type: 'submit' }, t('ppl.go'))); })()] : (!r || r.host) && h('p', {}, btn(t(r && r.others.size ? 'room.more' : 'room.invite'), invite, { ic: 'people', kind: 'primary' })), h('p', { class: 'muted' }, t('room.privacy')), r && h('p', {}, btn(t(r.host ? 'room.stop' : 'room.leave'), () => { r.leave(); step = null; paint(); }, { ic: 'close' }))); };
  async function invite() {
    let r = roomOf(id); if (!r) { if (room) room.leave(); keep(name.value.trim()); r = room = new Room(true, name.value.trim()); r.lab = id; attach(r); } r.box = paint; r.on.fail = () => { step = null; paint(); toast(t('ppl.fail'), 'error'); }; step = 'wait'; paint(); pc = r.wait = new RTCPeerConnection(ICE); conn = r.wire(pc, pc.createDataChannel('lab')); const c = conn.c, open = c.onopen; c.onopen = () => { r.wait = null; step = null; open(); }; await pc.setLocalDescription(await pc.createOffer()); await gathered(pc); code = await pack(MARK, pc.localDescription); step = 'code'; paint();
  }
  const r = roomOf(id); if (r) r.box = paint; paint(); dialog(t('room.title'), body, [{ label: t('close'), main: true }], 'wide').addEventListener('close', () => { const q = roomOf(id); if (q) q.box = null; });
}
/** Somebody has a code and wants to join. go(id) opens the lab. */
export function joinBox(go) {
  if (!able()) return toast(t('ppl.no'), 'error'); const body = h('div', { class: 'ppl' }), name = h('input', { value: name0(), maxlength: 30, placeholder: t('room.guest') }), a = area(t('room.have')); let pc = null, done = false, dlg = null;
  const ask = () => fill(body, h('p', {}, t('room.joinText')), field(t('room.name'), name), h('form', { onsubmit: async e => { e.preventDefault(); let o; try { o = await unpack(MARK, a.value, 'offer'); } catch { return toast(t('ppl.bad'), 'error'); } if (room) room.leave(); keep(name.value.trim()); const r = room = new Room(false, name.value.trim()); fill(body, busy('ppl.wait')); pc = r.wait = new RTCPeerConnection(ICE); pc.onconnectionstatechange = () => { if (pc.connectionState === 'failed') { toast(t('ppl.fail'), 'error'); r.leave(true); ask(); } };
    r.on.lab = async m => { done = true; r.wait = null; r.set(m.people); const l = await api('POST', '/labs', { name: String(m.name || 'Lab').slice(0, 70), description: String(m.description || ''), topology: m.topology }); r.lab = l.id; r.off = m.off || []; dlg.close(); go(l.id); }; pc.ondatachannel = e => r.wire(pc, e.channel); try { await pc.setRemoteDescription(o); await pc.setLocalDescription(await pc.createAnswer()); } catch (x) { console.warn(x); toast(t('ppl.bad'), 'error'); r.leave(true); return ask(); } await gathered(pc); fill(body, codeBox(t('ppl.answer'), await pack(MARK, pc.localDescription)), h('p', { class: 'muted', role: 'status' }, t('room.then'))); } }, field(t('room.have'), a), h('button', { class: 'btn primary', type: 'submit' }, t('room.join'))), h('p', { class: 'muted' }, t('room.privacy')));
  ask(); dlg = dialog(t('room.joinTitle'), body, [{ label: t('close') }], 'wide'); dlg.addEventListener('close', () => { if (!done && room && !room.host && !room.lab) room.leave(true); });
}
