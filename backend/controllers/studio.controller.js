import Joi from 'joi';
import { parseBatchProxyLinks } from '../vendor/proxy-converter-core/index.js';
import {
  convertMihomoProxiesToSingboxOutbounds,
  fetchRemoteSubscription,
  parseSubscriptionPayload
} from '../services/converter.service.js';
import {
  deleteRuleset,
  listRulesets,
  readRuleset,
  saveRuleset
} from '../services/ruleset.service.js';
import { getSubTokenInfo, rotateSubToken } from '../services/sub.service.js';
import {
  getSmartToolkitFiles,
  listTemplates,
  readSmartToolkitFile,
  readTemplate,
  renderTemplate
} from '../services/template.service.js';
import { saveRawConfigFile } from '../services/file.service.js';
import {
  getPublicMihomoSettings,
  reloadMihomoConfig,
  saveMihomoSettings,
  testMihomoConnection
} from '../services/mihomo.service.js';
import {
  exportFullWorkspaceSnapshot,
  getStorageStatus,
  migrateStorageData,
  restoreFullWorkspaceSnapshot,
  syncDatabaseToLocalMirror,
  testStorageConnection
} from '../services/storage.service.js';
import {
  createWebdavBackup,
  deleteWebdavSnapshot,
  fetchWebdavSnapshotPayload,
  getPublicWebdavSettings,
  listWebdavSnapshots,
  restoreFromWebdavSnapshot,
  saveWebdavSettings,
  testWebdavConnection
} from '../services/webdav.service.js';

export const parseLinksSchema = Joi.object({
  text: Joi.string().min(1).required(),
  targetCore: Joi.string().valid('mihomo', 'singbox').default('mihomo')
});

export const fetchRemoteSubSchema = Joi.object({
  url: Joi.string().uri({ scheme: ['http', 'https'] }).required(),
  userAgent: Joi.string().max(200).optional(),
  targetCore: Joi.string().valid('mihomo', 'singbox').default('mihomo')
});

export const renderTemplateSchema = Joi.object({
  templateId: Joi.string().required(),
  subscriptionUrl: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  shareLinks: Joi.string().allow('').optional(),
  fetchRemoteNodes: Joi.boolean().default(false),
  useHostedRules: Joi.boolean().default(false),
  hostedRulesBaseUrl: Joi.string().uri({ scheme: ['http', 'https'] }).allow('').optional(),
  saveAsFilename: Joi.string().allow('').optional()
});

export const saveRulesetSchema = Joi.object({
  filename: Joi.string().required(),
  content: Joi.string().allow('').required()
});

export const mihomoSettingsSchema = Joi.object({
  controllerUrl: Joi.string().allow('').max(300).optional(),
  secret: Joi.string().allow('').max(300).optional(),
  clearSecret: Joi.boolean().optional(),
  mihomoConfigDir: Joi.string().allow('').max(300).optional(),
  reloadMode: Joi.string().valid('path', 'payload').optional(),
  autoReload: Joi.boolean().optional()
});

export const mihomoReloadSchema = Joi.object({
  filename: Joi.string().allow('').optional(),
  mode: Joi.string().valid('path', 'payload').optional()
});

export const webdavSettingsSchema = Joi.object({
  url: Joi.string().allow('').max(500).optional(),
  username: Joi.string().allow('').max(200).optional(),
  password: Joi.string().allow('').max(300).optional(),
  clearPassword: Joi.boolean().optional(),
  remoteDir: Joi.string().allow('').max(300).optional(),
  autoBackup: Joi.boolean().optional(),
  intervalHours: Joi.number().min(0.5).max(720).optional(),
  maxKeep: Joi.number().integer().min(1).max(500).optional()
});

export const webdavRestoreSchema = Joi.object({
  filename: Joi.string().min(1).max(300).required()
});

export const localSnapshotRestoreSchema = Joi.object({
  snapshot: Joi.object().required()
});

export const storageEndpointSpecSchema = Joi.object({
  useActive: Joi.boolean().default(false),
  driver: Joi.string()
    .valid('file', 'mysql', 'mariadb', 'postgres', 'postgresql', 'pg', 'pq')
    .default('mysql'),
  url: Joi.string().allow('').max(1000).optional(),
  host: Joi.string().allow('').max(300).optional(),
  port: Joi.number().integer().min(1).max(65535).optional(),
  database: Joi.string().allow('').max(200).optional(),
  user: Joi.string().allow('').max(200).optional(),
  password: Joi.string().allow('').max(500).optional(),
  ssl: Joi.boolean().default(false),
  sslRejectUnauthorized: Joi.boolean().default(true)
});

