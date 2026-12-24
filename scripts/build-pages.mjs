/** Builds the website with simulated devices for GitHub Pages into dist/. Usage: npm run build:pages */
import { cpSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
rmSync('dist', { recursive: true, force: true }); cpSync('web', 'dist', { recursive: true });
for (const [to, from, files] of [['xterm', '@xterm/xterm', ['css/xterm.css', 'lib/xterm.mjs', 'LICENSE']], ['fit', '@xterm/addon-fit', ['lib/addon-fit.mjs', 'LICENSE']], ['yaml', 'js-yaml', ['dist/js-yaml.mjs', 'LICENSE']]]) for (const f of files) { const d = `dist/vendor/${to}/${f}`; mkdirSync(d.replace(/\/[^/]*$/, ''), { recursive: true }); cpSync(`node_modules/${from}/${f}`, d); }
const s = readdirSync('web/starters').sort().map(f => ({ key: f.slice(0, -5), ...JSON.parse(readFileSync('web/starters/' + f, 'utf8')) })); writeFileSync('dist/starters/index.json', JSON.stringify(s));
writeFileSync('dist/index.html', readFileSync('web/index.html', 'utf8').replace('<html lang="en">', '<html lang="en" data-mode="static">')); writeFileSync('dist/.nojekyll', '');
console.log('dist/ is ready');
