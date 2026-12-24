import { t, errText } from './i18n.js';
const SVG = 'http://www.w3.org/2000/svg';
function build(el, attrs, kids) {
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k.startsWith('on')) el.addEventListener(k.slice(2), v); else if (k === 'class') el.setAttribute('class', v); else if (k in el && !(el instanceof SVGElement) && ['value', 'checked', 'disabled', 'selected', 'readOnly'].includes(k)) el[k] = v; else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(9).filter(c => c !== null && c !== undefined && c !== false)); return el;
}
export const h = (tag, attrs, ...kids) => build(document.createElement(tag), attrs, kids);
export const s = (tag, attrs, ...kids) => build(document.createElementNS(SVG, tag), attrs, kids);
export const fill = (el, ...kids) => { el.replaceChildren(...kids.flat(9).filter(c => c !== null && c !== undefined && c !== false)); return el; };
export const uid = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), b => b.toString(16).padStart(2, '0')).join('');

export class ApiError extends Error { constructor(e, status) { super(e.code); Object.assign(this, { code: e.code, params: e.params || {}, detail: e.detail, status }); } }
let onSignedOut = () => {}; export const signedOut = fn => { onSignedOut = fn; };
/* the GitHub Pages copy has no server: drawings live in this browser and nothing can be started */
export const STATIC = document.documentElement.dataset.mode === 'static';
export async function api(method, path, body) {
  if (STATIC) { const r = await (await import('./offline.js')).handle(method, path, body); if (r && r.error) throw new ApiError(r.error, 501); return r; }
  let r; try { r = await fetch('api' + path, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined }); } catch { throw new ApiError({ code: 'OFFLINE' }, 0); }
  const j = await r.json().catch(() => null); if (r.ok) return j; const e = new ApiError((j && j.error) || { code: 'INTERNAL' }, r.status); if (e.code === 'NOT_SIGNED_IN') onSignedOut(); throw e;
}

/** Leaving a field saves it and redraws the form. While the mouse button is down that would remove the button being pressed,
    and during a change event the field about to get the focus, so redrawing waits for both. */
let pressed = false, leaving = false; const waiting = new Map(), late = () => setTimeout(() => { leaving = false; if (pressed) return; const l = [...waiting.values()]; waiting.clear(); l.forEach(f => f()); });
addEventListener('pointerdown', () => { pressed = true; }, true); for (const e of ['pointerup', 'pointercancel']) addEventListener(e, () => { pressed = false; late(); }, true); addEventListener('change', () => { leaving = true; late(); }, true);
export const whenIdle = (key, fn) => { if (pressed || leaving) waiting.set(key, fn); else fn(); };

