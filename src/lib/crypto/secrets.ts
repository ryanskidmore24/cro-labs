import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';

/**
 * Encrypts integration tokens before they are stored (AES-256-GCM).
 *
 * `owner` ties a stored value to the account and integration it belongs to: a
 * token copied into another account's row will not decrypt.
 */
const VERSION = 'v1';

function key(): Buffer {
  const raw = process.env.TOKEN_ENCRYPTION_KEY;
  const decoded = raw ? Buffer.from(raw, 'base64') : null;
  if (decoded?.length !== 32) {
    throw new Error('TOKEN_ENCRYPTION_KEY must be 32 random bytes in base64. Create one with: openssl rand -base64 32');
  }
  return decoded;
}

export function encryptSecret(plain: string, owner: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(owner));
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return [VERSION, iv.toString('base64url'), cipher.getAuthTag().toString('base64url'), data.toString('base64url')].join('.');
}

export function decryptSecret(stored: string, owner: string): string {
  const [version, iv, tag, data] = stored.split('.');
  if (version !== VERSION || !iv || !tag || data === undefined) {
    throw new Error('Stored token is not encrypted. Reconnect the integration.');
  }
  const decipher = createDecipheriv('aes-256-gcm', key(), Buffer.from(iv, 'base64url'), { authTagLength: 16 });
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(Buffer.from(tag, 'base64url'));
  return Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]).toString('utf8');
}
