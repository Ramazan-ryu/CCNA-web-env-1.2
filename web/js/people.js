/** A real call between two people. Both browsers talk to each other directly (WebRTC); there is no server of this website in between.
 *  That is why the two have to exchange two codes by any messenger. */
import { h, btn, field, toast } from './dom.js';
import { t } from './i18n.js';
import { ICE, able, gathered, pack as code, unpack as decode } from './rtc.js';
const MARK = 'CALL1.', pack = d => code(MARK, d), unpack = (text, want) => decode(MARK, text, want);
let me = null; // one call for the whole page
class Call {
  constructor(draw) { Object.assign(this, { draw, step: 'idle', code: '', chat: [], mic: null, muted: false }); }
  async open() {
    const p = this.pc = new RTCPeerConnection(ICE); try { this.mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } }); for (const x of this.mic.getTracks()) p.addTrack(x, this.mic); } catch { p.addTransceiver('audio', { direction: 'recvonly' }); this.deaf = true; }
    this.audio = new Audio(); this.audio.autoplay = true; p.ontrack = e => { this.audio.srcObject = e.streams[0] || new MediaStream([e.track]); this.audio.play().catch(() => {}); }; p.onconnectionstatechange = () => { const s = p.connectionState; if (s === 'connected') { this.step = 'talk'; this.since = Date.now(); } else if (s === 'failed') { this.end('fail'); return; } else if (['closed', 'disconnected'].includes(s) && this.step === 'talk') this.weak = s === 'disconnected'; if (s === 'connected') this.weak = false; this.draw(); }; return p;
  }
  line(c) { this.ch = c; c.onmessage = e => { this.chat.push({ me: false, x: String(e.data).slice(0, 1000) }); this.draw(); }; c.onclose = () => { if (this.step === 'talk') this.end('over'); }; }
  gathered() { return gathered(this.pc); }
  async invite() { this.step = 'wait'; this.draw(); const p = await this.open(); this.line(p.createDataChannel('chat')); await p.setLocalDescription(await p.createOffer()); await this.gathered(); this.code = await pack(p.localDescription); this.step = 'invite'; this.draw(); }
  async join(text) { const o = await unpack(text, 'offer'); this.step = 'wait'; this.draw(); const p = await this.open(); p.ondatachannel = e => this.line(e.channel); await p.setRemoteDescription(o); await p.setLocalDescription(await p.createAnswer()); await this.gathered(); this.code = await pack(p.localDescription); this.step = 'reply'; this.draw(); }
  async finish(text) { await this.pc.setRemoteDescription(await unpack(text, 'answer')); this.step = 'link'; this.draw(); }
  say(x) { if (this.ch && this.ch.readyState === 'open') { this.ch.send(x); this.chat.push({ me: true, x }); this.draw(); } }
  mute() { this.muted = !this.muted; if (this.mic) for (const x of this.mic.getAudioTracks()) x.enabled = !this.muted; this.draw(); }
  end(why = 'idle') { if (this.mic) for (const x of this.mic.getTracks()) x.stop(); if (this.pc) { this.pc.onconnectionstatechange = null; this.pc.close(); } if (this.audio) this.audio.srcObject = null; me = new Call(this.draw); me.step = why; this.draw(); }
}
export const hangup = () => { if (me && me.pc) me.end(); };
export function people(desk, w) {
  const draw = () => { if (desk.wins.get(w.id) === w && w.app === 'people') desk.draw(w); }; me ||= new Call(draw); me.draw = draw; const c = me, id = k => 'ppl' + w.id + k, guard = fn => async e => { e?.preventDefault?.(); try { await fn(); } catch (x) { console.warn(x); if (c.step === 'wait') c.end(); toast(t('ppl.bad'), 'error'); } }; if (!able()) return [h('p', { class: 'form-error' }, t('ppl.no'))];
  const area = (k, label) => h('textarea', { id: id(k), rows: 3, spellcheck: 'false', 'aria-label': label, placeholder: MARK + '…' }), show = label => [h('b', {}, label), h('textarea', { id: id('mine'), rows: 4, readonly: true, class: 'code', value: c.code, onclick: e => e.target.select() }), h('p', {}, btn(t('copy'), async () => { try { await navigator.clipboard.writeText(c.code); toast(t('copied')); } catch { document.getElementById(id('mine')).select(); } }, { ic: 'copy', kind: 'primary' }))], stop = btn(t('call.end'), () => c.end(), { ic: 'close' });
  if (c.step === 'wait') return [h('p', { role: 'status' }, h('i', { class: 'spin' }), ' ', t('ppl.wait'))];
  if (c.step === 'invite') { const a = area('ans', t('ppl.step2')); return [h('div', { class: 'ppl' }, show(t('ppl.step1')), h('form', { onsubmit: guard(() => c.finish(a.value)) }, field(t('ppl.step2'), a), h('div', { class: 'row' }, h('button', { class: 'btn primary', type: 'submit' }, t('ppl.go')), stop)))]; }
  if (c.step === 'reply') return [h('div', { class: 'ppl' }, show(t('ppl.answer')), h('p', { class: 'muted', role: 'status' }, t('ppl.then')), stop)]; if (c.step === 'link') return [h('p', { role: 'status' }, h('i', { class: 'spin' }), ' ', t('ppl.link')), stop];
  if (c.step === 'talk') { const x = h('input', { id: id('say'), maxlength: 1000, placeholder: t('ppl.write'), 'aria-label': t('ppl.write') }); return [h('div', { class: 'ppl' }, h('p', { role: 'status', class: c.weak ? 'form-error' : 'ok' }, h('b', {}, t(c.weak ? 'ppl.weak' : 'ppl.on'))), c.deaf && h('p', { class: 'form-error' }, t('ppl.noMic')), h('div', { class: 'row' }, !c.deaf && btn(t(c.muted ? 'ppl.unmute' : 'ppl.mute'), () => c.mute(), { ic: 'speaker' }), stop), h('div', { class: 'bubbles' }, c.chat.slice(-60).map(m => h('p', { class: m.me ? 'out' : 'in' }, m.x))), h('form', { class: 'urlbar', onsubmit: e => { e.preventDefault(); if (x.value.trim()) c.say(x.value.trim()); } }, x, h('button', { class: 'btn', type: 'submit' }, t('ppl.send'))))]; }
  const a = area('inv', t('ppl.have')); return [h('div', { class: 'ppl' }, ['fail', 'over'].includes(c.step) && h('p', { class: c.step === 'fail' ? 'form-error' : 'muted', role: 'status' }, t('ppl.' + c.step)), h('p', {}, t('ppl.text')), h('p', {}, btn(t('ppl.make'), guard(() => c.invite()), { ic: 'phone', kind: 'primary' })), h('form', { onsubmit: guard(() => c.join(a.value)) }, field(t('ppl.have'), a), h('button', { class: 'btn', type: 'submit' }, t('ppl.take'))), h('p', { class: 'muted' }, t('ppl.privacy')))];
}
