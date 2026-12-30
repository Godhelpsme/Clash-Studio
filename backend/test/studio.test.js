/**
 * Clash Studio 三仓整合核心能力集成测试
 * 覆盖：
 * 1. Mihomo 现代特性校验（direct 节点、proxy-providers、rule-providers、include-all、smart 策略组、Go (?i) 正则）
 * 2. YAML 锚点与 `<<` Merge Key 解析（验证 clash-rule mihomo.yaml 完整兼容）
 * 3. 四大内核（Mihomo / sing-box / dae / honk）模板中心与节点一键转换注入（内置 Sub-Store 替代能力）
 * 4. SSRF 安全拦截与多格式订阅解析（分享链接 / Base64 / Clash YAML）
 * 5. 规则集 CRUD + 独立 Sub Token 客户端订阅直链与规则托管分发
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
const testRulesDir = path.join(__dirname, '..', '..', 'rules');
const testDataDir = path.join(__dirname, '..', '..', '.data');

describe('Clash Studio 整合能力集成测试', () => {
  let app;
  let agent;
  const createdConfigs = [];
  const createdRules = [];

  before(async () => {
    process.env.NODE_ENV = 'test';
    process.env.AUTH_ENABLED = 'true';
    process.env.AUTH_USERNAME = 'testuser';
    process.env.AUTH_PASSWORD = 'testpass123';
    process.env.AUTH_JWT_SECRET = 'test-jwt-secret';

    const { createApp } = await import('../server.js');
    app = createApp();
    agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ username: 'testuser', password: 'testpass123' })
      .expect(200);
  });

  after(async () => {
    for (const f of createdConfigs) {
      await fs.rm(path.join(testConfigDir, f), { force: true }).catch(() => {});
    }
    for (const r of createdRules) {
      await fs.rm(path.join(testRulesDir, r), { force: true }).catch(() => {});
    }
    await fs.rm(path.join(testDataDir, 'mihomo-controller.json'), { force: true }).catch(() => {});
    for (const key of Object.keys(process.env)) {
      if (!(key in ORIGINAL_ENV)) delete process.env[key];
    }
    for (const [key, value] of Object.entries(ORIGINAL_ENV)) {
      process.env[key] = value;
    }
  });

  describe('1. Mihomo 现代配置校验与 YAML Merge Key 解析', () => {
    it('支持 direct 内置节点、proxy-providers、include-all 正则分组与 smart 策略组校验', async () => {
      const modernMihomoConfig = {
        'mixed-port': 7890,
        mode: 'rule',
        'proxy-providers': {
          Airport1: {
            type: 'http',
            url: 'https://sub.example.com/clash',
            interval: 86400
          }
        },
        proxies: [{ name: '直连', type: 'direct', udp: true }],
        'proxy-groups': [
          {
            name: '🇭🇰 香港智能',
            type: 'smart',
            'include-all': true,
            filter: '(?=.*(港|HK|(?i)Hong))^((?!(台|日|韩|新|美)).)*$',
            strategy: 'sticky-sessions',
            uselightgbm: true
          },
          {
            name: '🚀 默认代理',
            type: 'select',
            proxies: ['🇭🇰 香港智能', '直连']
          }
        ],
        'rule-providers': {
          ai_domain: {
            type: 'http',
            behavior: 'domain',
            format: 'mrs',
            url: 'https://example.com/ai.mrs'
          }
        },
        rules: ['RULE-SET,ai_domain,🚀 默认代理', 'MATCH,直连']
      };

      const res = await agent
        .post('/api/config/validate')
        .send({ config: modernMihomoConfig })
        .expect(200);

      assert.equal(res.body.valid, true, `预期校验通过，实际错误: ${JSON.stringify(res.body.errors)}`);
      assert.equal(res.body.errors.length, 0);
    });

    it('解析含 YAML 锚点与 `<<` Merge Key 的 clash-rule mihomo.yaml 专业模板', async () => {
      const readRes = await agent.get('/api/studio/templates/mihomo-pro-anti-leak').expect(200);
      assert.equal(readRes.body.success, true);

      const parseRes = await agent
        .post('/api/config/parse')
        .send({ content: readRes.body.content })
        .expect(200);

      const parsed = parseRes.body.config;
      assert.equal(parsed['proxy-providers'].HH.type, 'http');
      assert.ok(!('<<' in parsed['proxy-providers'].HH), '<< merge key 应被展开而非保留字面键');
      assert.equal(parsed['rule-providers'].ai_domain.behavior, 'domain');
      assert.equal(parsed['rule-providers'].ai_domain.format, 'mrs');

      const valRes = await agent
        .post('/api/config/validate')
        .send({ config: parsed })
        .expect(200);
      assert.equal(valRes.body.valid, true, `mihomo.yaml 应通过校验: ${JSON.stringify(valRes.body.errors)}`);
    });
  });

  describe('2. 多内核模板中心与一键节点转换注入', () => {
    const sampleLinks = [
      'vless://11111111-2222-3333-4444-555555555555@hk.example.com:443?encryption=none&security=tls&sni=hk.example.com&type=ws&host=hk.example.com&path=%2Fws#%F0%9F%87%AD%F0%9F%87%B0%20%E9%A6%99%E6%B8%AF%2001',
      'hy2://mypassword@jp.example.com:8443/?sni=jp.example.com#%F0%9F%87%AF%F0%9F%87%B5%20%E6%97%A5%E6%9C%AC%2001',
      'trojan://trojanpass@us.example.com:443?sni=us.example.com#%F0%9F%87%BA%F0%9F%87%B8%20%E7%BE%8E%E5%9B%BD%2001'
    ].join('\n');

    it('列出覆盖 Mihomo / sing-box / dae / honk 四类内核的模板及 Smart 工具箱', async () => {
      const tplRes = await agent.get('/api/studio/templates').expect(200);
      assert.equal(tplRes.body.success, true);
      const coreTypes = new Set(tplRes.body.templates.map((t) => t.coreType));
      assert.ok(coreTypes.has('mihomo'));
      assert.ok(coreTypes.has('singbox'));
      assert.ok(coreTypes.has('dae'));
      assert.ok(coreTypes.has('honk'));

      const tkRes = await agent.get('/api/studio/smart-toolkit').expect(200);
      assert.ok(tkRes.body.files.some((f) => f.name === 'train_flexible.py'));
    });

    it('sing-box 1.14 模板一键注入分享链接：自动转换为原生 outbound 并填充地区分组', async () => {
      const saveName = 'test-studio-singbox-114.json';
      createdConfigs.push(saveName);

      const res = await agent
        .post('/api/studio/templates/render')
        .send({
          templateId: 'singbox-1.14-windows',
          shareLinks: sampleLinks,
          useHostedRules: true,
          hostedRulesBaseUrl: 'http://127.0.0.1:3000/api/sub/demo-token/rules',
          saveAsFilename: saveName
        })
        .expect(200);

      assert.equal(res.body.success, true);
      assert.equal(res.body.injectedNodesCount, 3);

      const sbConfig = JSON.parse(res.body.content);
      const hkGroup = sbConfig.outbounds.find((o) => o.tag === '香港手动');
      const jpGroup = sbConfig.outbounds.find((o) => o.tag === '日本手动');
      const sgGroup = sbConfig.outbounds.find((o) => o.tag === '狮城手动');
      const usGroup = sbConfig.outbounds.find((o) => o.tag === '美国手动');
      const autoGroup = sbConfig.outbounds.find((o) => o.tag === '自动选择');

      assert.ok(hkGroup.outbounds.some((t) => t.includes('香港')));
      assert.ok(jpGroup.outbounds.some((t) => t.includes('日本')));
      assert.deepEqual(sgGroup.outbounds, ['直连'], '无匹配地区节点时应回退直连，避免空数组导致 sing-box 启动失败');
      assert.ok(usGroup.outbounds.some((t) => t.includes('美国')));
      assert.equal(autoGroup.outbounds.length, 3);

      const ruleSetEntry = sbConfig.route.rule_set[0];
      assert.ok(ruleSetEntry.url.startsWith('http://127.0.0.1:3000/api/sub/demo-token/rules/'));
    });

    it('Mihomo 与 honk 模板注入保留注释并写入 configs/', async () => {
      const mihomoName = 'test-studio-mihomo.yaml';
      const honkName = 'test-studio-honk.dae';
      createdConfigs.push(mihomoName, honkName);

      const mRes = await agent
        .post('/api/studio/templates/render')
        .send({
          templateId: 'mihomo-standard',
          subscriptionUrl: 'https://airport.example.com/sub?token=abc',
          shareLinks: sampleLinks,
          saveAsFilename: mihomoName
        })
        .expect(200);

      assert.ok(mRes.body.content.includes('https://airport.example.com/sub?token=abc'));
      assert.ok(mRes.body.content.includes('# 必读！！！'), '应保留原模板中文注释');
      assert.equal(mRes.body.injectedNodesCount, 3);

      const hRes = await agent
        .post('/api/studio/templates/render')
        .send({
          templateId: 'honk-standard',
          subscriptionUrl: 'https://airport.example.com/sub',
          shareLinks: sampleLinks,
          saveAsFilename: honkName
        })
        .expect(200);

      assert.ok(hRes.body.content.includes("'https://airport.example.com/sub'"));
      assert.ok(hRes.body.content.includes('node_1:'));

      const checkDae = await agent
        .post('/api/config/validate-raw')
        .send({ content: hRes.body.content, coreType: 'honk' })
        .expect(200);
      assert.equal(checkDae.body.valid, true);
    });
  });

  describe('3. SSRF 防护与多格式订阅内容解析', () => {
    it('拦截指向内网/回环/元数据 IP 及 IPv4-mapped IPv6 / 6to4 绕过变体的远程订阅请求', async () => {
      for (const badUrl of [
        'http://127.0.0.1:8080/sub',
        'http://0x7f000001:8080/sub',
        'http://localhost:3000/sub',
        'http://169.254.169.254/latest/meta-data/',
        'http://100.100.100.200/latest/meta-data/',
        'http://192.168.1.1/sub',
        'http://[::1]:3000/sub',
        'http://[::ffff:127.0.0.1]:8080/sub',
        'http://[::ffff:7f00:1]:8080/sub',
        'http://[::ffff:169.254.169.254]/latest/meta-data/',
        'http://[fc00::1]/sub',
        'http://[2002:7f00:0001::1]/sub'
      ]) {
        const res = await agent
          .post('/api/studio/converter/fetch-sub')
          .send({ url: badUrl })
          .expect(400);
        assert.equal(res.body.success, false, `应拦截危险订阅地址: ${badUrl}`);
      }
    });

    it('拦截 Mihomo 与 WebDAV 接口指向云实例元数据地址（169.254.169.254 / metadata.google.internal）', async () => {
      await agent
        .post('/api/studio/mihomo/test')
        .send({ controllerUrl: 'http://169.254.169.254' })
        .expect(403);

      await agent
        .post('/api/studio/webdav/test')
        .send({ url: 'http://169.254.169.254/latest/meta-data' })
        .expect(403);

      await agent
        .post('/api/studio/webdav/test')
        .send({ url: 'http://metadata.google.internal/computeMetadata/v1' })
        .expect(403);
    });

    it('YAML Merge Key 过滤 __proto__ / constructor / prototype 防止原型链污染', async () => {
      const maliciousYaml = [
        'base: &base',
        '  __proto__:',
        '    pollutedFlag: true',
        '  safeKey: ok',
        'target:',
        '  <<: *base',
        '  constructor:',
        '    bad: 1'
      ].join('\n');

      const res = await agent
        .post('/api/config/parse')
        .send({ content: maliciousYaml })
        .expect(200);

      assert.equal(res.body.config.target.safeKey, 'ok');
      assert.equal(({}).pollutedFlag, undefined);
      assert.equal(Object.prototype.hasOwnProperty.call(res.body.config.target, '__proto__'), false);
      assert.equal(
        Object.prototype.hasOwnProperty.call(res.body.config.target, 'constructor'),
        false
      );
    });

    it('自动识别并解析 Base64 订阅与 Mihomo YAML 订阅文本', async () => {
      const rawLinks =
        'ss://YWVzLTI1Ni1nY206cGFzc3dvcmQ=@hk1.example.com:8388#HK-SS\ntrojan://secret@jp1.example.com:443?sni=jp1.example.com#JP-Trojan';
      const b64 = Buffer.from(rawLinks, 'utf8').toString('base64');

      const b64Res = await agent
        .post('/api/studio/converter/parse-payload')
        .send({ text: b64 })
        .expect(200);
      assert.equal(b64Res.body.format, 'base64');
      assert.equal(b64Res.body.proxies.length, 2);

      const yamlSub = 'proxies:\n  - { name: SG-Node, type: ss, server: sg.example.com, port: 443, cipher: aes-256-gcm, password: pwd }\n';
      const yamlRes = await agent
        .post('/api/studio/converter/parse-payload')
        .send({ text: yamlSub, targetCore: 'singbox' })
        .expect(200);
      assert.equal(yamlRes.body.format, 'mihomo-yaml');
      assert.equal(yamlRes.body.proxies.length, 1);
      assert.equal(yamlRes.body.singboxOutbounds[0].type, 'shadowsocks');
    });
  });

  describe('4. 规则集管理与独立 Token 客户端订阅直链托管', () => {
    it('支持规则集 CRUD，并通过独立 Sub Token 免后台 Cookie 拉取配置与规则集', async () => {
      const listRes = await agent.get('/api/studio/rulesets').expect(200);
      assert.ok(listRes.body.rulesets.some((r) => r.name === 'direct.list'));
      assert.ok(listRes.body.rulesets.some((r) => r.name === 'fakeipfilter-cn.json'));

      const customRuleFile = 'test-studio-custom.list';
      createdRules.push(customRuleFile);

      const saveRuleRes = await agent
        .post('/api/studio/rulesets/save')
        .send({
          filename: customRuleFile,
          content: '# Custom\nDOMAIN-SUFFIX,openai.com\nDOMAIN-SUFFIX,anthropic.com\n'
        })
        .expect(200);
      assert.equal(saveRuleRes.body.ruleCount, 2);

      const tokenRes = await agent.get('/api/studio/sub-token').expect(200);
      const subToken = tokenRes.body.token;
      assert.ok(subToken.length >= 12);

      // 未携带管理员 Cookie 的独立客户端请求
      const rawRuleRes = await request(app)
        .get(`/api/sub/${subToken}/rules/${customRuleFile}`)
        .expect(200);
      assert.ok(rawRuleRes.text.includes('DOMAIN-SUFFIX,openai.com'));

      // 错误 Token 必须返回 403
      await request(app)
        .get(`/api/sub/wrong-token-12345/rules/${customRuleFile}`)
        .expect(403);

      // 拉取已生成的配置文件订阅直链
      const rawCfgRes = await request(app)
        .get(`/api/sub/${subToken}/config/example.yaml`)
        .expect(200);
      assert.ok(rawCfgRes.headers['profile-update-interval'] === '24');
      assert.ok(rawCfgRes.text.length > 10);
    });
  });

  describe('5. Mihomo External Controller 连接测试与双模热重载联动', () => {
    let mockMihomoServer;
    let mockControllerUrl;
    let receivedReloadCalls = [];

    before(async () => {
      mockMihomoServer = http.createServer((req, res) => {
        const auth = req.headers.authorization;
        if (auth !== 'Bearer super-secret-key') {
          res.writeHead(401, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ message: 'Unauthorized' }));
          return;
        }

        if (req.method === 'GET' && req.url === '/version') {
          res.writeHead(200, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ meta: true, version: 'v1.19.10' }));
          return;
        }

        if (req.method === 'PUT' && req.url === '/configs?force=true') {
          let body = '';
          req.on('data', (chunk) => {
            body += chunk.toString('utf8');
          });
          req.on('end', () => {
            receivedReloadCalls.push(JSON.parse(body || '{}'));
            res.writeHead(204);
            res.end();
          });
          return;
        }

        res.writeHead(404);
        res.end();
      });

      await new Promise((resolve) => mockMihomoServer.listen(0, '127.0.0.1', resolve));
      const port = mockMihomoServer.address().port;
      mockControllerUrl = `http://127.0.0.1:${port}`;
    });

    after(async () => {
      if (mockMihomoServer) {
        await new Promise((resolve) => mockMihomoServer.close(resolve));
      }
    });

    it('支持保存联动设置（密钥脱敏）、连接检测、共享卷 path 重载与跨机 payload 远程推送重载', async () => {
      // 1. 错误密钥连接检测应返回 401
      await agent
        .post('/api/studio/mihomo/test')
        .send({ controllerUrl: mockControllerUrl, secret: 'wrong-secret' })
        .expect(401);

      // 2. 正确密钥连接检测返回内核版本
      const testRes = await agent
        .post('/api/studio/mihomo/test')
        .send({ controllerUrl: mockControllerUrl, secret: 'super-secret-key' })
        .expect(200);
      assert.equal(testRes.body.connected, true);
      assert.equal(testRes.body.version, 'v1.19.10');

      // 3. 保存设置且读取时不应暴露明文密钥
      const saveSetRes = await agent
        .post('/api/studio/mihomo/settings')
        .send({
          controllerUrl: mockControllerUrl,
          secret: 'super-secret-key',
          mihomoConfigDir: '/root/.config/mihomo',
          reloadMode: 'path',
          autoReload: true
        })
        .expect(200);
      assert.equal(saveSetRes.body.settings.hasSecret, true);
      assert.equal('secret' in saveSetRes.body.settings, false);

      // 验证磁盘持久化文件已采用 AES-256-GCM 加密，绝不存储明文 secret
      const rawMihomoDisk = await fs.readFile(
        path.join(testDataDir, 'mihomo-controller.json'),
        'utf8'
      );
      assert.ok(!rawMihomoDisk.includes('super-secret-key'), 'Mihomo secret 不应明文落盘');
      assert.ok(rawMihomoDisk.includes('enc:v1:'), 'Mihomo secret 应以 AES-256-GCM 加密落盘');

      const getSetRes = await agent.get('/api/studio/mihomo/settings').expect(200);
      assert.equal(getSetRes.body.settings.controllerUrl, mockControllerUrl);
      assert.equal(getSetRes.body.settings.hasSecret, true);

      // 4. 共享卷 path 模式热重载
      const pathReloadRes = await agent
        .post('/api/studio/mihomo/reload')
        .send({ filename: 'example.yaml' })
        .expect(200);
      assert.equal(pathReloadRes.body.reloaded, true);
      assert.equal(pathReloadRes.body.targetPath, '/root/.config/mihomo/example.yaml');
      assert.equal(receivedReloadCalls[0].path, '/root/.config/mihomo/example.yaml');

      // 5. 跨机 payload 内容推送模式热重载
      const payloadReloadRes = await agent
        .post('/api/studio/mihomo/reload')
        .send({ filename: 'example.yaml', mode: 'payload' })
        .expect(200);
      assert.equal(payloadReloadRes.body.reloaded, true);
      assert.equal(payloadReloadRes.body.mode, 'payload');
      assert.ok(
        typeof receivedReloadCalls[1].payload === 'string' &&
          receivedReloadCalls[1].payload.length > 10,
        '应推送完整 YAML 文本 payload'
      );
    });
  });
});