/* original pictograms on a 24 grid */
const P = {
  router: '<circle cx="12" cy="12" r="9"/><path d="M7.5 12h9M13.5 9l3 3-3 3M10.5 9l-3 3 3 3"/>', switch: '<rect x="2.5" y="6.5" width="19" height="11" rx="2"/><path d="M6 14v-3h2.5v3M10.8 14v-3h2.5v3M15.6 14v-3H18v3"/>',
  firewall: '<path d="M12 3l7.5 2.8v5.4c0 4.6-3 8-7.5 9.8-4.5-1.8-7.5-5.2-7.5-9.800V5.800z"/><path d="M5 11.500h14M12 6.500v5M8.5 11.500v5M15.5 11.500v5"/>', server: '<rect x="4" y="3" width="16" height="7.5" rx="1.5"/><rect x="4" y="13.5" width="16" height="7.5" rx="1.5"/><path d="M7.5 6.800h.01M7.5 17.300h.01M11 6.800h5.500M11 17.300h5.5"/>',
  l3switch: '<rect x="2.500" y="3.500" width="19" height="17" rx="2"/><path d="M12 6.500v11M6.500 12h11M10 8.500l2-2 2 2M10 15.500l2 2 2-2M8.500 10l-2 2 2 2M15.500 10l2 2-2 2"/>', wlc: '<rect x="3" y="13" width="18" height="7.500" rx="1.500"/><path d="M6.500 16.800h.01M10 16.800h.01M8.500 10a5 5 0 0 1 7 0M6 7.200a8.500 8.500 0 0 1 12 0M12 13v-1"/>', folder: '<path d="M3 18.500v-13h6l2 2.500h10v10.500z"/>', mail: '<rect x="3" y="5.500" width="18" height="13" rx="1.500"/><path d="M3.500 7l8.500 6.500L20.500 7"/>', pulse: '<path d="M3 12.500h4l2.500-7 4.500 13 2.500-6H21"/>', remote: '<rect x="3" y="4" width="18" height="12.500" rx="1.500"/><path d="M8 20h8M7 10.200h8M12 7.200l3 3-3 3"/>',
  edit: '<path d="M4 20l1-4.500L16.500 4 20 7.500 8.500 19zM14 6.500l3.500 3.500"/>',
  pc: '<rect x="3" y="4" width="18" height="12" rx="1.5"/><path d="M12 16v4M8 20h8"/>', net: '<path d="M7 18.500a4.5 4.5 0 0 1-.4-9 6 6 0 0 1 11.3 1.400A3.9 3.9 0 0 1 17.5 18.500z"/>',
  laptop: '<rect x="5" y="5" width="14" height="10" rx="1.5"/><path d="M2.5 18.500h19"/>', phone: '<rect x="7" y="2.500" width="10" height="19" rx="2"/><path d="M11 18.500h2"/>', ipphone: '<rect x="3" y="5" width="5" height="15" rx="2"/><path d="M8 7h11.500a1.500 1.500 0 0 1 1.500 1.500V18.500A1.500 1.500 0 0 1 19.500 20H8M11.500 10.500h6M12 14h.01M14.500 14h.01M17 14h.01M12 17h.01M14.500 17h.01M17 17h.01"/>', ap: '<rect x="4" y="14" width="16" height="6" rx="1.5"/><path d="M8 17h.01M12 14v-3M8.500 8.500a5 5 0 0 1 7 0M6 5.500a8.500 8.500 0 0 1 12 0"/>',
  lamp: '<path d="M9 17.500h6M10 20.500h4M8.500 14.500a5.800 5.800 0 1 1 7 0c-.6.5-.9 1.500-.9 3H9.400c0-1.500-.3-2.500-.9-3z"/>', fan: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="1.5"/><path d="M12 10.500c-2-2-1.500-4.500.5-5 1.800 1 1.500 3.500-.5 5M13.300 12.700c2.700-.7 4.600 1 4 3-1.800 1-3.800-.6-4-3M10.700 12.700c-.7 2.700-3.100 3.500-4.500 2 0-2 2.300-3 4.500-2"/>', door: '<path d="M6 21V3.500h12V21M3.500 21h17M14.500 12.500h.01"/>', siren: '<path d="M7 17v-5a5 5 0 0 1 10 0v5M5 20.500h14V17H5zM12 3V1.500M4.500 6 3 5M19.500 6 21 5"/>', motion: '<circle cx="12" cy="12" r="2.5"/><path d="M7.500 7.500a6.400 6.400 0 0 0 0 9M16.500 7.500a6.400 6.400 0 0 1 0 9M4.500 4.500a10.600 10.600 0 0 0 0 15M19.500 4.500a10.600 10.600 0 0 1 0 15"/>', temp: '<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>', downa: '<path d="M12 5v14M6 13l6 6 6-6"/>', globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>', wifi: '<path d="M2.500 9.500a14 14 0 0 1 19 0M5.800 13a9 9 0 0 1 12.400 0M9 16.300a4.300 4.300 0 0 1 6 0M12 19.500h.01"/>', gear: '<circle cx="12" cy="12" r="3.2"/><path d="M12 2.500v3M12 18.500v3M2.500 12h3M18.500 12h3M5.300 5.300l2.100 2.100M16.600 16.600l2.100 2.100M5.300 18.700l2.100-2.100M16.600 7.400l2.100-2.100"/>',
  export: '<path d="M12 15V4M8 8l4-4 4 4M5 14v5.5h14V14"/>', play: '<path d="M7 4.500v15l12-7.500z"/>', stop: '<rect x="6" y="6" width="12" height="12" rx="1"/>', restart: '<path d="M19.5 12a7.5 7.5 0 1 1-2.3-5.400M19.5 3.500v4h-4"/>', cable: '<circle cx="5.5" cy="18.5" r="2.5"/><circle cx="18.5" cy="5.5" r="2.5"/><path d="M7.5 16.500l9-9"/>', undo: '<path d="M8 5 4 9l4 4M4 9h9.500a5.5 5.5 0 0 1 0 11H9"/>', redo: '<path d="m16 5 4 4-4 4M20 9h-9.500a5.5 5.5 0 0 0 0 11H15"/>',
  fit: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>', plus: '<path d="M12 5v14M5 12h14"/>', minus: '<path d="M5 12h14"/>', trash: '<path d="M4.5 7h15M9 7V4h6v3M6.5 7l1 13h9l1-13"/>', check: '<path d="m4.5 12.5 5 5 10-11"/>', sync: '<path d="M12 20V9M7.5 13 12 8.500l4.5 4.500M5 4h14"/>', terminal: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 9 3 3-3 3M12.5 15H17"/>', more: '<path d="M5 12h.01M12 12h.01M19 12h.01"/>', close: '<path d="m6 6 12 12M18 6 6 18"/>', text: '<path d="M5 6V4.500h14V6M12 4.500v15M9 19.500h6"/>', sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.500v2M12 19.500v2M2.5 12h2M19.5 12h2M5.3 5.300l1.4 1.400M17.3 17.300l1.4 1.400M5.3 18.700l1.4-1.400M17.3 6.700l1.4-1.4"/>', moon: '<path d="M20 14.500A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.500z"/>', user: '<circle cx="12" cy="8" r="4"/><path d="M4 20.500c1.2-4 4.2-6 8-6s6.8 2 8 6"/>', back: '<path d="M14.5 5 7.5 12l7 7"/>', wipe: '<path d="m4 15 8-10 7 5.500L12.5 19H7zM12 19.500h8"/>',
};
export const iconOf = n => n.role === 'iot' ? ((n.sim || {}).thing || {}).type || 'lamp' : n.role === 'switch' && (n.sim || {}).layer === 3 ? 'l3switch' : n.role;
export const paths = Object.fromEntries(Object.entries(P).map(([k, v]) => [k, v]));
export function icon(name, size = 20) { const e = s('svg', { viewBox: '0 0 24 24', width: size, height: size, class: 'ico', 'aria-hidden': 'true' }); e.innerHTML = P[name]; return e; } // constant markup from the table above
export const btn = (label, onclick, { ic, kind = '', only, ...a } = {}) => h('button', { type: 'button', class: `btn ${kind}${only ? ' only' : ''}`, onclick, title: only ? label : null, 'aria-label': only ? label : null, ...a }, ic && icon(ic, 18), !only && h('span', {}, label));
export function field(label, input, hint) { input.id ||= 'f' + uid(); return h('div', { class: 'field' }, h('label', { for: input.id }, label), input, hint && h('small', { id: input.id + 'h' }, hint)); }
export const select = (opts, value, attrs = {}) => { const e = h('select', attrs, opts.map(([v, l]) => h('option', { value: v }, l))); e.value = value; return e; };

