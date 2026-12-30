import {
  listConfigFiles,
  readConfigFile,
  saveConfigFile,
  saveRawConfigFile,
  deleteConfigFile
} from '../services/file.service.js';
import { sanitizeUploadedFilename, upload } from '../services/upload.service.js';
import { logger } from '../services/logger.service.js';
import { isValidFilename } from '../validators/file.validator.js';

export const listFiles = async (req, res) => {
  try {
    const files = await listConfigFiles();
    res.json({ success: true, files });
  } catch {
    res.status(500).json({ success: false, error: 'Failed to list files' });
  }
};

export const uploadMiddleware = upload.single('file');

export const uploadFile = async (req, res) => {
  const targetFilename = req.file ? sanitizeUploadedFilename(req.file.originalname) : undefined;
  try {
    if (!req.file || !Buffer.isBuffer(req.file.buffer)) {
      return res.status(400).json({ success: false, error: 'No file uploaded' });
    }

    const content = req.file.buffer.toString('utf8');
    // 统一走 saveRawConfigFile：自动完成 YAML/JSON/DAE 校验、历史备份及 file / mysql / postgres 三种存储驱动持久化
    const saved = await saveRawConfigFile(targetFilename, content);

    const requestLogger = req.log || logger;
    requestLogger.info(
      {
        action: 'files.upload',
        filename: saved.filename,
        size: req.file.size
      },
      '文件上传并通过格式校验'
    );

    res.json({
      success: true,
      file: {
        name: saved.filename,
        path: saved.filename,
        size: req.file.size,
        coreType: saved.coreType
      }
    });
  } catch (error) {
    const requestLogger = req.log || logger;
    requestLogger.warn(
      {
        action: 'files.upload_failed',
        filename: targetFilename,
        size: req.file?.size,
        error: error?.message
      },
      '文件上传失败或格式校验失败'
    );

    const errMsg = error?.payload?.error || error?.message || 'Invalid file format';
    res.status(400).json({ success: false, error: 'Invalid config file: ' + errMsg });
  }
};

export const readFile = async (req, res) => {
  try {
    const filename = req.params.filename;

    if (!isValidFilename(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid filename' });
    }

    const data = await readConfigFile(filename);
    res.json({ success: true, ...data });
  } catch (error) {
    if (error.status && error.payload) {
      return res.status(error.status).json(error.payload);
    }
    if (error.code === 'ENOENT') {
      res.status(404).json({ success: false, error: 'File not found' });
    } else {
      res.status(400).json({ success: false, error: 'Failed to read file: ' + error.message });
    }
  }
};

export const saveFile = async (req, res) => {
  try {
    const { filename, config } = req.body || {};

    if (!filename || !config) {
      return res.status(400).json({ success: false, error: 'Missing filename or config' });
    }

    if (!isValidFilename(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid filename' });
    }

    if (!(filename.endsWith('.yaml') || filename.endsWith('.yml'))) {
      return res.status(400).json({ success: false, error: 'Filename must end with .yaml or .yml' });
    }

    await saveConfigFile(filename, config);

    const requestLogger = req.log || logger;
    requestLogger.info({ action: 'files.save', filename }, '文件保存成功');

    res.json({
      success: true,
      message: 'File saved successfully',
      filename
    });
  } catch (error) {
    const requestLogger = req.log || logger;
    requestLogger.error(
      { action: 'files.save_failed', filename: req.body?.filename, error: error?.message },
      '文件保存失败'
    );

    if (error.status && error.payload) {
      return res.status(error.status).json(error.payload);
    }
    res.status(500).json({ success: false, error: 'Failed to save file' });
  }
};

export const saveRawFile = async (req, res) => {
  try {
    const { filename, content } = req.body || {};

    if (!filename || typeof content !== 'string' || content.trim() === '') {
      return res.status(400).json({ success: false, error: 'Missing filename or content' });
    }

    if (!isValidFilename(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid filename' });
    }

    const result = await saveRawConfigFile(filename, content);

    const requestLogger = req.log || logger;
    requestLogger.info({ action: 'files.save_raw', filename }, '原始配置文件保存成功');

    res.json({
      success: true,
      message: 'Raw file saved successfully',
      ...result
    });
  } catch (error) {
    const requestLogger = req.log || logger;
    requestLogger.error(
      { action: 'files.save_raw_failed', filename: req.body?.filename, error: error?.message },
      '原始配置文件保存失败'
    );

    if (error.status && error.payload) {
      return res.status(error.status).json(error.payload);
    }
    res.status(400).json({ success: false, error: error.message || 'Failed to save raw file' });
  }
};

export const deleteFile = async (req, res) => {
  try {
    const filename = req.params.filename;

    if (!isValidFilename(filename)) {
      return res.status(400).json({ success: false, error: 'Invalid filename' });
    }

    await deleteConfigFile(filename);

    const requestLogger = req.log || logger;
    requestLogger.info({ action: 'files.delete', filename }, '文件删除成功');

    res.json({
      success: true,
      message: 'File deleted successfully'
    });
  } catch (error) {
    if (error.status && error.payload) {
      return res.status(error.status).json(error.payload);
    }
    if (error.code === 'ENOENT') {
      res.status(404).json({ success: false, error: 'File not found' });
    } else {
      res.status(500).json({ success: false, error: 'Failed to delete file' });
    }
  }
};
