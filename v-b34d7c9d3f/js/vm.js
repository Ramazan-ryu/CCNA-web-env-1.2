/** A real Linux on a simulated computer. The processor is emulated in the browser by v86 (BSD licence); the kernel and BusyBox are built from source, see linux/. */
import { Terminal } from '../vendor/xterm/lib/xterm.mjs';
import { FitAddon } from '../vendor/fit/lib/addon-fit.mjs';
import { h, btn, toast } from './dom.js';
import { t } from './i18n.js';
import { VmNet } from './vmnet.js';
import { loadFiles, saveFiles, dropFiles } from './vmfiles.js';

const box = new Map(), file = async (n, tell) => { const r = await fetch(new URL('../vm/' + n, import.meta.url)); if (!r.ok) throw new Error(n); const b = await r.arrayBuffer(); tell(); return { buffer: b }; }, LIMIT = 2, keyOf = n => `${(/lab\/([\w-]+)/.exec(location.hash) || [])[1] || 'lab'}/${n.id}`;
/** One Linux belongs to one device and keeps running while its window is closed */
class Linux {
  constructor(sim, n, redraw) {
    Object.assign(this, { key: keyOf(n), id: n.id, state: 'load', done: 0, redraw }); this.term = new Terminal({ fontFamily: 'ui-monospace, "Cascadia Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace', fontSize: 14, scrollback: 3000, cursorBlink: true, cols: 80, rows: 24, theme: { background: '#0d1716', foreground: '#e3ece9', cursor: '#ffb199', selectionBackground: '#2f5f59' } }); this.fit = new FitAddon(); this.term.loadAddon(this.fit); this.el = h('div', { class: 'vmterm' }); this.boot(sim, n).catch(e => { console.error(e); this.state = 'fail'; redraw(); });
  }
  async boot(sim, n) {
    const tell = () => { this.done++; this.redraw(); }, [m, bios, vga, kernel, initrd] = await Promise.all([import('../vendor/v86/build/libv86.mjs'), file('seabios.bin', tell), file('vgabios.bin', tell), file('vmlinuz', tell), file('initrd', tell)]); if (this.state === 'off') return;
    this.state = 'on'; this.redraw(); this.show(); const e = this.vm = new m.V86({ wasm_path: new URL('../vendor/v86/build/v86.wasm', import.meta.url).href, memory_size: 128 << 20, vga_memory_size: 2 << 20, bios, vga_bios: vga, bzimage: kernel, initrd, cmdline: `console=ttyS0 quiet tsc=reliable random.trust_cpu=on host=${n.name.replace(/[^\w-]/g, '') || 'linux'} size=${this.term.cols}x${this.term.rows}`, autostart: true, disable_keyboard: true, disable_mouse: true, disable_speaker: true, net_device: { type: 'ne2k' } });
    const net = this.net = new VmNet(sim, this.id, f => e.bus.send('net0-receive', f), () => sim.onState(), { load: () => loadFiles(this.key), save: b => { this.saved = Date.now(); saveFiles(this.key, b); } }); e.add_listener('net0-send', f => { try { net.frame(f); } catch (x) { console.error(x); } }); e.add_listener('serial0-output-byte', b => { (this.buf ||= []).push(b); this.wait ||= requestAnimationFrame(() => { this.term.write(Uint8Array.from(this.buf)); this.buf = []; this.wait = 0; }); }); this.term.onData(d => { e.serial0_send(d); });
  }
  show() { if (!this.opened && this.el.isConnected && this.el.offsetWidth) { this.term.open(this.el); this.opened = true; try { this.fit.fit(); } catch { /* not laid out yet */ } this.term.focus(); } }
  /** Turns the Linux off once the script inside has had time to save the files */
  async shut() { if (this.state !== 'on') return this.off(); this.state = 'save'; this.redraw(); const from = this.net.ticks; for (let k = 0; k < 40 && this.net.ticks < from + 2; k++) await new Promise(r => setTimeout(r, 200)); if (this.state === 'save') this.off(); }
  off() { this.state = 'off'; if (this.net) this.net.stop(); box.delete(this.id); if (this.vm) this.vm.destroy(); this.term.dispose(); }
}
export const stopAll = () => { for (const x of [...box.values()]) x.off(); };
/** The window of the real Linux */
export function vm(desk, w, n) {
  const redraw = () => { if (desk.wins.get(w.id) === w && w.app === 'vm') desk.draw(w); }, x = box.get(n.id), full = !x && box.size >= LIMIT; if (!x || x.state === 'fail') return [h('p', {}, t('vm.text')), h('p', { class: 'muted' }, t('vm.size'), ' ', h('a', { href: new URL('../vm/LICENSES.txt', import.meta.url).href, target: '_blank', rel: 'noopener' }, t('vm.src'))), x && h('p', { class: 'form-error' }, t('vm.fail')), full && h('p', { class: 'form-error' }, t('vm.full')), h('p', {}, btn(t('vm.start'), () => { if (x) x.off(); box.set(n.id, new Linux(desk.sim, n, redraw)); redraw(); }, { ic: 'play', kind: 'primary', disabled: full }), ' ', btn(t('vm.wipe'), async () => { await dropFiles(keyOf(n)); toast(t('vm.wiped')); }, { ic: 'trash' }))];
  if (x.state === 'load') return [h('p', { role: 'status' }, h('i', { class: 'spin' }), ' ', t('vm.load', { n: x.done, all: 4 }))]; if (x.state === 'save') return [h('p', { role: 'status' }, h('i', { class: 'spin' }), ' ', t('vm.save'))]; setTimeout(() => x.show()); return [x.el, h('div', { class: 'row vmbar' }, btn(t('vm.stop'), async () => { await x.shut(); redraw(); }, { ic: 'stop' }), h('span', { class: 'muted' }, t('vm.note')))];
}
