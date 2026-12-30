import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { dataDir } from './path.service.js';

const LEGACY_FALLBACK_SECRET = 'clash-studio-webdav-default-key';
const LOCAL_MASTER_KEY_FILE = path.join(dataDir, '.master.key');

let cachedLocalKey = null;

const getOrCreateLocalMasterSecret = () => {
  if (cachedLocalKey) return cachedLocalKey;
  try {
    if (fs.existsSync(LOCAL_MASTER_KEY_FILE)) {
      const existing = fs.readFileSync(LOCAL_MASTER_KEY_FILE, 'utf8').trim();
      if (existing.length >= 32) {
        cachedLocalKey = existing;
        return cachedLocalKey;
      }
    }
    fs.mkdirSync(dataDir, { recursive: true });
    const generated = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(LOCAL_MASTER_KEY_FILE, generated, { encoding: 'utf8', mode: 0o600 });
    cachedLocalKey = generated;
    return cachedLocalKey;
  } catch {
    return LEGACY_FALLBACK_SECRET;
  }
};

const deriveKey = (secret) => crypto.createHash('sha256').update(String(secret)).digest();

const getPrimaryCipherKey = () => {
  const envSecret =
    (typeof process.env.AUTH_JWT_SECRET === 'string' && process.env.AUTH_JWT_SECRET.trim()) || '';
  return deriveKey(envSecret || getOrCreateLocalMasterSecret());
};

export const encryptSecret = (plain) => {
  if (!plain) return '';
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getPrimaryCipherKey(), iv);
  const enc = Buffer.concat([cipher.update(String(plain), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `enc:v1:${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
};

const tryDecryptWithKey = (stored, keyBuf) => {
  const [, , ivB64, tagB64, dataB64] = stored.split(':');
  const decipher = crypto.createDecipheriv('aes-256-gcm', keyBuf, Buffer.from(ivB64, 'base64'));
  decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
  const dec = Buffer.concat([
    decipher.update(Buffer.from(dataB64, 'base64')),
    decipher.final()
  ]);
  return dec.toString('utf8');
};

export const decryptSecret = (stored) => {
  if (!stored || typeof stored !== 'string') return '';
  if (!stored.startsWith('enc:v1:')) return stored;

  try {
    return tryDecryptWithKey(stored, getPrimaryCipherKey());
  } catch {
    // Backward compatibility with ciphertexts encrypted under legacy fallback key
    try {
      return tryDecryptWithKey(stored, deriveKey(LEGACY_FALLBACK_SECRET));
    } catch {
      return '';
    }
  }
};
