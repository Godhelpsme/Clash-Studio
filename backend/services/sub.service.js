import crypto from 'node:crypto';
import { getActiveStorageDriver, getSettingJson, setSettingJson } from './storage.service.js';

const SUB_TOKEN_KEY = 'sub_token';
const SUB_TOKEN_LEGACY_FILE = 'sub-token.json';

let cachedSubToken = null;
let cachedDriver = null;

const getEnvSubToken = () => {
  const raw = process.env.SUB_TOKEN;
  return typeof raw === 'string' && raw.trim().length >= 12 ? raw.trim() : null;
};

const generateRandomSubToken = () => crypto.randomBytes(18).toString('base64url');

export const resetSubTokenCache = () => {
  cachedSubToken = null;
  cachedDriver = null;
};

export const getSubTokenInfo = async () => {
  const envToken = getEnvSubToken();
  if (envToken) {
    return { token: envToken, lockedByEnv: true };
  }

  const currentDriver = getActiveStorageDriver();
  if (cachedSubToken && cachedDriver === currentDriver) {
    return { token: cachedSubToken, lockedByEnv: false };
  }

  const parsed = await getSettingJson(SUB_TOKEN_KEY, SUB_TOKEN_LEGACY_FILE);
  if (typeof parsed?.token === 'string' && parsed.token.trim().length >= 12) {
    cachedSubToken = parsed.token.trim();
    cachedDriver = currentDriver;
    return { token: cachedSubToken, lockedByEnv: false };
  }

  cachedSubToken = generateRandomSubToken();
  cachedDriver = currentDriver;
  await setSettingJson(
    SUB_TOKEN_KEY,
    { token: cachedSubToken, updatedAt: new Date().toISOString() },
    SUB_TOKEN_LEGACY_FILE
  );
  return { token: cachedSubToken, lockedByEnv: false };
};

export const rotateSubToken = async () => {
  if (getEnvSubToken()) {
    const err = new Error('SUB_TOKEN 由环境变量固定，无法在线轮换');
    err.status = 400;
    throw err;
  }

  cachedSubToken = generateRandomSubToken();
  cachedDriver = getActiveStorageDriver();
  await setSettingJson(
    SUB_TOKEN_KEY,
    { token: cachedSubToken, updatedAt: new Date().toISOString() },
    SUB_TOKEN_LEGACY_FILE
  );
  return { token: cachedSubToken, lockedByEnv: false };
};

export const verifySubToken = async (candidate) => {
  if (typeof candidate !== 'string' || candidate.trim() === '') return false;
  const { token } = await getSubTokenInfo();
  const a = Buffer.from(candidate.trim(), 'utf8');
  const b = Buffer.from(token, 'utf8');
  if (a.length !== b.length) return false;
  return crypto.timingSafeEqual(a, b);
};
