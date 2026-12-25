/** Files of the real Linux, kept in this browser: one packed archive for each computer of a lab */
const open = () => new Promise((ok, no) => { const q = indexedDB.open('ccna-linux', 1); q.onupgradeneeded = () => q.result.createObjectStore('files'); q.onsuccess = () => ok(q.result); q.onerror = () => no(q.error); });
const run = async (mode, fn) => { if (typeof indexedDB === 'undefined') return null; try { const db = await open(); return await new Promise((ok, no) => { const q = fn(db.transaction('files', mode).objectStore('files')); q.onsuccess = () => { ok(q.result ?? null); db.close(); }; q.onerror = () => { no(q.error); db.close(); }; }); } catch (e) { console.warn('Linux files', e); return null; } };
export const loadFiles = key => run('readonly', s => s.get(key)), saveFiles = (key, bytes) => run('readwrite', s => s.put(bytes, key)), dropFiles = key => run('readwrite', s => s.delete(key));
/** A lab was deleted: its files go too */
export const dropLab = lab => run('readwrite', s => s.delete(IDBKeyRange.bound(lab + '/', lab + '0', false, true)));
