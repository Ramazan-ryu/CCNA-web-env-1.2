export const LANGS = { en: 'English', fr: 'Français', de: 'Deutsch', ru: 'Русский', tr: 'Türkçe', az: 'Azərbaycanca', it: 'Italiano' };
let dict = {}, base = {}; export let lang = 'en';
const load = async l => (await fetch(new URL(`../locales/${l}.json`, import.meta.url))).json();
export async function setLang(l) {
  if (!LANGS[l]) l = 'en'; if (!Object.keys(base).length) base = await load('en'); dict = l === 'en' ? base : await load(l); lang = l; document.documentElement.lang = l; document.title = t('app.name');
  try { localStorage.setItem('lang', l); } catch { /* private mode */ }
}
export function firstLang() { let l = null; try { l = localStorage.getItem('lang'); } catch { /* private mode */ } return l || (navigator.languages || []).map(x => x.slice(0, 2)).find(x => LANGS[x]) || 'en'; }
export function t(key, p = {}) { const v = dict[key] ?? base[key]; return v === undefined ? key : v.replace(/\{(\w+)\}/g, (m, k) => p[k] ?? m); }
export const has = key => key in dict || key in base;
/* browsers lack Azerbaijani month names, so that language gets day.month.year in figures */
export const when = ms => new Intl.DateTimeFormat(lang === 'az' ? 'tr' : lang, { dateStyle: lang === 'az' ? 'short' : 'medium', timeStyle: 'short' }).format(ms);
export function errText(e) { const k = 'err.' + (e && e.code), head = has(k) ? t(k, e.params) : t('err.OTHER', { code: (e && e.code) || '?' }); return e && e.detail && !/^[A-Z_]+$/.test(e.detail) ? `${head} (${e.detail})` : e && e.detail && has('err.' + e.detail) ? `${head} ${t('err.' + e.detail, e.params)}` : head; }
