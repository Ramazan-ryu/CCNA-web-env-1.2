/** Import and export in the page. Files are converted here, so the public site and the full app behave the same. */
import { STATIC, h, api, btn, dialog, save, toast, oops } from './dom.js';
import { fromScript, toScript } from './ptscript.js';
import { t } from './i18n.js';
import { forExport, fromImport } from './sim/export.js';
import { EXPORTS, read, write, domTree, slug } from './formats.js';

export const ACCEPT = '.unl,.zip,.gns3,.gns3project,.gns3p,.yaml,.yml,.json,.xml,.pkt,.pka,.js,.txt';
const tools = async () => ({ yaml: await import('../vendor/yaml/dist/js-yaml.mjs'), xml: s => domTree(new DOMParser().parseFromString(s, 'application/xml')) });

/** Reads a file and stores it as a new lab. Returns its id, or null when the person gave up. */
export async function importFile(file) {
  if (/\.pk[ta]$/i.test(file.name)) return fromPacketTracer(file.name);
  const b = new Uint8Array(await file.arrayBuffer()), text = /\.(js|txt)$/i.test(file.name) ? new TextDecoder().decode(b) : ''; return add(/\baddDevice\s*\(/.test(text) ? { ...fromScript(text), name: file.name.replace(/\.\w+$/, '') } : foreign(await read(file.name, b, await tools())), file);
}
const foreign = r => STATIC ? { ...r, topology: fromImport(r.topology) } : r;
async function add(r, file) {
  const name = String(r.name).replace(/[^\p{L}\p{N} ._()-]/gu, ' ').trim().slice(0, 80) || file.name.replace(/[^\p{L}\p{N} ._()-]/gu, ' ').slice(0, 80);
  const o = await api('POST', '/labs', { name, description: r.description, topology: r.topology }), short = l => l.slice(0, 8).join(', ') + (l.length > 8 ? ' …' : '');
  if (r.renamed && r.renamed.length) toast(t('labs.renamed', { list: short(r.renamed) })); if (r.lost.length) toast(t('labs.lost', { list: short(r.lost) }), 'error'); return o.id;
}
const EXT = 'https://github.com/kimmknight/PTBuilder', steps = (...l) => h('ol', { class: 'steps' }, l.map(x => h('li', {}, x))), install = () => [t('pt.install'), ' ', h('a', { href: EXT + '/raw/main/Builder.pts' }, 'Builder.pts'), h('br'), h('b', {}, 'Extensions > Scripting > Configure PT Script Modules > Add > Start'), h('br'), h('small', {}, t('pt.third'), ' ', h('a', { href: EXT, target: '_blank', rel: 'noopener noreferrer' }, 'PTBuilder'))];
/** Packet Tracer opens its own file; the extension hands over the network as code. */
const fromPacketTracer = name => new Promise(done => {
  const box = h('textarea', { rows: 7, required: true, spellcheck: 'false', 'aria-label': t('pt.code'), placeholder: 'addDevice("R1", "2911", 100, 100);' }); let id = null;
  dialog(t('pt.in'), h('div', {}, h('p', {}, t('pt.why')), steps(install(), [t('pt.open', { name }), h('br'), h('b', {}, 'Extensions > Builder Code Editor > Export > Copy')], [t('pt.paste'), box])), [{ label: t('cancel') }, { label: t('pt.import'), main: true, run: async () => { id = await add({ ...fromScript(box.value), name: name.replace(/\.\w+$/, '') }, { name }); } }], 'wide').addEventListener('close', () => done(id));
});
function toPacketTracer(lab) {
  const { code, notes } = toScript(lab), box = h('textarea', { rows: 6, readonly: true, spellcheck: 'false', 'aria-label': t('pt.code'), value: code }), copy = btn(t('pt.copy'), async () => { try { await navigator.clipboard.writeText(code); } catch { box.focus(); box.select(); document.execCommand('copy'); } copy.querySelector('span').textContent = t('pt.copied'); }, { kind: 'primary' });
  dialog(t('pt.out'), h('div', {}, h('p', {}, t('pt.why')), steps(install(), [t('pt.take'), h('div', { class: 'row' }, copy, btn(t('pt.file'), () => save(slug(lab.name) + '-packet-tracer.js', code, 'text/javascript'))), box], [t('pt.run'), h('br'), h('b', {}, 'Extensions > Builder Code Editor > Paste > Run')], [t('pt.save'), h('br'), h('b', {}, 'File > Save As')]), notes.length > 0 && h('p', { class: 'form-error' }, t('pt.hand', { list: notes.join('; ') }))), [{ label: t('close'), main: true }], 'wide');
}
export function exportBox(lab, ifNames) {
  let kind = 'ptb'; const opt = k => h('label', { class: 'fmt' }, h('input', { type: 'radio', name: 'fmt', value: k, checked: k === kind, onchange: () => { kind = k; } }), h('span', {}, h('b', {}, t('io.' + k)), h('small', {}, t(`io.${k}.text`))));
  dialog(t('io.title'), h('fieldset', {}, h('legend', { class: 'sr' }, t('io.title')), EXPORTS.map(opt)), [{ label: t('cancel') }, { label: t('io.next'), main: true, run: async () => { if (kind === 'ptb') { toPacketTracer(lab); return; } const f = write(kind, { ...lab, topology: forExport(kind, lab.topology) }, { ...(await tools()), ifNames }); save(f.name, f.data, f.type); } }]);
}
export const exportLab = async id => { try { const l = await api('GET', '/labs/' + id); exportBox(l, l.eve ? l.eve.ifs : {}); } catch (e) { oops(e); } };
