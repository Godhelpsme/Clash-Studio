/**
 * MySQL / PostgreSQL 可插拔双数据库驱动 + MySQL ⇄ PostgreSQL 双向迁移 + WebDAV 云端备份恢复 自动化集成测试
 * 覆盖：
 * 1. STORAGE_DRIVER=mysql 纯无状态模式（自动建表、种子导入、配置/规则集落库、历史备份记录、Sub Token 免磁盘直链分发）
 * 2. STORAGE_DRIVER=postgres (及 pq 别名) 纯无状态模式（$1 参数化 SQL、ON CONFLICT Upsert、备份保留清理、Sub Token 直链分发）
 * 3. MySQL ⇄ PostgreSQL 在线双向直连迁移（连接测试、MySQL -> PostgreSQL 全量迁移、PostgreSQL -> MySQL 反向镜像回迁、自迁移拦截）
 * 4. WebDAV RFC 4918 全流程（Basic 鉴权、MKCOL 自动建目录、AES-256-GCM 密码加密存储、PROPFIND 快照列表、maxKeep 自动清理、云端一键恢复）
 */

import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import request from 'supertest';

const ORIGINAL_ENV = { ...process.env };
const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testConfigDir = path.join(__dirname, '..', '..', 'configs');
const testBackupDir = path.join(__dirname, '..', '..', '.backups');
const testDataDir = path.join(__dirname, '..', '..', '.data');

