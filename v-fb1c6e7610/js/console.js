/** Terminal tabs. With EVE-NG they show only bytes that arrive from the real node; status lines are drawn outside the terminal. */
import { Terminal } from '../vendor/xterm/lib/xterm.mjs';
import { FitAddon } from '../vendor/fit/lib/addon-fit.mjs';
import { h, btn, fill, icon } from './dom.js';
import { t, errText } from './i18n.js';

const enc = new TextEncoder();
function terminal(o) { o.term = new Terminal({ fontFamily: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace', fontSize: 14, scrollback: 5000, cursorBlink: true, screenReaderMode: false, theme: { background: '#0d1716', foreground: '#e3ece9', cursor: '#ffb199', selectionBackground: '#2f5f59' } }); o.fit = new FitAddon(); o.term.loadAddon(o.fit); o.el = h('div', { class: 'term' }); }
/** Terminal of a simulated device (public site only) */
class SimSession {
  constructor(sim, node, onState, gone) { Object.assign(this, { sim, node, onState, gone, state: 'open', error: null }); terminal(this); this.term.onData(d => { if (this.sh) this.sh.input(d); }); this.retry(); }
  retry() { this.halt(); this.term.reset(); this.term.write('\x1b[?25h'); if (!this.sim.dev(this.node.id).on) { this.state = 'closed'; return this.onState(); } this.state = 'open'; this.sh = this.sim.shell(this.node.id, (this.node.sim || {}).os || 'linux', s => this.term.write(s), () => { this.sh = null; if (!this.sim.dev(this.node.id)) return this.gone(this); this.state = 'closed'; this.onState(); }, () => [this.term.cols, this.term.rows]); this.onState(); }
  halt() { if (this.sh) this.sim.shells.delete(this.sh); this.sh = null; }
  close() { this.halt(); this.term.dispose(); }
}
class Session {
  constructor(lab, node, onState) {
    Object.assign(this, { lab, node, onState, state: 'connecting', error: null, sid: '', pos: 0, tries: 0, dead: false });
    terminal(this);
    this.term.onData(d => this.send(enc.encode(d))); this.term.onBinary(d => this.send(Uint8Array.from(d, c => c.charCodeAt(0)))); this.connect();
  }
  send(b) { if (this.ws && this.ws.readyState === 1 && this.state === 'open') this.ws.send(b); }
  set(state, error = null) { this.state = state; this.error = error; this.onState(); }
  connect() {
    clearTimeout(this.timer); this.set('connecting'); const u = new URL(`api/console/${this.lab}/${this.node.id}`, document.baseURI); u.protocol = u.protocol.replace('http', 'ws'); if (this.sid) { u.searchParams.set('session', this.sid); u.searchParams.set('since', this.pos); }
    const ws = this.ws = new WebSocket(u); ws.binaryType = 'arraybuffer';
    ws.onmessage = e => {
      if (typeof e.data !== 'string') { const b = new Uint8Array(e.data); this.pos += b.length; this.term.write(b); return; }
      const m = JSON.parse(e.data); if (m.type === 'session') { if (this.sid && m.id !== this.sid) this.term.write('\r\n'); this.sid = m.id; this.pos = m.offset; } else if (m.type === 'state') { if (m.state === 'closed') this.ended = true; else { this.ended = false; this.tries = 0; } this.set(m.state, m.error); }
    };
    ws.onclose = () => { if (this.dead || ws !== this.ws || this.ended) return; if (++this.tries > 8) return this.set('closed', { code: 'CONSOLE_LOST' }); this.set('reconnecting'); this.timer = setTimeout(() => this.connect(), Math.min(15000, 500 * 2 ** this.tries)); };
  }
  retry() { this.tries = 0; this.ended = false; this.sid = ''; this.pos = 0; this.connect(); }
  close() { this.dead = true; clearTimeout(this.timer); this.ws.onclose = null; this.ws.close(); this.term.dispose(); }
}
export class ConsoleDock {
  constructor(lab, onLayout, sim = null) {
    this.lab = lab; this.sim = sim; this.tabs = []; this.cur = null; this.onLayout = onLayout; this.bar = h('div', { class: 'tabs', role: 'tablist', 'aria-label': t('console.title') }); this.note = h('div', { class: 'term-note', role: 'status' }); this.body = h('div', { class: 'term-body' });
    this.grip = h('div', { class: 'grip', role: 'separator', tabindex: 0, 'aria-orientation': 'horizontal', 'aria-label': t('console.resize') }); this.el = h('section', { class: 'dock', hidden: true }, this.grip, h('div', { class: 'dockbar' }, this.bar), this.note, this.body);
    const size = y => { this.el.style.height = Math.min(innerHeight - 200, Math.max(140, y)) + 'px'; this.refit(); };
    this.grip.addEventListener('pointerdown', e => { this.grip.setPointerCapture(e.pointerId); const mv = v => size(this.el.getBoundingClientRect().bottom - v.clientY); this.grip.addEventListener('pointermove', mv); this.grip.addEventListener('lostpointercapture', () => this.grip.removeEventListener('pointermove', mv), { once: true }); });
    this.grip.addEventListener('keydown', e => { if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { e.preventDefault(); size(this.el.offsetHeight + (e.key === 'ArrowUp' ? 40 : -40)); } }); this.ro = new ResizeObserver(() => this.refit()); this.ro.observe(this.body);
  }
  refit() { if (this.cur && this.body.offsetHeight > 20) try { this.cur.fit.fit(); } catch { /* not laid out yet */ } }
  /** Types one command into the terminal of a simulated computer */
  type(node, cmd) { this.open(node); const x = this.tabs.find(x => x.node.id === node.id); if (x && x.sh) x.sh.input(cmd + '\r'); }
  open(node) { let x = this.tabs.find(x => x.node.id === node.id); if (!x) { x = this.sim ? new SimSession(this.sim, node, () => this.draw(), x => this.shut(x)) : new Session(this.lab, node, () => this.draw()); this.tabs.push(x); } else { x.node = node; if (x.state === 'closed') x.retry(); } const first = this.el.hidden; this.el.hidden = false; this.show(x); if (first) this.onLayout(); }
  show(x) { this.cur = x; if (x) { fill(this.body, x.el); if (!x.opened) { x.term.open(x.el); x.opened = true; } } this.draw(); this.refit(); if (x) x.term.focus(); }
  /** Starts the terminal again after its device changed */
  again(node) { const x = this.tabs.find(x => x.node.id === node.id); if (x) { x.node = node; x.retry(); } }
  names(find) { for (const x of this.tabs) x.node = find(x.node.id) || x.node; this.draw(); }
  shut(x) { x.close(); this.tabs = this.tabs.filter(o => o !== x); if (!this.tabs.length) { this.cur = null; this.el.hidden = true; fill(this.body); this.onLayout(); } else if (this.cur === x) this.show(this.tabs.at(-1)); else this.draw(); }
  draw() {
    fill(this.bar, this.tabs.map(x => h('div', { class: 'tab' + (x === this.cur ? ' on' : '') }, h('button', { type: 'button', role: 'tab', 'aria-selected': String(x === this.cur), onclick: () => this.show(x) }, h('i', { class: 'dot ' + x.state }), x.node.name), btn(t('console.close', { name: x.node.name }), () => this.shut(x), { ic: 'close', only: true, kind: 'ghost' }))));
    const x = this.cur; this.note.hidden = !x || x.state === 'open'; if (!x || x.state === 'open') return;
    fill(this.note, h('span', {}, x.state === 'closed' ? (x.error ? errText(x.error) : t('console.closed')) : t('console.' + x.state)), x.state === 'closed' && btn(t('console.again'), () => x.retry(), { ic: 'restart' }));
  }
  destroy() { this.ro.disconnect(); for (const x of this.tabs) x.close(); this.tabs = []; }
}