export function toast(msg, kind = 'info') { const e = h('div', { class: 'toast ' + kind }, h('span', {}, msg), btn(t('close'), () => e.remove(), { ic: 'close', only: true, kind: 'ghost' })); document.getElementById('toasts').append(e); if (kind !== 'error') setTimeout(() => e.remove(), 5000); }
export const oops = e => { if (!e.code) console.error(e); if (e.code !== 'NOT_SIGNED_IN') toast(errText(e), 'error'); };
export const run = fn => async (...a) => { try { return await fn(...a); } catch (e) { oops(e); } };

export function dialog(title, body, actions = [], cls = '') {
  const d = h('dialog', { class: cls, 'aria-label': title }), err = h('p', { class: 'form-error', role: 'alert' });
  const form = h('form', { method: 'dialog', onsubmit: async ev => { ev.preventDefault(); const main = actions.find(a => a.main); if (main) await go(main); } }, h('header', {}, h('h2', {}, title), btn(t('close'), () => d.close(), { ic: 'close', only: true, kind: 'ghost' })), h('div', { class: 'dbody' }, body), err,
    actions.length > 0 && h('footer', {}, actions.map(a => a.el = h('button', { type: a.main ? 'submit' : 'button', class: 'btn ' + (a.kind || (a.main ? 'primary' : '')), onclick: a.main ? null : () => go(a) }, a.label))));
  async function go(a) { if (d.dataset.busy) return; d.dataset.busy = '1'; a.el.disabled = true; err.textContent = ''; try { if (!a.run || await a.run() !== false) d.close(); } catch (e) { if (!e.code) console.error(e); err.textContent = errText(e); } finally { delete d.dataset.busy; a.el.disabled = false; } }
  d.append(form); d.addEventListener('close', () => d.remove()); document.body.append(d); d.showModal(); return d;
}
export const confirmBox = (title, text, label, danger = true) => new Promise(r => { let ok = false; dialog(title, h('p', {}, text), [{ label: t('cancel') }, { label, main: true, kind: danger ? 'danger' : 'primary', run: () => { ok = true; } }]).addEventListener('close', () => r(ok)); });
export function menu(anchor, items) {
  document.querySelectorAll('.menu').forEach(m => m.remove()); const r = anchor.getBoundingClientRect();
  const m = h('div', { class: 'menu', role: 'menu' }, items.filter(Boolean).map(i => h('button', { type: 'button', role: 'menuitem', class: i.danger ? 'danger' : '', disabled: !!i.disabled, onclick: () => { off(); i.run(); } }, i.ic && icon(i.ic, 18), h('span', {}, i.label))));
  const off = () => { m.remove(); removeEventListener('pointerdown', out, true); }, out = e => { if (!m.contains(e.target)) off(); };
  m.addEventListener('keydown', e => { const b = [...m.querySelectorAll('button:not(:disabled)')], i = b.indexOf(document.activeElement); if (e.key === 'Escape') { off(); anchor.focus(); } if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); b[(i + (e.key === 'ArrowDown' ? 1 : -1) + b.length) % b.length].focus(); } });
  document.body.append(m); m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = (r.bottom + m.offsetHeight + 8 > innerHeight ? Math.max(8, r.top - m.offsetHeight - 4) : r.bottom + 4) + 'px'; m.querySelector('button')?.focus(); setTimeout(() => addEventListener('pointerdown', out, true));
}
export function save(name, text, type) { const a = h('a', { href: URL.createObjectURL(new Blob([text], { type })), download: name }); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000); }