const createInMemoryMysqlPool = () => {
  const tables = {
    cs_configs: new Map(),
    cs_rulesets: new Map(),
    cs_backups: [],
    cs_settings: new Map()
  };
  let backupSeq = 1;

  const query = async (sql, params = []) => {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (norm.startsWith('CREATE TABLE IF NOT EXISTS') || norm === 'SELECT 1') {
      return [[{ 1: 1 }]];
    }
    if (/^SELECT VERSION\(\) AS ver$/i.test(norm)) {
      return [[{ ver: '8.4.3-mock' }]];
    }

    // COUNT(*)
    const countMatch = norm.match(/^SELECT COUNT\(\*\) AS cnt FROM (\w+)/i);
    if (countMatch) {
      const tbl = countMatch[1];
      const cnt = Array.isArray(tables[tbl]) ? tables[tbl].length : tables[tbl].size;
      return [[{ cnt }]];
    }

    // cs_configs
    if (norm.startsWith('INSERT IGNORE INTO cs_configs')) {
      const [filename, core_type, content, size_bytes, updated_at] = params;
      if (!tables.cs_configs.has(filename)) {
        tables.cs_configs.set(filename, { filename, core_type, content, size_bytes, updated_at });
      }
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('INSERT INTO cs_configs')) {
      const [filename, core_type, content, size_bytes, updated_at] = params;
      tables.cs_configs.set(filename, { filename, core_type, content, size_bytes, updated_at });
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('SELECT filename, core_type, size_bytes, updated_at FROM cs_configs')) {
      return [[...tables.cs_configs.values()]];
    }
    if (norm.startsWith('SELECT filename, content FROM cs_configs')) {
      return [[...tables.cs_configs.values()]];
    }
    if (norm.startsWith('SELECT content FROM cs_configs WHERE filename = ?')) {
      const row = tables.cs_configs.get(params[0]);
      return [row ? [{ content: row.content }] : []];
    }
    if (norm === 'DELETE FROM cs_configs') {
      tables.cs_configs.clear();
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('DELETE FROM cs_configs WHERE filename = ?')) {
      tables.cs_configs.delete(params[0]);
      return [{ affectedRows: 1 }];
    }

    // cs_rulesets
    if (norm.startsWith('INSERT IGNORE INTO cs_rulesets')) {
      const [filename, format, content, rule_count, size_bytes, updated_at] = params;
      if (!tables.cs_rulesets.has(filename)) {
        tables.cs_rulesets.set(filename, {
          filename,
          format,
          content,
          rule_count,
          size_bytes,
          updated_at
        });
      }
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('INSERT INTO cs_rulesets')) {
      const [filename, format, content, rule_count, size_bytes, updated_at] = params;
      tables.cs_rulesets.set(filename, {
        filename,
        format,
        content,
        rule_count,
        size_bytes,
        updated_at
      });
      return [{ affectedRows: 1 }];
    }
    if (
      norm.startsWith('SELECT filename, format, rule_count, size_bytes, updated_at FROM cs_rulesets')
    ) {
      return [[...tables.cs_rulesets.values()]];
    }
    if (norm.startsWith('SELECT filename, content FROM cs_rulesets')) {
      return [[...tables.cs_rulesets.values()]];
    }
    if (norm.startsWith('SELECT content, rule_count FROM cs_rulesets WHERE filename = ?')) {
      const row = tables.cs_rulesets.get(params[0]);
      return [row ? [{ content: row.content, rule_count: row.rule_count }] : []];
    }
    if (norm.startsWith('SELECT content FROM cs_rulesets WHERE filename = ?')) {
      const row = tables.cs_rulesets.get(params[0]);
      return [row ? [{ content: row.content }] : []];
    }
    if (norm === 'DELETE FROM cs_rulesets') {
      tables.cs_rulesets.clear();
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('DELETE FROM cs_rulesets WHERE filename = ?')) {
      tables.cs_rulesets.delete(params[0]);
      return [{ affectedRows: 1 }];
    }

    // cs_backups
    if (norm.startsWith('INSERT INTO cs_backups')) {
      const [backup_name, category, source_filename, content, created_at] = params;
      tables.cs_backups.push({
        id: backupSeq++,
        backup_name,
        category,
        source_filename,
        content,
        created_at
      });
      return [{ affectedRows: 1 }];
    }
    if (
      norm.startsWith(
        'SELECT backup_name, category, source_filename, content, created_at FROM cs_backups'
      )
    ) {
      return [[...tables.cs_backups]];
    }
    if (norm === 'DELETE FROM cs_backups') {
      tables.cs_backups.length = 0;
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('DELETE FROM cs_backups ORDER BY id ASC LIMIT ?')) {
      tables.cs_backups.splice(0, Number(params[0]) || 0);
      return [{ affectedRows: 1 }];
    }

    // cs_settings
    if (norm.startsWith('SELECT setting_value FROM cs_settings WHERE setting_key = ?')) {
      const row = tables.cs_settings.get(params[0]);
      return [row ? [{ setting_value: row.setting_value }] : []];
    }
    if (norm.startsWith('SELECT setting_key, setting_value, updated_at FROM cs_settings')) {
      return [[...tables.cs_settings.values()]];
    }
    if (norm === 'DELETE FROM cs_settings') {
      tables.cs_settings.clear();
      return [{ affectedRows: 1 }];
    }
    if (norm.startsWith('INSERT INTO cs_settings')) {
      const [setting_key, setting_value, updated_at] = params;
      tables.cs_settings.set(setting_key, { setting_key, setting_value, updated_at });
      return [{ affectedRows: 1 }];
    }

    throw new Error(`Unhandled mock MySQL SQL: ${norm}`);
  };

  return { query, tables, end: async () => {} };
};

