import { parseYAML } from '../services/yaml.service.js';
import {
  validateConfig,
  validateDaeRaw,
  validateSingboxRaw
} from '../validators/config.validator.js';

export const parseConfig = async (req, res) => {
  try {
    const { content } = req.body || {};

    if (!content) {
      return res.status(400).json({ success: false, error: 'No content provided' });
    }

    const config = await parseYAML(content);
    res.json({ success: true, config });
  } catch (error) {
    res.status(400).json({ success: false, error: 'Invalid YAML: ' + error.message });
  }
};

export const validateConfigHandler = async (req, res) => {
  const { config } = req.body || {};
  const result = validateConfig(config || {});

  res.json({
    success: true,
    valid: result.valid,
    errors: result.errors,
    warnings: result.warnings,
    errorDetails: result.errorDetails,
    warningDetails: result.warningDetails
  });
};

export const validateRawConfigHandler = async (req, res) => {
  try {
    const { content, coreType = 'mihomo' } = req.body || {};
    if (!content || typeof content !== 'string') {
      return res.status(400).json({ success: false, error: 'No content provided' });
    }

    if (coreType === 'singbox') {
      const result = validateSingboxRaw(content);
      return res.json({ success: true, coreType, ...result });
    }

    if (coreType === 'dae' || coreType === 'honk') {
      const result = validateDaeRaw(content);
      return res.json({ success: true, coreType, ...result });
    }

    const parsed = await parseYAML(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return res.json({
        success: true,
        coreType: 'mihomo',
        valid: false,
        errors: ['YAML 根节点必须是映射对象'],
        warnings: []
      });
    }
    const result = validateConfig(parsed);
    return res.json({
      success: true,
      coreType: 'mihomo',
      ...result
    });
  } catch (error) {
    return res.json({
      success: true,
      valid: false,
      errors: [`语法解析失败: ${error.message}`],
      warnings: []
    });
  }
};
