import fs from 'node:fs/promises';
import path from 'node:path';
import { backupDir, configDir, dataDir, rulesDir } from './path.service.js';
import {
  ALLOWED_CONFIG_EXTENSIONS,
  inferCoreTypeFromFilename,
  isValidFilename
} from '../validators/file.validator.js';
import { logger } from './logger.service.js';

const ALLOWED_RULESET_EXTENSIONS = ['.list', '.json', '.yaml', '.yml'];

const SETTING_LEGACY_FILE_MAP = {
  sub_token: 'sub-token.json',
  mihomo_controller: 'mihomo-controller.json',
  webdav_settings: 'webdav-config.json'
};

const LEGACY_FILE_SETTING_MAP = Object.fromEntries(
  Object.entries(SETTING_LEGACY_FILE_MAP).map(([k, v]) => [v, k])
);

let mysqlPool = null;
let postgresPool = null;
let customTestMysqlPool = null;
let customTestPostgresPool = null;
let customPoolFactory = null;
let activeAdapter = null;
let activeAdapterDriver = null;
let schemaInitialized = false;
let schemaInitPromise = null;

export const normalizeStorageDriver = (raw) => {
  const val = String(raw || 'file').trim().toLowerCase();
  if (val === 'mysql' || val === 'mariadb') return 'mysql';
  if (val === 'postgres' || val === 'postgresql' || val === 'pg' || val === 'pq') {
    return 'postgres';
  }
  return 'file';
};

export const getActiveStorageDriver = () => normalizeStorageDriver(process.env.STORAGE_DRIVER);

export const isDatabaseStorageDriver = (driver = getActiveStorageDriver()) =>
  driver === 'mysql' || driver === 'postgres';

export const isDbMirrorEnabled = (driver = getActiveStorageDriver()) => {
  const genericRaw = process.env.DB_MIRROR_LOCAL_FILES;
  if (genericRaw !== undefined && String(genericRaw).trim() !== '') {
    return String(genericRaw).trim().toLowerCase() !== 'false';
  }
  if (driver === 'postgres') {
    const pgRaw = process.env.POSTGRES_MIRROR_LOCAL_FILES;
    if (pgRaw !== undefined && String(pgRaw).trim() !== '') {
      return String(pgRaw).trim().toLowerCase() !== 'false';
    }
  }
  return String(process.env.MYSQL_MIRROR_LOCAL_FILES ?? 'true').trim().toLowerCase() !== 'false';
};

// Backward-compatible alias
export const isMysqlMirrorEnabled = () => isDbMirrorEnabled();

export const getDbBackupMaxKeep = (driver = getActiveStorageDriver()) => {
  const raw =
    process.env.DB_BACKUP_MAX_KEEP ||
    (driver === 'postgres'
      ? process.env.POSTGRES_BACKUP_MAX_KEEP
      : process.env.MYSQL_BACKUP_MAX_KEEP) ||
    process.env.MYSQL_BACKUP_MAX_KEEP ||
    '100';
  return Math.max(10, Number.parseInt(raw, 10) || 100);
};

export const setCustomMysqlPoolForTest = (pool) => {
  customTestMysqlPool = pool;
  mysqlPool = pool;
  activeAdapter = null;
  activeAdapterDriver = null;
  schemaInitialized = false;
  schemaInitPromise = null;
};

export const setCustomPostgresPoolForTest = (pool) => {
  customTestPostgresPool = pool;
  postgresPool = pool;
  activeAdapter = null;
  activeAdapterDriver = null;
  schemaInitialized = false;
  schemaInitPromise = null;
};

export const setCustomPoolFactoryForTest = (factoryFn) => {
  customPoolFactory = factoryFn;
};

export const closeStorageConnections = async () => {
  if (mysqlPool && !customTestMysqlPool && typeof mysqlPool.end === 'function') {
    await mysqlPool.end().catch(() => {});
  }
  if (postgresPool && !customTestPostgresPool && typeof postgresPool.end === 'function') {
    await postgresPool.end().catch(() => {});
  }
  mysqlPool = null;
  postgresPool = null;
  customTestMysqlPool = null;
  customTestPostgresPool = null;
  customPoolFactory = null;
  activeAdapter = null;
  activeAdapterDriver = null;
  schemaInitialized = false;
  schemaInitPromise = null;
};

export const countRulesInText = (filename, content) => {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.json') {
    try {
      const parsed = JSON.parse(content);
      if (Array.isArray(parsed?.rules)) {
        let count = 0;
        for (const r of parsed.rules) {
          if (!r || typeof r !== 'object') continue;
          for (const val of Object.values(r)) {
            if (Array.isArray(val)) count += val.length;
            else if (typeof val === 'string') count += 1;
          }
        }
        return count;
      }
      return 0;
    } catch {
      return 0;
    }
  }

  return String(content || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith('#') && l !== 'payload:').length;
};

export const inferRulesetFormat = (filename) => {
  const ext = path.extname(filename).toLowerCase();
  if (ext === '.json') return 'sing-box-srs-json';
  if (ext === '.list') return 'classical-list';
  return 'mihomo-yaml';
};

// ==================== Connection Configuration Builders ====================

const sanitizeUriDisplay = (uri, envLabel = 'URL') => {
  try {
    const parsed = new URL(uri);
    const dbName = parsed.pathname ? parsed.pathname.replace(/^\/+/, '') : '';
    return {
      host: parsed.port ? `${parsed.hostname}:${parsed.port}` : parsed.hostname || `(${envLabel})`,
      database: dbName || `(${envLabel})`
    };
  } catch {
    return { host: `(${envLabel})`, database: `(${envLabel})` };
  }
};

const getMysqlConfigFromEnv = () => {
  const url = (process.env.MYSQL_URL || '').trim();
  const sslEnabled = process.env.MYSQL_SSL === 'true';
  const sslRejectUnauthorized = process.env.MYSQL_SSL_REJECT_UNAUTHORIZED !== 'false';
  if (url) {
    const display = sanitizeUriDisplay(url, 'MYSQL_URL');
    return {
      uri: url,
      ssl: sslEnabled,
      sslRejectUnauthorized,
      meta: { host: display.host, database: display.database }
    };
  }

  const host = (process.env.MYSQL_HOST || '127.0.0.1').trim();
  const port = Number.parseInt(process.env.MYSQL_PORT || '3306', 10) || 3306;
  const database = (process.env.MYSQL_DATABASE || 'clash_studio').trim();
  return {
    host,
    port,
    user: (process.env.MYSQL_USER || 'root').trim(),
    password: process.env.MYSQL_PASSWORD || '',
    database,
    poolLimit: Number.parseInt(process.env.MYSQL_POOL_LIMIT || '10', 10) || 10,
    ssl: sslEnabled,
    sslRejectUnauthorized,
    meta: { host: `${host}:${port}`, database }
  };
};

const getPostgresConfigFromEnv = () => {
  const url = (process.env.POSTGRES_URL || process.env.DATABASE_URL || '').trim();
  const sslEnabled = process.env.POSTGRES_SSL === 'true';
  const sslRejectUnauthorized = process.env.POSTGRES_SSL_REJECT_UNAUTHORIZED !== 'false';
  const poolLimit = Number.parseInt(process.env.POSTGRES_POOL_LIMIT || '10', 10) || 10;

  if (url) {
    const display = sanitizeUriDisplay(url, 'POSTGRES_URL');
    return {
      uri: url,
      poolLimit,
      ssl: sslEnabled,
      sslRejectUnauthorized,
      meta: { host: display.host, database: display.database }
    };
  }

  const host = (process.env.POSTGRES_HOST || '127.0.0.1').trim();
  const port = Number.parseInt(process.env.POSTGRES_PORT || '5432', 10) || 5432;
  const database = (process.env.POSTGRES_DATABASE || 'clash_studio').trim();
  return {
    host,
    port,
    user: (process.env.POSTGRES_USER || 'clash_studio').trim(),
    password: process.env.POSTGRES_PASSWORD || '',
    database,
    poolLimit,
    ssl: sslEnabled,
    sslRejectUnauthorized,
    meta: { host: `${host}:${port}`, database }
  };
};

