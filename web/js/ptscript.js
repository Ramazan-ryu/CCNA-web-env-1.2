/**
 * Cisco Packet Tracer, both ways, without touching the .pkt file itself. Packet Tracer builds, opens and saves its own files;
 * labs travel as code for the free PTBuilder extension (github.com/kimmknight/PTBuilder), which can run such code and export it.
 */
import { FormatError, PT_THINGS, empty, namer, newId } from './formats.js';
import { simPorts, airLinks, HOST, AIR } from './sim/sim.js';
import { IP } from './sim/engine.js';

/* ---------- to Packet Tracer ---------- */
const S = JSON.stringify, seq = (n, f) => Array.from({ length: n }, (_, i) => f(i)), FA = n => seq(n, i => 'FastEthernet0/' + (i + 1)), SWITCH = [...FA(24), 'GigabitEthernet0/1', 'GigabitEthernet0/2'];
const PHY = /(?:TenGigabitEthernet|GigabitEthernet|FastEthernet|Ethernet|Serial)\d+(?:\/\d+)+/g;
/** Configuration text as commands to type, one block after another. "show run" leaves out "no shutdown", so it is added. */
function commands(o, map, router, l3) {
  const out = []; let open = null, body = []; const close = () => {
    if (!open) return; const m = /^interface (\S+)/.exec(open), loop = m && /^(Loopback|Port-channel)/.test(m[1]);
    if (m && !loop && !body.includes('shutdown') && body.length && (router || /^Vlan/.test(m[1]))) body.push('no shutdown'); if (m && router) body = body.filter(l => l !== 'shutdown'); if (body.length || !m) out.push(open, ...body, 'exit'); open = null; body = [];
  };
  let banner = null; for (const raw of String(o.config || '').split(/\r?\n/)) {
    if (banner) { const i = raw.indexOf('^C'); banner.push(i < 0 ? raw : raw.slice(0, i)); if (i >= 0) { out.push(`banner motd #${banner.join(' ').replace(/#/g, '').trim()}#`); banner = null; } continue; }
    const l = raw.trim(); if (!l || l === '!' || l === 'end' || l === 'no shutdown' || /^(no ip address|Building|Current|version )/.test(l)) continue; const b = /^banner motd \^C(.*)$/.exec(l); if (b) { close(); if (b[1].includes('^C')) out.push(`banner motd #${b[1].split('^C')[0].replace(/#/g, '')}#`); else banner = [b[1]]; continue; }
    let gone = false; const c = l.replace(PHY, p => map.get(p) || (gone = true, p)).replace(/^crypto key generate rsa(?: general-keys)?( modulus)/, 'crypto key generate rsa general-keys$1'); if (/^\s/.test(raw)) { if (open && !gone) { if (l3 && c === 'switchport mode trunk' && !body.some(b => /encapsulation/.test(b))) body.push('switchport trunk encapsulation dot1q'); body.push(c); } continue; }
    close(); if (gone) { continue; } if (/^(interface|router|line|vlan \d|ip dhcp pool|ip access-list|ipv6 router|telephony-service|ephone)\b/.test(c)) open = c; else out.push(c);
  }
  close(); for (const [i, l] of out.entries()) if (/^(description|remark|banner)/.test(l)) out[i] = l.replace(/[^\x20-\x7e]/g, '?');
  return /^auto assign/m.test(out.join('\n')) ? out.join('\n').replace(/^ephone \d+\n(?:.*\n)*?exit\n?/gm, '').split('\n').filter(Boolean) : out; // phones get other MAC addresses there and register again
}
/** @returns { code, notes }: notes lists what has to be done by hand in Packet Tracer */
export function toScript({ topology: t }) {
  const dev = [], mod = [], link = [], conf = [], notes = [], all = [...t.nodes, ...t.nets], x0 = Math.min(0, ...all.map(o => o.x)) - 100, y0 = Math.min(0, ...all.map(o => o.y)) - 100, port = new Map(), group = new Map(), place = (o, model) => dev.push(`addDevice(${S(o.name)}, ${S(model)}, ${Math.round(o.x - x0)}, ${Math.round(o.y - y0)});`);
  const taken = new Set(t.nodes.map(n => n.name.toLowerCase())), ends = id => t.links.filter(l => [l.a, l.b].some(e => (e.node ?? e.net) === id));
  const air = new Map(airLinks(t));
  for (const n of t.nodes) {
    const s = n.sim || {}, key = (kind, id) => `${n.id}|${kind}|${id}`;
    if (n.role === 'ap') { place(n, 'AccessPoint-PT'); group.set(n.id, 'switch'); port.set(key('ethernet', 0), 'Port 0'); notes.push(`${n.name}: ${s.mode === 'wlc' ? 'WLC' : `Wi-Fi "${s.ssid || ''}"`}`); continue; }
    if (n.role === 'wlc') { place(n, 'WLC-2504'); group.set(n.id, 'host'); port.set(key('ethernet', 0), 'GigabitEthernet1'); notes.push(`${n.name}: ${s.ip || ''} ${((s.wlc || {}).wlans || []).map(w => `WLAN "${w.ssid}"`).join(', ')}`); continue; }
    if (AIR(n.role) && (air.has(n.id) || (s.wifi || {}).ssid)) notes.push(`${n.name}: Wi-Fi "${(s.wifi || {}).ssid || ''}"`);
    if (n.role === 'ipphone') { place(n, '7960'); group.set(n.id, 'phone'); port.set(key('ethernet', 0), 'Switch'); port.set(key('ethernet', 1), 'PC'); continue; }
    if (n.role === 'printer') { place(n, 'Printer-PT'); group.set(n.id, 'host'); port.set(key('ethernet', 0), 'FastEthernet0'); if (IP.isV4(s.ip)) notes.push(`${n.name}: ${s.ip}/${s.len}`); continue; }
    if (n.role === 'phone' || n.role === 'iot') { place(n, s.model || (n.role === 'phone' ? n.look === 'tablet' ? 'TabletPC-PT' : 'SMARTPHONE-PT' : PT_THINGS[(s.thing || {}).type] || 'Light')); continue; }
    if (HOST(n.role)) {
      place(n, s.model || ({ server: 'Server-PT', laptop: 'Laptop-PT' }[n.role] || 'PC-PT')); group.set(n.id, 'host'); ends(n.id).filter(l => l.kind === 'ethernet').forEach((l, i) => { const e = l.a.node === n.id ? l.a : l.b; if (!i) port.set(key(l.kind, e.port), 'FastEthernet0'); });
      if (s.mode === 'dhcp') conf.push(`configurePcIp(${S(n.name)}, true);`); else if (IP.isV4(s.ip)) conf.push(`configurePcIp(${S(n.name)}, false, ${S(s.ip)}, ${S(IP.mask(s.len))}${s.gw || s.dns ? ', ' + S(s.gw || '') : ''}${s.dns ? ', ' + S(s.dns) : ''});`); if ((s.dot1x || {}).on) notes.push(`${n.name}: 802.1X ${s.dot1x.user}`); if (s.ip6) conf.push(`configurePcIpv6(${S(n.name)}, false, ${S(s.ip6)}, ${s.len6 || 64}${s.gw6 ? ', ' + S(s.gw6) : ''});`);
      const v = s.svc || {}; for (const k of ['tftp', 'syslog', 'mail', 'aaa']) if (v[k]) notes.push(`${n.name}: ${k.toUpperCase()}`); if (v.dhcp) notes.push(`${n.name}: DHCP`); if (v.dns) notes.push(`${n.name}: DNS${(s.records || []).map(r => ` ${r.name}=${r.ip}`).join(',')}`); continue;
    }
    if (s.asa) { const from = simPorts(n, t.links).filter(p => p.kind === 'ethernet'); place(n, /^55/.test(s.model || '') ? s.model : '5506-X'); group.set(n.id, 'host'); from.forEach((p, i) => { const own = /^55/.test(s.model || ''); if (own || i < 8) port.set(key('ethernet', p.id), own ? p.name : 'GigabitEthernet1/' + (i + 1)); }); const text = asaText(n.config, new Map(from.map(p => [p.name, port.get(key('ethernet', p.id))]))); if (text.length) { conf.push(`configureAsaDevice(${S(n.name)}, ${S(text.join('\n'))});`); notes.push(`${n.name}: show running-config (ASA)`); } continue; }
    const sw = n.role === 'switch', from = simPorts(n, t.links), map = new Map(), used = new Set(ends(n.id).map(l => { const e = l.a.node === n.id ? l.a : l.b; return l.kind + e.port; })), cfg = n.config || `hostname ${n.name}`, l3 = sw && ((s.layer === 3) || /^3560/.test(s.model || '') || /^ip routing$/m.test(cfg) || /^\s+no switchport$/m.test(cfg)); let model;
    if (s.model) { model = s.model; for (const [slot, m] of s.modules || []) mod.push(`addModule(${S(n.name)}, ${S(slot)}, ${S(m)});`); for (const p of from) map.set(p.name, p.name); }
    else if (sw) { model = l3 ? '3560-24PS' : '2960-24TT'; const eth = from.filter(p => p.kind === 'ethernet'); const busy = p => used.has(p.kind + p.id); eth.forEach((p, i) => { if (SWITCH[i]) map.set(p.name, SWITCH[i]); }); for (const p of eth.slice(26).filter(busy)) { const o = eth.slice(0, 26).reverse().find(q => map.has(q.name) && !busy(q) && !new RegExp(`^interface ${q.name}\\n `, 'm').test(cfg)); if (o) { map.set(p.name, map.get(o.name)); map.delete(o.name); notes.push(`${n.name}: ${p.name} > ${map.get(p.name)}`); } } }
    else {
      model = '2911'; let slot = 0, free = ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'], ser = [];
      for (const p of from) { // three built-in ports, then one expansion card per extra port that is really used
        const need = used.has(p.kind + p.id) || new RegExp(`^interface ${p.name}(\\.\\d+)?\\n(?! (no ip address\\n )?shutdown)`, 'm').test(cfg); if (p.kind === 'serial') { if (!need) continue; if (!ser.length && slot < 4) { mod.push(`addModule(${S(n.name)}, "0/${slot}", "HWIC-2T");`); ser = [`Serial0/${slot}/0`, `Serial0/${slot}/1`]; slot++; } if (ser.length) map.set(p.name, ser.shift()); continue; }
        if (free.length) map.set(p.name, free.shift()); else if (need && slot < 4) { mod.push(`addModule(${S(n.name)}, "0/${slot}", "HWIC-1GE-SFP");`, `addModule(${S(n.name)}, "0/${slot}/0", "GLC-TE");`); map.set(p.name, `GigabitEthernet0/${slot}/0`); slot++; }
      }
    }
    place(n, model); group.set(n.id, sw ? 'switch' : 'host'); for (const p of from) if (map.has(p.name)) port.set(key(p.kind, p.id), map.get(p.name));
    const c = commands({ config: cfg }, map, !sw, l3); if (c.length) conf.push(`configureIosDevice(${S(n.name)}, ${S(['enable', 'configure terminal', ...c, 'end'].join('\n'))});`); // a firewall is configured like a router here
  }
  const netName = new Map(), next = new Map(); for (const o of t.nets) { let b = o.name, i = 2; while (taken.has(b.toLowerCase())) b = `${o.name}-${i++}`; taken.add(b.toLowerCase()); netName.set(o.id, b); next.set(o.id, 0); group.set(o.id, 'switch'); place({ ...o, name: b }, '2960-24TT'); }
  for (const l of t.links) {
    const end = e => { if (e.net !== undefined) { const i = next.get(e.net); next.set(e.net, i + 1); return SWITCH[i] && [netName.get(e.net), SWITCH[i]]; } const p = port.get(`${e.node}|${l.kind}|${e.port}`), n = t.nodes.find(n => n.id === e.node); return p && [n.name, p]; }, a = end(l.a), b = end(l.b), who = e => (t.nodes.find(n => n.id === e.node) || t.nets.find(n => n.id === e.net)).name;
    if (l.kind === 'console') { const nm = e => t.nodes.find(n => n.id === e.node), o = e => [nm(e).name, HOST(nm(e).role) ? 'RS 232' : 'Console']; link.push(`addLink(${[...o(l.a), ...o(l.b)].map(S).join(', ')}, "console");`); continue; }
    if (l.cable === 'fiber') notes.push(`${who(l.a)} - ${who(l.b)}: fiber`);
    if (!a || !b) { notes.push(`${who(l.a)} - ${who(l.b)}`); continue; } const g = e => group.get(e.node ?? e.net); link.push(`addLink(${[...a, ...b].map(S).join(', ')}, ${S(l.kind === 'serial' ? 'serial' : ['straight', 'cross'].includes(l.cable) ? l.cable : g(l.a) === g(l.b) ? 'cross' : 'straight')});`);
  }
  for (const l of t.labels) notes.push(l.text.replace(/\n/g, ' / ')); for (const n of t.nodes) if (/^ip inspect name/m.test(n.config || '')) notes.push(`${n.name}: ip inspect (2911: license boot module c2900 technology-package securityk9)`);
  /* runs inside Packet Tracer after everything else and says what is missing there */
  const want = link.map(l => JSON.parse('[' + l.slice(8, -2) + ']')), names = dev.map(l => JSON.parse('[' + l.slice(10, -2) + ']')[0]), check = `try { (function () { var bad = []; ${S(names)}.forEach(function (n) { if (!ipc.network().getDevice(n)) bad.push(n); }); ${S(want.map(l => l.slice(0, 4)))}.forEach(function (l) { var d = ipc.network().getDevice(l[0]), p = d && d.getPort(l[1]); if (!p || !p.getLink()) bad.push(l[0] + " " + l[1] + " - " + l[2] + " " + l[3]); }); ipc.appWindow().showMessageBox("CCNA Web Lab", bad.length ? "Missing: " + bad.join("; ") : "OK: ${names.length} devices, ${want.length} cables", "", 3, 0x00000400, 0x00000400, 0x00000400); })(); } catch (e) { }`;
  return { code: [...dev, ...mod, ...link, ...(conf.some(c => c.startsWith('configureAsa')) ? [ASA_FN] : []), ...conf, check].join('\n') + '\n', notes };
}

