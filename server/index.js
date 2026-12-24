import { readFileSync, existsSync } from 'node:fs';
import { createApp } from './app.js';
import { log } from './log.js';

if (existsSync('.env')) process.loadEnvFile('.env');
const e = process.env;
const { server, close } = createApp({
  dataDir: e.DATA_DIR || './data', secret: e.APP_SECRET || null, trustProxy: e.TRUST_PROXY ? (Number(e.TRUST_PROXY) || e.TRUST_PROXY) : false,
  cookieSecure: e.COOKIE_SECURE === '1' ? true : undefined, tls: e.TLS_CERT && e.TLS_KEY ? { cert: readFileSync(e.TLS_CERT), key: readFileSync(e.TLS_KEY) } : null,
  onSetupCode: c => process.stdout.write(`\n  First start: open the app and create the administrator with this setup code: ${c}\n\n`),
});
const host = e.HOST || '127.0.0.1', port = Number(e.PORT) || 8080;
server.listen(port, host, () => log.info('listening', { host, port, tls: !!e.TLS_CERT }));
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => close().then(() => process.exit(0)));