const createInMemoryPostgresPool = () => {
  const tables = {
    cs_configs: new Map(),
    cs_rulesets: new Map(),
    cs_backups: [],
    cs_settings: new Map()
  };
  let backupSeq = 1;

  const query = async (sql, params = []) => {
    const norm = sql.replace(/\s+/g, ' ').trim();

    if (
      norm.startsWith('CREATE TABLE IF NOT EXISTS') ||
      norm.startsWith('CREATE INDEX IF NOT EXISTS') ||
      norm === 'SELECT 1'
    ) {
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    }
    if (/^SELECT version\(\) AS ver$/i.test(norm)) {
      return { rows: [{ ver: 'PostgreSQL 16.4 (mock), 64-bit' }], rowCount: 1 };
    }

    // COUNT(*) -> node-postgres returns bigint count as string
    const countMatch = norm.match(/^SELECT COUNT\(\*\) AS cnt FROM (\w+)/i);
    if (countMatch) {
      const tbl = countMatch[1];
      const cnt = Array.isArray(tables[tbl]) ? tables[tbl].length : tables[tbl].size;
      return { rows: [{ cnt: String(cnt) }], rowCount: 1 };
    }

    // cs_configs
    if (norm.startsWith('INSERT INTO cs_configs') && norm.includes('DO NOTHING')) {
      const [filename, core_type, content, size_bytes, updated_at] = params;
      if (!tables.cs_configs.has(filename)) {
        tables.cs_configs.set(filename, { filename, core_type, content, size_bytes, updated_at });
      }
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('INSERT INTO cs_configs') && norm.includes('DO UPDATE SET')) {
      const [filename, core_type, content, size_bytes, updated_at] = params;
      tables.cs_configs.set(filename, { filename, core_type, content, size_bytes, updated_at });
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('SELECT filename, core_type, size_bytes, updated_at FROM cs_configs')) {
      return { rows: [...tables.cs_configs.values()], rowCount: tables.cs_configs.size };
    }
    if (norm.startsWith('SELECT filename, content FROM cs_configs')) {
      return { rows: [...tables.cs_configs.values()], rowCount: tables.cs_configs.size };
    }
    if (norm.startsWith('SELECT content FROM cs_configs WHERE filename = $1')) {
      const row = tables.cs_configs.get(params[0]);
      return { rows: row ? [{ content: row.content }] : [], rowCount: row ? 1 : 0 };
    }
    if (norm === 'DELETE FROM cs_configs') {
      tables.cs_configs.clear();
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('DELETE FROM cs_configs WHERE filename = $1')) {
      tables.cs_configs.delete(params[0]);
      return { rows: [], rowCount: 1 };
    }

    // cs_rulesets
    if (norm.startsWith('INSERT INTO cs_rulesets') && norm.includes('DO NOTHING')) {
      const [filename, format, content, rule_count, size_bytes, updated_at] = params;
      if (!tables.cs_rulesets.has(filename)) {
        tables.cs_rulesets.set(filename, {
          filename,
          format,
          content,
          rule_count,
          size_bytes,
          updated_at
        });
      }
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('INSERT INTO cs_rulesets') && norm.includes('DO UPDATE SET')) {
      const [filename, format, content, rule_count, size_bytes, updated_at] = params;
      tables.cs_rulesets.set(filename, {
        filename,
        format,
        content,
        rule_count,
        size_bytes,
        updated_at
      });
      return { rows: [], rowCount: 1 };
    }
    if (
      norm.startsWith('SELECT filename, format, rule_count, size_bytes, updated_at FROM cs_rulesets')
    ) {
      return { rows: [...tables.cs_rulesets.values()], rowCount: tables.cs_rulesets.size };
    }
    if (norm.startsWith('SELECT filename, content FROM cs_rulesets')) {
      return { rows: [...tables.cs_rulesets.values()], rowCount: tables.cs_rulesets.size };
    }
    if (norm.startsWith('SELECT content, rule_count FROM cs_rulesets WHERE filename = $1')) {
      const row = tables.cs_rulesets.get(params[0]);
      return {
        rows: row ? [{ content: row.content, rule_count: row.rule_count }] : [],
        rowCount: row ? 1 : 0
      };
    }
    if (norm === 'DELETE FROM cs_rulesets') {
      tables.cs_rulesets.clear();
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('DELETE FROM cs_rulesets WHERE filename = $1')) {
      tables.cs_rulesets.delete(params[0]);
      return { rows: [], rowCount: 1 };
    }

    // cs_backups
    if (norm.startsWith('INSERT INTO cs_backups')) {
      const [backup_name, category, source_filename, content, created_at] = params;
      tables.cs_backups.push({
        id: backupSeq++,
        backup_name,
        category,
        source_filename,
        content,
        created_at
      });
      return { rows: [], rowCount: 1 };
    }
    if (
      norm.startsWith(
        'SELECT backup_name, category, source_filename, content, created_at FROM cs_backups'
      )
    ) {
      return { rows: [...tables.cs_backups], rowCount: tables.cs_backups.length };
    }
    if (norm === 'DELETE FROM cs_backups') {
      tables.cs_backups.length = 0;
      return { rows: [], rowCount: 1 };
    }
    if (
      norm.startsWith(
        'DELETE FROM cs_backups WHERE id IN (SELECT id FROM cs_backups ORDER BY id ASC LIMIT $1)'
      )
    ) {
      tables.cs_backups.splice(0, Number(params[0]) || 0);
      return { rows: [], rowCount: 1 };
    }

    // cs_settings
    if (norm.startsWith('SELECT setting_value FROM cs_settings WHERE setting_key = $1')) {
      const row = tables.cs_settings.get(params[0]);
      return { rows: row ? [{ setting_value: row.setting_value }] : [], rowCount: row ? 1 : 0 };
    }
    if (norm.startsWith('SELECT setting_key, setting_value, updated_at FROM cs_settings')) {
      return { rows: [...tables.cs_settings.values()], rowCount: tables.cs_settings.size };
    }
    if (norm === 'DELETE FROM cs_settings') {
      tables.cs_settings.clear();
      return { rows: [], rowCount: 1 };
    }
    if (norm.startsWith('INSERT INTO cs_settings')) {
      const [setting_key, setting_value, updated_at] = params;
      tables.cs_settings.set(setting_key, { setting_key, setting_value, updated_at });
      return { rows: [], rowCount: 1 };
    }

    throw new Error(`Unhandled mock PostgreSQL SQL: ${norm}`);
  };

  return { query, tables, end: async () => {} };
};

