import { getSettingJson, setSettingJson } from './storage.service.js';
import { readConfigFile } from './file.service.js';
import { decryptSecret, encryptSecret } from './crypto.service.js';
import { assertNotCloudMetadataUrl } from './converter.service.js';

const MIHOMO_SETTING_KEY = 'mihomo_controller';
const MIHOMO_LEGACY_FILE = 'mihomo-controller.json';
const REQUEST_TIMEOUT_MS = 8000;

const getEnvDefaults = () => ({
  controllerUrl: (process.env.MIHOMO_CONTROLLER_URL || '').trim(),
  secret: (process.env.MIHOMO_CONTROLLER_SECRET || '').trim(),
  mihomoConfigDir: (process.env.MIHOMO_CONFIG_DIR || '/root/.config/mihomo').trim(),
  reloadMode: process.env.MIHOMO_RELOAD_MODE === 'payload' ? 'payload' : 'path',
  autoReload: process.env.MIHOMO_AUTO_RELOAD === 'true'
});

const normalizeControllerUrl = (rawUrl) => {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    const err = new Error('无效的 Mihomo Controller URL 格式（示例：http://mihomo:9090）');
    err.status = 400;
    throw err;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error('Mihomo Controller URL 仅支持 http 或 https 协议');
    err.status = 400;
    throw err;
  }
  return trimmed;
};

export const loadMihomoSettings = async () => {
  const defaults = getEnvDefaults();
  const saved = await getSettingJson(MIHOMO_SETTING_KEY, MIHOMO_LEGACY_FILE);
  if (!saved) return defaults;

  const storedSecret =
    typeof saved.secretEnc === 'string'
      ? decryptSecret(saved.secretEnc)
      : typeof saved.secret === 'string'
        ? saved.secret
        : defaults.secret;

  return {
    controllerUrl:
      typeof saved.controllerUrl === 'string' ? saved.controllerUrl : defaults.controllerUrl,
    secret: storedSecret,
    mihomoConfigDir:
      typeof saved.mihomoConfigDir === 'string' && saved.mihomoConfigDir.trim()
        ? saved.mihomoConfigDir.trim()
        : defaults.mihomoConfigDir,
    reloadMode: saved.reloadMode === 'payload' ? 'payload' : defaults.reloadMode,
    autoReload:
      typeof saved.autoReload === 'boolean' ? saved.autoReload : defaults.autoReload
  };
};

export const getPublicMihomoSettings = async () => {
  const settings = await loadMihomoSettings();
  return {
    controllerUrl: settings.controllerUrl,
    hasSecret: Boolean(settings.secret),
    mihomoConfigDir: settings.mihomoConfigDir,
    reloadMode: settings.reloadMode,
    autoReload: settings.autoReload
  };
};

export const saveMihomoSettings = async (incoming = {}) => {
  const current = await loadMihomoSettings();

  const controllerUrl =
    incoming.controllerUrl !== undefined
      ? normalizeControllerUrl(incoming.controllerUrl)
      : current.controllerUrl;

  let secret = current.secret;
  if (incoming.clearSecret === true) {
    secret = '';
  } else if (typeof incoming.secret === 'string' && incoming.secret !== '') {
    secret = incoming.secret.trim();
  }

  const mihomoConfigDir =
    typeof incoming.mihomoConfigDir === 'string' && incoming.mihomoConfigDir.trim()
      ? incoming.mihomoConfigDir.trim().replace(/\/+$/, '')
      : current.mihomoConfigDir;

  const reloadMode =
    incoming.reloadMode === 'payload'
      ? 'payload'
      : incoming.reloadMode === 'path'
        ? 'path'
        : current.reloadMode;

  const autoReload =
    typeof incoming.autoReload === 'boolean' ? incoming.autoReload : current.autoReload;

  const nextSettings = {
    controllerUrl,
    secretEnc: encryptSecret(secret),
    mihomoConfigDir,
    reloadMode,
    autoReload,
    updatedAt: new Date().toISOString()
  };

  await setSettingJson(MIHOMO_SETTING_KEY, nextSettings, MIHOMO_LEGACY_FILE);

  return {
    controllerUrl,
    hasSecret: Boolean(secret),
    mihomoConfigDir,
    reloadMode,
    autoReload
  };
};

