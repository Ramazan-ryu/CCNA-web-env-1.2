/** Colours for the whole site, and for devices, cables, notes and zones. The values are in styles.css, by name. */
export const HUES = ['green', 'sky', 'blue', 'yellow', 'red', 'pink', 'grey', 'dark'], NEON = ['neon-green', 'neon-cyan', 'neon-blue', 'neon-purple', 'neon-pink', 'neon-red', 'neon-orange', 'neon-yellow'], ALL = [...HUES, ...NEON];
/** Keeps a colour from a file only if it is one of ours */
export const hueOf = o => ALL.includes(o && o.color) ? { color: o.color } : {};
