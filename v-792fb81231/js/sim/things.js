/** Smart things and the surroundings they live in. A sensor reads the surroundings, a device changes them, as in a real house. */
/* k: act = can be switched, bin = yes or no, num = measures a number. fx: what a running device does to the surroundings every second. */
export const THING = {
  lamp: { k: 'act', g: 'home', fx: { light: 25 }, pt: 'Light' }, led: { k: 'act', g: 'home', fx: { light: 8 }, pt: 'Smart LED' }, fan: { k: 'act', g: 'home', fx: { temp: -.12, smoke: -1 }, pt: 'Fan' }, door: { k: 'act', g: 'home', open: 1, pt: 'Door' },
  window: { k: 'act', g: 'home', open: 1, pt: 'Window' }, blind: { k: 'act', g: 'home', open: 1, pt: 'Thing' }, garage: { k: 'act', g: 'home', open: 1, pt: 'Garage Door' }, oven: { k: 'act', g: 'home', fx: { temp: .05, sound: 20 }, pt: 'Appliance' }, coffee: { k: 'act', g: 'home', fx: { temp: .02 }, pt: 'Appliance' }, speaker: { k: 'act', g: 'home', fx: { sound: 35 }, pt: 'Home Speaker' }, camera: { k: 'act', g: 'home', pt: 'Webcam' },
  ac: { k: 'act', g: 'climate', fx: { temp: -.4, humid: -.3 }, pt: 'Air Conditioner' }, heater: { k: 'act', g: 'climate', fx: { temp: .4, humid: -.1 }, pt: 'Furnace' }, humidifier: { k: 'act', g: 'climate', fx: { humid: .8 }, pt: 'Humidifier' }, purifier: { k: 'act', g: 'climate', fx: { smoke: -3, co2: -25 }, pt: 'Air Cooler' },
  temp: { k: 'num', g: 'climate', env: 'temp', unit: '°C', min: -20, max: 60, pt: 'Temperature Monitor' }, humid: { k: 'num', g: 'climate', env: 'humid', unit: '%', min: 0, max: 100, pt: 'Humidity Monitor' }, co2: { k: 'num', g: 'climate', env: 'co2', unit: 'ppm', min: 300, max: 5000, pt: 'Carbon Dioxide Detector' },
  motion: { k: 'bin', g: 'safety', env: 'motion', pt: 'Motion Detector' }, smoke: { k: 'num', g: 'safety', env: 'smoke', unit: '%', min: 0, max: 100, pt: 'Smoke Detector' }, siren: { k: 'act', g: 'safety', fx: { sound: 60 }, pt: 'Siren' }, sprinkler: { k: 'act', g: 'safety', fx: { smoke: -6, water: .3, humid: .5 }, pt: 'Ceiling Sprinkler' }, rfid: { k: 'bin', g: 'safety', pt: 'RFID Reader' }, button: { k: 'bin', g: 'safety', pt: 'Push Button' }, sound: { k: 'num', g: 'safety', env: 'sound', unit: 'dB', min: 0, max: 140, pt: 'Sound Sensor' },
  light: { k: 'num', g: 'city', env: 'light', unit: '%', min: 0, max: 100, pt: 'Photo Sensor' }, wind: { k: 'num', g: 'city', env: 'wind', unit: 'm/s', min: 0, max: 40, pt: 'Wind Detector' }, water: { k: 'num', g: 'city', env: 'water', unit: 'cm', min: 0, max: 100, pt: 'Water Level Monitor' }, street: { k: 'act', g: 'city', fx: { light: 15 }, pt: 'Street Lamp' }, lawn: { k: 'act', g: 'city', fx: { humid: .4, water: .1 }, pt: 'Lawn Sprinkler' }, drain: { k: 'act', g: 'city', fx: { water: -1.5 }, pt: 'Water Drain' },
  solar: { k: 'num', g: 'city', env: 'light', unit: 'W', min: 0, max: 300, scale: 3, pt: 'Solar Panel' }, turbine: { k: 'num', g: 'city', env: 'wind', unit: 'W', min: 0, max: 2000, scale: 50, pt: 'Wind Turbine' },
};
export const THINGS = Object.keys(THING), GROUPS = ['home', 'climate', 'safety', 'city'], isNum = type => THING[type].k === 'num', isAct = type => THING[type].k === 'act', isActor = type => THING[type].k !== 'num';
/** The surroundings: [lowest, highest, usual value, speed of the way back to it] */
export const ENV = { temp: [-20, 60, 21, .02], humid: [0, 100, 45, .02], light: [0, 100, 60, 1], smoke: [0, 100, 0, .04], co2: [300, 5000, 450, .02], sound: [0, 140, 30, 1], wind: [0, 40, 3, 0], water: [0, 100, 0, .002] };
export const newEnv = () => ({ on: false, time: 720, fast: true, out: 15, motion: false, base: Object.fromEntries(Object.entries(ENV).map(([k, v]) => [k, v[2]])), vals: Object.fromEntries(Object.entries(ENV).map(([k, v]) => [k, v[2]])) });
/** Untrusted text from a file to a clean set of values */
export function cleanEnv(e) {
  if (!e || typeof e !== 'object') return null; const o = newEnv(), num = (v, lo, hi, d) => Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : d; for (const k of ['base', 'vals']) for (const [n, [lo, hi, d]] of Object.entries(ENV)) o[k][n] = num((e[k] || {})[n], lo, hi, d);
  return { ...o, on: !!e.on, motion: !!e.motion, fast: e.fast !== false, time: num(e.time, 0, 1439, 720), out: num(e.out, -40, 60, 15) };
}
/** What a sensor shows: its own hand-set value, or the surroundings when they are switched on */
export function reading(x, env) { const T = THING[x.type]; if (T.k !== 'num') return x.on; if (!env || !env.on || x.hand) return x.value; return Math.round(env.vals[T.env] * (T.scale || 1) * 10) / 10; }
export const sensed = (x, env) => THING[x.type].env === 'motion' && env && env.on && !x.hand ? env.motion : x.on;
/** Daylight between 6 and 20 o'clock, in percent */
export const daylight = t => { const h = t / 60; return h <= 6 || h >= 20 ? 0 : Math.round(Math.sin((h - 6) / 14 * Math.PI) * 100); };
/** One second passes. In fast time a day lasts 24 minutes, otherwise the clock stands still. */
export function step(env, running) {
  const v = env.vals, open = running.filter(x => ['window', 'door', 'garage'].includes(x.type)).length, lit = running.some(x => x.type === 'blind'); if (env.fast) env.time = (env.time + 1) % 1440; const sum = {}, blinds = running.blinds;
  for (const x of running) for (const [k, n] of Object.entries(THING[x.type].fx || {})) sum[k] = (sum[k] || 0) + n;
  for (const [k, [lo, hi, , back]] of Object.entries(ENV)) {
    if (k === 'light') { const day = env.fast ? daylight(env.time) : env.base.light, want = Math.min(100, day * (blinds && !lit ? .15 : 1) + (sum.light || 0)); v.light += (want - v.light) * .5; } else if (k === 'sound') v.sound = Math.min(hi, env.base.sound + (sum.sound || 0));
    else { const to = k === 'temp' ? env.base.temp + (open ? (env.out - env.base.temp) * .8 : 0) : k === 'smoke' && open ? 0 : env.base[k], pull = back * (open ? 1 + open * 3 : 1); v[k] += (sum[k] || 0) + (to - v[k]) * pull; }
    v[k] = Math.min(hi, Math.max(lo, v[k]));
  }
}
