import { h, s, api, btn, icon, paths, fill, uid, field, select, toast, oops, run, dialog, confirmBox, menu, save, STATIC } from './dom.js';
import { t, errText, when, has } from './i18n.js';
import { ConsoleDock } from './console.js';

export const ROLES = ['router', 'switch', 'firewall', 'server', 'pc'];
const R = 26, copy = o => JSON.parse(JSON.stringify(o)), LIVE = ['running', 'starting', 'stopping'];

export async function openEditor(root, id, { user, go }) {
  const lab = await api('GET', '/labs/' + id), ro = lab.level === 'view', owner = lab.level === 'owner';
  let T = lab.topology, rev = lab.rev, sel = new Set(), wire = null, vb = { x: 0, y: 0, k: 1 }, live = { lab: lab.eve ? 'unknown' : 'local', nodes: {} }, issues = [], tpl = null, tplErr = null, nettypes = null, drift = null, busy = '', gone = false, dirty = false, saving = null, timer = null, undo = [], redo = [], filter = '';
  const node = i => T.nodes.find(n => n.id === i), any = i => node(i) || T.nets.find(n => n.id === i) || T.links.find(n => n.id === i) || T.labels.find(n => n.id === i);
  const st = i => (live.nodes[i] || {}).state || (lab.eve ? 'unknown' : 'notdeployed');

  /* ---------- saving ---------- */
  const mark = m => { fill(saved, m); };
  function changed(before, soft) { if (before) { undo.push(before); if (undo.length > 80) undo.shift(); redo = []; } dirty = true; if (lab.eve) lab.eve.synced = false; clearTimeout(timer); timer = setTimeout(() => flush().catch(oops), 700); mark(t('ed.saving')); if (soft) { drawCanvas(); drawTools(); } else draw(); }
  function edit(fn, soft) { if (ro || busy) return; const b = copy(T); fn(); changed(b, soft); }
  async function flush() {
    clearTimeout(timer); while (saving) await saving; if (!dirty || gone && !dirty) return; dirty = false; const body = { rev, topology: T, name: lab.name, description: lab.description };
    saving = api('PUT', '/labs/' + id, body); try { rev = (await saving).rev; if (!dirty) mark(t('ed.saved')); } catch (e) { dirty = e.code === 'OFFLINE'; mark(t('ed.unsaved')); if (e.code === 'LAB_CONFLICT') conflict(); else throw e; } finally { saving = null; }
  }
  function conflict() { dialog(t('ed.conflict'), h('p', {}, t('ed.conflictText')), [{ label: t('ed.keepCopy'), run: async () => { const r = await api('POST', '/labs', { name: (lab.name.slice(0, 70) + ' (2)'), topology: T }); go('lab/' + r.id); } }, { label: t('ed.loadNewer'), main: true, run: () => go('lab/' + id, true) }]); }
  const leave = e => { if (dirty) { flush().catch(() => {}); e.preventDefault(); } };
  function step(from, to) { if (ro || busy || !from.length) return; to.push(copy(T)); T = from.pop(); sel = new Set([...sel].filter(any)); changed(null); }

  /* ---------- ports ---------- */
  const names = i => ((lab.eve && lab.eve.ifs) || {})[i] || {};
  function portList(n, kind) {
    const known = names(n.id)[kind]; let ids = [];
    if (n.type === 'iol') { const e = n.ethernet ?? 1, a = kind === 'serial' ? e : 0, b = kind === 'serial' ? e + (n.serial || 0) : e; for (let g = a; g < b; g++) for (let p = 0; p < 4; p++) ids.push(g + p * 16); } else if (n.type === 'dynamips') ids = known ? Object.keys(known).map(Number) : kind === 'serial' ? [] : [0, 1]; else if (kind !== 'serial') for (let i = 0; i < (n.type === 'vpcs' ? 1 : n.ethernet ?? 4); i++) ids.push(i);
    return ids.map(p => [p, portName(n, kind, p)]);
  }
  const portName = (n, kind, p) => (names(n.id)[kind] || {})[p] || (n.type === 'iol' ? `${kind === 'serial' ? 's' : 'e'}${p % 16}/${p >> 4}` : t('ed.portN', { n: p + 1 }));
  const taken = (nid, kind, p, but) => T.links.some(l => l.id !== but && l.kind === kind && [l.a, l.b].some(e => e.node === nid && e.port === p));
  const free = (n, kind) => (portList(n, kind).find(([p]) => !taken(n.id, kind, p)) || [null])[0];

  /* ---------- canvas ---------- */
  const world = s('g', {}), svg = s('svg', { class: 'canvas', tabindex: ro ? null : 0, role: 'group', 'aria-label': t('ed.canvas') }, s('defs', {}, s('pattern', { id: 'dots', width: 24, height: 24, patternUnits: 'userSpaceOnUse' }, s('circle', { cx: 1.2, cy: 1.2, r: 1.2, class: 'gdot' }))), s('rect', { class: 'grid', fill: 'url(#dots)', width: '100%', height: '100%' }), world);
  const pt = e => { const r = svg.getBoundingClientRect(); return { x: (e.clientX - r.left - vb.x) / vb.k, y: (e.clientY - r.top - vb.y) / vb.k }; };
  const view = () => { world.setAttribute('transform', `translate(${vb.x} ${vb.y}) scale(${vb.k})`); const p = svg.querySelector('#dots'); p.setAttribute('patternTransform', `translate(${vb.x} ${vb.y}) scale(${vb.k})`); };
  function zoom(f, cx = svg.clientWidth / 2, cy = svg.clientHeight / 2) { const k = Math.min(3, Math.max(.2, vb.k * f)); vb.x = cx - (cx - vb.x) * k / vb.k; vb.y = cy - (cy - vb.y) * k / vb.k; vb.k = k; view(); }
  function fit() { const a = [...T.nodes, ...T.nets, ...T.labels]; if (!a.length) { vb = { x: svg.clientWidth / 2, y: svg.clientHeight / 2, k: 1 }; return view(); } const x0 = Math.min(...a.map(o => o.x)) - 70, x1 = Math.max(...a.map(o => o.x)) + 70, y0 = Math.min(...a.map(o => o.y)) - 60, y1 = Math.max(...a.map(o => o.y)) + 80, k = Math.min(1.4, svg.clientWidth / (x1 - x0), svg.clientHeight / (y1 - y0)); vb = { k, x: (svg.clientWidth - (x0 + x1) * k) / 2, y: (svg.clientHeight - (y0 + y1) * k) / 2 }; view(); }
  const at = e => any(e.net !== undefined ? e.net : e.node);
  function drawCanvas() {
    const bad = new Set(issues.filter(i => i.level === 'error').map(i => i.ref)), pair = new Map();
    const links = T.links.map(l => {
      const a = at(l.a), b = at(l.b), k = [a.id, b.id].sort().join(), n = pair.get(k) || 0; pair.set(k, n + 1); const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, off = n ? (n % 2 ? 1 : -1) * Math.ceil(n / 2) * 26 : 0, sg = a.id < b.id ? 1 : -1, mx = (a.x + b.x) / 2 - dy / d * off * sg, my = (a.y + b.y) / 2 + dx / d * off * sg;
      const lab = (e, o) => { if (e.node === undefined) return null; const vx = mx - o.x, vy = my - o.y, v = Math.hypot(vx, vy) || 1, q = Math.min(R + 20 + (vy > 0 ? 20 * vy / v : 0), v * .8); return s('text', { x: o.x + vx / v * q, y: o.y + vy / v * q + 4, class: 'port' }, portName(node(e.node), l.kind, e.port)); };
      const path = `M${a.x} ${a.y} Q${mx * 2 - (a.x + b.x) / 2} ${my * 2 - (a.y + b.y) / 2} ${b.x} ${b.y}`;
      return s('g', { class: `link ${l.kind}${sel.has(l.id) ? ' sel' : ''}${bad.has(l.id) ? ' bad' : ''}`, 'data-id': l.id, tabindex: 0, role: 'button', 'aria-label': t('ed.linkAria', { a: a.name, b: b.name }) }, s('path', { d: path, class: 'hit' }), s('path', { d: path, class: 'line' }), lab(l.a, a), lab(l.b, b));
    });
    const thing = (o, ic, cls, extra, aria) => { const g = s('g', { class: `node ${cls}${sel.has(o.id) ? ' sel' : ''}${bad.has(o.id) ? ' bad' : ''}${wire === o.id ? ' wire' : ''}`, transform: `translate(${o.x} ${o.y})`, 'data-id': o.id, tabindex: 0, role: 'button', 'aria-label': aria }, s('rect', { x: -R, y: -R, width: 2 * R, height: 2 * R, rx: 13, class: 'body' })); const gi = s('g', { transform: 'translate(-15 -15) scale(1.25)', class: 'glyph' }); gi.innerHTML = paths[ic]; g.append(gi, ...extra, s('text', { y: R + 18, class: 'name' }, o.name)); return g; };
    const nodes = T.nodes.map(n => { const x = st(n.id), l = live.nodes[n.id] || {}; return thing(n, n.role, 'st-' + x, [lab.eve && s('g', { transform: `translate(${R - 3} ${-R + 3})` }, s('circle', { r: 7, class: 'led' }), x === 'error' && s('path', { d: 'M0 -3.5v4M0 3v.2', class: 'ledx' })), l.console && s('g', { transform: `translate(${-R + 1} ${R - 5}) scale(.62) translate(-12 -12)`, class: 'conic' }, s('rect', { x: -1, y: -1, width: 26, height: 26, rx: 5 }), (() => { const g = s('g'); g.innerHTML = paths.terminal; return g; })())].filter(Boolean), `${n.name}, ${t('role.' + n.role)}, ${t('st.' + x)}`); });
    world.replaceChildren(...links, ...T.nets.map(n => thing(n, 'net', 'cloud', [], `${n.name}, ${t('ed.network')} ${n.type}`)), ...nodes, ...T.labels.map(l => s('g', { class: 'label' + (sel.has(l.id) ? ' sel' : ''), transform: `translate(${l.x} ${l.y})`, 'data-id': l.id, tabindex: 0, role: 'button', 'aria-label': l.text }, l.text.split('\n').map((x, i) => s('text', { y: i * 20 }, x || ' ')))));
    hint.hidden = !!(T.nodes.length + T.nets.length + T.labels.length);
  }
  let drag = null, tap = {}; const touches = new Map(); let pinch = null;
  svg.addEventListener('pointerdown', e => {
    touches.set(e.pointerId, e); if (touches.size === 2) { const [a, b] = [...touches.values()]; pinch = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY); drag = null; return; }
    const g = e.target.closest('[data-id]'), i = g && g.dataset.id; svg.setPointerCapture(e.pointerId); const p = pt(e);
    if (wire !== null && i && !T.links.some(l => l.id === i) && !T.labels.some(l => l.id === i)) return clickWire(i);
    if (!i || e.button === 1) { drag = { pan: true, x: e.clientX - vb.x, y: e.clientY - vb.y, moved: false }; return; }
    if (e.shiftKey) { sel.has(i) ? sel.delete(i) : sel.add(i); } else if (!sel.has(i)) sel = new Set([i]);
    drag = { p, moved: false, before: copy(T), from: [...sel].map(k => any(k)).filter(o => o && 'x' in o).map(o => ({ o: o.id, x: o.x, y: o.y })) }; draw();
  });
  svg.addEventListener('pointermove', e => {
    if (touches.has(e.pointerId)) touches.set(e.pointerId, e); if (pinch && touches.size === 2) { const [a, b] = [...touches.values()], d = Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY), r = svg.getBoundingClientRect(); zoom(d / pinch, (a.clientX + b.clientX) / 2 - r.left, (a.clientY + b.clientY) / 2 - r.top); pinch = d; return; }
    if (!drag) return; if (drag.pan) { const x = e.clientX - drag.x, y = e.clientY - drag.y; if (Math.abs(x - vb.x) + Math.abs(y - vb.y) > 3 || drag.moved) { drag.moved = true; vb.x = x; vb.y = y; view(); } return; }
    if (ro || busy) return; const p = pt(e), dx = p.x - drag.p.x, dy = p.y - drag.p.y; if (!drag.moved && Math.hypot(dx, dy) * vb.k < 4) return; drag.moved = true; for (const f of drag.from) { const o = any(f.o); if (o) { o.x = Math.round((f.x + dx) / 6) * 6; o.y = Math.round((f.y + dy) / 6) * 6; } } drawCanvas();
  });
  const up = e => { touches.delete(e.pointerId); if (touches.size < 2) pinch = null; if (!drag) return; const d = drag; drag = null; if (d.pan) { if (!d.moved) { sel.clear(); if (wire) wire = ''; draw(); } } else if (d.moved) changed(d.before, true); else { const i = sel.size === 1 && [...sel][0], now = performance.now(), m = i && node(i); if (m && tap.i === i && now - tap.t < 450 && !ro && (live.nodes[i] || {}).console) dock.open(m); tap = { i, t: now }; } };
  svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
  svg.addEventListener('contextmenu', e => { const g = e.target.closest('.node[data-id]'), n = g && node(g.dataset.id); if (!n) return; e.preventDefault(); sel = new Set([n.id]); draw(); nodeMenu({ getBoundingClientRect: () => ({ left: e.clientX, top: e.clientY, bottom: e.clientY }), focus() {} }, n); });
  svg.addEventListener('wheel', e => { e.preventDefault(); const r = svg.getBoundingClientRect(); if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) >= 40 && !e.deltaX) zoom(Math.exp(-e.deltaY * .0016), e.clientX - r.left, e.clientY - r.top); else { vb.x -= e.deltaX; vb.y -= e.deltaY; view(); } }, { passive: false });
  svg.addEventListener('dragover', e => { if (!ro) e.preventDefault(); }); svg.addEventListener('drop', e => { e.preventDefault(); const d = e.dataTransfer.getData('text/x-device'); if (d) addThing(JSON.parse(d), pt(e)); });
  svg.addEventListener('focusin', e => { const g = e.target.closest('[data-id]'); if (g && !drag && !sel.has(g.dataset.id) && g.matches(':focus-visible')) { sel = new Set([g.dataset.id]); const i = g.dataset.id; draw(); refocus(i); } });
  const refocus = i => { const g = world.querySelector(`[data-id="${CSS.escape(i)}"]`); if (g) g.focus(); };
  svg.addEventListener('keydown', e => {
    const i = [...sel][0], o = i && any(i), arrows = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[e.key];
    if (arrows && sel.size) { e.preventDefault(); edit(() => { for (const k of sel) { const q = any(k); if (q && 'x' in q) { q.x += arrows[0]; q.y += arrows[1]; } } }, true); refocus(i); }
    else if ((e.key === 'Delete' || e.key === 'Backspace') && sel.size) { e.preventDefault(); removeSel(); svg.focus(); }
    else if (e.key === 'Enter' && o) { e.preventDefault(); if (wire !== null && 'x' in o) clickWire(i); else inspector.querySelector('input,select,textarea,button')?.focus(); }
    else if (e.key === 'Escape') { wire = null; sel.clear(); draw(); svg.focus(); } else if (e.key === 'c' && !e.ctrlKey && !e.metaKey) { startWire(); if (o && 'x' in o) { clickWire(i); refocus(i); } }
  });
  const keys = e => { if (e.target.closest('input,textarea,select,.dock,dialog')) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(redo, undo) : step(undo, redo); } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') { e.preventDefault(); step(redo, undo); } };

  /* ---------- building ---------- */
  const PRE = { router: 'R', switch: 'SW', firewall: 'FW', server: 'SRV', pc: 'PC' };
  const freeName = (p, list = T.nodes) => { let i = 1; while (list.some(n => n.name.toLowerCase() === (p + i).toLowerCase())) i++; return p + i; };
  const useTpl = (n, x) => { const d = x.defaults || {}; Object.assign(n, { template: x.id, type: x.type, image: (x.images.find(i => i.name === d.image) || x.images.find(i => i.status === 'verified') || x.images[0] || {}).name || null, ram: d.ram ?? null, cpu: d.cpu ?? null, ethernet: d.ethernet ?? 4, serial: d.serial ?? null, nvram: d.nvram ?? null, idlepc: d.idlepc ?? null, icon: d.icon ?? null, console: d.console || (x.type === 'qemu' ? 'telnet' : null) }); };
  /** Changing the type renumbers ports, so existing cables move to the port in the same position. */
  function retype(n, x) {
    const was = { ethernet: portList(n, 'ethernet').map(q => q[0]), serial: portList(n, 'serial').map(q => q[0]) }, ends = T.links.flatMap(l => [l.a, l.b].filter(e => e.node === n.id).map(e => [e, Math.max(0, was[l.kind].indexOf(e.port)), l.kind]));
    if (lab.eve && lab.eve.ifs) delete lab.eve.ifs[n.id]; useTpl(n, x);
    for (const [e, i, kind] of ends) { while (!['dynamips', 'vpcs'].includes(n.type) && portList(n, kind).length <= i && n[kind] < 32) n[kind]++; const q = portList(n, kind)[i]; if (q) e.port = q[0]; }
  }
  const roleOf = x => x.icon || guess(x.id + ' ' + x.description);
  function addThing(d, p) {
    if (ro || busy) return; p ||= { x: (svg.clientWidth / 2 - vb.x) / vb.k + (T.nodes.length % 5) * 30 - 60, y: (svg.clientHeight / 2 - vb.y) / vb.k + (T.nodes.length % 4) * 30 - 45 }; const o = { id: uid(), x: Math.round(p.x / 6) * 6, y: Math.round(p.y / 6) * 6 };
    edit(() => { if (d.label) T.labels.push({ ...o, text: t('ed.newText') }); else if (d.net) T.nets.push({ ...o, name: freeName('Net', T.nets), type: d.net }); else { const x = d.tpl && tpl.find(x => x.id === d.tpl), role = x ? roleOf(x) : d.role, n = { ...o, name: freeName(PRE[role]), role, template: null, type: null, image: null, ethernet: 4 }; if (x) useTpl(n, x); T.nodes.push(n); } sel = new Set([o.id]); });
  }
  function removeSel() { edit(() => { const hit = new Set(sel); T.links = T.links.filter(l => !hit.has(l.id) && ![l.a, l.b].some(e => hit.has(e.node) || hit.has(e.net))); for (const k of ['nodes', 'nets', 'labels']) T[k] = T[k].filter(o => !hit.has(o.id)); sel.clear(); }); }
  function startWire() { if (ro || busy) return; wire = wire === null ? '' : null; draw(); }
  function clickWire(i) {
    if (!wire) { wire = i; return draw(); } if (wire === i) { wire = ''; return draw(); } const a = any(wire), b = any(i); wire = null; if (!node(a.id) && !node(b.id)) { toast(t('err.LINK_NO_NODE'), 'error'); return draw(); }
    const kinds = ['ethernet', ...([a, b].every(o => node(o.id) && portList(o, 'serial').length) ? ['serial'] : [])], kind = select(kinds.map(k => [k, t('ed.' + k)]), 'ethernet', { onchange: () => re() }), box = h('div', { class: 'two' }); let pa, pb;
    const re = () => { const mk = o => node(o.id) ? select(portList(o, kind.value).map(([p, n]) => [p, n + (taken(o.id, kind.value, p) ? ` (${t('ed.inUse')})` : '')]), free(o, kind.value) ?? '') : null; pa = mk(a); pb = mk(b); fill(box, field(a.name, pa || h('output', {}, a.type)), field(b.name, pb || h('output', {}, b.type))); }; re(); draw();
    dialog(t('ed.connect'), h('div', {}, kinds.length > 1 && field(t('ed.cableType'), kind), box), [{ label: t('cancel') }, { label: t('ed.connect'), main: true, run: () => { const e = (o, q) => q ? { node: o.id, port: Number(q.value) } : { net: o.id }; for (const [o, q] of [[a, pa], [b, pb]]) if (q && (q.value === '' || taken(o.id, kind.value, Number(q.value)))) { toast(t('err.LINK_PORT_USED', { name: o.name, port: q.selectedOptions[0]?.text || '' }), 'error'); return false; } edit(() => { const l = { id: uid(), kind: kind.value, a: e(a, pa), b: e(b, pb) }; T.links.push(l); sel = new Set([l.id]); }); } }]);
  }

  /* ---------- EVE-NG actions ---------- */
  const guard = (label, fn) => run(async () => { if (busy) return; busy = label; draw(); try { await flush(); await fn(); } finally { busy = ''; if (!gone) { draw(); poll(); } } });
  const reload = async () => { const l = await api('GET', '/labs/' + id); T = l.topology; rev = l.rev; lab.eve = l.eve; drift = null; };
  function report(r) { const bad = r.steps.filter(x => !x.ok); if (!bad.length) return; dialog(t('sync.partial'), h('div', {}, h('p', {}, t('sync.partialText', { ok: r.steps.length - bad.length, bad: bad.length })), h('ul', { class: 'plain' }, bad.map(x => h('li', {}, h('b', {}, `${t('sync.' + x.kind)} ${x.name}`), ' ', errText(x.error))))), [{ label: t('close') }, { label: t('retry'), main: true, run: () => { push(); } }]); }
  async function pushNow(force) {
    try { const r = await api('POST', `/labs/${id}/push`, { force: !!force }); issues = []; await reload(); report(r); return r.ok; }
    catch (e) { if (e.code === 'VALIDATION_FAILED') { issues = e.params.issues; sel.clear(); toast(t('err.VALIDATION_FAILED'), 'error'); return false; } if (e.code === 'EVE_CHANGED') { drift = 'changed'; toast(errText(e), 'error'); return false; } await reload().catch(() => {}); throw e; }
  }
  const push = force => guard(t('sync.working'), async () => { if (await pushNow(force)) toast(t('sync.done')); })();
  const pull = () => guard(t('sync.pulling'), async () => { undo.push(copy(T)); await api('POST', `/labs/${id}/pull`, {}); await reload(); issues = []; sel.clear(); fit(); toast(t('sync.pulled')); })();
  const check = () => guard(t('ed.checking'), async () => { const r = await api('POST', `/labs/${id}/validate`, {}); issues = r.issues; sel.clear(); toast(r.ok ? t(r.online ? 'ed.checkOk' : 'ed.checkOffline') : t('err.VALIDATION_FAILED'), r.ok ? 'info' : 'error'); })();
  const results = r => { const bad = r.results.filter(x => !x.ok); if (bad.length) toast(bad.map(x => `${x.name}: ${errText(x.error)}`).join('\n'), 'error'); };
  const all = a => guard(t('ed.' + (a === 'start' ? 'starting' : 'stopping')), async () => { if (a === 'start' && !(lab.eve && lab.eve.synced) && !(await pushNow())) return; results(await api('POST', `/labs/${id}/${a}`, {})); })();
  const one = (n, a) => run(async () => { if (a === 'wipe' && !(await confirmBox(t('node.wipe'), t('node.wipeText', { name: n.name }), t('node.wipe')))) return; results(await api('POST', `/labs/${id}/nodes/${n.id}/${a}`, {})); if (a === 'wipe') toast(t('node.wiped', { name: n.name })); poll(); })();
  function nodeMenu(anchor, n) { const x = st(n.id), l = live.nodes[n.id] || {}, w = LIVE.slice(1).includes(x) || !!busy; menu(anchor, [!ro && { label: t('node.console'), ic: 'terminal', disabled: !l.console, run: () => dock.open(n) }, !ro && { label: t('node.start'), ic: 'play', disabled: w || !['stopped', 'error'].includes(x), run: () => one(n, 'start') }, !ro && { label: t('node.stop'), ic: 'stop', disabled: w || x !== 'running', run: () => one(n, 'stop') }, !ro && { label: t('node.restart'), ic: 'restart', disabled: w || x !== 'running', run: () => one(n, 'restart') }, !ro && { label: t('node.wipe'), ic: 'wipe', disabled: w || !['stopped', 'error'].includes(x), run: () => one(n, 'wipe') }, !ro && { label: t('delete'), ic: 'trash', danger: true, disabled: LIVE.includes(x), run: () => { sel = new Set([n.id]); removeSel(); } }]); }
  function assign() {
    const need = ROLES.filter(r => T.nodes.some(n => n.role === r && !n.template)), ok = (tpl || []).filter(usable); if (!ok.length) return toast(t('ed.noImages'), 'error');
    const pick = need.map(r => [r, select([['', t('ed.leave')], ...ok.map(x => [x.id, title(x)])], (ok.find(x => roleOf(x) === r) || {}).id || '')]);
    dialog(t('ed.assign'), h('div', {}, h('p', {}, t('ed.assignText')), pick.map(([r, e]) => field(t('role.' + r), e))), [{ label: t('cancel') }, { label: t('ed.apply'), main: true, run: () => edit(() => { for (const [r, e] of pick) if (e.value) for (const n of T.nodes) if (n.role === r && !n.template) { const i = n.image; retype(n, ok.find(x => x.id === e.value)); if (!n.image) n.image = i; } }) }]);
  }

  /* ---------- panels ---------- */
  const usable = x => x.status !== 'missing' && x.status !== 'error', title = x => x.label || x.description;
  const guess = v => { v = v.toLowerCase(); return /fire|asa|ftd|forti|palo|checkpoint|pfsense|srx|sophos/.test(v) ? 'firewall' : /l2|switch|veos|nxos|cumulus/.test(v) ? 'switch' : /vpcs|virtual pc|desktop|win/.test(v) ? 'pc' : /linux|server|docker/.test(v) ? 'server' : 'router'; };
  const palette = h('aside', { class: 'palette', 'aria-label': t('ed.devices') }), inspector = h('aside', { class: 'inspector', 'aria-label': t('ed.details') }), tools = h('div', { class: 'tools' }), banner = h('div', { class: 'banners' }), saved = h('span', { class: 'saved', role: 'status' }), hint = h('div', { class: 'hint' }, h('p', {}, t(ro ? 'ed.emptyView' : 'ed.empty')));
  const zooms = h('div', { class: 'zoom' }, btn(t('ed.zoomIn'), () => zoom(1.25), { ic: 'plus', only: true }), btn(t('ed.zoomOut'), () => zoom(.8), { ic: 'minus', only: true }), btn(t('ed.fit'), fit, { ic: 'fit', only: true }));
  const dock = new ConsoleDock(id, () => requestAnimationFrame(fit));
  const item = (d, ic, name, sub) => h('button', { type: 'button', class: 'dev', draggable: 'true', title: sub ? `${name}, ${sub}` : name, ondragstart: e => e.dataTransfer.setData('text/x-device', JSON.stringify(d)), onclick: () => addThing(d) }, icon(ic, 26), h('span', {}, name, sub && h('small', {}, sub)));
  function drawPalette() {
    if (ro) { palette.hidden = true; return; } const list = (tpl || []).filter(usable).filter(x => !filter || (title(x) + x.id).toLowerCase().includes(filter.toLowerCase()));
    const q = h('input', { type: 'search', id: 'devsearch', placeholder: t('ed.search'), 'aria-label': t('ed.search'), value: filter, oninput: e => { filter = e.target.value; const p = e.target.selectionStart; drawPalette(); const n = palette.querySelector('#devsearch'); n.focus(); n.setSelectionRange(p, p); } });
    fill(palette, !STATIC && [h('h2', {}, t('ed.onServer')), tpl && (tpl.some(usable) ? [tpl.filter(usable).length > 8 && q, h('div', { class: 'devs' }, list.map(x => item({ tpl: x.id }, roleOf(x), title(x), t('img.' + x.status))))] : h('p', { class: 'muted' }, t('ed.noImages'))), !tpl && h('p', { class: 'muted' }, tplErr ? errText(tplErr) : t('loading'))],
      h('h2', {}, t(STATIC ? 'ed.devices' : 'ed.plain')), !STATIC && h('p', { class: 'muted' }, t('ed.plainText')), h('div', { class: 'devs' }, ROLES.map(r => item({ role: r }, r, t('role.' + r)))), h('h2', {}, t('ed.other')), h('div', { class: 'devs' }, item({ net: 'bridge' }, 'net', t('ed.network')), item({ label: 1 }, 'text', t('ed.text'))));
  }
  const chip = (cls, text) => h('span', { class: 'chip ' + cls }, h('i', { class: 'dot ' + cls }), text);
  const syncText = () => !lab.eve ? ['local', 'sync.local'] : live.lab === 'missing' || drift === 'missing' ? ['error', 'sync.missing'] : drift === 'changed' || live.changed ? ['error', 'sync.changed'] : lab.eve.synced ? ['ok', 'sync.same'] : ['starting', 'sync.pending'];
  function drawTools() {
    const x = Object.values(live.nodes).map(n => n.state), [sc, sk] = syncText();
    fill(tools, btn(t('ed.back'), () => go(''), { ic: 'back', only: true, kind: 'ghost' }), h('div', { class: 'title' }, h('h1', {}, lab.name), h('div', { class: 'chips' }, lab.eve && chip(live.lab, t('lab.' + live.lab)), !STATIC && chip(sc, t(sk)), saved)), h('div', { class: 'acts' },
      ro ? h('span', { class: 'chip' }, t('ed.readonly')) : [!STATIC && [btn(t('ed.startAll'), () => all('start'), { ic: 'play', kind: 'primary', disabled: !!busy || !T.nodes.length }), btn(t('ed.stopAll'), () => all('stop'), { ic: 'stop', disabled: !!busy || !x.some(v => ['running', 'starting', 'error'].includes(v)) }), btn(t('ed.sync'), () => push(), { ic: 'sync', disabled: !!busy || !T.nodes.length }), h('span', { class: 'sep' })], btn(t('ed.cable'), startWire, { ic: 'cable', 'aria-pressed': String(wire !== null), disabled: !!busy }), btn(t('ed.undo'), () => step(undo, redo), { ic: 'undo', only: true, disabled: !undo.length || !!busy }), btn(t('ed.redo'), () => step(redo, undo), { ic: 'redo', only: true, disabled: !redo.length || !!busy })],
      btn(t('ed.more'), e => menu(e.currentTarget, [!STATIC && { label: t('ed.check'), ic: 'check', run: check }, !STATIC && !ro && T.nodes.some(n => !n.template) && { label: t('ed.assign'), ic: 'router', run: assign }, !ro && lab.eve && { label: t('sync.pull'), ic: 'restart', run: async () => { if (await confirmBox(t('sync.pull'), t('sync.pullText'), t('sync.pull'), false)) pull(); } }, !STATIC && { label: t('ed.exportUnl'), run: () => expo('unl') }, { label: t('ed.exportJson'), run: () => expo('json') }, !STATIC && owner && { label: t('lab.share'), ic: 'user', run: () => share(id) }]), { ic: 'more', only: true })));
    fill(banner, busy && h('div', { class: 'banner work', role: 'status' }, h('i', { class: 'spin' }), busy), wire !== null && h('div', { class: 'banner', role: 'status' }, wire ? t('ed.wire2', { name: any(wire).name }) : t('ed.wire1'), btn(t('cancel'), () => { wire = null; draw(); })), (drift === 'changed' || live.changed) && !busy && h('div', { class: 'banner bad', role: 'alert' }, h('span', {}, t('sync.changedText')), !ro && btn(t('sync.pull'), pull), !ro && btn(t('sync.force'), async () => { if (await confirmBox(t('sync.force'), t('sync.forceText'), t('sync.force'))) push(true); })), live.error && h('div', { class: 'banner bad', role: 'alert' }, live.lab === 'missing' ? t('sync.missingText') : errText(live.error)));
  }
  const expo = f => run(async () => { await flush(); if (STATIC) return save((lab.name.replace(/[^\w-]+/g, '-') || 'lab') + '.json', JSON.stringify({ format: 'ccna-web-env/1', name: lab.name, description: lab.description, topology: T }, null, 2), 'application/json'); const r = await fetch(`api/labs/${id}/export?format=${f}`); if (!r.ok) throw Object.assign(new Error(), (await r.json()).error); save(/filename="(.+)"/.exec(r.headers.get('content-disposition'))[1], await r.text(), r.headers.get('content-type')); })();
  const stateLine = n => { const x = st(n.id), l = live.nodes[n.id] || {}; return h('div', { class: 'state' }, chip(x, t('st.' + x)), l.error && h('p', { class: 'form-error' }, errText(l.error)), x === 'running' && !l.console && h('p', { class: 'muted' }, t('err.CONSOLE_PROTOCOL', { protocol: l.protocol || '?' }))); };
  function drawInspector() {
    const i = sel.size === 1 && any([...sel][0]), n = i && node(i.id), off = ro || !!busy, inp = (o, k, a = {}) => h('input', { value: o[k] ?? '', disabled: off, ...a, onchange: e => { const v = a.type === 'number' ? (e.target.value === '' ? null : Number(e.target.value)) : e.target.value.trim(); if (k === 'name' && !v) { e.target.value = o[k]; return; } edit(() => { (any(o.id) || o)[k] = v; }); } });
    inspector.classList.toggle('has', sel.size > 0);
    if (sel.size > 1) return fill(inspector, h('h2', {}, t('ed.many', { n: sel.size })), !off && btn(t('delete'), removeSel, { ic: 'trash', kind: 'danger' }));
    if (n) {
      const x = tpl && tpl.find(x => x.id === n.template), up = LIVE.includes(st(n.id)), l = live.nodes[n.id] || {}, w = !!busy || ['starting', 'stopping'].includes(st(n.id)), opts = [['', t('ed.choose')], ...(tpl || []).filter(x => usable(x) || x.id === n.template).map(x => [x.id, title(x)])]; if (n.template && !opts.some(o => o[0] === n.template)) opts.push([n.template, n.template]);
      const imgs = (x ? x.images.map(i => [i.name, `${i.name} (${t('img.' + i.status)})`]) : []); if (n.image && !imgs.some(o => o[0] === n.image)) imgs.push([n.image, n.image]); if (!imgs.some(o => !o[0])) imgs.unshift(['', t('ed.choose')]);
      const num = k => field(t('node.' + k), inp(n, k, { type: 'number', min: k === 'ethernet' || k === 'serial' ? 0 : 1, inputmode: 'numeric' }));
      const cabled = T.links.flatMap(k => [k.a, k.b].filter(e => e.node === n.id).map(e => { const o = e === k.a ? k.b : k.a, q = at(o); return h('li', {}, h('b', {}, portName(n, k.kind, e.port)), h('span', {}, q.name + (o.node !== undefined ? ' ' + portName(node(o.node), k.kind, o.port) : ''))); }));
      return fill(inspector, h('h2', {}, n.name), lab.eve && stateLine(n), !ro && lab.eve && h('div', { class: 'row' }, btn(t('node.console'), () => dock.open(n), { ic: 'terminal', kind: 'primary', disabled: !l.console }), ['running', 'stopping'].includes(st(n.id)) ? [btn(t('node.stop'), () => one(n, 'stop'), { ic: 'stop', disabled: w }), btn(t('node.restart'), () => one(n, 'restart'), { ic: 'restart', only: true, disabled: w })] : btn(t('node.start'), () => one(n, 'start'), { ic: 'play', disabled: w || !['stopped', 'error'].includes(st(n.id)) })),
        up && !ro && h('p', { class: 'muted' }, t('node.locked')), field(t('name'), inp(n, 'name', { maxlength: 40, pattern: '[A-Za-z0-9_\\-]+' }), t('node.nameHint')), field(t('node.role'), select(ROLES.map(r => [r, t('role.' + r)]), n.role, { disabled: off, onchange: e => edit(() => { node(n.id).role = e.target.value; }) })),
        !STATIC && field(t('node.template'), select(opts, n.template || '', { disabled: off || !tpl, onchange: e => edit(() => { const q = tpl.find(x => x.id === e.target.value), m = node(n.id); if (q) retype(m, q); else m.template = m.type = m.image = null; }) }), !tpl && (tplErr ? errText(tplErr) : t('loading'))), n.template && (!x || x.needsImage) && field(t('node.image'), select(imgs, n.image || '', { disabled: off, onchange: e => edit(() => { node(n.id).image = e.target.value || null; }) })),
        n.template && h('div', { class: 'two' }, n.type !== 'vpcs' && num('ram'), n.type === 'qemu' && num('cpu'), !['dynamips', 'vpcs'].includes(n.type) && num('ethernet'), n.type === 'iol' && num('serial')), n.type === 'iol' && h('small', {}, t('node.iolHint')), n.template && h('details', { open: !!n.config }, h('summary', {}, t('node.config')), h('small', {}, t('node.configHint')), h('textarea', { rows: 8, spellcheck: 'false', disabled: off, 'aria-label': t('node.config'), value: n.config || '', onchange: e => edit(() => { node(n.id).config = e.target.value || null; }) })),
        h('h3', {}, t('node.ports')), cabled.length ? h('ul', { class: 'ports' }, cabled) : h('p', { class: 'muted' }, t('node.noPorts')), !off && btn(t('delete'), removeSel, { ic: 'trash', kind: 'danger', disabled: up }));
    }
    if (i && 'kind' in i) { const end = k => { const e = i[k]; if (e.node === undefined) return h('div', { class: 'field' }, h('span', {}, at(e).name), h('output', {}, at(e).type)); const q = node(e.node); return field(q.name, select(portList(q, i.kind).filter(([p]) => p === e.port || !taken(q.id, i.kind, p, i.id)), e.port, { disabled: off, onchange: v => edit(() => { any(i.id)[k].port = Number(v.target.value); }) })); }; return fill(inspector, h('h2', {}, t('ed.' + i.kind)), end('a'), end('b'), !off && btn(t('delete'), removeSel, { ic: 'trash', kind: 'danger' })); }
    if (i && 'text' in i) return fill(inspector, h('h2', {}, t('ed.text')), h('textarea', { rows: 4, class: 'prose', maxlength: 300, disabled: off, 'aria-label': t('ed.text'), value: i.text, onchange: e => edit(() => { any(i.id).text = e.target.value; }) }), !off && btn(t('delete'), removeSel, { ic: 'trash', kind: 'danger' }));
    if (i) { const o = (nettypes || [{ id: 'bridge', label: 'bridge' }]).map(x => [x.id, x.label]); if (!o.some(x => x[0] === i.type)) o.push([i.type, i.type]); return fill(inspector, h('h2', {}, i.name), field(t('name'), inp(i, 'name', { maxlength: 40 })), field(t('ed.netType'), select(o, i.type, { disabled: off, onchange: e => edit(() => { any(i.id).type = e.target.value; }) }), t('ed.netHint')), !off && btn(t('delete'), removeSel, { ic: 'trash', kind: 'danger' })); }
    const meta = k => e => { const v = e.target.value.trim(); if (k === 'name' && !v) { e.target.value = lab.name; return; } lab[k] = v; changed(null, true); };
    fill(inspector, h('h2', {}, t('ed.lab')), field(t('name'), h('input', { value: lab.name, maxlength: 80, disabled: off, onchange: meta('name') })), field(t('description'), h('textarea', { rows: 3, class: 'prose', maxlength: 2000, disabled: off, value: lab.description, onchange: meta('description') })), h('dl', {}, h('dt', {}, t('lab.owner')), h('dd', {}, lab.owner), lab.eve && [h('dt', {}, t('ed.eveFile')), h('dd', {}, lab.eve.path), lab.eve.at && [h('dt', {}, t('ed.lastSync')), h('dd', {}, when(lab.eve.at))]]),
      !STATIC && !off && T.nodes.some(n => !n.template) && h('div', { class: 'note' }, h('p', {}, t('ed.unassigned', { n: T.nodes.filter(n => !n.template).length })), btn(t('ed.assign'), assign, { ic: 'router' })), issues.length > 0 && [h('h3', {}, t('ed.issues')), h('ul', { class: 'issues' }, issues.map(x => h('li', { class: x.level }, h('button', { type: 'button', disabled: !x.ref || !any(x.ref), onclick: () => { sel = new Set([x.ref]); draw(); } }, errText(x), x.cause && ' ' + errText(x.cause)))))]);
  }
  function draw() { if (gone) return; const f = document.activeElement, keep = inspector.contains(f) || palette.contains(f) ? f.id : null; drawCanvas(); drawTools(); drawInspector(); if (keep) document.getElementById(keep)?.focus(); }

  /* ---------- live state ---------- */
  let pt2 = null, n = 0; async function poll() {
    clearTimeout(pt2); if (gone) return; if (!document.hidden && lab.eve) { try { const v = await api('GET', `/labs/${id}/state`); if (gone) return; const a = JSON.stringify([live.lab, live.nodes, live.changed, live.error]), b = JSON.stringify([v.lab, v.nodes, v.changed, v.error]); live = v; if (a !== b && !drag) { drawCanvas(); drawTools(); if (!inspector.contains(document.activeElement) || document.activeElement.tagName === 'BUTTON') drawInspector(); } if (n++ % 25 === 0 && !busy && !v.busy && v.lab !== 'missing' && !v.error) { const d = await api('GET', `/labs/${id}/drift`); if (d.state !== 'busy' && d.state !== drift && !busy) { drift = d.state; drawTools(); } } } catch (e) { if (e.code === 'LAB_NOT_FOUND' || e.code === 'NOT_SIGNED_IN') return; live = { ...live, lab: 'unknown', error: e, nodes: Object.fromEntries(T.nodes.map(n => [n.id, { state: 'unknown' }])) }; if (!gone) { drawCanvas(); drawTools(); } } }
    clearTimeout(pt2); if (!gone) pt2 = setTimeout(poll, 2500);
  }
  async function loadTpl() { try { const r = await Promise.all([api('GET', '/eve/templates'), api('GET', '/eve/networks')]); tpl = r[0].sort((a, b) => title(a).localeCompare(title(b))); nettypes = r[1]; } catch (e) { tplErr = e; } if (!gone) { drawPalette(); drawInspector(); } }

  fill(root, h('div', { class: 'editor' + (ro ? ' ro' : '') }, tools, banner, palette, h('div', { class: 'stage' }, svg, hint, zooms), inspector, dock.el));
  addEventListener('keydown', keys); addEventListener('beforeunload', leave); drawPalette(); draw(); requestAnimationFrame(fit); if (!STATIC) loadTpl(); poll();
  return async () => { gone = true; clearTimeout(pt2); removeEventListener('keydown', keys); removeEventListener('beforeunload', leave); dock.destroy(); await flush().catch(oops); };
}

