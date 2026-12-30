import fs from 'fs/promises';
import path from 'path';
import { rulesDir } from './path.service.js';
import { backupFileIfExists } from './backup.service.js';
import {
  countRulesInText,
  dbDeleteRulesetWithBackup,
  dbGetRuleset,
  dbListRulesets,
  dbUpsertRulesetWithBackup,
  inferRulesetFormat,
  isDatabaseStorageDriver
} from './storage.service.js';
import { isValidFilename } from '../validators/file.validator.js';

const ALLOWED_RULESET_EXTENSIONS = ['.list', '.json', '.yaml', '.yml'];

const createHttpError = (status, error) => {
  const err = new Error(error);
  err.status = status;
  err.payload = { success: false, error };
  return err;
};

const isPathInside = (parentPath, childPath) => {
  const relative = path.relative(parentPath, childPath);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};

export const listRulesets = async () => {
  if (isDatabaseStorageDriver()) {
    const rows = await dbListRulesets();
    return (rows || []).map((r) => ({
      name: r.filename,
      format: r.format || inferRulesetFormat(r.filename),
      size: Number(r.size_bytes || 0),
      modified: r.updated_at,
      ruleCount: Number(r.rule_count || 0)
    }));
  }

  await fs.mkdir(rulesDir, { recursive: true });
  const entries = await fs.readdir(rulesDir, { withFileTypes: true });
  const validFiles = entries
    .filter((d) => d.isFile())
    .map((d) => d.name)
    .filter((name) => {
      const ext = path.extname(name).toLowerCase();
      return ALLOWED_RULESET_EXTENSIONS.includes(ext) && isValidFilename(name);
    });

  const list = await Promise.all(
    validFiles.map(async (filename) => {
      const filePath = path.join(rulesDir, filename);
      const [stats, content] = await Promise.all([
        fs.stat(filePath),
        fs.readFile(filePath, 'utf8')
      ]);
      return {
        name: filename,
        format: inferRulesetFormat(filename),
        size: stats.size,
        modified: stats.mtime,
        ruleCount: countRulesInText(filename, content)
      };
    })
  );

  return list.sort((a, b) => a.name.localeCompare(b.name));
};

export const resolveExistingRulesetPath = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, 'Invalid ruleset filename');
  }
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_RULESET_EXTENSIONS.includes(ext)) {
    throw createHttpError(400, 'Unsupported ruleset extension');
  }

  await fs.mkdir(rulesDir, { recursive: true });
  const realRulesDir = await fs.realpath(rulesDir);
  const resolvedPath = path.resolve(path.join(rulesDir, filename));

  if (!isPathInside(realRulesDir, resolvedPath)) {
    throw createHttpError(403, 'Access denied');
  }

  let stats;
  try {
    stats = await fs.lstat(resolvedPath);
  } catch (err) {
    if (err?.code === 'ENOENT') throw createHttpError(404, 'Ruleset not found');
    throw err;
  }

  if (stats.isSymbolicLink() || !stats.isFile()) {
    throw createHttpError(403, 'Access denied');
  }

  return { resolvedPath, stats };
};

export const readRuleset = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, 'Invalid ruleset filename');
  }
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_RULESET_EXTENSIONS.includes(ext)) {
    throw createHttpError(400, 'Unsupported ruleset extension');
  }

  if (isDatabaseStorageDriver()) {
    const row = await dbGetRuleset(filename);
    if (!row) {
      throw createHttpError(404, 'Ruleset not found');
    }
    return {
      filename,
      content: row.content,
      ruleCount: Number(row.rule_count || countRulesInText(filename, row.content))
    };
  }

  const { resolvedPath } = await resolveExistingRulesetPath(filename);
  const content = await fs.readFile(resolvedPath, 'utf8');
  return {
    filename,
    content,
    ruleCount: countRulesInText(filename, content)
  };
};

export const saveRuleset = async (filename, content) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, 'Invalid ruleset filename');
  }
  const ext = path.extname(filename).toLowerCase();
  if (!ALLOWED_RULESET_EXTENSIONS.includes(ext)) {
    throw createHttpError(400, 'Ruleset filename must end with .list, .json, .yaml, or .yml');
  }

  if (ext === '.json') {
    try {
      const parsed = JSON.parse(content);
      if (!parsed || typeof parsed !== 'object') {
        throw new Error('Root must be a JSON object');
      }
    } catch (err) {
      throw createHttpError(400, `Invalid JSON ruleset: ${err.message}`);
    }
  }

  const textContent = String(content ?? '');
  const ruleCount = countRulesInText(filename, textContent);

  if (isDatabaseStorageDriver()) {
    const format = inferRulesetFormat(filename);
    const { mirrored } = await dbUpsertRulesetWithBackup(filename, format, textContent, ruleCount);

    if (mirrored) {
      await fs.mkdir(rulesDir, { recursive: true });
      await fs.writeFile(path.join(rulesDir, filename), textContent, 'utf8');
    }

    return { filename, ruleCount };
  }

  await fs.mkdir(rulesDir, { recursive: true });
  const realRulesDir = await fs.realpath(rulesDir);
  const resolvedPath = path.resolve(path.join(rulesDir, filename));

  if (!isPathInside(realRulesDir, resolvedPath)) {
    throw createHttpError(403, 'Access denied');
  }

  try {
    const existing = await fs.lstat(resolvedPath);
    if (existing.isSymbolicLink()) throw createHttpError(403, 'Access denied');
  } catch (err) {
    if (err?.code !== 'ENOENT') throw err;
  }

  await backupFileIfExists(resolvedPath, `rules_${filename}`);
  await fs.writeFile(resolvedPath, textContent, 'utf8');

  return { filename, ruleCount };
};

export const deleteRuleset = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, 'Invalid ruleset filename');
  }

  if (isDatabaseStorageDriver()) {
    const { deleted, mirrored } = await dbDeleteRulesetWithBackup(filename);
    if (!deleted) {
      throw createHttpError(404, 'Ruleset not found');
    }
    if (mirrored) {
      await fs.unlink(path.join(rulesDir, filename)).catch(() => {});
    }
    return { filename };
  }

  const { resolvedPath } = await resolveExistingRulesetPath(filename);
  await backupFileIfExists(resolvedPath, `rules_${filename}`);
  await fs.unlink(resolvedPath);
  return { filename };
};