const buildCustomConnConfig = (spec = {}) => {
  const driver = normalizeStorageDriver(spec.driver);
  const uri = String(spec.url || '').trim();
  const ssl = Boolean(spec.ssl);
  const sslRejectUnauthorized = spec.sslRejectUnauthorized !== false;

  if (uri) {
    const display = sanitizeUriDisplay(uri, `${driver.toUpperCase()}_URL`);
    return {
      driver,
      uri,
      poolLimit: 4,
      ssl,
      sslRejectUnauthorized,
      meta: { host: display.host, database: display.database }
    };
  }

  const defaultPort = driver === 'postgres' ? 5432 : 3306;
  const host = String(spec.host || '127.0.0.1').trim();
  const port = Number.parseInt(String(spec.port || defaultPort), 10) || defaultPort;
  const database = String(spec.database || 'clash_studio').trim();
  const user = String(spec.user || (driver === 'postgres' ? 'postgres' : 'root')).trim();
  const password = String(spec.password ?? '');

  return {
    driver,
    host,
    port,
    user,
    password,
    database,
    poolLimit: 4,
    ssl,
    sslRejectUnauthorized,
    meta: { host: `${host}:${port}`, database }
  };
};

const createMysqlPoolFromConfig = async (cfg) => {
  if (customPoolFactory) {
    const mocked = await customPoolFactory('mysql', cfg);
    if (mocked) return mocked;
  }
  const mysql = await import('mysql2/promise');
  if (cfg.uri) {
    return mysql.default.createPool(cfg.uri);
  }
  return mysql.default.createPool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    waitForConnections: true,
    connectionLimit: cfg.poolLimit || 10,
    connectTimeout: 8000,
    charset: 'utf8mb4',
    ...(cfg.ssl
      ? {
          ssl: {
            rejectUnauthorized: cfg.sslRejectUnauthorized !== false
          }
        }
      : {})
  });
};

const createPostgresPoolFromConfig = async (cfg) => {
  if (customPoolFactory) {
    const mocked = await customPoolFactory('postgres', cfg);
    if (mocked) return mocked;
  }
  const pgMod = await import('pg');
  const Pool = pgMod.Pool || pgMod.default?.Pool;
  if (!Pool) {
    throw new Error('Failed to load pg.Pool PostgreSQL driver');
  }

  if (cfg.uri) {
    const hasSslModeInUri = /[?&]sslmode=/i.test(cfg.uri);
    const poolOpts = {
      connectionString: cfg.uri,
      max: cfg.poolLimit || 10,
      connectionTimeoutMillis: 8000
    };
    if ((cfg.ssl && !hasSslModeInUri) || cfg.sslRejectUnauthorized === false) {
      poolOpts.ssl = { rejectUnauthorized: cfg.sslRejectUnauthorized !== false };
    }
    return new Pool(poolOpts);
  }

  return new Pool({
    host: cfg.host,
    port: cfg.port,
    user: cfg.user,
    password: cfg.password,
    database: cfg.database,
    max: cfg.poolLimit || 10,
    connectionTimeoutMillis: 8000,
    ...(cfg.ssl
      ? {
          ssl: {
            rejectUnauthorized: cfg.sslRejectUnauthorized !== false
          }
        }
      : {})
  });
};

export const getMysqlPool = async () => {
  if (customTestMysqlPool) return customTestMysqlPool;
  if (mysqlPool) return mysqlPool;
  mysqlPool = await createMysqlPoolFromConfig(getMysqlConfigFromEnv());
  return mysqlPool;
};

export const getPostgresPool = async () => {
  if (customTestPostgresPool) return customTestPostgresPool;
  if (postgresPool) return postgresPool;
  postgresPool = await createPostgresPoolFromConfig(getPostgresConfigFromEnv());
  return postgresPool;
};

// ==================== Unified MySQL & PostgreSQL Adapters ====================