const buildAuthHeaders = (secret, extra = {}) => {
  const headers = { ...extra };
  if (secret) {
    headers.Authorization = `Bearer ${secret}`;
  }
  return headers;
};

export const testMihomoConnection = async (override = {}) => {
  const saved = await loadMihomoSettings();
  const controllerUrl =
    override.controllerUrl !== undefined
      ? normalizeControllerUrl(override.controllerUrl)
      : saved.controllerUrl;

  if (!controllerUrl) {
    const err = new Error('尚未配置 Mihomo Controller 地址');
    err.status = 400;
    throw err;
  }

  const secret =
    typeof override.secret === 'string' && override.secret !== ''
      ? override.secret.trim()
      : override.clearSecret === true
        ? ''
        : saved.secret;

  await assertNotCloudMetadataUrl(controllerUrl);

  let response;
  try {
    response = await fetch(`${controllerUrl}/version`, {
      method: 'GET',
      headers: buildAuthHeaders(secret, { Accept: 'application/json' }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (fetchErr) {
    const err = new Error(`无法连接到 Mihomo Controller (${controllerUrl}): ${fetchErr.message}`);
    err.status = 502;
    throw err;
  }

  if (response.status === 401 || response.status === 403) {
    const err = new Error('Mihomo Controller 鉴权失败，请检查 Secret 密钥是否正确');
    err.status = 401;
    throw err;
  }

  if (!response.ok) {
    const err = new Error(`Mihomo Controller 响应异常 (HTTP ${response.status})`);
    err.status = 502;
    throw err;
  }

  const data = await response.json().catch(() => ({}));
  return {
    connected: true,
    controllerUrl,
    version: data?.version || 'unknown',
    meta: Boolean(data?.meta ?? true)
  };
};

export const reloadMihomoConfig = async ({ filename, mode } = {}) => {
  const settings = await loadMihomoSettings();
  if (!settings.controllerUrl) {
    const err = new Error('尚未配置 Mihomo Controller 地址，请先在顶部「Mihomo 联动」中设置');
    err.status = 400;
    throw err;
  }

  const effectiveMode = mode || settings.reloadMode || 'path';
  let requestBody = { path: '' };
  let targetPath = '';

  if (effectiveMode === 'payload') {
    if (!filename) {
      const err = new Error('远程推送模式 (payload) 需要指定配置文件名');
      err.status = 400;
      throw err;
    }
    const fileData = await readConfigFile(filename);
    requestBody = { payload: fileData.content };
  } else {
    if (filename) {
      // 确保配置文件真实存在于 configs/ 中（同时完成文件名安全校验）
      await readConfigFile(filename);
      const baseDir = (settings.mihomoConfigDir || '/root/.config/mihomo').replace(/\/+$/, '');
      targetPath = `${baseDir}/${filename}`;
      requestBody = { path: targetPath };
    } else {
      requestBody = { path: '' };
    }
  }

  await assertNotCloudMetadataUrl(settings.controllerUrl);

  let response;
  try {
    response = await fetch(`${settings.controllerUrl}/configs?force=true`, {
      method: 'PUT',
      headers: buildAuthHeaders(settings.secret, {
        'Content-Type': 'application/json',
        Accept: 'application/json'
      }),
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (fetchErr) {
    const err = new Error(`调用 Mihomo 热重载接口失败: ${fetchErr.message}`);
    err.status = 502;
    throw err;
  }

  if (response.status === 401 || response.status === 403) {
    const err = new Error('Mihomo Controller 鉴权失败，请检查 Secret 密钥');
    err.status = 401;
    throw err;
  }

  if (!response.ok) {
    const errPayload = await response.json().catch(() => null);
    const detail = errPayload?.message || `HTTP ${response.status}`;
    const err = new Error(`Mihomo 拒绝重载该配置: ${detail}`);
    err.status = 400;
    throw err;
  }

  return {
    reloaded: true,
    mode: effectiveMode,
    filename: filename || null,
    targetPath: targetPath || null,
    controllerUrl: settings.controllerUrl
  };
};
