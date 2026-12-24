/** Import and export in the page. Files are converted here, so the public site and the full app behave the same. */
import { h, api, dialog, save, toast, oops } from './dom.js';
import { t } from './i18n.js';
import { forExport } from './sim/export.js';
import { EXPORTS, read, write, domTree } from './formats.js';

export const ACCEPT = '.unl,.zip,.gns3,.gns3project,.gns3p,.yaml,.yml,.json,.xml,.pkt,.pka';
const tools = async () => ({ yaml: await import('../vendor/yaml/dist/js-yaml.mjs'), xml: s => domTree(new DOMParser().parseFromString(s, 'application/xml')) });

/** Reads a file and stores it as a new lab. Returns its id. */
export async function importFile(file) {
  const r = await read(file.name, new Uint8Array(await file.arrayBuffer()), await tools()), name = String(r.name).replace(/[^\p{L}\p{N} ._()-]/gu, ' ').trim().slice(0, 80) || file.name.replace(/[^\p{L}\p{N} ._()-]/gu, ' ').slice(0, 80);
  const o = await api('POST', '/labs', { name, description: r.description, topology: r.topology }), short = l => l.slice(0, 8).join(', ') + (l.length > 8 ? ' …' : '');
  if (r.renamed && r.renamed.length) toast(t('labs.renamed', { list: short(r.renamed) })); if (r.lost.length) toast(t('labs.lost', { list: short(r.lost) }), 'error'); return o.id;
}
export function exportBox(lab, ifNames) {
  let kind = 'eve'; const opt = k => h('label', { class: 'fmt' }, h('input', { type: 'radio', name: 'fmt', value: k, checked: k === kind, onchange: () => { kind = k; } }), h('span', {}, h('b', {}, t('io.' + k)), h('small', {}, t(`io.${k}.text`))));
  dialog(t('io.title'), h('fieldset', {}, h('legend', { class: 'sr' }, t('io.title')), EXPORTS.map(opt)), [{ label: t('cancel') }, { label: t('io.save'), main: true, run: async () => { const f = write(kind, { ...lab, topology: forExport(kind, lab.topology) }, { ...(await tools()), ifNames }); save(f.name, f.data, f.type); } }]);
}
export const exportLab = async id => { try { const l = await api('GET', '/labs/' + id); exportBox(l, l.eve ? l.eve.ifs : {}); } catch (e) { oops(e); } };
