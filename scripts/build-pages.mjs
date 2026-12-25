/** Builds the website with simulated devices for GitHub Pages into dist/. Usage: npm run build:pages */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true }); cpSync('web', 'dist', { recursive: true });
for (const [to, from, files] of [['xterm', '@xterm/xterm', ['css/xterm.css', 'lib/xterm.mjs', 'LICENSE']], ['fit', '@xterm/addon-fit', ['lib/addon-fit.mjs', 'LICENSE']], ['yaml', 'js-yaml', ['dist/js-yaml.mjs', 'LICENSE']], ['v86', 'v86', ['build/libv86.mjs', 'build/v86.wasm', 'LICENSE']]]) for (const f of files) { const d = `dist/vendor/${to}/${f}`; mkdirSync(d.replace(/\/[^/]*$/, ''), { recursive: true }); cpSync(`node_modules/${from}/${f}`, d); }
const s = readdirSync('web/starters').sort().map(f => ({ key: f.slice(0, -5), ...JSON.parse(readFileSync('web/starters/' + f, 'utf8')) })); writeFileSync('dist/starters/index.json', JSON.stringify(s));
/* Browsers keep files for minutes. A folder named after the content stops them from mixing two versions of the site. */
const sum = createHash('sha256'); for (const f of readdirSync('dist', { recursive: true }).sort()) if (/\.\w+$/.test(f)) sum.update(f).update(readFileSync('dist/' + f)); const v = 'v-' + sum.digest('hex').slice(0, 10); mkdirSync('dist/' + v);
for (const f of ['js', 'locales', 'starters', 'vendor', 'vm', 'styles.css']) renameSync('dist/' + f, `dist/${v}/${f}`);
writeFileSync('dist/index.html', readFileSync('web/index.html', 'utf8').replace('<html lang="en">', '<html lang="en" data-mode="static">').replace(/(href|src)="(js|vendor|styles)/g, `$1="${v}/$2`)); writeFileSync('dist/.nojekyll', '');
console.log('dist/ is ready');
