import path from 'path';
import Joi from 'joi';

export const ALLOWED_CONFIG_EXTENSIONS = ['.yaml', '.yml', '.json', '.dae'];

export const filenameSchema = Joi.string()
  .pattern(/^[a-zA-Z0-9_!.-]+$/)
  .required();

export const filenameParamsSchema = Joi.object({
  filename: filenameSchema
});

export const saveFileSchema = Joi.object({
  filename: filenameSchema,
  config: Joi.object().required()
});

export const saveRawFileSchema = Joi.object({
  filename: filenameSchema,
  content: Joi.string().min(1).required()
});

export const parseContentSchema = Joi.object({
  content: Joi.string().min(1).required()
});

export const validateRawContentSchema = Joi.object({
  content: Joi.string().min(1).required(),
  coreType: Joi.string().valid('mihomo', 'singbox', 'dae', 'honk').default('mihomo')
});

export const configBodySchema = Joi.object({
  config: Joi.object().required()
});

export const isValidFilename = (filename) => {
  if (!filename || typeof filename !== 'string') {
    return false;
  }

  const normalized = path.normalize(filename);

  if (
    normalized.includes('..') ||
    normalized.includes('/') ||
    normalized.includes('\\') ||
    path.isAbsolute(normalized)
  ) {
    return false;
  }

  if (!/^[a-zA-Z0-9_!.\-]+$/.test(filename)) {
    return false;
  }

  return true;
};

export const inferCoreTypeFromFilename = (filename) => {
  const lower = String(filename || '').toLowerCase();
  if (lower.endsWith('.json')) return 'singbox';
  if (lower.endsWith('.dae')) return lower.includes('honk') ? 'honk' : 'dae';
  return 'mihomo';
};
