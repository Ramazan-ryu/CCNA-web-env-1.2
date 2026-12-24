/** Panels for simulated devices: power, terminal, addresses, services, interfaces and the packet list. */
import { h, btn, fill, field, select, dialog } from './dom.js';
import { t } from './i18n.js';
import { HOST, IP } from './sim/sim.js';

const DEMO = {
  router: 'enable\nconfigure terminal\ninterface g0/0\nip address 192.168.1.1 255.255.255.0\nno shutdown\nend\nshow ip interface brief', switch: 'enable\nconfigure terminal\nvlan 10\nname Staff\ninterface f0/1\nswitchport mode access\nswitchport access vlan 10\nend\nshow vlan brief',
  linux: 'ip addr add 192.168.1.10/24 dev eth0\nip route add default via 192.168.1.1\nping -c 4 192.168.1.1', windows: 'netsh interface ip set address "Ethernet0" static 192.168.1.10 255.255.255.0 192.168.1.1\nipconfig\nping 192.168.1.1',
};
const mask = v => /^\/?\d{1,2}$/.test(v) ? +v.replace('/', '') : IP.maskLen(v);
function addresses(sim, n) {
  const c = sim.state(n).sim, dev = sim.dev(n.id), nic = dev.ifs.FastEthernet0, msg = h('p', { role: 'status', class: 'form-error' }), auto = c.mode === 'dhcp', inp = (id, v, a = {}) => h('input', { id: n.id + id, value: v || '', disabled: auto || !dev.on, spellcheck: 'false', inputmode: 'decimal', onchange: () => apply(), ...a });
  const mode = select([['static', t('sim.static')], ['dhcp', t('sim.dhcp')]], c.mode, { id: n.id + 'mode', disabled: !dev.on, onchange: () => { if (mode.value === 'dhcp') { if (!sim.configure(n.id, { ...c, mode: 'dhcp' })) msg.textContent = t('sim.noDhcp'); else redraw(); } else { sim.configure(n.id, { ...c, mode: 'static', ip: nic.ip, len: nic.len, gw: dev.host.gw, dns: dev.host.dns }); redraw(); } } });
  const ip = inp('ip', nic.ip, { placeholder: '192.168.1.10' }), ms = inp('mask', nic.ip ? IP.mask(nic.len) : '', { placeholder: '255.255.255.0' }), gw = inp('gw', dev.host.gw, { placeholder: '192.168.1.1' }), dns = inp('dns', dev.host.dns), box = h('div', {});
  const web = k => h('label', { class: 'check' }, h('input', { type: 'checkbox', id: n.id + k, checked: dev.host.svc[k], disabled: !dev.on, onchange: () => apply() }), t('sim.svc.' + k)), svc = n.role === 'server' && Object.fromEntries(['http', 'dns', 'dhcp'].map(k => [k, web(k)]));
  const names = h('textarea', { id: n.id + 'rec', rows: 3, spellcheck: 'false', placeholder: 'www.lab.test 192.168.1.5', value: c.records.map(r => `${r.name} ${r.ip}`).join('\n'), onchange: () => apply() }), start = inp('pool', c.pool && c.pool.start, { placeholder: '192.168.1.100', disabled: false });
  function apply() {
    msg.textContent = ''; for (const e of [ip, gw, dns, start]) { e.value = e.value.trim(); if (e.value && !IP.isV4(e.value)) { msg.textContent = t('sim.badIp'); return e.focus(); } } if (ip.value && !ms.value.trim()) ms.value = '255.255.255.0'; const len = ip.value ? mask(ms.value.trim()) : 0; if (ip.value && !(len >= 1 && len <= 32)) { msg.textContent = t('sim.badMask'); return ms.focus(); } if (gw.value && (!ip.value || !IP.inNet(gw.value, ip.value, len))) { msg.textContent = t('sim.badGw'); return; }
    const on = k => svc[k].querySelector('input').checked; sim.configure(n.id, { ...c, mode: mode.value, ip: ip.value || null, len, gw: gw.value || null, dns: dns.value || null, ...(svc ? { svc: { http: on('http'), dns: on('dns'), dhcp: on('dhcp') }, records: names.value.split('\n').map(l => l.trim().split(/\s+/)).filter(r => r.length === 2 && IP.isV4(r[1])).map(([name, ip]) => ({ name, ip })), pool: start.value ? { start: start.value, max: 100 } : null } : {}) }); if (svc) show();
  }
  const show = () => { if (svc) { names.parentElement.hidden = !svc.dns.querySelector('input').checked; start.parentElement.hidden = !svc.dhcp.querySelector('input').checked; } }, redraw = () => { const f = document.activeElement && document.activeElement.id; box.replaceWith(addresses(sim, n)); if (f) document.getElementById(f)?.focus(); };
  fill(box, h('h3', {}, t('sim.ipSettings')), field(t('sim.mode'), mode), h('div', { class: 'two' }, field(t('sim.ip'), ip), field(t('sim.mask'), ms), field(t('sim.gw'), gw), field(t('sim.dns'), dns)), msg, svc && h('fieldset', { class: 'svc' }, h('legend', {}, t('sim.services')), svc.http, svc.dns, field(t('sim.records'), names), svc.dhcp, field(t('sim.pool'), start))); show(); return box;
}
export function devicePanel(sim, n, { open, power, os, on }) {
  if (!sim.dev(n.id)) return null; const host = HOST(n.role), sys = host ? (n.sim && n.sim.os) || 'linux' : n.role === 'switch' ? 'switch' : 'router', bad = sim.warned.get(n.id);
  return h('div', { class: 'simdev' }, h('div', { class: 'row' }, btn(t('sim.open'), open, { ic: 'terminal', kind: 'primary', disabled: !on }), on ? btn(t('node.stop'), () => power(false), { ic: 'stop' }) : btn(t('node.start'), () => power(true), { ic: 'play' })),
    n.role === 'firewall' && h('p', { class: 'muted' }, t('sim.firewall')), host && field(t('sim.os'), select([['linux', 'Linux'], ['windows', 'Windows']], sys, { id: n.id + 'os', onchange: e => os(e.target.value) })), host && addresses(sim, n),
    bad && h('p', { class: 'muted' }, t('sim.unknown', { list: bad.slice(0, 6).join('; ') + (bad.length > 6 ? ' …' : '') })),
    h('details', {}, h('summary', {}, t('sim.examples')), h('pre', { class: 'demo', tabindex: 0 }, DEMO[sys])),
    !host && h('details', {}, h('summary', {}, t('sim.ports')), h('ul', { class: 'ports' }, sim.ports(n.id).map(p => h('li', {}, h('b', {}, p.short), h('span', {}, p.ip && p.ip + ', ', t('sim.' + p.state)))))), !host && h('details', {}, h('summary', {}, t('sim.config')), h('pre', { class: 'demo', tabindex: 0 }, sim.config(n.id))));
}
export function packetBox(sim) {
  const body = h('div', {}), draw = () => { const l = sim.packets().reverse(); fill(body, h('p', {}, t('sim.packetsText')), l.length ? h('div', { class: 'scroll' }, h('table', { class: 'packets' }, h('thead', {}, h('tr', {}, ['from', 'to', 'what'].map(k => h('th', {}, t('sim.col.' + k))))), h('tbody', {}, l.map(p => h('tr', { class: p.drop ? 'drop' : '' }, h('td', {}, p.from), h('td', {}, p.to), h('td', {}, [p.proto, p.src && `${p.src} > ${p.dst}`, p.info, p.vlan && `VLAN ${p.vlan}`].filter(Boolean).join(', '))))))) : h('p', { class: 'muted' }, t('sim.none'))); };
  draw(); dialog(t('sim.packets'), body, [{ label: t('sim.refresh'), run: () => { draw(); return false; } }, { label: t('close'), main: true }], 'wide');
}
