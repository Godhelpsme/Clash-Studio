import {
  exportFullWorkspaceSnapshot,
  getSettingJson,
  restoreFullWorkspaceSnapshot,
  setSettingJson
} from './storage.service.js';
import { decryptSecret, encryptSecret } from './crypto.service.js';
import { assertNotCloudMetadataUrl } from './converter.service.js';
import { isValidFilename } from '../validators/file.validator.js';
import { logger } from './logger.service.js';

const WEBDAV_SETTING_KEY = 'webdav_config';
const WEBDAV_LEGACY_FILE = 'webdav-config.json';
const REQUEST_TIMEOUT_MS = 20000;
const MAX_WEBDAV_RESPONSE_BYTES = 20 * 1024 * 1024; // 20MB
const SNAPSHOT_PREFIX = 'clash-studio-backup-';

let autoBackupTimer = null;
let runtimeStatus = {
  lastBackupAt: null,
  lastBackupFile: null,
  lastBackupStatus: null,
  lastBackupError: null
};

const readResponseTextWithLimit = async (res, maxBytes = MAX_WEBDAV_RESPONSE_BYTES) => {
  const contentLength = Number(res.headers?.get?.('content-length') || 0);
  if (contentLength > maxBytes) {
    const err = new Error('WebDAV 响应内容超过 20MB 安全上限');
    err.status = 413;
    throw err;
  }

  const reader = res.body?.getReader?.();
  if (!reader) {
    const text = await res.text();
    if (Buffer.byteLength(text, 'utf8') > maxBytes) {
      const err = new Error('WebDAV 响应内容超过 20MB 安全上限');
      err.status = 413;
      throw err;
    }
    return text;
  }

  const chunks = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      const err = new Error('WebDAV 响应内容超过 20MB 安全上限');
      err.status = 413;
      throw err;
    }
    chunks.push(Buffer.from(value));
  }
  return Buffer.concat(chunks).toString('utf8');
};

const getEnvDefaults = () => ({
  url: (process.env.WEBDAV_URL || '').trim(),
  username: (process.env.WEBDAV_USERNAME || '').trim(),
  password: process.env.WEBDAV_PASSWORD || '',
  remoteDir: (process.env.WEBDAV_REMOTE_DIR || '/clash-studio-backups').trim(),
  autoBackup: process.env.WEBDAV_AUTO_BACKUP === 'true',
  intervalHours: Math.max(0.5, Number(process.env.WEBDAV_INTERVAL_HOURS) || 24),
  maxKeep: Math.max(1, Number.parseInt(process.env.WEBDAV_MAX_KEEP || '15', 10) || 15)
});

const normalizeWebdavUrl = (rawUrl) => {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  if (!trimmed) return '';
  let parsed;
  try {
    parsed = new URL(trimmed);
  } catch {
    const err = new Error('无效的 WebDAV 地址格式（示例：https://dav.jianguoyun.com/dav）');
    err.status = 400;
    throw err;
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    const err = new Error('WebDAV 地址仅支持 http 或 https 协议');
    err.status = 400;
    throw err;
  }
  return trimmed;
};

const normalizeRemoteDir = (rawDir) => {
  const trimmed = String(rawDir || '/clash-studio-backups').trim();
  const withLeading = trimmed.startsWith('/') ? trimmed : `/${trimmed}`;
  const collapsed = withLeading.replace(/\/+/g, '/').replace(/\/+$/, '');
  return collapsed || '/clash-studio-backups';
};