export const share = run(async id => {
  const [list, users, me] = await Promise.all([api('GET', `/labs/${id}/access`), api('GET', '/users'), api('GET', '/labs/' + id)]), body = h('div', {}), others = users.filter(u => u.username !== me.owner);
  const put = run(async (user, level) => { await api('PUT', `/labs/${id}/access`, { user, level }); const i = list.findIndex(x => x.id === user); if (i >= 0) list.splice(i, 1); if (level) list.push({ id: user, username: others.find(u => u.id === user).username, level }); draw(); }), lv = [['view', t('share.view')], ['edit', t('share.edit')]];
  const draw = () => { const left = others.filter(u => !list.some(x => x.id === u.id)), who = select(left.map(u => [u.id, u.username]), left[0]?.id, { 'aria-label': t('share.person') }), how = select(lv, 'view', { 'aria-label': t('share.right') }); fill(body, h('p', { class: 'muted' }, t('share.text')), h('ul', { class: 'plain people' }, list.map(x => h('li', {}, h('span', {}, x.username), select(lv, x.level, { 'aria-label': t('share.right'), onchange: e => put(x.id, e.target.value) }), btn(t('share.remove'), () => put(x.id, null), { ic: 'close', only: true, kind: 'ghost' })))), left.length ? h('div', { class: 'row' }, who, how, btn(t('share.add'), () => put(who.value, how.value), { ic: 'plus' })) : h('p', { class: 'muted' }, t('share.nobody'))); }; draw(); dialog(t('lab.share'), body, [{ label: t('done'), main: true }]);
});
