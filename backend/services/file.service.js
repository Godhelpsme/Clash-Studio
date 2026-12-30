import fs from 'fs/promises';
import path from 'path';
import { configDir } from './path.service.js';
import { dumpYAML, parseYAML } from './yaml.service.js';
import { getConfigFromCache } from './cache.service.js';
import { backupFileIfExists } from './backup.service.js';
import {
  dbDeleteConfigWithBackup,
  dbGetConfigContent,
  dbListConfigs,
  dbUpsertConfigWithBackup,
  isDatabaseStorageDriver
} from './storage.service.js';
import {
  ALLOWED_CONFIG_EXTENSIONS,
  inferCoreTypeFromFilename,
  isValidFilename
} from '../validators/file.validator.js';
import { validateDaeRaw, validateSingboxRaw } from '../validators/config.validator.js';

const createHttpError = (status, payload) => {
  const message = payload?.error || payload?.message || 'Error';
  const error = new Error(message);
  error.status = status;
  error.payload = payload;
  return error;
};

const isPathInside = (parentPath, childPath) => {
  const relative = path.relative(parentPath, childPath);
  return !relative.startsWith('..') && !path.isAbsolute(relative);
};

const hasAllowedConfigExt = (filename) => {
  const ext = path.extname(filename).toLowerCase();
  return ALLOWED_CONFIG_EXTENSIONS.includes(ext);
};

export const listConfigFiles = async () => {
  if (isDatabaseStorageDriver()) {
    const rows = await dbListConfigs();
    return (rows || []).map((r) => ({
      name: r.filename,
      path: r.filename,
      size: Number(r.size_bytes || 0),
      modified: r.updated_at,
      coreType: r.core_type || inferCoreTypeFromFilename(r.filename)
    }));
  }

  await fs.mkdir(configDir, { recursive: true });

  const entries = await fs.readdir(configDir, { withFileTypes: true });
  const configFiles = entries
    .filter((dirent) => dirent.isFile())
    .map((dirent) => dirent.name)
    .filter((name) => hasAllowedConfigExt(name) && isValidFilename(name));

  const fileList = await Promise.all(
    configFiles.map(async (filename) => {
      const filePath = path.join(configDir, filename);
      const stats = await fs.stat(filePath);
      return {
        name: filename,
        path: filename,
        size: stats.size,
        modified: stats.mtime,
        coreType: inferCoreTypeFromFilename(filename)
      };
    })
  );

  return fileList;
};

export const resolveExistingConfigPath = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }

  await fs.mkdir(configDir, { recursive: true });
  const realConfigDir = await fs.realpath(configDir);

  const resolvedPath = path.resolve(path.join(configDir, filename));
  if (!isPathInside(realConfigDir, resolvedPath)) {
    throw createHttpError(403, { success: false, error: 'Access denied' });
  }

  let stats;
  try {
    stats = await fs.lstat(resolvedPath);
  } catch (error) {
    if (error?.code === 'ENOENT') {
      throw createHttpError(404, { success: false, error: 'File not found' });
    }
    throw error;
  }

  if (stats.isSymbolicLink()) {
    throw createHttpError(403, { success: false, error: 'Access denied' });
  }

  if (!stats.isFile()) {
    throw createHttpError(404, { success: false, error: 'File not found' });
  }

  return { resolvedPath, stats };
};

export const readConfigFileRawContent = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }

  if (isDatabaseStorageDriver()) {
    const content = await dbGetConfigContent(filename);
    if (content === null) {
      throw createHttpError(404, { success: false, error: 'File not found' });
    }
    return content;
  }

  const { resolvedPath } = await resolveExistingConfigPath(filename);
  return fs.readFile(resolvedPath, 'utf8');
};