export const loadWebdavSettings = async () => {
  const defaults = getEnvDefaults();
  const saved = await getSettingJson(WEBDAV_SETTING_KEY, WEBDAV_LEGACY_FILE);
  if (!saved) return defaults;

  if (saved.lastBackupAt && !runtimeStatus.lastBackupAt) {
    runtimeStatus = {
      lastBackupAt: saved.lastBackupAt || null,
      lastBackupFile: saved.lastBackupFile || null,
      lastBackupStatus: saved.lastBackupStatus || null,
      lastBackupError: saved.lastBackupError || null
    };
  }

  return {
    url: typeof saved.url === 'string' ? saved.url : defaults.url,
    username: typeof saved.username === 'string' ? saved.username : defaults.username,
    password:
      typeof saved.passwordEnc === 'string'
        ? decryptSecret(saved.passwordEnc)
        : defaults.password,
    remoteDir:
      typeof saved.remoteDir === 'string' && saved.remoteDir.trim()
        ? normalizeRemoteDir(saved.remoteDir)
        : defaults.remoteDir,
    autoBackup:
      typeof saved.autoBackup === 'boolean' ? saved.autoBackup : defaults.autoBackup,
    intervalHours:
      typeof saved.intervalHours === 'number' && saved.intervalHours >= 0.5
        ? saved.intervalHours
        : defaults.intervalHours,
    maxKeep:
      typeof saved.maxKeep === 'number' && saved.maxKeep >= 1
        ? Math.trunc(saved.maxKeep)
        : defaults.maxKeep
  };
};

export const getPublicWebdavSettings = async () => {
  const s = await loadWebdavSettings();
  return {
    url: s.url,
    username: s.username,
    hasPassword: Boolean(s.password),
    remoteDir: s.remoteDir,
    autoBackup: s.autoBackup,
    intervalHours: s.intervalHours,
    maxKeep: s.maxKeep,
    ...runtimeStatus
  };
};

export const saveWebdavSettings = async (incoming = {}) => {
  const current = await loadWebdavSettings();

  const url = incoming.url !== undefined ? normalizeWebdavUrl(incoming.url) : current.url;
  const username =
    incoming.username !== undefined ? String(incoming.username).trim() : current.username;

  let password = current.password;
  if (incoming.clearPassword === true) {
    password = '';
  } else if (typeof incoming.password === 'string' && incoming.password !== '') {
    password = incoming.password;
  }

  const remoteDir =
    incoming.remoteDir !== undefined ? normalizeRemoteDir(incoming.remoteDir) : current.remoteDir;
  const autoBackup =
    typeof incoming.autoBackup === 'boolean' ? incoming.autoBackup : current.autoBackup;
  const intervalHours =
    typeof incoming.intervalHours === 'number' && Number.isFinite(incoming.intervalHours)
      ? Math.max(0.5, incoming.intervalHours)
      : current.intervalHours;
  const maxKeep =
    typeof incoming.maxKeep === 'number' && Number.isFinite(incoming.maxKeep)
      ? Math.max(1, Math.trunc(incoming.maxKeep))
      : current.maxKeep;

  await setSettingJson(
    WEBDAV_SETTING_KEY,
    {
      url,
      username,
      passwordEnc: encryptSecret(password),
      remoteDir,
      autoBackup,
      intervalHours,
      maxKeep,
      ...runtimeStatus,
      updatedAt: new Date().toISOString()
    },
    WEBDAV_LEGACY_FILE
  );

  await syncWebdavScheduler();
  return getPublicWebdavSettings();
};

const buildWebdavHeaders = (username, password, extra = {}) => {
  const headers = { ...extra };
  if (username || password) {
    const token = Buffer.from(`${username}:${password}`, 'utf8').toString('base64');
    headers.Authorization = `Basic ${token}`;
  }
  return headers;
};

const joinWebdavUrl = (baseUrl, remoteDir, filename = '') => {
  const encodedSegments = remoteDir
    .split('/')
    .filter(Boolean)
    .map((seg) => encodeURIComponent(seg));
  let full = `${baseUrl}/${encodedSegments.join('/')}`;
  if (filename) {
    full += `/${encodeURIComponent(filename)}`;
  }
  return full;
};

