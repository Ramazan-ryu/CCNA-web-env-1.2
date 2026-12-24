/**
 * The only module that knows EVE-NG's endpoints and data shapes. Another backend can be added by
 * implementing the same methods. Sources for each call are listed in docs/ARCHITECTURE.md.
 */
import { AppError } from '../errors.js';
import { EveClient } from './client.js';

const esc = p => p.split('/').map(encodeURIComponent).join('/');
const values = o => Array.isArray(o) ? o.map((v, i) => [String(i), v]) : Object.entries(o || {}); // PHP sends [] for an empty map and a list for 0..n keys
const num = v => v === undefined || v === null || v === '' || isNaN(Number(v)) ? null : Number(v);

export class EveAdapter {
  constructor(conf) { this.conf = conf; this.client = new EveClient(conf); this.info = null; }
  destroy() { this.client.destroy(); }

  /**
   * "Connected" means that the light /auth call works. /status can hang for a long time on a real server
   * (seen on 6.2.0-4 Community) and hold up other calls, so it is asked rarely, in the background, and is optional.
   */
  async health() {
    const t0 = Date.now(); await this.client.read('/auth'); const latency = Date.now() - t0;
    this.loadStatus(); await Promise.race([this.statusJob, new Promise(r => setTimeout(r, this.conf.statusPatience ?? 3000))]);
    return { version: this.info ? this.info.version : null, edition: this.known(), latency, metrics: this.info ? this.info.metrics : {}, statusAt: this.info ? this.info.at : null };
  }
  known() { return this.conf.edition && this.conf.edition !== 'auto' ? this.conf.edition : this.info ? this.info.edition : 'unknown'; }
  loadStatus() {
    if (this.statusJob || Date.now() < (this.nextStatus || 0)) return;
    this.statusJob = this.client.call('GET', '/status', undefined, { timeout: 60000 }).then(({ data = {} }) => {
      const version = data.version ? String(data.version) : null, metrics = {}; // only what this server really reports
      for (const k of ['cpu', 'mem', 'swap', 'disk', 'cached', 'iol', 'dynamips', 'qemu', 'docker', 'vpcs']) if (num(data[k]) !== null) metrics[k] = num(data[k]);
      this.info = { version, metrics, at: Date.now(), edition: version ? (/pro/i.test(version) ? 'pro' : 'community') : 'unknown' }; this.nextStatus = Date.now() + 120000;
    }).catch(() => { this.nextStatus = Date.now() + 1800000; }).finally(() => { this.statusJob = null; });
  }
  async edition() { if (this.known() === 'unknown') { this.loadStatus(); await Promise.race([this.statusJob, new Promise(r => setTimeout(r, this.conf.statusPatience ?? 3000))]); } return this.known(); }

  /* ---- templates and images ---- */
  async templates() {
    const { data } = await this.client.read('/list/templates/');
    return values(data).map(([id, d]) => { const s = String(d), missing = /\.missing$/.test(s); return { id, description: s.replace(/\.(missing|hided)$/, ''), missing }; });
  }
  async template(id) {
    const { data = {} } = await this.client.read('/list/templates/' + encodeURIComponent(id));
    const o = data.options || {}, val = k => o[k] ? o[k].value : undefined;
    return { id, type: data.type || 'qemu', description: String(data.description || id).replace(/\.(missing|hided)$/, ''), images: o.image ? values(o.image.list).map(([k, v]) => String(typeof v === 'string' ? v : k)).filter(Boolean) : [], needsImage: !!o.image,
      defaults: { image: val('image') || null, ram: num(val('ram')), cpu: num(val('cpu')), ethernet: data.type === 'vpcs' ? 1 : num(val('ethernet')), serial: num(val('serial')), nvram: num(val('nvram')), idlepc: val('idlepc') || null, icon: val('icon') || null, name: val('name') || null, console: val('console') || null } };
  }
  async networkTypes() { const { data } = await this.client.read('/list/networks'); return values(data).map(([id, label]) => ({ id, label: String(label) })); }

  /* ---- folders and labs ---- */
  async ensureFolder(folder) {
    const parts = folder.split('/').filter(Boolean);
    for (let i = 0; i < parts.length; i++) {
      const parent = '/' + parts.slice(0, i).join('/');
      const { data } = await this.client.read('/folders' + esc(parent === '/' ? '/' : parent));
      if (!values(data.folders).some(([, f]) => f.name === parts[i])) await this.client.call('POST', '/folders', { path: parent, name: parts[i] });
    }
  }
  async createLab(folder, { name, description, author }) { await this.client.call('POST', '/labs', { path: folder || '/', name, version: '1', author: author || '', description: description || '', body: '' }); return `${folder === '/' ? '' : folder}/${name}.unl`; }
  async deleteLab(path) { await this.client.call('DELETE', '/labs' + esc(path)); }
  lab(path) { return this.client.read('/labs' + esc(path)); }