export const storageConnectionTestSchema = Joi.alternatives().try(
  Joi.object({
    target: storageEndpointSpecSchema.required()
  }),
  storageEndpointSpecSchema
);

export const storageMigrateSchema = Joi.object({
  source: storageEndpointSpecSchema.required(),
  target: storageEndpointSpecSchema.required(),
  options: Joi.object({
    mode: Joi.string().valid('merge', 'overwrite').default('merge'),
    includeBackups: Joi.boolean().default(true),
    includeSettings: Joi.boolean().default(true)
  }).default()
});

export const handleListTemplates = async (req, res) => {
  try {
    const templates = await listTemplates();
    return res.json({ success: true, templates });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleReadTemplate = async (req, res) => {
  try {
    const data = await readTemplate(req.params.templateId);
    return res.json({ success: true, ...data });
  } catch (error) {
    const status = error.status || 404;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleRenderTemplate = async (req, res) => {
  try {
    const result = await renderTemplate(req.body || {});
    let savedFile = null;

    if (req.body?.saveAsFilename && String(req.body.saveAsFilename).trim() !== '') {
      savedFile = await saveRawConfigFile(String(req.body.saveAsFilename).trim(), result.content);
    }

    return res.json({
      success: true,
      ...result,
      savedFile
    });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleListSmartToolkit = async (req, res) => {
  try {
    const files = await getSmartToolkitFiles();
    return res.json({ success: true, files });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleReadSmartToolkitFile = async (req, res) => {
  try {
    const file = await readSmartToolkitFile(req.params.name);
    return res.json({ success: true, ...file });
  } catch (error) {
    const status = error.status || 404;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleParseSubscriptionText = async (req, res) => {
  try {
    const { text, targetCore = 'mihomo' } = req.body || {};
    const parsed = await parseSubscriptionPayload(text);
    const response = {
      success: true,
      format: parsed.format,
      proxies: parsed.proxies,
      errors: parsed.errors
    };

    if (targetCore === 'singbox') {
      const sb = convertMihomoProxiesToSingboxOutbounds(parsed.proxies);
      response.singboxOutbounds = sb.outbounds;
      response.skipped = sb.skipped;
    }

    return res.json(response);
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
};

export const handleParseShareLinks = (req, res) => {
  const { text, targetCore = 'mihomo' } = req.body || {};
  const result = parseBatchProxyLinks(text);
  const payload = {
    success: true,
    proxies: result.proxies,
    errors: result.errors
  };
  if (targetCore === 'singbox') {
    const sb = convertMihomoProxiesToSingboxOutbounds(result.proxies);
    payload.singboxOutbounds = sb.outbounds;
    payload.skipped = sb.skipped;
  }
  return res.json(payload);
};

export const handleFetchRemoteSubscription = async (req, res) => {
  try {
    const { url, userAgent, targetCore = 'mihomo' } = req.body || {};
    const fetched = await fetchRemoteSubscription(url, { userAgent });

    const payload = {
      success: true,
      format: fetched.format,
      proxies: fetched.proxies,
      shareLinksCount: fetched.shareLinks?.length || 0,
      errors: fetched.errors,
      userInfo: fetched.userInfo,
      byteLength: fetched.byteLength
    };

    if (targetCore === 'singbox') {
      const sb = convertMihomoProxiesToSingboxOutbounds(fetched.proxies);
      payload.singboxOutbounds = sb.outbounds;
      payload.skipped = sb.skipped;
    }

    return res.json(payload);
  } catch (error) {
    return res.status(400).json({ success: false, error: error.message });
  }
};

export const handleListRulesets = async (req, res) => {
  try {
    const rulesets = await listRulesets();
    return res.json({ success: true, rulesets });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleReadRuleset = async (req, res) => {
  try {
    const data = await readRuleset(req.params.filename);
    return res.json({ success: true, ...data });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleSaveRuleset = async (req, res) => {
  try {
    const { filename, content } = req.body || {};
    const data = await saveRuleset(filename, content);
    return res.json({ success: true, message: 'Ruleset saved successfully', ...data });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleDeleteRuleset = async (req, res) => {
  try {
    const data = await deleteRuleset(req.params.filename);
    return res.json({ success: true, message: 'Ruleset deleted successfully', ...data });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleGetSubTokenInfo = async (req, res) => {
  try {
    const info = await getSubTokenInfo();
    return res.json({ success: true, ...info });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleRotateSubToken = async (req, res) => {
  try {
    const info = await rotateSubToken();
    return res.json({ success: true, message: '订阅 Token 已轮换更新', ...info });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleGetMihomoSettings = async (req, res) => {
  try {
    const settings = await getPublicMihomoSettings();
    return res.json({ success: true, settings });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleSaveMihomoSettings = async (req, res) => {
  try {
    const settings = await saveMihomoSettings(req.body || {});
    return res.json({ success: true, message: 'Mihomo 联动设置已保存', settings });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleTestMihomoConnection = async (req, res) => {
  try {
    const result = await testMihomoConnection(req.body || {});
    return res.json({ success: true, ...result });
  } catch (error) {
    const status = error.status || 502;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleReloadMihomo = async (req, res) => {
  try {
    const result = await reloadMihomoConfig(req.body || {});
    return res.json({ success: true, message: 'Mihomo 配置热重载成功', ...result });
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleGetStorageStatus = async (req, res) => {
  try {
    const status = await getStorageStatus();
    return res.json({ success: true, status });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleSyncMysqlMirror = async (req, res) => {
  try {
    const result = await syncDatabaseToLocalMirror();
    return res.json({ success: true, message: '已将数据库数据同步至本地共享目录', ...result });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleTestStorageConnection = async (req, res) => {
  try {
    const spec = req.body?.target || req.body || {};
    const result = await testStorageConnection(spec);
    return res.json({ success: true, ...result });
  } catch (error) {
    const status = error.status || 502;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleMigrateStorage = async (req, res) => {
  try {
    const result = await migrateStorageData(req.body || {});
    return res.json({
      success: true,
      message: `数据迁移完成 (${result.sourceDriver.toUpperCase()} -> ${result.targetDriver.toUpperCase()})`,
      ...result
    });
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleExportLocalSnapshot = async (req, res) => {
  try {
    const snapshot = await exportFullWorkspaceSnapshot();
    return res.json({ success: true, snapshot });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleRestoreLocalSnapshot = async (req, res) => {
  try {
    const result = await restoreFullWorkspaceSnapshot(req.body?.snapshot);
    return res.json({ success: true, message: '全量快照恢复成功', ...result });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleGetWebdavSettings = async (req, res) => {
  try {
    const settings = await getPublicWebdavSettings();
    return res.json({ success: true, settings });
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

export const handleSaveWebdavSettings = async (req, res) => {
  try {
    const settings = await saveWebdavSettings(req.body || {});
    return res.json({ success: true, message: 'WebDAV 备份设置已保存', settings });
  } catch (error) {
    const status = error.status || 400;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleTestWebdav = async (req, res) => {
  try {
    const result = await testWebdavConnection(req.body || {});
    return res.json({ success: true, ...result });
  } catch (error) {
    const status = error.status || 502;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleListWebdavSnapshots = async (req, res) => {
  try {
    const snapshots = await listWebdavSnapshots();
    return res.json({ success: true, snapshots });
  } catch (error) {
    const status = error.status || 502;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleCreateWebdavBackup = async (req, res) => {
  try {
    const result = await createWebdavBackup({ reason: 'manual' });
    return res.json({ success: true, message: '已成功备份至 WebDAV 云端', ...result });
  } catch (error) {
    const status = error.status || 502;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleRestoreWebdavSnapshot = async (req, res) => {
  try {
    const result = await restoreFromWebdavSnapshot(req.body?.filename);
    return res.json({ success: true, message: '已从 WebDAV 云端快照恢复数据', ...result });
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleDownloadWebdavSnapshot = async (req, res) => {
  try {
    const snapshot = await fetchWebdavSnapshotPayload(req.params.filename);
    return res.json({ success: true, snapshot });
  } catch (error) {
    const status = error.status || 404;
    return res.status(status).json({ success: false, error: error.message });
  }
};

export const handleDeleteWebdavSnapshot = async (req, res) => {
  try {
    const result = await deleteWebdavSnapshot(req.params.filename);
    return res.json({ success: true, message: '云端快照已删除', ...result });
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({ success: false, error: error.message });
  }
};