const ensureRemoteCollection = async ({ url, username, password, remoteDir }) => {
  await assertNotCloudMetadataUrl(url);
  const segments = remoteDir.split('/').filter(Boolean);
  let currentPath = '';

  for (const seg of segments) {
    currentPath += `/${encodeURIComponent(seg)}`;
    const targetUrl = `${url}${currentPath}/`;

    const checkRes = await fetch(targetUrl, {
      method: 'PROPFIND',
      headers: buildWebdavHeaders(username, password, { Depth: '0' }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (checkRes.status === 401 || checkRes.status === 403) {
      const err = new Error('WebDAV 账号或密码鉴权失败 (HTTP 401/403)');
      err.status = 401;
      throw err;
    }

    if (checkRes.status === 404) {
      const mkRes = await fetch(targetUrl, {
        method: 'MKCOL',
        headers: buildWebdavHeaders(username, password),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
      });
      if (!mkRes.ok && mkRes.status !== 405) {
        const err = new Error(`创建 WebDAV 远端目录失败 (${currentPath}: HTTP ${mkRes.status})`);
        err.status = 502;
        throw err;
      }
    }
  }
};

export const testWebdavConnection = async (override = {}) => {
  const saved = await loadWebdavSettings();
  const url = override.url !== undefined ? normalizeWebdavUrl(override.url) : saved.url;
  if (!url) {
    const err = new Error('请先填写 WebDAV 服务地址');
    err.status = 400;
    throw err;
  }

  const username =
    override.username !== undefined ? String(override.username).trim() : saved.username;
  const password =
    override.clearPassword === true
      ? ''
      : typeof override.password === 'string' && override.password !== ''
        ? override.password
        : saved.password;
  const remoteDir =
    override.remoteDir !== undefined ? normalizeRemoteDir(override.remoteDir) : saved.remoteDir;

  await assertNotCloudMetadataUrl(url);

  let rootRes;
  try {
    rootRes = await fetch(`${url}/`, {
      method: 'PROPFIND',
      headers: buildWebdavHeaders(username, password, { Depth: '0' }),
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });
  } catch (fetchErr) {
    const err = new Error(`无法连接至 WebDAV 服务器: ${fetchErr.message}`);
    err.status = 502;
    throw err;
  }

  if (rootRes.status === 401 || rootRes.status === 403) {
    const err = new Error('WebDAV 鉴权失败，请检查用户名与应用密码');
    err.status = 401;
    throw err;
  }

  if (!rootRes.ok && rootRes.status !== 207) {
    const err = new Error(`WebDAV 服务返回异常状态码 (HTTP ${rootRes.status})`);
    err.status = 502;
    throw err;
  }

  await ensureRemoteCollection({ url, username, password, remoteDir });
  return {
    connected: true,
    url,
    remoteDir
  };
};

const parsePropfindSnapshotsXml = (xmlText) => {
  const items = [];
  const responseBlocks = String(xmlText || '').match(
    /<(?:[a-zA-Z0-9_-]+:)?response\b[\s\S]*?<\/(?:[a-zA-Z0-9_-]+:)?response>/gi
  );
  if (!responseBlocks) return items;

  for (const block of responseBlocks) {
    // Skip collections/directories
    if (/<(?:[a-zA-Z0-9_-]+:)?collection\b/i.test(block)) continue;

    const hrefMatch = block.match(/<(?:[a-zA-Z0-9_-]+:)?href[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?href>/i);
    const displayMatch = block.match(
      /<(?:[a-zA-Z0-9_-]+:)?displayname[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?displayname>/i
    );
    const lenMatch = block.match(
      /<(?:[a-zA-Z0-9_-]+:)?getcontentlength[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?getcontentlength>/i
    );
    const modMatch = block.match(
      /<(?:[a-zA-Z0-9_-]+:)?getlastmodified[^>]*>([\s\S]*?)<\/(?:[a-zA-Z0-9_-]+:)?getlastmodified>/i
    );

    let name = '';
    if (hrefMatch && hrefMatch[1]) {
      const cleanHref = hrefMatch[1].trim().replace(/\/+$/, '');
      const lastSeg = cleanHref.split('/').pop() || '';
      try {
        name = decodeURIComponent(lastSeg);
      } catch {
        name = lastSeg;
      }
    }
    if (!name && displayMatch && displayMatch[1]) {
      name = displayMatch[1].trim();
    }

    if (!name || !name.endsWith('.json')) continue;

    const size = lenMatch && lenMatch[1] ? Number.parseInt(lenMatch[1].trim(), 10) || 0 : 0;
    const modifiedRaw = modMatch && modMatch[1] ? modMatch[1].trim() : '';
    const modifiedDate = modifiedRaw ? new Date(modifiedRaw) : null;

    items.push({
      name,
      size,
      modified:
        modifiedDate && !Number.isNaN(modifiedDate.getTime())
          ? modifiedDate.toISOString()
          : modifiedRaw || null
    });
  }

  return items.sort((a, b) => b.name.localeCompare(a.name));
};

export const listWebdavSnapshots = async () => {
  const settings = await loadWebdavSettings();
  if (!settings.url) {
    const err = new Error('尚未配置 WebDAV 服务地址');
    err.status = 400;
    throw err;
  }

  await ensureRemoteCollection(settings);
  const collectionUrl = `${joinWebdavUrl(settings.url, settings.remoteDir)}/`;

  const propfindXml = `<?xml version="1.0" encoding="utf-8" ?>
<D:propfind xmlns:D="DAV:">
  <D:prop>
    <D:displayname/>
    <D:getcontentlength/>
    <D:getlastmodified/>
    <D:resourcetype/>
  </D:prop>
</D:propfind>`;

  const res = await fetch(collectionUrl, {
    method: 'PROPFIND',
    headers: buildWebdavHeaders(settings.username, settings.password, {
      Depth: '1',
      'Content-Type': 'application/xml; charset=utf-8'
    }),
    body: propfindXml,
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (res.status === 401 || res.status === 403) {
    const err = new Error('WebDAV 鉴权失败');
    err.status = 401;
    throw err;
  }

  if (!res.ok && res.status !== 207) {
    const err = new Error(`读取 WebDAV 备份目录失败 (HTTP ${res.status})`);
    err.status = 502;
    throw err;
  }

  const xml = await readResponseTextWithLimit(res);
  return parsePropfindSnapshotsXml(xml);
};

export const deleteWebdavSnapshot = async (filename) => {
  if (!isValidFilename(filename) || !filename.endsWith('.json')) {
    const err = new Error('无效的快照文件名');
    err.status = 400;
    throw err;
  }

  const settings = await loadWebdavSettings();
  if (!settings.url) {
    const err = new Error('尚未配置 WebDAV 服务地址');
    err.status = 400;
    throw err;
  }

  await assertNotCloudMetadataUrl(settings.url);
  const targetUrl = joinWebdavUrl(settings.url, settings.remoteDir, filename);
  const res = await fetch(targetUrl, {
    method: 'DELETE',
    headers: buildWebdavHeaders(settings.username, settings.password),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (res.status === 404) {
    const err = new Error('云端快照不存在');
    err.status = 404;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`删除云端快照失败 (HTTP ${res.status})`);
    err.status = 502;
    throw err;
  }

  return { deleted: true, filename };
};

export const createWebdavBackup = async ({ reason = 'manual' } = {}) => {
  const settings = await loadWebdavSettings();
  if (!settings.url) {
    const err = new Error('尚未配置 WebDAV 服务地址');
    err.status = 400;
    throw err;
  }

  try {
    await ensureRemoteCollection(settings);

    const snapshot = await exportFullWorkspaceSnapshot();
    snapshot.backupReason = reason;
    const jsonPayload = JSON.stringify(snapshot, null, 2);

    const ts = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `${SNAPSHOT_PREFIX}${ts}.json`;
    const fileUrl = joinWebdavUrl(settings.url, settings.remoteDir, filename);

    const putRes = await fetch(fileUrl, {
      method: 'PUT',
      headers: buildWebdavHeaders(settings.username, settings.password, {
        'Content-Type': 'application/json; charset=utf-8'
      }),
      body: jsonPayload,
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
    });

    if (putRes.status === 401 || putRes.status === 403) {
      const err = new Error('WebDAV 上传鉴权失败 (HTTP 401/403)');
      err.status = 401;
      throw err;
    }
    if (!putRes.ok) {
      const err = new Error(`WebDAV 上传快照失败 (HTTP ${putRes.status})`);
      err.status = 502;
      throw err;
    }

    // Prune older auto/manual snapshots beyond maxKeep
    let prunedCount = 0;
    if (settings.maxKeep > 0) {
      const allSnapshots = await listWebdavSnapshots().catch(() => []);
      const managed = allSnapshots.filter((s) => s.name.startsWith(SNAPSHOT_PREFIX));
      if (managed.length > settings.maxKeep) {
        const toDelete = managed.slice(settings.maxKeep);
        for (const item of toDelete) {
          await deleteWebdavSnapshot(item.name).catch(() => {});
          prunedCount += 1;
        }
      }
    }

    runtimeStatus = {
      lastBackupAt: new Date().toISOString(),
      lastBackupFile: filename,
      lastBackupStatus: 'success',
      lastBackupError: null
    };

    // Persist status metadata cleanly
    const existingRaw = (await getSettingJson(WEBDAV_SETTING_KEY, WEBDAV_LEGACY_FILE)) || {};
    await setSettingJson(
      WEBDAV_SETTING_KEY,
      { ...existingRaw, ...runtimeStatus },
      WEBDAV_LEGACY_FILE
    ).catch(() => {});

    return {
      filename,
      size: Buffer.byteLength(jsonPayload, 'utf8'),
      configsCount: snapshot.configs.length,
      rulesetsCount: snapshot.rulesets.length,
      prunedCount,
      ...runtimeStatus
    };
  } catch (err) {
    runtimeStatus = {
      ...runtimeStatus,
      lastBackupAt: new Date().toISOString(),
      lastBackupStatus: 'failed',
      lastBackupError: err.message
    };
    throw err;
  }
};

export const fetchWebdavSnapshotPayload = async (filename) => {
  if (!isValidFilename(filename) || !filename.endsWith('.json')) {
    const err = new Error('无效的快照文件名');
    err.status = 400;
    throw err;
  }

  const settings = await loadWebdavSettings();
  if (!settings.url) {
    const err = new Error('尚未配置 WebDAV 服务地址');
    err.status = 400;
    throw err;
  }

  await assertNotCloudMetadataUrl(settings.url);
  const targetUrl = joinWebdavUrl(settings.url, settings.remoteDir, filename);
  const res = await fetch(targetUrl, {
    method: 'GET',
    headers: buildWebdavHeaders(settings.username, settings.password, {
      Accept: 'application/json'
    }),
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS)
  });

  if (res.status === 404) {
    const err = new Error('云端快照不存在');
    err.status = 404;
    throw err;
  }
  if (!res.ok) {
    const err = new Error(`下载云端快照失败 (HTTP ${res.status})`);
    err.status = 502;
    throw err;
  }

  const text = await readResponseTextWithLimit(res);
  try {
    return JSON.parse(text);
  } catch {
    const err = new Error('云端快照 JSON 解析失败，文件可能已损坏');
    err.status = 400;
    throw err;
  }
};

export const restoreFromWebdavSnapshot = async (filename) => {
  const payload = await fetchWebdavSnapshotPayload(filename);
  const result = await restoreFullWorkspaceSnapshot(payload);
  return {
    filename,
    ...result
  };
};

export const stopWebdavScheduler = () => {
  if (autoBackupTimer) {
    clearInterval(autoBackupTimer);
    autoBackupTimer = null;
  }
};

export const syncWebdavScheduler = async () => {
  stopWebdavScheduler();
  try {
    const settings = await loadWebdavSettings();
    if (!settings.autoBackup || !settings.url) return;

    const intervalMs = Math.max(0.5, settings.intervalHours) * 3600 * 1000;
    autoBackupTimer = setInterval(() => {
      createWebdavBackup({ reason: 'scheduled' })
        .then((res) => {
          logger.info({ filename: res.filename }, 'WebDAV 定时自动备份完成');
        })
        .catch((err) => {
          logger.warn({ error: err.message }, 'WebDAV 定时自动备份失败');
        });
    }, intervalMs);
    autoBackupTimer.unref?.();
  } catch (err) {
    logger.warn({ error: err.message }, '初始化 WebDAV 定时备份调度器失败');
  }
};