  /* ---- nodes ---- */
  async nodes(path) {
    const { data } = await this.client.read(`/labs${esc(path)}/nodes`);
    return values(data).map(([k, n]) => ({ id: num(n.id) ?? Number(k), name: String(n.name), template: n.template, type: n.type, image: n.image || null, ram: num(n.ram), cpu: num(n.cpu), ethernet: num(n.ethernet), serial: num(n.serial), nvram: num(n.nvram), icon: n.icon || null, delay: num(n.delay) || 0,
      left: num(String(n.left).replace('%', '')) || 0, top: num(String(n.top).replace('%', '')) || 0, console: n.console || 'telnet', url: n.url || '', status: num(n.status) || 0 }));
  }
  /** 0 stopped, 1 stopped + locked, 2 running, 3 running + locked (UNetLab __node.php getStatus). */
  static running(status) { return status === 2 || status === 3; }
  async addNode(path, n, known) {
    const { data } = await this.client.call('POST', `/labs${esc(path)}/nodes`, this.nodeBody(n));
    let id = data && num(Array.isArray(data.id) ? data.id[0] : data.id);
    if (!id) { const made = (await this.nodes(path)).find(x => x.name === n.name && !known.includes(x.id)); id = made && made.id; } // older releases do not return the new id
    if (!id) throw new AppError('EVE_NODE_NOT_CREATED', 502, { name: n.name });
    return id;
  }
  nodeBody(n) {
    const b = { type: n.type, template: n.template, name: n.name, left: Math.round(n.x), top: Math.round(n.y), delay: n.delay || 0, config: 0, count: 1, postfix: 0 };
    for (const k of ['image', 'ram', 'cpu', 'ethernet', 'serial', 'nvram', 'idlepc', 'icon', 'console']) if (n[k] !== null && n[k] !== undefined && n[k] !== '') b[k] = n[k];
    if (n.type !== 'qemu') { delete b.cpu; delete b.console; }
    if (n.type !== 'iol') delete b.serial;
    for (const [k, v] of Object.entries(n.extra || {})) if (/^slot\d+$|^(uuid|firstmac)$/.test(k)) b[k] = v;
    return b;
  }
  async editNode(path, id, fields) { await this.client.call('PUT', `/labs${esc(path)}/nodes/${id}`, { id, ...fields }); }
  async deleteNode(path, id) { await this.client.call('DELETE', `/labs${esc(path)}/nodes/${id}`); }
  /** Reports only that EVE accepted the request: callers must poll nodes() to learn what really happened. */
  async nodeAction(path, id, action) {
    if (!['start', 'stop', 'wipe'].includes(action)) throw new AppError('EVE_UNSUPPORTED', 501, { action });
    const tail = action === 'stop' && await this.edition() === 'pro' ? '/stopmode=3' : '';
    await this.client.call('GET', `/labs${esc(path)}/nodes/${id}/${action}${tail}`);
  }
  async setConfig(path, id, text) {
    await this.client.call('PUT', `/labs${esc(path)}/configs/${id}`, { id, data: text, ...(await this.edition() === 'pro' ? { cfsid: 'default' } : {}) });
    await this.editNode(path, id, { config: 1 });
  }
  async interfaces(path, id) {
    const { data = {} } = await this.client.read(`/labs${esc(path)}/nodes/${id}/interfaces`);
    return { ethernet: Object.fromEntries(values(data.ethernet).map(([k, v]) => [k, { name: v.name, net: num(v.network_id) || 0 }])), serial: Object.fromEntries(values(data.serial).map(([k, v]) => [k, { name: v.name, node: num(v.remote_id) || 0, port: num(v.remote_if) || 0 }])) };
  }
  async connect(path, node, ifId, target) { await this.client.call('PUT', `/labs${esc(path)}/nodes/${node}/interfaces`, { [ifId]: String(target) }); }

  /* ---- networks ---- */
  async networks(path) { const { data } = await this.client.read(`/labs${esc(path)}/networks`); return values(data).map(([k, n]) => ({ id: num(n.id) ?? Number(k), name: String(n.name), type: n.type, left: num(String(n.left).replace('%', '')) || 0, top: num(String(n.top).replace('%', '')) || 0, visible: String(n.visibility ?? '1') !== '0' })); }
  async addNetwork(path, n) {
    const { data } = await this.client.call('POST', `/labs${esc(path)}/networks`, { type: n.type, name: n.name, left: Math.round(n.x), top: Math.round(n.y), visibility: 1, count: 1, postfix: 0 });
    let id = data && num(data.id); if (!id) { const m = (await this.networks(path)).filter(x => x.name === n.name).pop(); id = m && m.id; }
    if (!id) throw new AppError('EVE_NET_NOT_CREATED', 502, { name: n.name }); return id;
  }
  async hideNetwork(path, id) { await this.client.call('PUT', `/labs${esc(path)}/networks/${id}`, { visibility: 0 }); }
  async deleteNetwork(path, id) { await this.client.call('DELETE', `/labs${esc(path)}/networks/${id}`); }

  /** Where a node's real console listens. The host always comes from our own settings, never from the node URL. */
  consoleTarget(node) {
    const m = /^(\w+):\/\/.*?:(\d+)/.exec(node.url || '');
    if (!m) throw new AppError('CONSOLE_NO_URL', 502, { name: node.name });
    if (m[1] !== 'telnet') throw new AppError('CONSOLE_PROTOCOL', 501, { protocol: m[1] });
    const port = Number(m[2]); if (port < 1024 || port > 65535) throw new AppError('CONSOLE_NO_URL', 502, { name: node.name });
    return { host: this.conf.consoleHost || this.client.base.hostname.replace(/^\[|\]$/g, ''), port };
  }
}
