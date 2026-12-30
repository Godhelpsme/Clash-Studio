/**
 * Clash Studio 全仓源码、多内核配置模板、规则集与编排文件语法自动核验脚本
 * 运行方式：npm run verify  (或 node scripts/verify-assets.mjs)
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

const importFromRoot = (relPath) => import(pathToFileURL(path.join(rootDir, relPath)).href);

const collectJsFiles = async (dir, results = []) => {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.name === 'node_modules' || entry.name === 'public' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      await collectJsFiles(full, results);
    } else if (entry.isFile() && (entry.name.endsWith('.js') || entry.name.endsWith('.mjs'))) {
      results.push(full);
    }
  }
  return results;
};

const main = async () => {
  const yamlMod = await importFromRoot('backend/node_modules/js-yaml/index.js');
  const yaml = yamlMod.default || yamlMod;
  const { validateDaeRaw, validateSingboxRaw } = await importFromRoot(
    'backend/validators/config.validator.js'
  );
  const { getSmartToolkitFiles, listTemplates, readTemplate } = await importFromRoot(
    'backend/services/template.service.js'
  );
  const { shutdownYamlWorkers } = await importFromRoot('backend/services/yaml.service.js');

  const errors = [];

  try {
    // 1. 核验全部后端与脚本 JS/MJS 文件语法
    const jsFiles = [
      ...(await collectJsFiles(path.join(rootDir, 'backend'))),
      ...(await collectJsFiles(path.join(rootDir, 'scripts')))
    ];
    let checkedJsCount = 0;
    for (const jsFile of jsFiles) {
      try {
        execFileSync(process.execPath, ['--check', jsFile], { stdio: 'pipe' });
        checkedJsCount += 1;
      } catch (err) {
        if (err?.code === 'EPERM') {
          break;
        }
        errors.push(
          `[JS 语法错误] ${path.relative(rootDir, jsFile)}: ${err.stderr?.toString() || err.message}`
        );
      }
    }

    // 2. 核验 Docker Compose、GitHub Actions 工作流与示例配置 YAML 语法
    const yamlInfraFiles = [
      'docker-compose.yml',
      'configs/example.yaml',
      '.github/workflows/ci.yml',
      '.github/workflows/docker-publish.yml'
    ];
    for (const rel of yamlInfraFiles) {
      const abs = path.join(rootDir, rel);
      try {
        const text = await fs.readFile(abs, 'utf8');
        const parsed = yaml.load(text, { schema: yaml.DEFAULT_SCHEMA, json: true });
        if (!parsed || typeof parsed !== 'object') {
          errors.push(`[YAML 结构错误] ${rel}: 解析结果非有效对象`);
        }
      } catch (err) {
        errors.push(`[YAML 语法错误] ${rel}: ${err.message}`);
      }
    }

    // 3. 核验内置 17 套多内核模板与 4 个 Smart 工具箱文件完整性及语法
    const templates = await listTemplates();
    if (templates.length < 17) {
      errors.push(`[模板缺失] 预期 17 套内置模板，实际仅找到 ${templates.length} 套`);
    }

    for (const tpl of templates) {
      try {
        const { content } = await readTemplate(tpl.id);
        if (tpl.coreType === 'mihomo') {
          const doc = yaml.load(content, { schema: yaml.DEFAULT_SCHEMA, json: true });
          if (!doc || typeof doc !== 'object') {
            errors.push(`[Mihomo 模板异常] ${tpl.relativePath}: YAML 根节点非对象`);
          }
        } else if (tpl.coreType === 'singbox') {
          const check = validateSingboxRaw(content);
          if (!check.valid) {
            errors.push(`[sing-box 模板异常] ${tpl.relativePath}: ${check.errors.join('; ')}`);
          }
        } else if (tpl.coreType === 'dae' || tpl.coreType === 'honk') {
          const check = validateDaeRaw(content);
          if (!check.valid) {
            errors.push(`[dae/honk 模板异常] ${tpl.relativePath}: ${check.errors.join('; ')}`);
          }
        }
      } catch (err) {
        errors.push(`[模板核验失败] ${tpl.id} (${tpl.relativePath}): ${err.message}`);
      }
    }

    const toolkitFiles = await getSmartToolkitFiles();
    if (toolkitFiles.length < 4) {
      errors.push(`[Smart 工具箱文件缺失] 预期 4 个文件，实际找到 ${toolkitFiles.length} 个`);
    }

    // 4. 核验 rules/ 规则集与前端 config-metadata.json
    const rulesDir = path.join(rootDir, 'rules');
    const ruleEntries = await fs.readdir(rulesDir, { withFileTypes: true });
    let checkedRules = 0;
    for (const d of ruleEntries) {
      if (!d.isFile()) continue;
      const raw = await fs.readFile(path.join(rulesDir, d.name), 'utf8');
      if (!raw.trim()) {
        errors.push(`[规则集为空] rules/${d.name}`);
        continue;
      }
      if (d.name.endsWith('.json')) {
        try {
          const obj = JSON.parse(raw);
          if (!Array.isArray(obj?.rules)) {
            errors.push(`[JSON 规则集结构错误] rules/${d.name}: 缺少 rules 数组`);
          }
        } catch (err) {
          errors.push(`[JSON 规则集语法错误] rules/${d.name}: ${err.message}`);
        }
      }
      checkedRules += 1;
    }

    try {
      const metaRaw = await fs.readFile(
        path.join(rootDir, 'frontend', 'public', 'config-metadata.json'),
        'utf8'
      );
      const metaObj = JSON.parse(metaRaw);
      if (!Array.isArray(metaObj?.categories) || metaObj.categories.length === 0) {
        errors.push('[元数据异常] frontend/public/config-metadata.json 缺少有效的 categories 定义');
      }
    } catch (err) {
      errors.push(`[元数据 JSON 错误] frontend/public/config-metadata.json: ${err.message}`);
    }

    if (errors.length > 0) {
      console.error('语法与资产自动核验未通过：');
      for (const e of errors) console.error('  ✗', e);
      process.exitCode = 1;
      return;
    }

    console.log(
      `✓ 全仓自动核验通过：JS 文件 ${checkedJsCount} 个 | 基础设施 YAML ${yamlInfraFiles.length} 个 | 多内核模板 ${templates.length} 套 | Smart 工具 ${toolkitFiles.length} 个 | 规则集 ${checkedRules} 份`
    );
  } finally {
    await shutdownYamlWorkers();
  }
};

main().catch((err) => {
  console.error('执行核验脚本异常:', err);
  process.exit(1);
});
