import fs from 'fs/promises';
import path from 'path';
import { backupDir } from './path.service.js';

const ensureBackupDir = async () => {
  await fs.mkdir(backupDir, { recursive: true });
};

const formatTimestamp = (date = new Date()) => date.toISOString().replace(/[:.]/g, '-');

const getLocalBackupMaxKeep = () => {
  const raw =
    process.env.BACKUP_MAX_KEEP ||
    process.env.DB_BACKUP_MAX_KEEP ||
    process.env.MYSQL_BACKUP_MAX_KEEP ||
    '100';
  return Math.max(10, Number.parseInt(raw, 10) || 100);
};

export const pruneLocalBackups = async (maxKeep = getLocalBackupMaxKeep()) => {
  try {
    const entries = await fs.readdir(backupDir, { withFileTypes: true });
    const bakFiles = entries.filter((d) => d.isFile() && d.name.endsWith('.bak'));
    if (bakFiles.length <= maxKeep) return 0;

    const withStats = await Promise.all(
      bakFiles.map(async (d) => {
        const fullPath = path.join(backupDir, d.name);
        const st = await fs.stat(fullPath).catch(() => null);
        return st ? { fullPath, mtimeMs: st.mtimeMs, name: d.name } : null;
      })
    );

    const valid = withStats
      .filter(Boolean)
      .sort((a, b) => a.mtimeMs - b.mtimeMs || a.name.localeCompare(b.name));

    if (valid.length <= maxKeep) return 0;

    const toRemove = valid.slice(0, valid.length - maxKeep);
    await Promise.all(toRemove.map((item) => fs.unlink(item.fullPath).catch(() => {})));
    return toRemove.length;
  } catch {
    return 0;
  }
};

export const backupFileIfExists = async (filePath, filename) => {
  try {
    await fs.access(filePath);
  } catch {
    return null;
  }

  await ensureBackupDir();
  const backupName = `${filename}.${formatTimestamp()}.bak`;
  const backupPath = path.join(backupDir, backupName);

  await fs.copyFile(filePath, backupPath);
  await pruneLocalBackups();
  return backupPath;
};