export const readConfigFile = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }

  const ext = path.extname(filename).toLowerCase();
  const coreType = inferCoreTypeFromFilename(filename);

  if (isDatabaseStorageDriver()) {
    const content = await readConfigFileRawContent(filename);
    if (ext === '.json') {
      return { filename, content, config: JSON.parse(content), format: 'json', coreType };
    }
    if (ext === '.dae') {
      return { filename, content, config: null, format: 'dae', coreType };
    }
    const config = await parseYAML(content);
    return { filename, content, config, format: 'yaml', coreType };
  }

  const { resolvedPath, stats } = await resolveExistingConfigPath(filename);
  const content = await fs.readFile(resolvedPath, 'utf8');

  if (ext === '.json') {
    const config = JSON.parse(content);
    return { filename, content, config, format: 'json', coreType };
  }

  if (ext === '.dae') {
    return { filename, content, config: null, format: 'dae', coreType };
  }

  const config = await getConfigFromCache(resolvedPath, content, stats);
  return { filename, content, config, format: 'yaml', coreType };
};

const prepareWritableConfigPath = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }

  await fs.mkdir(configDir, { recursive: true });
  const realConfigDir = await fs.realpath(configDir);
  const resolvedPath = path.resolve(path.join(configDir, filename));

  if (!isPathInside(realConfigDir, resolvedPath)) {
    throw createHttpError(403, { success: false, error: 'Access denied' });
  }

  try {
    const existing = await fs.lstat(resolvedPath);
    if (existing.isSymbolicLink()) {
      throw createHttpError(403, { success: false, error: 'Access denied' });
    }
    if (!existing.isFile()) {
      throw createHttpError(400, { success: false, error: 'Invalid file type' });
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }

  return resolvedPath;
};

const persistConfigContentToDatabase = async (filename, content) => {
  const coreType = inferCoreTypeFromFilename(filename);
  const { mirrored } = await dbUpsertConfigWithBackup(filename, coreType, content);

  if (mirrored) {
    const resolvedPath = await prepareWritableConfigPath(filename);
    await fs.writeFile(resolvedPath, content, 'utf8');
  }
};

export const saveConfigFile = async (filename, config) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }

  const yamlContent = await dumpYAML(config);

  if (isDatabaseStorageDriver()) {
    await persistConfigContentToDatabase(filename, yamlContent);
    return { filename };
  }

  const resolvedPath = await prepareWritableConfigPath(filename);
  await backupFileIfExists(resolvedPath, filename);
  await fs.writeFile(resolvedPath, yamlContent, 'utf8');

  return { filename };
};

export const saveRawConfigFile = async (filename, content) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }
  if (!hasAllowedConfigExt(filename)) {
    throw createHttpError(400, {
      success: false,
      error: 'Filename must end with .yaml, .yml, .json, or .dae'
    });
  }

  const ext = path.extname(filename).toLowerCase();
  if (ext === '.yaml' || ext === '.yml') {
    await parseYAML(content);
  } else if (ext === '.json') {
    const check = validateSingboxRaw(content);
    if (!check.valid) {
      throw createHttpError(400, { success: false, error: check.errors.join('; ') });
    }
  } else if (ext === '.dae') {
    const check = validateDaeRaw(content);
    if (!check.valid) {
      throw createHttpError(400, { success: false, error: check.errors.join('; ') });
    }
  }

  if (isDatabaseStorageDriver()) {
    await persistConfigContentToDatabase(filename, content);
    return { filename, coreType: inferCoreTypeFromFilename(filename) };
  }

  const resolvedPath = await prepareWritableConfigPath(filename);
  await backupFileIfExists(resolvedPath, filename);
  await fs.writeFile(resolvedPath, content, 'utf8');

  return { filename, coreType: inferCoreTypeFromFilename(filename) };
};

export const deleteConfigFile = async (filename) => {
  if (!isValidFilename(filename)) {
    throw createHttpError(400, { success: false, error: 'Invalid filename' });
  }

  if (isDatabaseStorageDriver()) {
    const { deleted, mirrored } = await dbDeleteConfigWithBackup(filename);
    if (!deleted) {
      throw createHttpError(404, { success: false, error: 'File not found' });
    }
    if (mirrored) {
      await fs.unlink(path.join(configDir, filename)).catch(() => {});
    }
    return { filename };
  }

  const { resolvedPath } = await resolveExistingConfigPath(filename);
  await backupFileIfExists(resolvedPath, filename);
  await fs.unlink(resolvedPath);

  return { filename };
};
