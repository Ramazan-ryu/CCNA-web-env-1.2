/**
 * TEST DOUBLE ONLY. Imitates the EVE-NG REST API and telnet consoles closely enough to test the adapter:
 * cookie sessions with one login per user, PHP's [] for empty maps, no id on node creation (Community),
 * and "success" for nodes that never start. The app itself has no way to load this file.
 */
import http from 'node:http';
import net from 'node:net';

export async function fakeEve({ version = '6.2.0-4', returnIds = false } = {}) {
  const st = { labs: new Map(), folders: new Set(['/']), session: null, logins: 0, calls: [], brokenImages: new Set(['vios-broken']), down: false, consoles: new Map(), failStart: new Set() };
  const TPL = { vios: ['Cisco vIOS Router', 'qemu', ['vios-159', 'vios-broken'], 4], viosl2: ['Cisco vIOS Switch.missing', 'qemu', [], 8], iol: ['Cisco IOL', 'iol', ['l3-adventerprise.bin'], 1], vpcs: ['Virtual PC (VPCS)', 'vpcs', null, 1] };
  const php = m => { const k = Object.keys(m); return k.length ? m : []; };
  const console_ = async (lab, n) => {
    const srv = net.createServer(s => { s.on('error', () => {}); s.write(Buffer.from([255, 251, 1, 255, 251, 3, 255, 253, 31])); s.write(`\r\n${n.name} con0 ready\r\n`); s.on('data', d => { srv.got = Buffer.concat([srv.got || Buffer.alloc(0), d]); let b = [...d]; const plain = []; for (let i = 0; i < b.length; i++) { if (b[i] === 255 && b[i + 1] !== 255) i += 2; else { if (b[i] === 255) i++; plain.push(b[i]); } } if (plain.length) s.write(Buffer.from(plain).toString('latin1').replace(/\xff/g, '\xff\xff'), 'latin1'); }); (srv.socks ||= new Set()).add(s); });
    await new Promise(r => srv.listen(0, '127.0.0.1', r)); n.port = srv.address().port; n.srv = srv; st.consoles.set(n.name, srv);
  };
  const halt = n => { if (n.srv) { for (const s of n.srv.socks || []) s.destroy(); n.srv.close(); } n.srv = null; n.status = 0; };
  const ethIds = n => n.type === 'iol' ? Array.from({ length: n.ethernet * 4 }, (_, i) => (i >> 2) + (i & 3) * 16) : Array.from({ length: n.ethernet }, (_, i) => i);
  const srv = http.createServer((req, res) => {
    let raw = ''; req.on('data', c => raw += c); req.on('end', async () => {
      if (st.down) return req.socket.destroy();
      const send = (code, status, message, data) => { res.writeHead(code, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ code, status, message, ...(data !== undefined ? { data } : {}) })); };
      const p = decodeURIComponent(req.url.replace(/^\/api/, '')), b = raw ? JSON.parse(raw) : {}, M = req.method; st.calls.push(`${M} ${p}`);
      if (p === '/auth/login') { st.logins++; if (b.username !== 'svc' || b.password !== 'evepass') return send(400, 'fail', 'Authentication failed: invalid username/password (90011).'); st.html5 = b.html5; st.session = 's' + st.logins; res.setHeader('Set-Cookie', `unetlab_session=${st.session}; Path=/api/`); return send(200, 'success', 'User logged in (90013).'); }
      if (!(req.headers.cookie || '').includes('unetlab_session=' + st.session) || !st.session) return send(412, 'unauthorized', 'User is not authenticated or session timed out (90001).');
      const ok = (d, m = 'ok') => send(200, 'success', m, d);
      if (p === '/auth') return ok({ role: 'admin', tenant: 0, username: 'svc' });
      if (p === '/status' && st.statusHangs) return; // seen on a real 6.2.0-4 server
      if (p === '/status') return ok({ version, qemu_version: '2.4.0', cpu: 7, mem: 41, swap: 0, disk: 22, cached: 10, iol: 0, dynamips: 0, qemu: 1 });
      if (p === '/list/templates/') return ok(Object.fromEntries(Object.entries(TPL).map(([k, v]) => [k, v[0]])));
      let m = /^\/list\/templates\/(.+)$/.exec(p); if (m) { const t = TPL[m[1]]; if (!t) return send(404, 'fail', 'Requested template is not valid (60031).'); return ok({ description: t[0], type: t[1], options: { name: { value: 'R' }, icon: { value: 'Router.png' }, ...(t[1] === 'vpcs' ? {} : { ethernet: { value: t[3] } }), ...(t[2] ? { image: { name: 'Image', type: 'list', value: t[2][0] || '', list: php(Object.fromEntries(t[2].map(i => [i, i]))) }, ram: { value: 512 } } : {}), ...(t[1] === 'qemu' ? { cpu: { value: 1 }, console: { value: 'telnet' } } : {}), ...(t[1] === 'iol' ? { serial: { value: 1 }, nvram: { value: 1024 } } : {}) } }); }
      if (p === '/list/networks') return ok({ bridge: 'bridge', ovs: 'ovs', pnet0: 'pnet0' });
      if (p.startsWith('/folders')) { if (M === 'POST') { st.folders.add((b.path === '/' ? '' : b.path) + '/' + b.name); return ok(); } const f = p.slice(8).replace(/\/$/, '') || '/'; return ok({ folders: [...st.folders].filter(x => x !== '/' && x.slice(0, x.lastIndexOf('/')) === (f === '/' ? '' : f)).map(x => ({ name: x.split('/').pop(), path: x })), labs: [] }); }
      if (p === '/labs' && M === 'POST') { const path = (b.path === '/' ? '' : b.path) + '/' + b.name + '.unl'; if (!/^[A-Za-z0-9_\s-]+$/.test(b.name)) return send(400, 'fail', 'bad name'); if (st.labs.has(path)) return send(400, 'fail', 'Lab already exists (60016).'); st.labs.set(path, { nodes: {}, nets: {} }); return ok(undefined, 'Lab has been created (60019).'); }
      m = /^\/labs(\/.+?\.unl)(\/.*)?$/.exec(p); const lab = m && st.labs.get(m[1]); if (!lab) return send(404, 'fail', 'Lab does not exist (60038).'); const s = m[2] || '';
      if (!s) { if (M === 'DELETE') { for (const n of Object.values(lab.nodes)) halt(n); st.labs.delete(m[1]); } return ok({ name: 'x' }); }
      const free = o => { let i = 1; while (o[i]) i++; return i; };
      if (s === '/nodes' && M === 'GET') return ok(php(Object.fromEntries(Object.entries(lab.nodes).map(([k, { srv: _s, if: _i, ser: _r, ...n }]) => [k, { ...n, url: `telnet://eve.internal:${n.port || 32768 + Number(k)}` }]))));
      if (s === '/nodes' && M === 'POST') { if (!TPL[b.template]) return send(400, 'fail', 'Cannot add node (20022).'); const id = free(lab.nodes); lab.nodes[id] = { id, status: 0, if: {}, ser: {}, ethernet: 1, serial: 0, ram: 256, image: '', ...b, id }; delete lab.nodes[id].count; delete lab.nodes[id].postfix; return send(201, 'success', 'Lab has been saved (60023).', returnIds ? { id } : undefined); }
      if (s === '/networks' && M === 'GET') return ok(php(lab.nets)); if (s === '/networks' && M === 'POST') { const id = free(lab.nets); lab.nets[id] = { id, name: b.name, type: b.type, left: b.left, top: b.top, visibility: b.visibility }; return send(201, 'success', 'ok', { id }); }
      let k = /^\/networks\/(\d+)$/.exec(s); if (k) { if (M === 'DELETE') { delete lab.nets[k[1]]; for (const n of Object.values(lab.nodes)) for (const i of Object.keys(n.if)) if (n.if[i] === Number(k[1])) delete n.if[i]; } else Object.assign(lab.nets[k[1]], b); return ok(); }
      k = /^\/configs\/(\d+)$/.exec(s); if (k) { lab.nodes[k[1]].cfg = b.data; return ok(); }
      k = /^\/nodes\/(\d+)(?:\/(\w+)(\/stopmode=3)?)?$/.exec(s); const n = k && lab.nodes[k[1]]; if (!n) return send(400, 'fail', 'Request not valid (60027).');
      if (k[2] === 'interfaces') {
        if (M === 'PUT') { for (const [i, v] of Object.entries(b)) { if (v.includes(':')) { const [rn, ri] = v.split(':').map(Number); n.ser[i] = [rn, ri]; lab.nodes[rn].ser[ri] = [n.id, Number(i)]; } else if (v === '') { delete n.if[i]; if (n.ser[i]) { const [rn, ri] = n.ser[i]; delete lab.nodes[rn].ser[ri]; delete n.ser[i]; } } else { if (!lab.nets[v] || !ethIds(n).includes(Number(i))) return send(400, 'fail', 'Failed to link (20034).'); n.if[i] = Number(v); } } return send(201, 'success', 'saved'); }
        const e = ethIds(n).map(i => [i, { name: n.type === 'iol' ? `e${i % 16}/${i >> 4}` : `Gi0/${i}`, network_id: n.if[i] || 0 }]), ser = n.type === 'iol' ? Array.from({ length: n.serial * 4 }, (_, i) => n.ethernet + (i >> 2) + (i & 3) * 16).map(i => [i, { name: `s${i % 16}/${i >> 4}`, remote_id: (n.ser[i] || [0])[0], remote_if: (n.ser[i] || [0, 0])[1] }]) : [];
        return ok({ id: n.id, sort: n.type, ethernet: n.type === 'iol' ? Object.fromEntries(e) : e.map(x => x[1]), serial: php(Object.fromEntries(ser)) });
      }
      if (k[2] === 'start') { if (st.failStart.has(n.name)) return send(400, 'error', 'Failed to start node (12).'); if (!st.brokenImages.has(n.image) && !n.srv) { await console_(lab, n); setTimeout(() => { if (n.srv) n.status = 2; }, 60); } return ok(undefined, 'Node started (80049).'); }
      if (k[2] === 'stop') { halt(n); return ok(); } if (k[2] === 'wipe') { n.wiped = true; return ok(); }
      if (M === 'DELETE') { halt(n); delete lab.nodes[k[1]]; return ok(); } if (M === 'PUT') { Object.assign(n, b, { id: n.id }); return send(201, 'success', 'saved'); }
      return send(400, 'fail', 'Request not valid (60027).');
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  return { url: `http://127.0.0.1:${srv.address().port}`, st, close: () => { for (const l of st.labs.values()) for (const n of Object.values(l.nodes)) halt(n); srv.closeAllConnections(); srv.close(); } };
}