describe('MySQL / PostgreSQL 双数据库驱动、双向迁移与 WebDAV 备份恢复测试', () => {
  let app;
  let agent;
  let storageMod;
  let subMod;
  let webdavMod;

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.AUTH_ENABLED = 'true';
    process.env.AUTH_USERNAME = 'testuser';
    process.env.AUTH_PASSWORD = 'testpass123';
    process.env.AUTH_JWT_SECRET = 'test-jwt-secret';

    storageMod = await import('../services/storage.service.js');
    subMod = await import('../services/sub.service.js');
    webdavMod = await import('../services/webdav.service.js');
    const { createApp } = await import('../server.js');
    app = createApp();
    agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ username: 'testuser', password: 'testpass123' })
      .expect(200);
  });

  after(async () => {
    webdavMod.stopWebdavScheduler();
    process.env.STORAGE_DRIVER = 'file';
    await storageMod.closeStorageConnections();
    subMod.resetSubTokenCache();
    await fs.rm(path.join(testDataDir, 'webdav-config.json'), { force: true }).catch(() => {});
    await fs.rm(path.join(testDataDir, '.master.key'), { force: true }).catch(() => {});
    await fs.rm(path.join(testConfigDir, 'test-webdav-temp.yaml'), { force: true }).catch(() => {});
    const baks = await fs.readdir(testBackupDir).catch(() => []);
    for (const b of baks) {
      if (
        b.startsWith('test-') ||
        b.startsWith('example.yaml.') ||
        b.startsWith('rules_') ||
        b.startsWith('file-')
      ) {
        await fs.rm(path.join(testBackupDir, b), { force: true }).catch(() => {});
      }
    }

    for (const key of Object.keys(process.env)) {
      if (!(key in ORIGINAL_ENV)) delete process.env[key];
    }
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
      process.env[key] = value;
    }
  });

  describe('1. MySQL 无状态存储驱动 (STORAGE_DRIVER=mysql)', () => {
    let mockPool;

    before(() => {
      mockPool = createInMemoryMysqlPool();
      process.env.STORAGE_DRIVER = 'mysql';
      process.env.MYSQL_MIRROR_LOCAL_FILES = 'false';
      storageMod.setCustomMysqlPoolForTest(mockPool);
      subMod.resetSubTokenCache();
    });

    after(async () => {
      process.env.STORAGE_DRIVER = 'file';
      delete process.env.MYSQL_MIRROR_LOCAL_FILES;
      await storageMod.closeStorageConnections();
      subMod.resetSubTokenCache();
    });

    it('自动建表并导入默认种子，支持无本地磁盘读写配置、规则集、历史备份及 Sub Token 直链分发', async () => {
      const statusRes = await agent.get('/api/studio/storage/status').expect(200);
      assert.equal(statusRes.body.status.driver, 'mysql');
      assert.equal(statusRes.body.status.connected, true);
      assert.ok(statusRes.body.status.stats.rulesetsCount >= 2, '应自动导入默认 rules 种子数据');

      const cfgName = 'mysql-stateless-cfg.yaml';
      await agent
        .post('/api/files/save-raw')
        .send({
          filename: cfgName,
          content: '# Stateless MySQL Config\nmixed-port: 7890\nmode: rule\nrules:\n  - MATCH,DIRECT\n'
        })
        .expect(200);

      const diskExists = await fs
        .access(path.join(testConfigDir, cfgName))
        .then(() => true)
        .catch(() => false);
      assert.equal(diskExists, false, '纯无状态模式下不应写入本地磁盘');

      // 更新配置应自动在 cs_backups 生成历史备份记录
      await agent
        .post('/api/files/save-raw')
        .send({
          filename: cfgName,
          content: '# Updated v2\nmixed-port: 7895\nmode: rule\nrules:\n  - MATCH,DIRECT\n'
        })
        .expect(200);
      assert.equal(mockPool.tables.cs_backups.length, 1);
      assert.equal(mockPool.tables.cs_backups[0].source_filename, cfgName);

      // 写入新规则集到 MySQL
      const ruleName = 'mysql-stateless-rule.list';
      await agent
        .post('/api/studio/rulesets/save')
        .send({
          filename: ruleName,
          content: 'DOMAIN-SUFFIX,stateless-db.example.com\n'
        })
        .expect(200);

      // 客户端通过独立 Sub Token 直接从数据库拉取配置与规则集
      const tokenRes = await agent.get('/api/studio/sub-token').expect(200);
      const dbToken = tokenRes.body.token;
      assert.ok(mockPool.tables.cs_settings.has('sub_token'));

      const subCfg = await request(app)
        .get(`/api/sub/${dbToken}/config/${cfgName}`)
        .expect(200);
      assert.ok(subCfg.text.includes('mixed-port: 7895'));

      const subRule = await request(app)
        .get(`/api/sub/${dbToken}/rules/${ruleName}`)
        .expect(200);
      assert.ok(subRule.text.includes('stateless-db.example.com'));
    });
  });

  describe('2. PostgreSQL 无状态存储驱动 (STORAGE_DRIVER=postgres / pq 别名) 与 MySQL ⇄ PostgreSQL 双向在线迁移', () => {
    let pgPool;
    let externalMysqlPool;

    before(() => {
      pgPool = createInMemoryPostgresPool();
      externalMysqlPool = createInMemoryMysqlPool();
      // 验证用户填写 pq 别名也能自动识别为 postgres
      process.env.STORAGE_DRIVER = 'pq';
      process.env.DB_MIRROR_LOCAL_FILES = 'false';
      storageMod.setCustomPostgresPoolForTest(pgPool);
      storageMod.setCustomPoolFactoryForTest(async (driver) => {
        if (driver === 'mysql') return externalMysqlPool;
        if (driver === 'postgres') return pgPool;
        return null;
      });
      subMod.resetSubTokenCache();
    });

    after(async () => {
      process.env.STORAGE_DRIVER = 'file';
      delete process.env.DB_MIRROR_LOCAL_FILES;
      await storageMod.closeStorageConnections();
      subMod.resetSubTokenCache();
    });

    it('支持 PostgreSQL (pq/pg) 无状态读写、在线测试目标连接及 PostgreSQL ⇄ MySQL 双向无损迁移', async () => {
      // 1. 验证 STORAGE_DRIVER=pq 自动标准化为 postgres 并完成初始化
      const statusRes = await agent.get('/api/studio/storage/status').expect(200);
      assert.equal(statusRes.body.status.driver, 'postgres');
      assert.equal(statusRes.body.status.connected, true);
      assert.ok(statusRes.body.status.version.includes('PostgreSQL 16.4'));

      // 2. 在 PostgreSQL 中写入配置、上传文件、规则集、二次修改产生历史备份并生成 Sub Token
      const uploadedRes = await agent
        .post('/api/files/upload')
        .attach(
          'file',
          Buffer.from('# PG Uploaded\nmixed-port: 7891\nmode: rule\nrules:\n  - MATCH,DIRECT\n'),
          'pg-uploaded.yaml'
        )
        .expect(200);
      assert.equal(uploadedRes.body.file.name, 'pg-uploaded.yaml');
      const uploadedOnDisk = await fs
        .access(path.join(testConfigDir, 'pg-uploaded.yaml'))
        .then(() => true)
        .catch(() => false);
      assert.equal(uploadedOnDisk, false, 'PG 无状态模式下上传文件不应落地到本地磁盘');
      const readUploadedPg = await agent.get('/api/files/read/pg-uploaded.yaml').expect(200);
      assert.ok(readUploadedPg.body.content.includes('PG Uploaded'));

      const pgCfg = 'pg-core-config.yaml';
      await agent
        .post('/api/files/save-raw')
        .send({
          filename: pgCfg,
          content: '# PG v1\nmixed-port: 7890\nmode: rule\nrules:\n  - MATCH,DIRECT\n'
        })
        .expect(200);
      await agent
        .post('/api/files/save-raw')
        .send({
          filename: pgCfg,
          content: '# PG v2\nmixed-port: 7892\nmode: rule\nrules:\n  - MATCH,DIRECT\n'
        })
        .expect(200);

      const pgRule = 'pg-custom.list';
      await agent
        .post('/api/studio/rulesets/save')
        .send({
          filename: pgRule,
          content: 'DOMAIN-SUFFIX,postgres-node.example.org\n'
        })
        .expect(200);

      const pgTokenRes = await agent.get('/api/studio/sub-token').expect(200);
      const originalToken = pgTokenRes.body.token;
      assert.equal(pgPool.tables.cs_backups.length, 1);

      // 3. 测试连接外部目标 MySQL 数据库
      const testConnRes = await agent
        .post('/api/studio/storage/test-connection')
        .send({
          target: {
            useActive: false,
            driver: 'mysql',
            host: '10.0.0.12',
            port: 3306,
            database: 'clash_studio',
            user: 'clash_studio',
            password: 'secret'
          }
        })
        .expect(200);
      assert.equal(testConnRes.body.connected, true);
      assert.equal(testConnRes.body.driver, 'mysql');
      assert.ok(testConnRes.body.version.includes('8.4.3'));

      // 4. 拦截源与目标相同时的自我迁移
      await agent
        .post('/api/studio/storage/migrate')
        .send({
          source: { useActive: true },
          target: { useActive: true }
        })
        .expect(400);

      // 5. 正向迁移：当前 PostgreSQL -> 外部 MySQL (全量镜像)
      const pgToMysqlRes = await agent
        .post('/api/studio/storage/migrate')
        .send({
          source: { useActive: true },
          target: {
            useActive: false,
            driver: 'mysql',
            host: '10.0.0.12',
            port: 3306,
            database: 'clash_studio',
            user: 'clash_studio',
            password: 'secret'
          },
          options: {
            mode: 'overwrite',
            includeBackups: true,
            includeSettings: true
          }
        })
        .expect(200);

      assert.equal(pgToMysqlRes.body.sourceDriver, 'postgres');
      assert.equal(pgToMysqlRes.body.targetDriver, 'mysql');
      assert.ok(pgToMysqlRes.body.migratedConfigs >= 1);
      assert.ok(pgToMysqlRes.body.migratedRulesets >= 3);
      assert.equal(pgToMysqlRes.body.migratedBackups, 1);
      assert.ok(pgToMysqlRes.body.migratedSettings >= 1);

      // 验证外部 MySQL 中已完整拥有 PG 的配置、规则集、历史备份及相同的 Sub Token
      assert.ok(
        externalMysqlPool.tables.cs_configs.get(pgCfg)?.content.includes('mixed-port: 7892')
      );
      assert.ok(
        externalMysqlPool.tables.cs_rulesets
          .get(pgRule)
          ?.content.includes('postgres-node.example.org')
      );
      assert.equal(externalMysqlPool.tables.cs_backups.length, 1);
      const migratedTokenObj = JSON.parse(
        externalMysqlPool.tables.cs_settings.get('sub_token').setting_value
      );
      assert.equal(migratedTokenObj.token, originalToken, '迁移后客户端 Sub Token 应保持完全一致');

      // 6. 在外部 MySQL 中模拟新增一份配置，再执行反向迁移：外部 MySQL -> 当前 PostgreSQL
      externalMysqlPool.tables.cs_configs.set('from-mysql-back.yaml', {
        filename: 'from-mysql-back.yaml',
        core_type: 'mihomo',
        content: '# Reverse migrated from MySQL\nmixed-port: 7898\nmode: rule\nrules:\n  - MATCH,DIRECT\n',
        size_bytes: 82,
        updated_at: new Date()
      });

      const mysqlToPgRes = await agent
        .post('/api/studio/storage/migrate')
        .send({
          source: {
            useActive: false,
            driver: 'mysql',
            host: '10.0.0.12',
            port: 3306,
            database: 'clash_studio',
            user: 'clash_studio',
            password: 'secret'
          },
          target: { useActive: true },
          options: {
            mode: 'merge',
            includeBackups: true,
            includeSettings: true
          }
        })
        .expect(200);

      assert.equal(mysqlToPgRes.body.sourceDriver, 'mysql');
      assert.equal(mysqlToPgRes.body.targetDriver, 'postgres');
      assert.equal(
        mysqlToPgRes.body.migratedBackups,
        0,
        'Merge 模式下同名历史备份应自动幂等去重'
      );

      // 验证回迁到 PostgreSQL 的新配置可通过 Sub Token 立即被客户端拉取
      const subReverseCfg = await request(app)
        .get(`/api/sub/${originalToken}/config/from-mysql-back.yaml`)
        .expect(200);
      assert.ok(subReverseCfg.text.includes('Reverse migrated from MySQL'));
    });
  });

  describe('3. WebDAV 云端备份、保留份数自动清理与一键恢复', () => {
    let mockDavServer;
    let davBaseUrl;
    const davCollections = new Set(['/dav']);
    const davFiles = new Map();

    before(async () => {
      process.env.STORAGE_DRIVER = 'file';
      await storageMod.closeStorageConnections();
      subMod.resetSubTokenCache();

      const expectedAuth = 'Basic ' + Buffer.from('davuser:dav-app-pass-123').toString('base64');

      mockDavServer = http.createServer((req, res) => {
        if (req.headers.authorization !== expectedAuth) {
          res.writeHead(401, { 'WWW-Authenticate': 'Basic realm="WebDAV"' });
          res.end('Unauthorized');
          return;
        }

        const urlObj = new URL(req.url, 'http://127.0.0.1');
        const pathname = decodeURIComponent(urlObj.pathname).replace(/\/+$/, '') || '/';

        if (req.method === 'MKCOL') {
          davCollections.add(pathname);
          res.writeHead(201);
          res.end();
          return;
        }

        if (req.method === 'PROPFIND') {
          const depth = req.headers.depth || '0';
          if (!davCollections.has(pathname) && !davFiles.has(pathname)) {
            res.writeHead(404);
            res.end();
            return;
          }

          let responsesXml = `
            <D:response>
              <D:href>${pathname}/</D:href>
              <D:propstat>
                <D:prop>
                  <D:resourcetype><D:collection/></D:resourcetype>
                </D:prop>
                <D:status>HTTP/1.1 200 OK</D:status>
              </D:propstat>
            </D:response>`;

          if (depth === '1') {
            for (const [filePath, meta] of davFiles.entries()) {
              if (path.posix.dirname(filePath) === pathname) {
                const fname = path.posix.basename(filePath);
                responsesXml += `
                <D:response>
                  <D:href>${pathname}/${encodeURIComponent(fname)}</D:href>
                  <D:propstat>
                    <D:prop>
                      <D:displayname>${fname}</D:displayname>
                      <D:getcontentlength>${Buffer.byteLength(meta.content)}</D:getcontentlength>
                      <D:getlastmodified>${meta.modified.toUTCString()}</D:getlastmodified>
                      <D:resourcetype/>
                    </D:prop>
                    <D:status>HTTP/1.1 200 OK</D:status>
                  </D:propstat>
                </D:response>`;
              }
            }
          }

          res.writeHead(207, { 'Content-Type': 'application/xml; charset=utf-8' });
          res.end(
            `<?xml version="1.0" encoding="utf-8"?><D:multistatus xmlns:D="DAV:">${responsesXml}</D:multistatus>`
          );
          return;
        }

        if (req.method === 'PUT') {
          let body = '';
          req.on('data', (c) => {
            body += c.toString('utf8');
          });
          req.on('end', () => {
            davFiles.set(pathname, { content: body, modified: new Date() });
            res.writeHead(201);
            res.end();
          });
          return;
        }

        if (req.method === 'GET') {
          const item = davFiles.get(pathname);
          if (!item) {
            res.writeHead(404);
            res.end();
            return;
          }
          res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
          res.end(item.content);
          return;
        }

        if (req.method === 'DELETE') {
          if (!davFiles.has(pathname)) {
            res.writeHead(404);
            res.end();
            return;
          }
          davFiles.delete(pathname);
          res.writeHead(204);
          res.end();
          return;
        }

        res.writeHead(405);
        res.end();
      });

      await new Promise((resolve) => mockDavServer.listen(0, '127.0.0.1', resolve));
      davBaseUrl = `http://127.0.0.1:${mockDavServer.address().port}/dav`;
    });

    after(async () => {
      if (mockDavServer) {
        await new Promise((resolve) => mockDavServer.close(resolve));
      }
    });

    it('支持连接校验、密码 AES-256-GCM 加密存储、备份上传、maxKeep 自动清理与云端一键恢复', async () => {
      await agent
        .post('/api/studio/webdav/test')
        .send({
          url: davBaseUrl,
          username: 'davuser',
          password: 'wrong-password',
          remoteDir: '/clash-studio-backups'
        })
        .expect(401);

      const testRes = await agent
        .post('/api/studio/webdav/test')
        .send({
          url: davBaseUrl,
          username: 'davuser',
          password: 'dav-app-pass-123',
          remoteDir: '/clash-studio-backups'
        })
        .expect(200);
      assert.equal(testRes.body.connected, true);
      assert.ok(davCollections.has('/dav/clash-studio-backups'));

      const saveSetRes = await agent
        .post('/api/studio/webdav/settings')
        .send({
          url: davBaseUrl,
          username: 'davuser',
          password: 'dav-app-pass-123',
          remoteDir: '/clash-studio-backups',
          autoBackup: false,
          intervalHours: 12,
          maxKeep: 2
        })
        .expect(200);
      assert.equal(saveSetRes.body.settings.hasPassword, true);
      assert.equal('password' in saveSetRes.body.settings, false);

      const rawDiskCfg = await fs.readFile(path.join(testDataDir, 'webdav-config.json'), 'utf8');
      assert.ok(!rawDiskCfg.includes('dav-app-pass-123'), '磁盘上不应出现明文 WebDAV 密码');
      assert.ok(rawDiskCfg.includes('enc:v1:'), '密码应以 AES-256-GCM 加密存储');

      const tempCfg = 'test-webdav-temp.yaml';
      await agent
        .post('/api/files/save-raw')
        .send({
          filename: tempCfg,
          content: '# WebDAV Backup Marker\nmixed-port: 7899\nmode: rule\nrules:\n  - MATCH,DIRECT\n'
        })
        .expect(200);

      await agent.post('/api/studio/webdav/backup').expect(200);
      await new Promise((r) => setTimeout(r, 15));
      await agent.post('/api/studio/webdav/backup').expect(200);
      await new Promise((r) => setTimeout(r, 15));
      const thirdBak = await agent.post('/api/studio/webdav/backup').expect(200);
      assert.equal(thirdBak.body.prunedCount, 1, '第 3 次备份后应自动清理超出 maxKeep=2 的旧快照');

      const listSnapRes = await agent.get('/api/studio/webdav/snapshots').expect(200);
      assert.equal(listSnapRes.body.snapshots.length, 2);
      const latestSnapshotName = listSnapRes.body.snapshots[0].name;

      await agent.delete(`/api/files/${tempCfg}`).expect(200);
      await agent.get(`/api/files/read/${tempCfg}`).expect(404);

      const restoreRes = await agent
        .post('/api/studio/webdav/restore')
        .send({ filename: latestSnapshotName })
        .expect(200);
      assert.ok(restoreRes.body.restoredConfigs >= 1);

      const readAfterRestore = await agent.get(`/api/files/read/${tempCfg}`).expect(200);
      assert.ok(readAfterRestore.body.content.includes('WebDAV Backup Marker'));
    });
  });
});