/* ---------- from Packet Tracer ---------- */
const MODELS = { 1841: ['FastEthernet0/0', 'FastEthernet0/1'], 1941: ['GigabitEthernet0/0', 'GigabitEthernet0/1'], 2811: ['FastEthernet0/0', 'FastEthernet0/1'], 2901: ['GigabitEthernet0/0', 'GigabitEthernet0/1'], 2911: ['GigabitEthernet0/0', 'GigabitEthernet0/1', 'GigabitEthernet0/2'], '2620XM': ['FastEthernet0/0'], '2621XM': ['FastEthernet0/0', 'FastEthernet0/1'], ISR4321: ['GigabitEthernet0/0/0', 'GigabitEthernet0/0/1'], ISR4331: ['GigabitEthernet0/0/0', 'GigabitEthernet0/0/1', 'GigabitEthernet0/0/2'], '2950-24': FA(24), '2950T-24': SWITCH, '2960-24TT': SWITCH, '3560-24PS': SWITCH, '3650-24PS': seq(24, i => 'GigabitEthernet1/0/' + (i + 1)) };
const roleOf = m => /^WLC-/.test(m) ? 'wlc' : /^(1841|1941|26\d\dXM|2811|2901|2911|819|829|CGR|ISR|Router-PT)/.test(m) ? 'router' : /^(29[56]0|3560|3650|IE-|Switch-PT)/.test(m) ? 'switch' : /^(5505|5506)/.test(m) ? 'firewall' : /^Server-PT/.test(m) ? 'server' : /^Printer-PT/.test(m) ? 'printer' : /^(PC-PT|WiredEndDevice)/.test(m) ? 'pc' : /^Laptop-PT/.test(m) ? 'laptop' : /^(SMARTPHONE-PT|TabletPC-PT|WirelessEndDevice)/.test(m) ? 'phone' : m === '7960' ? 'ipphone' : /^AccessPoint-PT/.test(m) ? 'ap' : Object.values(PT_THINGS).includes(m) ? 'iot' : /^(Hub-PT|Bridge-PT|Repeater-PT|Cloud-PT)/.test(m) ? 'net' : null;
/** The extension only knows IOS devices. This types the lines into an ASA, where the enable password is empty and the first visit to the configuration may ask a question. */
const ASA_FN = 'function configureAsaDevice(n, c) { var d = ipc.network().getDevice(n); if (!d) return; try { d.skipBoot(); } catch (e) { } ["enable", "", "configure terminal", "n"].concat(c.split("\\n"), ["end", "write memory"]).forEach(function (l) { try { d.enterCommand(l, ""); } catch (e) { } }); }';
const asaText = (c, names) => String(c || '').split(/\r?\n/).map(l => l.trim()).filter(l => l && l !== '!' && !/^(:|end$|ASA Version|names$|Cryptochecksum)/i.test(l)).map(l => l.replace(/^interface (GigabitEthernet\d+\/\d+)(\.\d+)?$/, (m, p, q) => names.has(p) ? `interface ${names.get(p)}${q || ''}` : ' ')).filter(l => l !== ' ');
const ASA_BLOCK = /^(interface|object(-group)? |class-map|policy-map|crypto (ipsec|ikev1) policy|tunnel-group \S+ ipsec-attributes)/i, ASA_SUB = /^(nameif|security-level|ip address|(no )?shutdown|vlan|description|host |subnet|range|nat \([\w-]+,[\w-]+\) (static|dynamic)|match|class |inspect|network-object|port-object|service-object|group-object|authentication|encryption|hash|group \d|lifetime|ikev1 pre-shared-key)/i;
export function indentAsa(text) { const out = []; let open = false; for (const raw of String(text).split(/\r?\n/)) { const l = raw.trim(); if (!l || l === '!' || /^(n|enable|conf(igure)? t(erminal)?|end|write( memory)?)$/i.test(l)) continue; if (/^exit$/i.test(l)) { open = false; continue; } if (ASA_BLOCK.test(l)) { out.push('!', l); open = true; continue; } if (open && !ASA_SUB.test(l)) { open = false; out.push('!'); } out.push(open ? ' ' + l : l); } return [...out, '!', 'end', ''].join('\n'); }
/** The extension sends commands without indentation. Puts the block structure of "show run" back. */
const BLOCK = /^(interface|router|line|vlan \d|ip dhcp pool|ip access-list|ipv6 router|telephony-service|ephone(-dn)? \d|class-map|policy-map)\b/i, TOP = /^(no )?(hostname|username|enable (secret|password)|service|ip (route|routing|nat (inside|outside) source|nat pool|dhcp excluded|domain|classless|flow|cef|name-server|ssh|default-gateway|forward-protocol|http)|ipv6 (route|unicast|cef)|access-list|banner|spanning-tree (mode|extend|vlan|portfast default)|cdp run|lldp run|snmp-server|logging (host|trap|buffered|\d)|ntp|license|boot|aaa|vtp|crypto|clock)\b/i;
export function indent(text) {
  const out = []; let open = false, mark = null; for (const raw of String(text).split(/\r?\n/)) {
    if (mark) { out.push(raw); if (raw.includes(mark)) mark = null; continue; } const l = raw.trim(); if (!l || l === '!' || /^(enable|conf(igure)? t(erminal)?|end|write( memory)?|wr|copy run\w* start\w*)$/i.test(l)) continue; if (/^exit$/i.test(l)) { open = false; continue; }
    if (BLOCK.test(l)) { out.push('!', l); open = true; continue; } const top = !open || TOP.test(l); if (top && open) { out.push('!'); open = false; } out.push(top ? l : ' ' + l); const b = /^banner \w+ (\^C|\S)(.*)$/i.exec(l); if (b && !b[2].includes(b[1])) mark = b[1];
  }
  return [...out, '!', 'end', ''].join('\n');
}
/** Reads the code as data, call by call. Nothing in it is executed. */
export function fromScript(text) {
  const src = String(text).replace(/^\uFEFF/, '').replace(/\/\*[\s\S]*?\*\//g, ''), calls = [], lost = [], renamed = [];
  for (const m of src.matchAll(/^[ \t]*(\w+)[ \t]*\(((?:"(?:[^"\\\n]|\\.)*"|[^"\n])*)\)[ \t]*;?[ \t]*$/gm)) { let a; try { a = JSON.parse(`[${m[2].replace(/\bundefined\b/g, 'null')}]`); } catch { lost.push(m[1]); continue; } calls.push([m[1], a]); }
  const t = empty(), name = namer(), by = new Map(), skip = new Set(); if (!calls.some(c => c[0] === 'addDevice') || calls.length > 5000) throw new FormatError('IMPORT_PT_CODE');
  for (const [f, a] of calls) if (f === 'addDevice') {
    const [raw, m, x, y] = a.map(v => v ?? ''), model = String(m), role = roleOf(model); if (/^Power Distribution/.test(model)) { skip.add(String(raw)); continue; } if (!role) { lost.push(`${raw} (${model})`); skip.add(String(raw)); continue; } const at = { id: newId(), x: Math.round(+x) || 0, y: Math.round(+y) || 0 };
    if (role === 'net') { const o = { ...at, name: String(raw).slice(0, 40), type: 'bridge' }; t.nets.push(o); by.set(String(raw), { net: o }); continue; }
    const o = { ...at, name: name(raw), role, ethernet: HOST(role) ? 1 : 4, config: null }; if (o.name !== raw) renamed.push(`${raw} > ${o.name}`); t.nodes.push(o); by.set(String(raw), { node: o, model, ports: new Set(MODELS[model] || []), modules: [] });
  }
  const get = n => by.get(String(n)), sims = new Map();
  for (const [f, a] of calls) { const d = get(a[0]); if (f === 'addModule' && d && d.node) d.modules.push([String(a[1]), String(a[2])]); if (f === 'addLink') for (const [n, p] of [[a[0], a[1]], [a[2], a[3]]]) { const e = get(n); if (e && e.node && !HOST(e.node.role) && e.node.role !== 'ap' && a[4] !== 'console') e.ports.add(String(p)); } if (d && d.node && (f === 'configureAsaDevice' || (f === 'configureIosDevice' && d.node.role === 'firewall'))) { d.node.config = indentAsa(a[1]); for (const m of d.node.config.matchAll(/^interface (\S+?)(?:\.\d+)?$/gm)) if (/^(Gig|Fast|Eth)/.test(m[1])) d.ports.add(m[1]); } else if (f === 'configureIosDevice' && d && d.node) { d.node.config = indent(a[1]); if (/^ auto assign/m.test(d.node.config)) d.node.config = d.node.config.replace(/^!\nephone \d+\n(?: .*\n)*/gm, ''); if (d.node.role !== 'switch') d.node.config = d.node.config.replace(/^!\ninterface Vlan1\n(?: .*\n)*/m, ''); for (const m of d.node.config.matchAll(/^interface (\S+?)(?:\.\d+)?$/gm)) if (/^(Gig|Fast|Eth|Ser)/.test(m[1])) d.ports.add(m[1]); }
    if ((f === 'configurePcIp' || f === 'configurePcIpv6') && d && d.node && HOST(d.node.role)) { const s = sims.get(d) || { os: d.node.role === 'server' ? 'linux' : 'windows', mode: 'static' }; sims.set(d, s); const ok = v => IP.isV4(v) ? v : null; if (f === 'configurePcIp') { if (a[1] === true) s.mode = 'dhcp'; else Object.assign(s, { ip: ok(a[2]), len: IP.maskLen(String(a[3])) || 0, gw: ok(a[4]), dns: ok(a[5]) }); } else if (a[1] !== true && IP.isV6(String(a[2]))) Object.assign(s, { ip6: a[2], len6: +a[3] || 64, gw6: IP.isV6(String(a[4])) ? a[4] : null }); } }
  /* VLANs live outside the configuration that Packet Tracer exports, so they are taken from where they are used */
  const vl = new Set(); for (const n of t.nodes) for (const m of String(n.config || '').matchAll(/^ (?:switchport access vlan|encapsulation dot1q) (\d+)|^interface vlan ?(\d+)/gmi)) vl.add(+(m[1] || m[2])); vl.delete(1);
  const wired = new Set(calls.filter(c => c[0] === 'addLink' && c[1][4] !== 'console').flatMap(c => [String(c[1][0]), String(c[1][2])])); // Packet Tracer calls every new Wi-Fi network "Default"
  for (const [raw, d] of by) if (d.node) {
    const n = d.node; if (n.role === 'ap') { n.sim = { ssid: 'Default', key: '' }; continue; }
    if (HOST(n.role)) { n.sim = { os: n.role === 'server' ? 'linux' : 'windows', ...(['phone', 'ipphone', 'iot'].includes(n.role) ? { mode: 'dhcp' } : { mode: 'static' }), ...(sims.get(d) || {}), ...(AIR(n.role) && !wired.has(raw) ? { wifi: { ssid: 'Default', key: '' } } : {}), ...(n.role === 'iot' ? { thing: { type: Object.keys(PT_THINGS).find(k => PT_THINGS[k] === d.model), on: false, value: 21, server: '' } } : {}), model: d.model }; continue; }
    const ports = [...d.ports].sort((a, b) => a.localeCompare(b, 'en', { numeric: true })).slice(0, 64); n.sim = { startup: true, model: d.model, modules: d.modules, ports, ...(n.role === 'firewall' ? { asa: true } : {}) }; n.ethernet = Math.min(32, ports.filter(p => !/^Serial/.test(p)).length) || 4; d.list = ports;
    if (n.role === 'switch' && vl.size && n.config) { const own = new Set([...n.config.matchAll(/^vlan (\d+)$/gm)].map(m => +m[1])), add = [...vl].filter(v => !own.has(v)).sort((a, b) => a - b); if (add.length) n.config = n.config.replace(/!\nend\n$/, add.map(v => `!\nvlan ${v}\n`).join('') + '!\nend\n'); }
  }
  for (const [f, a] of calls) if (f === 'addLink') {
    if ([a[0], a[2]].some(n => skip.has(String(n)))) continue; if (a[4] === 'console') { const x = get(a[0]), y = get(a[2]); if (x && y && x.node && y.node && HOST(x.node.role) !== HOST(y.node.role)) t.links.push({ id: newId(), kind: 'console', cable: 'console', a: { node: x.node.id, port: 0 }, b: { node: y.node.id, port: 0 } }); else lost.push(`${a[0]} - ${a[2]}`); continue; } const kind = [a[1], a[3]].every(p => /^Serial/.test(p)) ? 'serial' : 'ethernet'; const end = (n, p) => { const e = get(n); if (!e) return null; if (e.net) return { net: e.net.id }; if (e.node.role === 'phone') return null; if (HOST(e.node.role) || e.node.role === 'ap') return { node: e.node.id, port: e.node.role === 'ipphone' && p === 'PC' ? 1 : 0 }; const i = e.list.filter(q => /^Serial/.test(q) === (kind === 'serial')).indexOf(String(p)); return i < 0 ? null : { node: e.node.id, port: kind === 'serial' ? i + e.list.filter(q => !/^Serial/.test(q)).length : i }; }, A = end(a[0], a[1]), B = end(a[2], a[3]);
    if (!A || !B || (A.net && B.net) || a[4] === 'roll' || t.links.some(l => l.kind === kind && [l.a, l.b].some(e => [A, B].some(x => x.node && x.node === e.node && x.port === e.port)))) { lost.push(`${a[0]} - ${a[2]}`); continue; } t.links.push({ id: newId(), kind, ...(['straight', 'cross', 'fiber', 'serial'].includes(a[4]) ? { cable: a[4] } : {}), a: A, b: B });
  }
  for (const [f] of calls) if (!['addDevice', 'addModule', 'addLink', 'configureIosDevice', 'configureAsaDevice', 'configurePcIp', 'configurePcIpv6'].includes(f) && !lost.includes(f)) lost.push(f); return { name: 'Packet Tracer lab', description: '', topology: t, lost, renamed };
}
