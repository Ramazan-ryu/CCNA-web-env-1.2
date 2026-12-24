/** Colour choosers: one for things on the drawing, one for the whole site. */
import { h, btn, icon } from './dom.js';
import { t } from './i18n.js';
import { HUES, NEON } from './colors.js';

const dot = (k, on, pick) => h('button', { type: 'button', class: 'swatch' + (k ? ' hue-' + k : ''), title: t('color.' + (k || 'none')), 'aria-label': t('color.' + (k || 'none')), 'aria-pressed': String(on), onclick: () => pick(k) }, !k && icon('close', 16));
export const swatches = (now, pick) => h('div', { class: 'swatches', role: 'group', 'aria-label': t('color.pick') }, ['', ...HUES, ...NEON].map(k => dot(k, (now || '') === k, pick)));
function pop(anchor, body) {
  document.querySelectorAll('.menu').forEach(m => m.remove()); const r = anchor.getBoundingClientRect(), m = h('div', { class: 'menu colors', role: 'dialog', 'aria-label': t('color.pick') }), off = () => { m.remove(); removeEventListener('pointerdown', out, true); }, out = e => { if (!m.contains(e.target)) off(); }; m.append(...[body(off)].flat());
  m.addEventListener('keydown', e => { if (e.key === 'Escape') { off(); anchor.focus(); } }); document.body.append(m); m.style.left = Math.max(8, Math.min(r.left, innerWidth - m.offsetWidth - 8)) + 'px'; m.style.top = (r.bottom + m.offsetHeight + 8 > innerHeight ? Math.max(8, r.top - m.offsetHeight - 4) : r.bottom + 4) + 'px'; m.querySelector('button')?.focus(); setTimeout(() => addEventListener('pointerdown', out, true)); return m;
}
export const colorMenu = (anchor, now, pick) => pop(anchor, off => swatches(now, k => { off(); pick(k); }));

/* ---------- colours of the site ---------- */
const root = document.documentElement, keep = (k, v) => { try { if (v) localStorage.setItem(k, v); else localStorage.removeItem(k); } catch { /* private mode */ } };
export function setTheme(hue, dark) {
  const neon = NEON.includes(hue), d = neon || (dark ?? root.dataset.theme === 'dark'); if (hue) root.dataset.hue = hue; else delete root.dataset.hue; root.dataset.theme = d ? 'dark' : 'light'; keep('hue', hue); keep('theme', d ? 'dark' : 'light');
}
export function themeButton() {
  const b = btn(t('color.site'), () => { const show = off => { const now = root.dataset.hue || '', dark = root.dataset.theme === 'dark', set = (k, d) => { setTheme(k, d); m.replaceChildren(...show(off)); m.querySelector('[aria-pressed=true]')?.focus(); }; return [h('h3', {}, t('color.site')), h('div', { class: 'swatches' }, dot('', !now, k => set(k)), HUES.map(k => dot(k, now === k, k => set(k, k === 'dark' ? true : undefined)))), h('h3', {}, t('color.neon')), h('div', { class: 'swatches' }, NEON.map(k => dot(k, now === k, k => set(k)))), h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn', 'aria-pressed': String(!dark), onclick: () => set(NEON.includes(now) ? '' : now, false) }, icon('sun', 18), t('theme.lightShort')), h('button', { type: 'button', class: 'btn', 'aria-pressed': String(dark), onclick: () => set(now, true) }, icon('moon', 18), t('theme.darkShort')))]; }; const m = pop(b, show); }, { ic: 'drop', only: true, kind: 'ghost' }); return b;
}
