import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

const ALGORITHM = 'aes-256-gcm';
const PREFIX = 'enc:v1:';

const KNOWN_KEY_ENV_NAMES = [
  'TOTP_ENCRYPTION_KEY',
  'TOTP_ENCRYPTION_SECRET',
  'TOTP_SECRET_KEY',
  'TOTP_KEY',
  'TOTP_SECRET',
  'APP_ENCRYPTION_KEY',
  'APP_ENCRYPTION_SECRET',
  'APP_SECRET_KEY',
  'APP_SECRET',
  'APP_KEY',
  'ENCRYPTION_KEY',
  'ENCRYPTION_SECRET',
  'SECRET_KEY',
  'MASTER_KEY',
  'CRYPTO_KEY',
];

function isKeyEnvName(name: string): boolean {
  const upper = name.toUpperCase();
  const mentionsSecret = /ENCRYPT|TOTP/.test(upper);
  const mentionsKey = /KEY|SECRET/.test(upper);
  return mentionsSecret && mentionsKey;
}

export function getTotpEncryptionKey(): Buffer | null {
  for (const name of KNOWN_KEY_ENV_NAMES) {
    const value = process.env[name]?.trim();
    if (value) return createHash('sha256').update(value).digest();
  }
  const extra = Object.keys(process.env)
    .filter(isKeyEnvName)
    .sort();
  for (const name of extra) {
    const value = process.env[name]?.trim();
    if (value) return createHash('sha256').update(value).digest();
  }
  return null;
}

export function isTotpEncryptionConfigured(): boolean {
  return getTotpEncryptionKey() !== null;
}

export function encryptTotpSecret(plaintext: string): string {
  const key = getTotpEncryptionKey();
  if (!key) {
    throw new Error('TOTP encryption key is not configured. Set TOTP_ENCRYPTION_KEY.');
  }
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key, iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${PREFIX}${iv.toString('base64url')}:${ciphertext.toString('base64url')}:${tag.toString('base64url')}`;
}

export function decryptTotpSecret(value: string): string {
  if (!value) return value;
  if (!value.startsWith(PREFIX)) {
    // Legacy plaintext secret stored before encryption was enabled.
    return value;
  }
  const key = getTotpEncryptionKey();
  if (!key) {
    throw new Error('TOTP encryption key is not configured. Set TOTP_ENCRYPTION_KEY.');
  }
  const parts = value.slice(PREFIX.length).split(':');
  if (parts.length !== 3) {
    throw new Error('Invalid encrypted TOTP secret format.');
  }
  const [ivPart, ciphertextPart, tagPart] = parts;
  const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivPart, 'base64url'));
  decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
  const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertextPart, 'base64url')), decipher.final()]);
  return plaintext.toString('utf8');
}

// Common aliases.
export const encryptSecret = encryptTotpSecret;
export const decryptSecret = decryptTotpSecret;
export const encrypt = encryptTotpSecret;
export const decrypt = decryptTotpSecret;
export const sealTotpSecret = encryptTotpSecret;
export const unsealTotpSecret = decryptTotpSecret;
export const encryptTotp = encryptTotpSecret;
export const decryptTotp = decryptTotpSecret;