import multer from 'multer';
import path from 'path';
import { ALLOWED_CONFIG_EXTENSIONS, isValidFilename } from '../validators/file.validator.js';

const DEFAULT_UPLOAD_MAX_FILE_SIZE_MB = 5;
const MIN_UPLOAD_MAX_FILE_SIZE_MB = 1;

const parseUploadMaxFileSizeMb = (rawValue) => {
  const parsed = Number.parseInt(String(rawValue), 10);
  if (!Number.isFinite(parsed)) return DEFAULT_UPLOAD_MAX_FILE_SIZE_MB;
  return Math.max(MIN_UPLOAD_MAX_FILE_SIZE_MB, parsed);
};

const uploadMaxFileSizeMb = parseUploadMaxFileSizeMb(process.env.UPLOAD_MAX_FILE_SIZE_MB);
const uploadMaxFileSizeBytes = uploadMaxFileSizeMb * 1024 * 1024;

export const sanitizeUploadedFilename = (originalname) => {
  const ext = path.extname(String(originalname || '')).toLowerCase();
  const safeExt = ALLOWED_CONFIG_EXTENSIONS.includes(ext) ? ext : '.yaml';
  const rawBase = path.basename(String(originalname || ''), path.extname(String(originalname || '')));
  const cleanBase = rawBase
    .replace(/[^a-zA-Z0-9_!.-]+/g, '_')
    .replace(/\.{2,}/g, '_')
    .replace(/^[._-]+|[._-]+$/g, '')
    .slice(0, 120);

  const candidate = cleanBase ? `${cleanBase}${safeExt}` : `upload-${Date.now()}${safeExt}`;
  return isValidFilename(candidate) ? candidate : `upload-${Date.now()}${safeExt}`;
};

const storage = multer.memoryStorage();

const fileFilter = (req, file, cb) => {
  const ext = path.extname(file.originalname || '').toLowerCase();
  if (ALLOWED_CONFIG_EXTENSIONS.includes(ext)) cb(null, true);
  else {
    const error = new Error('Only YAML, JSON, or DAE config files are allowed');
    error.status = 400;
    cb(error);
  }
};

export const upload = multer({
  storage,
  fileFilter,
  limits: { fileSize: uploadMaxFileSizeBytes }
});
