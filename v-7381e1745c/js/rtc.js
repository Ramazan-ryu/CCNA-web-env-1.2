/** Two browsers talk to each other directly. This website has no server in between, so the two people exchange two codes by any messenger. */
export const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun.cloudflare.com:3478'] }] };
const b64 = b => { let s = ''; for (const x of b) s += String.fromCharCode(x); return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }, raw = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const through = async (bytes, s) => new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(s)).arrayBuffer());
/** The description of a connection as a code: a mark in front says what the code is for */
export const pack = async (mark, d) => mark + b64(await through(new TextEncoder().encode(JSON.stringify({ t: d.type, s: d.sdp })), new CompressionStream('deflate-raw')));
export async function unpack(mark, text, want) { const m = new RegExp(mark.replace('.', '\\.') + '([\\w-]{20,20000})').exec(String(text).replace(/\s+/g, '')); if (!m) throw new Error('code'); const o = JSON.parse(new TextDecoder().decode(await through(raw(m[1]), new DecompressionStream('deflate-raw')))); if (!['offer', 'answer'].includes(o.t) || typeof o.s !== 'string' || (want && o.t !== want)) throw new Error('code'); return { type: o.t, sdp: o.s }; }
/** Waits until the browser has found its addresses, or four seconds */
export const gathered = p => new Promise(r => { if (p.iceGatheringState === 'complete') return r(); const k = setTimeout(r, 4000); p.onicegatheringstatechange = () => { if (p.iceGatheringState === 'complete') { clearTimeout(k); r(); } }; });
export const able = () => 'RTCPeerConnection' in window && 'CompressionStream' in window;
