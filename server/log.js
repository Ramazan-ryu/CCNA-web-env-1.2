/** Structured JSON logs. Anything whose key looks secret is masked before it is written. */
const SECRET = /pass|secret|token|cookie|authorization|ticket|config$|^ca$/i;
export function redact(v, depth = 0) {
  if (v === null || typeof v !== 'object' || depth > 5) return v;
  if (Array.isArray(v)) return v.map(x => redact(x, depth + 1));
  return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, SECRET.test(k) && x ? '[redacted]' : redact(x, depth + 1)]));
}
let sink = line => process.stdout.write(line + '\n');
export const setSink = fn => { sink = fn; };
const write = level => (event, data = {}) => sink(JSON.stringify({ t: new Date().toISOString(), level, event, ...redact(data) }));
export const log = { info: write('info'), warn: write('warn'), error: write('error') };
