/** Sounds of the simulated phones. Made in the browser; a recording never leaves it. */
let ctx = null, now = null; const ac = () => { ctx ||= new (window.AudioContext || window.webkitAudioContext)(); if (ctx.state === 'suspended') ctx.resume(); return ctx; };
const DTMF = { 1: [697, 1209], 2: [697, 1336], 3: [697, 1477], 4: [770, 1209], 5: [770, 1336], 6: [770, 1477], 7: [852, 1209], 8: [852, 1336], 9: [852, 1477], '*': [941, 1209], 0: [941, 1336], '#': [941, 1477] };
function tone(freqs, from, len, vol = .08) { const c = ac(), g = c.createGain(); g.connect(c.destination); g.gain.setValueAtTime(0, from); g.gain.linearRampToValueAtTime(vol, from + .01); g.gain.setValueAtTime(vol, from + len - .02); g.gain.linearRampToValueAtTime(0, from + len); return freqs.map(f => { const o = c.createOscillator(); o.frequency.value = f; o.connect(g); o.start(from); o.stop(from + len); return o; }); }
export const key = k => { try { tone(DTMF[k], ac().currentTime, .14); } catch { /* no sound device */ } };
/** Repeats a pattern until stop(): the bell of the called phone, the tone for the caller, or busy */
export function loop(kind) {
  if (now && now.kind === kind) return; stop(); if (!kind) return; const p = { ring: [[[1000, 1250], 0, .35], [[1000, 1250], .5, .35], 3], dial: [[[425], 0, 1], 4], busy: [[[425], 0, .35], .7] }[kind], every = p.at(-1), me = now = { kind, list: [], timer: null, n: 0 };
  const play = () => { if (now !== me) return; try { const at = ac().currentTime + .02; me.list = p.slice(0, -1).flatMap(([f, a, l]) => tone(f, at + a, l, kind === 'ring' ? .05 : .08)); } catch { /* no sound device */ } if (kind === 'busy' && ++me.n > 5) return stop(); me.timer = setTimeout(play, every * 1000); }; play();
}
export function stop() { if (!now) return; clearTimeout(now.timer); for (const o of now.list) try { o.stop(); } catch { /* already over */ } now = null; }
/** Reads a sentence aloud, as the other phone would play it */
export function say(text, lang) { if (!('speechSynthesis' in window)) return false; const u = new SpeechSynthesisUtterance(text); u.lang = lang; speechSynthesis.cancel(); speechSynthesis.speak(u); return true; }
/** Records while the button is held; the result is played as the other phone's loudspeaker. Returns a function that ends the recording. */
export async function record() {
  const s = await navigator.mediaDevices.getUserMedia({ audio: true }), r = new MediaRecorder(s), parts = []; r.ondataavailable = e => parts.push(e.data); const done = new Promise(res => { r.onstop = () => { s.getTracks().forEach(x => x.stop()); res(new Blob(parts, { type: r.mimeType })); }; }); r.start(); const limit = setTimeout(() => r.state !== 'inactive' && r.stop(), 20000);
  return async () => { clearTimeout(limit); if (r.state !== 'inactive') r.stop(); const url = URL.createObjectURL(await done), a = new Audio(url); a.onended = () => URL.revokeObjectURL(url); await a.play(); };
}
