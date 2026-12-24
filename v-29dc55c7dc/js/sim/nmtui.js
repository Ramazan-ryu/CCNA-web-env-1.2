/** nmtui: the text menus Linux administrators use for network settings. Draws with terminal escape codes. */
import { IP } from './engine.js';
const BG = '\x1b[0;44m', BOX = '\x1b[0;30;47m', HOT = '\x1b[0;97;41m', FLD = '\x1b[0;97;46m';
export class Nmtui {
  constructor(shell) { this.s = shell; this.size = () => [80, 14]; this.menu(); }
  menu() { this.page = 'menu'; this.title = 'NetworkManager TUI'; this.msg = ''; this.at = 0; this.rows = [['Edit a connection', () => this.pick()], ['Activate a connection', () => this.active()], ['Quit', () => { this.done = true; }]].map(([label, go]) => ({ label, go })); }
  pick() { const c = this.s.cards; if (c.length < 2) return this.edit(); this.page = 'pick'; this.title = 'Edit a connection'; this.at = 0; this.rows = [...c.map(x => ({ label: x.lin, go: () => { this.s.nic = x.n; this.edit(); } })), { label: '<Back>', go: () => this.menu() }]; }
  active() { this.page = 'active'; this.title = 'Activate a connection'; this.rows = [...this.s.cards.map(({ i, n, lin }) => ({ label: `${i.shutdown ? ' ' : '*'} ${lin}  <${i.shutdown ? 'Activate' : 'Deactivate'}>  ${i.shutdown ? 'off' : i.up ? 'connected' : 'no link'}`, go: () => { this.s.nic = n; i.shutdown = !i.shutdown; this.s.net.changed(); if (!i.shutdown && this.s.auto(i)) this.s.dhcp(); this.active(); } })), { label: '<Back>', go: () => this.menu() }]; this.at = Math.min(this.at, this.rows.length - 1); }
  edit() {
    const h = this.s.d.host, i = this.s.i, manual = !this.s.auto(); this.page = 'edit'; this.title = 'Edit connection: eth' + (this.s.nic || 0); this.at = 0; this.msg = ''; this.v = { mode: manual ? 'Manual' : 'Automatic', ip: manual && i.ip ? `${i.ip}/${i.len}` : '', gw: manual && h.gw || '', dns: manual && h.dns || '' };
    this.rows = [{ label: 'IPv4', key: 'mode', go: () => { this.v.mode = this.v.mode === 'Manual' ? 'Automatic' : 'Manual'; } }, { label: 'Address', key: 'ip', text: true }, { label: 'Gateway', key: 'gw', text: true }, { label: 'DNS server', key: 'dns', text: true }, { label: '<Cancel>', go: () => this.menu() }, { label: '<OK>', go: () => this.save() }];
  }
  save() {
    const v = this.v, h = this.s.d.host; if (v.mode === 'Automatic') { this.msg = this.s.dhcp() ? 'Saved. Address: ' + this.s.i.ip : 'Saved. No DHCP server answered.'; this.back(); return; }
    const [ip, l] = v.ip.split('/'), len = l === undefined ? 24 : +l; if (!IP.isV4(ip) || !(len >= 1 && len <= 32)) { this.msg = 'Address must look like 192.168.1.10/24'; this.at = 1; return; } if (v.gw && (!IP.isV4(v.gw) || !IP.inNet(v.gw, ip, len))) { this.msg = 'Gateway must be in the same subnet'; this.at = 2; return; } if (v.dns && !IP.isV4(v.dns)) { this.msg = 'DNS server must be an address'; this.at = 3; return; }
    this.s.set(ip, len); if (v.gw || !this.s.nic) h.gw = v.gw || null; if (v.dns || !this.s.nic) h.dns = v.dns || null; this.s.net.changed(); this.msg = 'Saved.'; this.back();
  }
  back() { const m = this.msg; this.menu(); this.msg = m; }
  key(k) {
    const r = this.rows[this.at], n = this.rows.length; if (k === '\x1b[A' || k === '\x1b[Z') this.at = (this.at + n - 1) % n; else if (k === '\x1b[B' || k === '\t') this.at = (this.at + 1) % n; else if (k === '\x1b') this.page === 'menu' ? this.done = true : this.menu(); else if (k === '\x03') this.done = true;
    else if (k === '\r' || (k === ' ' && !r.text)) { if (r.go) { this.msg = ''; r.go(); } else this.at = (this.at + 1) % n; } else if (r.text && (k === '\x7f' || k === '\b')) this.v[r.key] = this.v[r.key].slice(0, -1); else if (r.text && /^[\d./]+$/.test(k)) this.v[r.key] = (this.v[r.key] + k).slice(0, 18);
  }
  /** The whole screen as text */
  draw() {
    const [cols, rows] = this.size(), w = Math.max(34, Math.min(58, cols - 4)), left = Math.max(1, Math.floor((cols - w) / 2)), top = Math.max(1, Math.floor((rows - this.rows.length - 4) / 2) + 1), out = [`\x1b[?25l${BG}\x1b[2J`]; let y = top; const line = (s, c = BOX) => out.push(`\x1b[${y++};${left}H${BOX} ${c}${s.slice(0, w - 2).padEnd(w - 2)}${BOX} `);
    line('-- ' + this.title + ' ' + '-'.repeat(Math.max(0, w - 7 - this.title.length))); line('');
    this.rows.forEach((r, i) => { const on = i === this.at; if (!r.key) return line(r.label, on ? HOT : BOX); const v = r.text ? (this.v.mode === 'Manual' ? this.v[r.key] + (on ? '_' : '') : '(from DHCP)').padEnd(22) : `<${this.v[r.key]}>`; out.push(`\x1b[${y++};${left}H${BOX}  ${r.label.padEnd(12)}${on ? HOT : r.text ? FLD : BOX}${v}${BOX}${' '.repeat(Math.max(0, w - 14 - v.length))}`); });
    line(''); line(this.msg || 'Arrows or Tab: move   Enter: select   Esc: back'); return out.join('') + '\x1b[0m';
  }
}
