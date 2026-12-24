import { randomBytes, scryptSync, timingSafeEqual, createCipheriv, createDecipheriv, createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const token = (n = 32) => randomBytes(n).toString('base64url');
export const sha = s => createHash('sha256').update(s).digest('hex');
export const id = () => randomBytes(6).toString('hex');

export function hashPassword(pw) { const salt = randomBytes(16); return `${salt.toString('base64')}:${scryptSync(pw, salt, 64).toString('base64')}`; }
export function checkPassword(pw, stored) {
  const [salt, hash] = stored.split(':').map(x => Buffer.from(x, 'base64'));
  return timingSafeEqual(scryptSync(pw, salt, 64), hash);
}

/** AES-256-GCM box for the EVE-NG password. Key: APP_SECRET, or a generated file only the app can read. */
export function makeBox(dataDir, secret) {
  if (!secret) {
    const f = join(dataDir, 'secret.key');
    if (!existsSync(f)) writeFileSync(f, token(48), { mode: 0o600 });
    secret = readFileSync(f, 'utf8');
  }
  const key = scryptSync(secret, 'ccna-web-env/v1', 32);
  return {
    seal(text) { const iv = randomBytes(12), c = createCipheriv('aes-256-gcm', key, iv), body = Buffer.concat([c.update(text, 'utf8'), c.final()]); return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64'); },
    open(sealed) { const b = Buffer.from(sealed, 'base64'), d = createDecipheriv('aes-256-gcm', key, b.subarray(0, 12)); d.setAuthTag(b.subarray(12, 28)); return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8'); },
  };
}