const createMysqlAdapter = (pool, meta = {}, { ephemeral = false } = {}) => ({
  driver: 'mysql',
  pool,
  meta,
  ephemeral,

  async ping() {
    await pool.query('SELECT 1');
    let version = 'MySQL';
    try {
      const [rows] = await pool.query('SELECT VERSION() AS ver');
      if (rows?.[0]?.ver) version = `MySQL ${rows[0].ver}`;
    } catch {
      // mock pool fallback
    }
    return { version };
  },

  async ensureSchema() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_configs (
        filename VARCHAR(255) NOT NULL PRIMARY KEY,
        core_type VARCHAR(32) NOT NULL DEFAULT 'mihomo',
        content LONGTEXT NOT NULL,
        size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
        updated_at DATETIME(3) NOT NULL
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_rulesets (
        filename VARCHAR(255) NOT NULL PRIMARY KEY,
        format VARCHAR(32) NOT NULL DEFAULT 'classical-list',
        content LONGTEXT NOT NULL,
        rule_count INT UNSIGNED NOT NULL DEFAULT 0,
        size_bytes INT UNSIGNED NOT NULL DEFAULT 0,
        updated_at DATETIME(3) NOT NULL
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_backups (
        id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
        backup_name VARCHAR(320) NOT NULL,
        category VARCHAR(32) NOT NULL DEFAULT 'config',
        source_filename VARCHAR(255) NOT NULL,
        content LONGTEXT NOT NULL,
        created_at DATETIME(3) NOT NULL,
        INDEX idx_source_created (source_filename, created_at)
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_settings (
        setting_key VARCHAR(128) NOT NULL PRIMARY KEY,
        setting_value LONGTEXT NOT NULL,
        updated_at DATETIME(3) NOT NULL
      ) CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci
    `);
  },

  async countTable(tableName) {
    const [rows] = await pool.query(`SELECT COUNT(*) AS cnt FROM ${tableName}`);
    return Number(rows?.[0]?.cnt || 0);
  },

  async inspectStatsSafe() {
    const safeCount = async (tbl) => {
      try {
        return { ok: true, count: await this.countTable(tbl) };
      } catch {
        return { ok: false, count: 0 };
      }
    };
    const [c, r, b, s] = await Promise.all([
      safeCount('cs_configs'),
      safeCount('cs_rulesets'),
      safeCount('cs_backups'),
      safeCount('cs_settings')
    ]);
    return {
      schemaReady: c.ok && r.ok && b.ok && s.ok,
      stats: {
        configsCount: c.count,
        rulesetsCount: r.count,
        backupsCount: b.count,
        settingsCount: s.count
      }
    };
  },

  async listConfigs() {
    const [rows] = await pool.query(
      'SELECT filename, core_type, size_bytes, updated_at FROM cs_configs ORDER BY filename ASC'
    );
    return rows || [];
  },

  async listConfigsContent() {
    const [rows] = await pool.query('SELECT filename, content FROM cs_configs');
    return rows || [];
  },

  async getConfigContent(filename) {
    const [rows] = await pool.query(
      'SELECT content FROM cs_configs WHERE filename = ? LIMIT 1',
      [filename]
    );
    return rows && rows.length > 0 ? rows[0].content : null;
  },

  async insertConfigIfAbsent({ filename, coreType, content, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT IGNORE INTO cs_configs (filename, core_type, content, size_bytes, updated_at)
       VALUES (?, ?, ?, ?, ?)`,
      [filename, coreType, content, sizeBytes, updatedAt || new Date()]
    );
  },

  async upsertConfig({ filename, coreType, content, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT INTO cs_configs (filename, core_type, content, size_bytes, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         core_type = VALUES(core_type),
         content = VALUES(content),
         size_bytes = VALUES(size_bytes),
         updated_at = VALUES(updated_at)`,
      [filename, coreType, content, sizeBytes, updatedAt || new Date()]
    );
  },

  async deleteConfig(filename) {
    await pool.query('DELETE FROM cs_configs WHERE filename = ?', [filename]);
  },

  async clearConfigs() {
    await pool.query('DELETE FROM cs_configs');
  },

  async listRulesets() {
    const [rows] = await pool.query(
      'SELECT filename, format, rule_count, size_bytes, updated_at FROM cs_rulesets ORDER BY filename ASC'
    );
    return rows || [];
  },

  async listRulesetsContent() {
    const [rows] = await pool.query('SELECT filename, content FROM cs_rulesets');
    return rows || [];
  },

  async getRuleset(filename) {
    const [rows] = await pool.query(
      'SELECT content, rule_count FROM cs_rulesets WHERE filename = ? LIMIT 1',
      [filename]
    );
    return rows && rows.length > 0 ? rows[0] : null;
  },

  async insertRulesetIfAbsent({ filename, format, content, ruleCount, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT IGNORE INTO cs_rulesets (filename, format, content, rule_count, size_bytes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [filename, format, content, ruleCount, sizeBytes, updatedAt || new Date()]
    );
  },

  async upsertRuleset({ filename, format, content, ruleCount, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT INTO cs_rulesets (filename, format, content, rule_count, size_bytes, updated_at)
       VALUES (?, ?, ?, ?, ?, ?)
       ON DUPLICATE KEY UPDATE
         format = VALUES(format),
         content = VALUES(content),
         rule_count = VALUES(rule_count),
         size_bytes = VALUES(size_bytes),
         updated_at = VALUES(updated_at)`,
      [filename, format, content, ruleCount, sizeBytes, updatedAt || new Date()]
    );
  },

  async deleteRuleset(filename) {
    await pool.query('DELETE FROM cs_rulesets WHERE filename = ?', [filename]);
  },

  async clearRulesets() {
    await pool.query('DELETE FROM cs_rulesets');
  },

  async insertBackup({ backupName, category, sourceFilename, content, createdAt }) {
    await pool.query(
      `INSERT INTO cs_backups (backup_name, category, source_filename, content, created_at)
       VALUES (?, ?, ?, ?, ?)`,
      [backupName, category, sourceFilename, content, createdAt || new Date()]
    );
  },

  async pruneBackups(maxKeep) {
    const total = await this.countTable('cs_backups');
    if (total > maxKeep) {
      const excess = total - maxKeep;
      await pool.query('DELETE FROM cs_backups ORDER BY id ASC LIMIT ?', [excess]);
    }
  },

  async listAllBackups() {
    const [rows] = await pool.query(
      'SELECT backup_name, category, source_filename, content, created_at FROM cs_backups ORDER BY id ASC'
    );
    return rows || [];
  },

  async clearBackups() {
    await pool.query('DELETE FROM cs_backups');
  },

  async getSetting(key) {
    const [rows] = await pool.query(
      'SELECT setting_value FROM cs_settings WHERE setting_key = ? LIMIT 1',
      [key]
    );
    return rows && rows.length > 0 ? rows[0].setting_value : null;
  },

  async upsertSetting(key, serializedValue, updatedAt = new Date()) {
    await pool.query(
      `INSERT INTO cs_settings (setting_key, setting_value, updated_at)
       VALUES (?, ?, ?)
       ON DUPLICATE KEY UPDATE setting_value = VALUES(setting_value), updated_at = VALUES(updated_at)`,
      [key, serializedValue, updatedAt]
    );
  },

  async listAllSettings() {
    const [rows] = await pool.query(
      'SELECT setting_key, setting_value, updated_at FROM cs_settings ORDER BY setting_key ASC'
    );
    return rows || [];
  },

  async clearSettings() {
    await pool.query('DELETE FROM cs_settings');
  },

  async close() {
    if (ephemeral && pool && typeof pool.end === 'function') {
      await pool.end().catch(() => {});
    }
  }
});

const createPostgresAdapter = (pool, meta = {}, { ephemeral = false } = {}) => ({
  driver: 'postgres',
  pool,
  meta,
  ephemeral,

  async ping() {
    await pool.query('SELECT 1');
    let version = 'PostgreSQL';
    try {
      const res = await pool.query('SELECT version() AS ver');
      const rawVer = res?.rows?.[0]?.ver;
      if (rawVer) {
        version = String(rawVer).split(',')[0].trim();
      }
    } catch {
      // mock pool fallback
    }
    return { version };
  },

  async ensureSchema() {
    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_configs (
        filename VARCHAR(255) PRIMARY KEY,
        core_type VARCHAR(32) NOT NULL DEFAULT 'mihomo',
        content TEXT NOT NULL,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_rulesets (
        filename VARCHAR(255) PRIMARY KEY,
        format VARCHAR(32) NOT NULL DEFAULT 'classical-list',
        content TEXT NOT NULL,
        rule_count INTEGER NOT NULL DEFAULT 0,
        size_bytes INTEGER NOT NULL DEFAULT 0,
        updated_at TIMESTAMPTZ NOT NULL
      )
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_backups (
        id BIGSERIAL PRIMARY KEY,
        backup_name VARCHAR(320) NOT NULL,
        category VARCHAR(32) NOT NULL DEFAULT 'config',
        source_filename VARCHAR(255) NOT NULL,
        content TEXT NOT NULL,
        created_at TIMESTAMPTZ NOT NULL
      )
    `);

    await pool.query(`
      CREATE INDEX IF NOT EXISTS idx_cs_backups_source_created
      ON cs_backups (source_filename, created_at)
    `);

    await pool.query(`
      CREATE TABLE IF NOT EXISTS cs_settings (
        setting_key VARCHAR(128) PRIMARY KEY,
        setting_value TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL
      )
    `);
  },

  async countTable(tableName) {
    const res = await pool.query(`SELECT COUNT(*) AS cnt FROM ${tableName}`);
    return Number(res?.rows?.[0]?.cnt || 0);
  },

  async inspectStatsSafe() {
    const safeCount = async (tbl) => {
      try {
        return { ok: true, count: await this.countTable(tbl) };
      } catch {
        return { ok: false, count: 0 };
      }
    };
    const [c, r, b, s] = await Promise.all([
      safeCount('cs_configs'),
      safeCount('cs_rulesets'),
      safeCount('cs_backups'),
      safeCount('cs_settings')
    ]);
    return {
      schemaReady: c.ok && r.ok && b.ok && s.ok,
      stats: {
        configsCount: c.count,
        rulesetsCount: r.count,
        backupsCount: b.count,
        settingsCount: s.count
      }
    };
  },

  async listConfigs() {
    const res = await pool.query(
      'SELECT filename, core_type, size_bytes, updated_at FROM cs_configs ORDER BY filename ASC'
    );
    return res?.rows || [];
  },

  async listConfigsContent() {
    const res = await pool.query('SELECT filename, content FROM cs_configs');
    return res?.rows || [];
  },

  async getConfigContent(filename) {
    const res = await pool.query(
      'SELECT content FROM cs_configs WHERE filename = $1 LIMIT 1',
      [filename]
    );
    return res?.rows && res.rows.length > 0 ? res.rows[0].content : null;
  },

  async insertConfigIfAbsent({ filename, coreType, content, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT INTO cs_configs (filename, core_type, content, size_bytes, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (filename) DO NOTHING`,
      [filename, coreType, content, sizeBytes, updatedAt || new Date()]
    );
  },

  async upsertConfig({ filename, coreType, content, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT INTO cs_configs (filename, core_type, content, size_bytes, updated_at)
       VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (filename) DO UPDATE SET
         core_type = EXCLUDED.core_type,
         content = EXCLUDED.content,
         size_bytes = EXCLUDED.size_bytes,
         updated_at = EXCLUDED.updated_at`,
      [filename, coreType, content, sizeBytes, updatedAt || new Date()]
    );
  },

  async deleteConfig(filename) {
    await pool.query('DELETE FROM cs_configs WHERE filename = $1', [filename]);
  },

  async clearConfigs() {
    await pool.query('DELETE FROM cs_configs');
  },

  async listRulesets() {
    const res = await pool.query(
      'SELECT filename, format, rule_count, size_bytes, updated_at FROM cs_rulesets ORDER BY filename ASC'
    );
    return res?.rows || [];
  },

  async listRulesetsContent() {
    const res = await pool.query('SELECT filename, content FROM cs_rulesets');
    return res?.rows || [];
  },

  async getRuleset(filename) {
    const res = await pool.query(
      'SELECT content, rule_count FROM cs_rulesets WHERE filename = $1 LIMIT 1',
      [filename]
    );
    return res?.rows && res.rows.length > 0 ? res.rows[0] : null;
  },

  async insertRulesetIfAbsent({ filename, format, content, ruleCount, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT INTO cs_rulesets (filename, format, content, rule_count, size_bytes, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (filename) DO NOTHING`,
      [filename, format, content, ruleCount, sizeBytes, updatedAt || new Date()]
    );
  },

  async upsertRuleset({ filename, format, content, ruleCount, sizeBytes, updatedAt }) {
    await pool.query(
      `INSERT INTO cs_rulesets (filename, format, content, rule_count, size_bytes, updated_at)
       VALUES ($1, $2, $3, $4, $5, $6)
       ON CONFLICT (filename) DO UPDATE SET
         format = EXCLUDED.format,
         content = EXCLUDED.content,
         rule_count = EXCLUDED.rule_count,
         size_bytes = EXCLUDED.size_bytes,
         updated_at = EXCLUDED.updated_at`,
      [filename, format, content, ruleCount, sizeBytes, updatedAt || new Date()]
    );
  },

  async deleteRuleset(filename) {
    await pool.query('DELETE FROM cs_rulesets WHERE filename = $1', [filename]);
  },

  async clearRulesets() {
    await pool.query('DELETE FROM cs_rulesets');
  },

  async insertBackup({ backupName, category, sourceFilename, content, createdAt }) {
    await pool.query(
      `INSERT INTO cs_backups (backup_name, category, source_filename, content, created_at)
       VALUES ($1, $2, $3, $4, $5)`,
      [backupName, category, sourceFilename, content, createdAt || new Date()]
    );
  },

  async pruneBackups(maxKeep) {
    const total = await this.countTable('cs_backups');
    if (total > maxKeep) {
      const excess = total - maxKeep;
      await pool.query(
        'DELETE FROM cs_backups WHERE id IN (SELECT id FROM cs_backups ORDER BY id ASC LIMIT $1)',
        [excess]
      );
    }
  },

  async listAllBackups() {
    const res = await pool.query(
      'SELECT backup_name, category, source_filename, content, created_at FROM cs_backups ORDER BY id ASC'
    );
    return res?.rows || [];
  },

  async clearBackups() {
    await pool.query('DELETE FROM cs_backups');
  },

  async getSetting(key) {
    const res = await pool.query(
      'SELECT setting_value FROM cs_settings WHERE setting_key = $1 LIMIT 1',
      [key]
    );
    return res?.rows && res.rows.length > 0 ? res.rows[0].setting_value : null;
  },

  async upsertSetting(key, serializedValue, updatedAt = new Date()) {
    await pool.query(
      `INSERT INTO cs_settings (setting_key, setting_value, updated_at)
       VALUES ($1, $2, $3)
       ON CONFLICT (setting_key) DO UPDATE SET
         setting_value = EXCLUDED.setting_value,
         updated_at = EXCLUDED.updated_at`,
      [key, serializedValue, updatedAt]
    );
  },

  async listAllSettings() {
    const res = await pool.query(
      'SELECT setting_key, setting_value, updated_at FROM cs_settings ORDER BY setting_key ASC'
    );
    return res?.rows || [];
  },

  async clearSettings() {
    await pool.query('DELETE FROM cs_settings');
  },

  async close() {
    if (ephemeral && pool && typeof pool.end === 'function') {
      await pool.end().catch(() => {});
    }
  }
});

const getActiveDatabaseAdapter = async () => {
  const driver = getActiveStorageDriver();
  if (!isDatabaseStorageDriver(driver)) return null;
  if (activeAdapter && activeAdapterDriver === driver) return activeAdapter;

  if (driver === 'mysql') {
    const cfg = getMysqlConfigFromEnv();
    const pool = await getMysqlPool();
    activeAdapter = createMysqlAdapter(pool, cfg.meta, { ephemeral: false });
    activeAdapterDriver = 'mysql';
    return activeAdapter;
  }

  const cfg = getPostgresConfigFromEnv();
  const pool = await getPostgresPool();
  activeAdapter = createPostgresAdapter(pool, cfg.meta, { ephemeral: false });
  activeAdapterDriver = 'postgres';
  return activeAdapter;
};

const createEphemeralDatabaseAdapter = async (spec = {}) => {
  const cfg = buildCustomConnConfig(spec);
  if (cfg.driver === 'mysql') {
    const pool = await createMysqlPoolFromConfig(cfg);
    return createMysqlAdapter(pool, cfg.meta, { ephemeral: true });
  }
  if (cfg.driver === 'postgres') {
    const pool = await createPostgresPoolFromConfig(cfg);
    return createPostgresAdapter(pool, cfg.meta, { ephemeral: true });
  }
  throw new Error(`Unsupported database driver: ${spec.driver}`);
};

// ==================== Initial Seeding & Local Mirror Sync ====================

const seedDatabaseFromLocalIfEmpty = async (adapter) => {
  const cfgCount = await adapter.countTable('cs_configs');
  if (cfgCount === 0) {
    try {
      const entries = await fs.readdir(configDir, { withFileTypes: true });
      for (const d of entries) {
        if (!d.isFile()) continue;
        const ext = path.extname(d.name).toLowerCase();
        if (!ALLOWED_CONFIG_EXTENSIONS.includes(ext) || !isValidFilename(d.name)) continue;
        const fullPath = path.join(configDir, d.name);
        const content = await fs.readFile(fullPath, 'utf8');
        const sizeBytes = Buffer.byteLength(content, 'utf8');
        const coreType = inferCoreTypeFromFilename(d.name);
        await adapter.insertConfigIfAbsent({
          filename: d.name,
          coreType,
          content,
          sizeBytes,
          updatedAt: new Date()
        });
      }
    } catch {
      // local configDir might not exist yet
    }
  }

  const ruleCount = await adapter.countTable('cs_rulesets');
  if (ruleCount === 0) {
    try {
      const entries = await fs.readdir(rulesDir, { withFileTypes: true });
      for (const d of entries) {
        if (!d.isFile()) continue;
        const ext = path.extname(d.name).toLowerCase();
        if (!ALLOWED_RULESET_EXTENSIONS.includes(ext) || !isValidFilename(d.name)) continue;
        const fullPath = path.join(rulesDir, d.name);
        const content = await fs.readFile(fullPath, 'utf8');
        const sizeBytes = Buffer.byteLength(content, 'utf8');
        const format = inferRulesetFormat(d.name);
        const ruleCnt = countRulesInText(d.name, content);
        await adapter.insertRulesetIfAbsent({
          filename: d.name,
          format,
          content,
          ruleCount: ruleCnt,
          sizeBytes,
          updatedAt: new Date()
        });
      }
    } catch {
      // local rulesDir might not exist yet
    }
  }
};

export const syncDatabaseToLocalMirror = async (adapterOverride = null) => {
  const driver = adapterOverride?.driver || getActiveStorageDriver();
  if (!isDatabaseStorageDriver(driver) || !isDbMirrorEnabled(driver)) {
    return { mirroredConfigs: 0, mirroredRulesets: 0 };
  }
  const adapter = adapterOverride || (await getActiveDatabaseAdapter());
  if (!adapter) return { mirroredConfigs: 0, mirroredRulesets: 0 };

  await fs.mkdir(configDir, { recursive: true });
  await fs.mkdir(rulesDir, { recursive: true });

  const cfgRows = await adapter.listConfigsContent();
  let mirroredConfigs = 0;
  for (const row of cfgRows || []) {
    if (isValidFilename(row.filename)) {
      await fs.writeFile(path.join(configDir, row.filename), row.content, 'utf8');
      mirroredConfigs += 1;
    }
  }

  const ruleRows = await adapter.listRulesetsContent();
  let mirroredRulesets = 0;
  for (const row of ruleRows || []) {
    if (isValidFilename(row.filename)) {
      await fs.writeFile(path.join(rulesDir, row.filename), row.content, 'utf8');
      mirroredRulesets += 1;
    }
  }

  return { mirroredConfigs, mirroredRulesets };
};

// Backward-compatible alias
export const syncMysqlToLocalMirror = syncDatabaseToLocalMirror;

export const ensureDatabaseReady = async () => {
  const driver = getActiveStorageDriver();
  if (!isDatabaseStorageDriver(driver)) return null;
  if (schemaInitialized && activeAdapterDriver === driver && activeAdapter) {
    return activeAdapter;
  }
  if (schemaInitPromise) return schemaInitPromise;

  schemaInitPromise = (async () => {
    const adapter = await getActiveDatabaseAdapter();
    await adapter.ensureSchema();
    await seedDatabaseFromLocalIfEmpty(adapter);
    await syncDatabaseToLocalMirror(adapter);

    schemaInitialized = true;
    return adapter;
  })();

  try {
    return await schemaInitPromise;
  } catch (err) {
    schemaInitPromise = null;
    throw err;
  }
};

export const ensureMysqlReady = async () => {
  const adapter = await ensureDatabaseReady();
  return adapter ? adapter.pool : null;
};

export const recordDatabaseBackup = async (adapter, { category = 'config', filename, content }) => {
  const ts = new Date().toISOString().replace(/[:.]/g, '-');
  const backupName = `${filename}.${ts}.bak`;
  await adapter.insertBackup({
    backupName,
    category,
    sourceFilename: filename,
    content,
    createdAt: new Date()
  });

  const maxKeep = getDbBackupMaxKeep(adapter.driver);
  await adapter.pruneBackups(maxKeep);
  return backupName;
};

export const recordMysqlBackup = async (poolOrAdapter, payload) => {
  const adapter =
    poolOrAdapter && typeof poolOrAdapter.insertBackup === 'function'
      ? poolOrAdapter
      : createMysqlAdapter(poolOrAdapter);
  return recordDatabaseBackup(adapter, payload);
};

// ==================== Driver-Agnostic Active DB Operations ====================

export const dbListConfigs = async () => {
  const adapter = await ensureDatabaseReady();
  return adapter.listConfigs();
};

export const dbGetConfigContent = async (filename) => {
  const adapter = await ensureDatabaseReady();
  return adapter.getConfigContent(filename);
};

export const dbUpsertConfigWithBackup = async (filename, coreType, content) => {
  const adapter = await ensureDatabaseReady();
  const existingContent = await adapter.getConfigContent(filename);
  if (existingContent !== null) {
    await recordDatabaseBackup(adapter, {
      category: 'config',
      filename,
      content: existingContent
    });
  }
  const sizeBytes = Buffer.byteLength(content, 'utf8');
  await adapter.upsertConfig({
    filename,
    coreType,
    content,
    sizeBytes,
    updatedAt: new Date()
  });
  return { mirrored: isDbMirrorEnabled(adapter.driver) };
};

export const dbDeleteConfigWithBackup = async (filename) => {
  const adapter = await ensureDatabaseReady();
  const existingContent = await adapter.getConfigContent(filename);
  if (existingContent === null) return { deleted: false, mirrored: false };

  await recordDatabaseBackup(adapter, {
    category: 'config',
    filename,
    content: existingContent
  });
  await adapter.deleteConfig(filename);
  return { deleted: true, mirrored: isDbMirrorEnabled(adapter.driver) };
};

export const dbListRulesets = async () => {
  const adapter = await ensureDatabaseReady();
  return adapter.listRulesets();
};

export const dbGetRuleset = async (filename) => {
  const adapter = await ensureDatabaseReady();
  return adapter.getRuleset(filename);
};

export const dbUpsertRulesetWithBackup = async (filename, format, content, ruleCount) => {
  const adapter = await ensureDatabaseReady();
  const existing = await adapter.getRuleset(filename);
  if (existing !== null) {
    await recordDatabaseBackup(adapter, {
      category: 'ruleset',
      filename,
      content: existing.content
    });
  }
  const sizeBytes = Buffer.byteLength(content, 'utf8');
  await adapter.upsertRuleset({
    filename,
    format,
    content,
    ruleCount,
    sizeBytes,
    updatedAt: new Date()
  });
  return { mirrored: isDbMirrorEnabled(adapter.driver) };
};

export const dbDeleteRulesetWithBackup = async (filename) => {
  const adapter = await ensureDatabaseReady();
  const existing = await adapter.getRuleset(filename);
  if (existing === null) return { deleted: false, mirrored: false };

  await recordDatabaseBackup(adapter, {
    category: 'ruleset',
    filename,
    content: existing.content
  });
  await adapter.deleteRuleset(filename);
  return { deleted: true, mirrored: isDbMirrorEnabled(adapter.driver) };
};

// ==================== Key-Value Settings Store (file | mysql | postgres) ====================

const settingFilePath = (key, legacyFilename = null) => {
  const mappedLegacy = legacyFilename || SETTING_LEGACY_FILE_MAP[key];
  if (mappedLegacy) return path.join(dataDir, mappedLegacy);
  const safeKey = String(key).replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(dataDir, `${safeKey}.json`);
};

export const getSettingJson = async (key, legacyFilename = null) => {
  if (isDatabaseStorageDriver()) {
    const adapter = await ensureDatabaseReady();
    const rawVal = await adapter.getSetting(key);
    if (rawVal !== null) {
      try {
        return JSON.parse(rawVal);
      } catch {
        return null;
      }
    }
    // Fallback automatic migration from local .data file if present
    const localFile = settingFilePath(key, legacyFilename);
    try {
      const raw = await fs.readFile(localFile, 'utf8');
      const parsed = JSON.parse(raw);
      await setSettingJson(key, parsed, legacyFilename);
      return parsed;
    } catch {
      return null;
    }
  }

  const targetFile = settingFilePath(key, legacyFilename);
  try {
    const raw = await fs.readFile(targetFile, 'utf8');
    return JSON.parse(raw);
  } catch {
    return null;
  }
};

export const setSettingJson = async (key, valueObj, legacyFilename = null) => {
  const serialized = JSON.stringify(valueObj, null, 2);

  if (isDatabaseStorageDriver()) {
    const adapter = await ensureDatabaseReady();
    await adapter.upsertSetting(key, serialized, new Date());
    return;
  }

  await fs.mkdir(dataDir, { recursive: true });
  const targetFile = settingFilePath(key, legacyFilename);
  await fs.writeFile(targetFile, serialized, 'utf8');
};

// ==================== Storage Status Inspection ====================

export const getStorageStatus = async () => {
  const driver = getActiveStorageDriver();
  if (driver === 'file') {
    await fs.mkdir(configDir, { recursive: true });
    await fs.mkdir(rulesDir, { recursive: true });
    await fs.mkdir(backupDir, { recursive: true });

    const [cfgEntries, ruleEntries, bakEntries] = await Promise.all([
      fs.readdir(configDir).catch(() => []),
      fs.readdir(rulesDir).catch(() => []),
      fs.readdir(backupDir).catch(() => [])
    ]);

    return {
      driver: 'file',
      connected: true,
      mirrorLocalFiles: true,
      stats: {
        configsCount: cfgEntries.filter((f) =>
          ALLOWED_CONFIG_EXTENSIONS.includes(path.extname(f).toLowerCase())
        ).length,
        rulesetsCount: ruleEntries.filter((f) =>
          ALLOWED_RULESET_EXTENSIONS.includes(path.extname(f).toLowerCase())
        ).length,
        backupsCount: bakEntries.length
      }
    };
  }

  try {
    const adapter = await ensureDatabaseReady();
    const { version } = await adapter.ping();
    const [configsCount, rulesetsCount, backupsCount] = await Promise.all([
      adapter.countTable('cs_configs'),
      adapter.countTable('cs_rulesets'),
      adapter.countTable('cs_backups')
    ]);

    const dbHost = adapter.meta?.host || '127.0.0.1';
    const dbName = adapter.meta?.database || 'clash_studio';

    return {
      driver,
      connected: true,
      version,
      mirrorLocalFiles: isDbMirrorEnabled(driver),
      dbHost,
      dbDatabase: dbName,
      // Keep legacy fields when driver === 'mysql' for backward compatibility
      ...(driver === 'mysql'
        ? {
            mysqlHost: process.env.MYSQL_URL ? '(MYSQL_URL)' : process.env.MYSQL_HOST || '127.0.0.1',
            mysqlDatabase: process.env.MYSQL_URL
              ? '(MYSQL_URL)'
              : process.env.MYSQL_DATABASE || 'clash_studio'
          }
        : {}),
      stats: {
        configsCount,
        rulesetsCount,
        backupsCount
      }
    };
  } catch (err) {
    logger.error({ driver, error: err.message }, '数据库存储健康检查失败');
    return {
      driver,
      connected: false,
      error: err.message,
      mirrorLocalFiles: isDbMirrorEnabled(driver),
      stats: { configsCount: 0, rulesetsCount: 0, backupsCount: 0 }
    };
  }
};

// ==================== Bidirectional Storage Migration (MySQL ⇄ PostgreSQL ⇄ File) ====================

const parseBackupMetaFromFilename = (backupName) => {
  const base = backupName.replace(/\.\d{4}-\d{2}-\d{2}T[\w-]+Z\.bak$/i, '').replace(/\.bak$/i, '');
  if (base.startsWith('rules_')) {
    return { category: 'ruleset', sourceFilename: base.slice('rules_'.length) };
  }
  return { category: 'config', sourceFilename: base };
};

const readFullDatasetFromFileStorage = async () => {
  await fs.mkdir(configDir, { recursive: true });
  await fs.mkdir(rulesDir, { recursive: true });
  await fs.mkdir(backupDir, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  const configs = [];
  const cfgEntries = await fs.readdir(configDir, { withFileTypes: true }).catch(() => []);
  for (const d of cfgEntries) {
    if (!d.isFile()) continue;
    const ext = path.extname(d.name).toLowerCase();
    if (!ALLOWED_CONFIG_EXTENSIONS.includes(ext) || !isValidFilename(d.name)) continue;
    const fullPath = path.join(configDir, d.name);
    const [content, st] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
    configs.push({
      filename: d.name,
      coreType: inferCoreTypeFromFilename(d.name),
      content,
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      updatedAt: st.mtime
    });
  }

  const rulesets = [];
  const ruleEntries = await fs.readdir(rulesDir, { withFileTypes: true }).catch(() => []);
  for (const d of ruleEntries) {
    if (!d.isFile()) continue;
    const ext = path.extname(d.name).toLowerCase();
    if (!ALLOWED_RULESET_EXTENSIONS.includes(ext) || !isValidFilename(d.name)) continue;
    const fullPath = path.join(rulesDir, d.name);
    const [content, st] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
    rulesets.push({
      filename: d.name,
      format: inferRulesetFormat(d.name),
      content,
      ruleCount: countRulesInText(d.name, content),
      sizeBytes: Buffer.byteLength(content, 'utf8'),
      updatedAt: st.mtime
    });
  }

  const backups = [];
  const bakEntries = await fs.readdir(backupDir, { withFileTypes: true }).catch(() => []);
  for (const d of bakEntries) {
    if (!d.isFile()) continue;
    const fullPath = path.join(backupDir, d.name);
    const [content, st] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
    const parsed = parseBackupMetaFromFilename(d.name);
    backups.push({
      backupName: d.name,
      category: parsed.category,
      sourceFilename: parsed.sourceFilename,
      content,
      createdAt: st.mtime
    });
  }

  const settings = [];
  const dataEntries = await fs.readdir(dataDir, { withFileTypes: true }).catch(() => []);
  for (const d of dataEntries) {
    if (!d.isFile() || !d.name.endsWith('.json')) continue;
    const fullPath = path.join(dataDir, d.name);
    const [raw, st] = await Promise.all([fs.readFile(fullPath, 'utf8'), fs.stat(fullPath)]);
    try {
      JSON.parse(raw);
      const key = LEGACY_FILE_SETTING_MAP[d.name] || d.name.replace(/\.json$/i, '');
      settings.push({
        key,
        value: raw,
        updatedAt: st.mtime
      });
    } catch {
      // skip invalid json
    }
  }

  return { driver: 'file', configs, rulesets, backups, settings };
};

const readFullDatasetFromDbAdapter = async (adapter) => {
  await adapter.ensureSchema();

  const [cfgMeta, cfgContents, ruleMeta, ruleContents, bakRows, settingRows] = await Promise.all([
    adapter.listConfigs(),
    adapter.listConfigsContent(),
    adapter.listRulesets(),
    adapter.listRulesetsContent(),
    adapter.listAllBackups(),
    adapter.listAllSettings()
  ]);

  const cfgContentMap = new Map(cfgContents.map((r) => [r.filename, r.content]));
  const configs = cfgMeta
    .filter((r) => cfgContentMap.has(r.filename))
    .map((r) => {
      const content = cfgContentMap.get(r.filename);
      return {
        filename: r.filename,
        coreType: r.core_type || inferCoreTypeFromFilename(r.filename),
        content,
        sizeBytes: Number(r.size_bytes || Buffer.byteLength(content, 'utf8')),
        updatedAt: r.updated_at ? new Date(r.updated_at) : new Date()
      };
    });

  const ruleContentMap = new Map(ruleContents.map((r) => [r.filename, r.content]));
  const rulesets = ruleMeta
    .filter((r) => ruleContentMap.has(r.filename))
    .map((r) => {
      const content = ruleContentMap.get(r.filename);
      return {
        filename: r.filename,
        format: r.format || inferRulesetFormat(r.filename),
        content,
        ruleCount: Number(r.rule_count ?? countRulesInText(r.filename, content)),
        sizeBytes: Number(r.size_bytes || Buffer.byteLength(content, 'utf8')),
        updatedAt: r.updated_at ? new Date(r.updated_at) : new Date()
      };
    });

  const backups = bakRows.map((b) => ({
    backupName: b.backup_name,
    category: b.category || 'config',
    sourceFilename: b.source_filename,
    content: b.content,
    createdAt: b.created_at ? new Date(b.created_at) : new Date()
  }));

  const settings = settingRows.map((s) => ({
    key: s.setting_key,
    value: s.setting_value,
    updatedAt: s.updated_at ? new Date(s.updated_at) : new Date()
  }));

  return {
    driver: adapter.driver,
    configs,
    rulesets,
    backups,
    settings
  };
};

const writeFullDatasetToFileStorage = async (dataset, options = {}) => {
  const { mode = 'merge', includeBackups = true, includeSettings = true } = options;

  await fs.mkdir(configDir, { recursive: true });
  await fs.mkdir(rulesDir, { recursive: true });
  await fs.mkdir(backupDir, { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  if (mode === 'overwrite') {
    const existingCfgs = await fs.readdir(configDir, { withFileTypes: true }).catch(() => []);
    for (const d of existingCfgs) {
      if (d.isFile() && ALLOWED_CONFIG_EXTENSIONS.includes(path.extname(d.name).toLowerCase())) {
        await fs.unlink(path.join(configDir, d.name)).catch(() => {});
      }
    }
    const existingRules = await fs.readdir(rulesDir, { withFileTypes: true }).catch(() => []);
    for (const d of existingRules) {
      if (d.isFile() && ALLOWED_RULESET_EXTENSIONS.includes(path.extname(d.name).toLowerCase())) {
        await fs.unlink(path.join(rulesDir, d.name)).catch(() => {});
      }
    }
    if (includeBackups) {
      const existingBaks = await fs.readdir(backupDir, { withFileTypes: true }).catch(() => []);
      for (const d of existingBaks) {
        if (d.isFile()) await fs.unlink(path.join(backupDir, d.name)).catch(() => {});
      }
    }
  }

  let migratedConfigs = 0;
  for (const cfg of dataset.configs) {
    if (!isValidFilename(cfg.filename)) continue;
    await fs.writeFile(path.join(configDir, cfg.filename), cfg.content, 'utf8');
    migratedConfigs += 1;
  }

  let migratedRulesets = 0;
  for (const rule of dataset.rulesets) {
    if (!isValidFilename(rule.filename)) continue;
    await fs.writeFile(path.join(rulesDir, rule.filename), rule.content, 'utf8');
    migratedRulesets += 1;
  }

  let migratedBackups = 0;
  if (includeBackups) {
    for (const bak of dataset.backups) {
      const safeName = path.basename(String(bak.backupName || ''));
      if (!safeName || safeName.includes('..')) continue;
      await fs.writeFile(path.join(backupDir, safeName), bak.content, 'utf8');
      migratedBackups += 1;
    }
  }

  let migratedSettings = 0;
  if (includeSettings) {
    for (const item of dataset.settings) {
      if (!item?.key || typeof item.value !== 'string') continue;
      const targetPath = settingFilePath(item.key);
      await fs.writeFile(targetPath, item.value, 'utf8');
      migratedSettings += 1;
    }
  }

  return { migratedConfigs, migratedRulesets, migratedBackups, migratedSettings };
};

const writeFullDatasetToDbAdapter = async (adapter, dataset, options = {}) => {
  const { mode = 'merge', includeBackups = true, includeSettings = true } = options;

  await adapter.ensureSchema();

  if (mode === 'overwrite') {
    await adapter.clearConfigs();
    await adapter.clearRulesets();
    if (includeBackups) await adapter.clearBackups();
    if (includeSettings) await adapter.clearSettings();
  }

  let migratedConfigs = 0;
  for (const cfg of dataset.configs) {
    if (!isValidFilename(cfg.filename)) continue;
    await adapter.upsertConfig({
      filename: cfg.filename,
      coreType: cfg.coreType || inferCoreTypeFromFilename(cfg.filename),
      content: cfg.content,
      sizeBytes: cfg.sizeBytes ?? Buffer.byteLength(cfg.content, 'utf8'),
      updatedAt: cfg.updatedAt || new Date()
    });
    migratedConfigs += 1;
  }

  let migratedRulesets = 0;
  for (const rule of dataset.rulesets) {
    if (!isValidFilename(rule.filename)) continue;
    await adapter.upsertRuleset({
      filename: rule.filename,
      format: rule.format || inferRulesetFormat(rule.filename),
      content: rule.content,
      ruleCount: rule.ruleCount ?? countRulesInText(rule.filename, rule.content),
      sizeBytes: rule.sizeBytes ?? Buffer.byteLength(rule.content, 'utf8'),
      updatedAt: rule.updatedAt || new Date()
    });
    migratedRulesets += 1;
  }

  let migratedBackups = 0;
  if (includeBackups) {
    const existingNames =
      mode === 'merge'
        ? new Set((await adapter.listAllBackups()).map((b) => b.backup_name))
        : new Set();

    for (const bak of dataset.backups) {
      if (!bak?.backupName || existingNames.has(bak.backupName)) continue;
      await adapter.insertBackup({
        backupName: bak.backupName,
        category: bak.category || 'config',
        sourceFilename: bak.sourceFilename || 'unknown',
        content: bak.content || '',
        createdAt: bak.createdAt || new Date()
      });
      existingNames.add(bak.backupName);
      migratedBackups += 1;
    }
  }

  let migratedSettings = 0;
  if (includeSettings) {
    for (const item of dataset.settings) {
      if (!item?.key || typeof item.value !== 'string') continue;
      await adapter.upsertSetting(item.key, item.value, item.updatedAt || new Date());
      migratedSettings += 1;
    }
  }

  return { migratedConfigs, migratedRulesets, migratedBackups, migratedSettings };
};

export const testStorageConnection = async (spec = {}) => {
  if (spec?.useActive) {
    const status = await getStorageStatus();
    if (!status.connected) {
      const err = new Error(status.error || '当前活动存储驱动连接失败');
      err.status = 502;
      throw err;
    }
    return {
      connected: true,
      driver: status.driver,
      version: status.version || 'Local Filesystem',
      host: status.dbHost || 'local',
      database: status.dbDatabase || 'configs & rules',
      schemaReady: true,
      stats: status.stats
    };
  }

  const driver = normalizeStorageDriver(spec?.driver);
  if (driver === 'file') {
    const dataset = await readFullDatasetFromFileStorage();
    return {
      connected: true,
      driver: 'file',
      version: 'Local Filesystem',
      host: 'local',
      database: configDir,
      schemaReady: true,
      stats: {
        configsCount: dataset.configs.length,
        rulesetsCount: dataset.rulesets.length,
        backupsCount: dataset.backups.length,
        settingsCount: dataset.settings.length
      }
    };
  }

  let adapter = null;
  try {
    adapter = await createEphemeralDatabaseAdapter({ ...spec, driver });
    const { version } = await adapter.ping();
    const inspected = await adapter.inspectStatsSafe();
    return {
      connected: true,
      driver,
      version,
      host: adapter.meta?.host || '',
      database: adapter.meta?.database || '',
      schemaReady: inspected.schemaReady,
      stats: inspected.stats
    };
  } catch (err) {
    const wrapped = new Error(`数据库连接失败 (${driver.toUpperCase()}): ${err.message}`);
    wrapped.status = 502;
    throw wrapped;
  } finally {
    if (adapter) await adapter.close();
  }
};

const computeEndpointFingerprint = (spec = {}) => {
  if (spec.useActive) return `active:${getActiveStorageDriver()}`;
  const driver = normalizeStorageDriver(spec.driver);
  if (driver === 'file') return 'custom:file';
  const cfg = buildCustomConnConfig({ ...spec, driver });
  if (cfg.uri) return `uri:${driver}:${cfg.uri}`;
  return `conn:${driver}:${cfg.host}:${cfg.port}/${cfg.database}`;
};

export const migrateStorageData = async ({ source = {}, target = {}, options = {} } = {}) => {
  const srcFp = computeEndpointFingerprint(source);
  const dstFp = computeEndpointFingerprint(target);
  if (srcFp === dstFp) {
    const err = new Error('源存储与目标存储指向同一实例，无需自我迁移');
    err.status = 400;
    throw err;
  }

  const mode = options.mode === 'overwrite' ? 'overwrite' : 'merge';
  const includeBackups = options.includeBackups !== false;
  const includeSettings = options.includeSettings !== false;

  let sourceAdapter = null;
  let targetAdapter = null;

  try {
    // 1. Read dataset from source
    let dataset;
    let sourceDriver;
    if (source.useActive) {
      sourceDriver = getActiveStorageDriver();
      if (sourceDriver === 'file') {
        dataset = await readFullDatasetFromFileStorage();
      } else {
        const active = await ensureDatabaseReady();
        dataset = await readFullDatasetFromDbAdapter(active);
      }
    } else {
      sourceDriver = normalizeStorageDriver(source.driver);
      if (sourceDriver === 'file') {
        dataset = await readFullDatasetFromFileStorage();
      } else {
        sourceAdapter = await createEphemeralDatabaseAdapter({ ...source, driver: sourceDriver });
        await sourceAdapter.ping();
        dataset = await readFullDatasetFromDbAdapter(sourceAdapter);
      }
    }

    // 2. Write dataset to target
    let counts;
    let targetDriver;
    if (target.useActive) {
      targetDriver = getActiveStorageDriver();
      if (targetDriver === 'file') {
        counts = await writeFullDatasetToFileStorage(dataset, {
          mode,
          includeBackups,
          includeSettings
        });
      } else {
        const active = await ensureDatabaseReady();
        counts = await writeFullDatasetToDbAdapter(active, dataset, {
          mode,
          includeBackups,
          includeSettings
        });
        if (isDbMirrorEnabled(targetDriver)) {
          await syncDatabaseToLocalMirror(active);
        }
      }

      // Refresh in-memory sub token cache & WebDAV scheduler when active settings may have updated
      if (includeSettings) {
        const { resetSubTokenCache } = await import('./sub.service.js');
        const { syncWebdavScheduler } = await import('./webdav.service.js');
        resetSubTokenCache();
        await syncWebdavScheduler().catch(() => {});
      }
    } else {
      targetDriver = normalizeStorageDriver(target.driver);
      if (targetDriver === 'file') {
        counts = await writeFullDatasetToFileStorage(dataset, {
          mode,
          includeBackups,
          includeSettings
        });
      } else {
        targetAdapter = await createEphemeralDatabaseAdapter({ ...target, driver: targetDriver });
        await targetAdapter.ping();
        counts = await writeFullDatasetToDbAdapter(targetAdapter, dataset, {
          mode,
          includeBackups,
          includeSettings
        });
      }
    }

    return {
      sourceDriver,
      targetDriver,
      mode,
      ...counts
    };
  } finally {
    if (sourceAdapter) await sourceAdapter.close();
    if (targetAdapter) await targetAdapter.close();
  }
};

// ==================== Portable Full Workspace Snapshot (Export & Restore) ====================

export const exportFullWorkspaceSnapshot = async () => {
  const { listConfigFiles, readConfigFileRawContent } = await import('./file.service.js');
  const { listRulesets, readRuleset } = await import('./ruleset.service.js');

  const configList = await listConfigFiles();
  const configs = [];
  for (const item of configList) {
    const content = await readConfigFileRawContent(item.name);
    configs.push({
      name: item.name,
      coreType: item.coreType || inferCoreTypeFromFilename(item.name),
      content
    });
  }

  const rulesetList = await listRulesets();
  const rulesets = [];
  for (const item of rulesetList) {
    const data = await readRuleset(item.name);
    rulesets.push({
      name: item.name,
      format: item.format,
      content: data.content
    });
  }

  const mihomoController = await getSettingJson('mihomo_controller', 'mihomo-controller.json');
  const safeMihomo = mihomoController
    ? {
        controllerUrl: mihomoController.controllerUrl || '',
        mihomoConfigDir: mihomoController.mihomoConfigDir || '/root/.config/mihomo',
        reloadMode: mihomoController.reloadMode || 'path',
        autoReload: Boolean(mihomoController.autoReload)
      }
    : null;

  return {
    app: 'clash-studio',
    version: 2,
    exportedAt: new Date().toISOString(),
    sourceDriver: getActiveStorageDriver(),
    configs,
    rulesets,
    settings: {
      mihomoController: safeMihomo
    }
  };
};

export const restoreFullWorkspaceSnapshot = async (snapshot) => {
  if (!snapshot || typeof snapshot !== 'object') {
    const err = new Error('无效的备份快照格式');
    err.status = 400;
    throw err;
  }
  if (!Array.isArray(snapshot.configs) && !Array.isArray(snapshot.rulesets)) {
    const err = new Error('备份快照缺少 configs 或 rulesets 数据');
    err.status = 400;
    throw err;
  }

  const { saveRawConfigFile } = await import('./file.service.js');
  const { saveRuleset } = await import('./ruleset.service.js');

  let restoredConfigs = 0;
  let restoredRulesets = 0;

  if (Array.isArray(snapshot.configs)) {
    for (const cfg of snapshot.configs) {
      if (!cfg?.name || typeof cfg.content !== 'string' || !isValidFilename(cfg.name)) continue;
      await saveRawConfigFile(cfg.name, cfg.content);
      restoredConfigs += 1;
    }
  }

  if (Array.isArray(snapshot.rulesets)) {
    for (const rule of snapshot.rulesets) {
      if (!rule?.name || typeof rule.content !== 'string' || !isValidFilename(rule.name)) continue;
      await saveRuleset(rule.name, rule.content);
      restoredRulesets += 1;
    }
  }

  if (snapshot.settings?.mihomoController && typeof snapshot.settings.mihomoController === 'object') {
    const existing = (await getSettingJson('mihomo_controller', 'mihomo-controller.json')) || {};
    await setSettingJson(
      'mihomo_controller',
      {
        ...existing,
        ...snapshot.settings.mihomoController
      },
      'mihomo-controller.json'
    );
  }

  return {
    restoredConfigs,
    restoredRulesets,
    targetDriver: getActiveStorageDriver()
  };
};
