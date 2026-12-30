import { Router } from 'express';
import { authMiddleware } from '../middleware/auth.middleware.js';
import { validateBody } from '../middleware/validate.middleware.js';
import {
  fetchRemoteSubSchema,
  handleDeleteRuleset,
  handleFetchRemoteSubscription,
  handleGetSubTokenInfo,
  handleListRulesets,
  handleListSmartToolkit,
  handleListTemplates,
  handleParseShareLinks,
  handleParseSubscriptionText,
  handleReadRuleset,
  handleReadSmartToolkitFile,
  handleReadTemplate,
  handleRenderTemplate,
  handleRotateSubToken,
  handleSaveRuleset,
  handleGetMihomoSettings,
  handleSaveMihomoSettings,
  handleTestMihomoConnection,
  handleReloadMihomo,
  handleGetStorageStatus,
  handleSyncMysqlMirror,
  handleTestStorageConnection,
  handleMigrateStorage,
  handleExportLocalSnapshot,
  handleRestoreLocalSnapshot,
  handleGetWebdavSettings,
  handleSaveWebdavSettings,
  handleTestWebdav,
  handleListWebdavSnapshots,
  handleCreateWebdavBackup,
  handleRestoreWebdavSnapshot,
  handleDownloadWebdavSnapshot,
  handleDeleteWebdavSnapshot,
  mihomoSettingsSchema,
  mihomoReloadSchema,
  webdavSettingsSchema,
  webdavRestoreSchema,
  localSnapshotRestoreSchema,
  storageConnectionTestSchema,
  storageMigrateSchema,
  parseLinksSchema,
  renderTemplateSchema,
  saveRulesetSchema
} from '../controllers/studio.controller.js';

const router = Router();

router.use(authMiddleware);

// Templates & Smart Toolkit
router.get('/templates', handleListTemplates);
router.get('/templates/:templateId', handleReadTemplate);
router.post('/templates/render', validateBody(renderTemplateSchema), handleRenderTemplate);
router.get('/smart-toolkit', handleListSmartToolkit);
router.get('/smart-toolkit/:name', handleReadSmartToolkitFile);

// Converter & Remote Subscription Fetcher
router.post('/converter/parse-links', validateBody(parseLinksSchema), handleParseShareLinks);
router.post('/converter/parse-payload', validateBody(parseLinksSchema), handleParseSubscriptionText);
router.post('/converter/fetch-sub', validateBody(fetchRemoteSubSchema), handleFetchRemoteSubscription);

// Rulesets Manager
router.get('/rulesets', handleListRulesets);
router.get('/rulesets/:filename', handleReadRuleset);
router.post('/rulesets/save', validateBody(saveRulesetSchema), handleSaveRuleset);
router.delete('/rulesets/:filename', handleDeleteRuleset);

// Subscription Token Management
router.get('/sub-token', handleGetSubTokenInfo);
router.post('/sub-token/rotate', handleRotateSubToken);

// Mihomo External Controller Integration & Hot Reload
router.get('/mihomo/settings', handleGetMihomoSettings);
router.post('/mihomo/settings', validateBody(mihomoSettingsSchema), handleSaveMihomoSettings);
router.post('/mihomo/test', validateBody(mihomoSettingsSchema), handleTestMihomoConnection);
router.post('/mihomo/reload', validateBody(mihomoReloadSchema), handleReloadMihomo);

// Storage Driver Status, Bidirectional DB Migration & Portable Workspace Snapshots
router.get('/storage/status', handleGetStorageStatus);
router.post('/storage/sync-mirror', handleSyncMysqlMirror);
router.post(
  '/storage/test-connection',
  validateBody(storageConnectionTestSchema),
  handleTestStorageConnection
);
router.post('/storage/migrate', validateBody(storageMigrateSchema), handleMigrateStorage);
router.get('/storage/export', handleExportLocalSnapshot);
router.post('/storage/restore', validateBody(localSnapshotRestoreSchema), handleRestoreLocalSnapshot);

// WebDAV Cloud Backup & Restore
router.get('/webdav/settings', handleGetWebdavSettings);
router.post('/webdav/settings', validateBody(webdavSettingsSchema), handleSaveWebdavSettings);
router.post('/webdav/test', validateBody(webdavSettingsSchema), handleTestWebdav);
router.get('/webdav/snapshots', handleListWebdavSnapshots);
router.post('/webdav/backup', handleCreateWebdavBackup);
router.post('/webdav/restore', validateBody(webdavRestoreSchema), handleRestoreWebdavSnapshot);
router.get('/webdav/snapshots/:filename', handleDownloadWebdavSnapshot);
router.delete('/webdav/snapshots/:filename', handleDeleteWebdavSnapshot);

export default router;
