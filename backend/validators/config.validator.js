import Joi from 'joi';

const BUILTIN_SPECIAL_PROXY_TYPES = new Set([
  'direct',
  'reject',
  'reject-drop',
  'pass',
  'dns'
]);

const VALID_PROXY_GROUP_TYPES = [
  'select',
  'url-test',
  'fallback',
  'load-balance',
  'relay',
  'smart'
];

const proxySchema = Joi.object({
  name: Joi.string().required(),
  type: Joi.string().required(),
  server: Joi.string().when('type', {
    is: Joi.string().valid(...BUILTIN_SPECIAL_PROXY_TYPES),
    then: Joi.optional(),
    otherwise: Joi.required()
  }),
  port: Joi.number()
    .integer()
    .min(1)
    .max(65535)
    .when('type', {
      is: Joi.string().valid(...BUILTIN_SPECIAL_PROXY_TYPES),
      then: Joi.optional(),
      otherwise: Joi.required()
    })
}).unknown(true);

const proxyGroupSchema = Joi.object({
  name: Joi.string().required(),
  type: Joi.string()
    .valid(...VALID_PROXY_GROUP_TYPES)
    .required(),
  proxies: Joi.array().items(Joi.string()).optional(),
  use: Joi.array().items(Joi.string()).optional(),
  'include-all': Joi.boolean().optional(),
  'include-all-proxies': Joi.boolean().optional(),
  'include-all-providers': Joi.boolean().optional(),
  filter: Joi.string().allow('').optional(),
  'exclude-filter': Joi.string().allow('').optional(),
  'exclude-type': Joi.string().allow('').optional(),
  url: Joi.string().allow('').optional(),
  interval: Joi.number().integer().min(0).optional(),
  tolerance: Joi.number().integer().min(0).optional(),
  lazy: Joi.boolean().optional(),
  'disable-udp': Joi.boolean().optional(),
  strategy: Joi.string().allow('').optional(),
  uselightgbm: Joi.boolean().optional(),
  collectdata: Joi.boolean().optional(),
  'policy-priority': Joi.string().allow('').optional(),
  'sample-rate': Joi.number().min(0).max(1).optional()
}).unknown(true);

const configSchema = Joi.object({
  mode: Joi.string().valid('rule', 'global', 'direct').optional(),
  port: Joi.number().integer().min(1).max(65535).optional(),
  'socks-port': Joi.number().integer().min(1).max(65535).optional(),
  'mixed-port': Joi.number().integer().min(1).max(65535).optional(),
  proxies: Joi.array().items(proxySchema).optional(),
  'proxy-providers': Joi.object().optional(),
  'proxy-groups': Joi.array().items(proxyGroupSchema).optional(),
  'rule-providers': Joi.object().optional(),
  rules: Joi.array().items(Joi.string()).optional(),
  dns: Joi.object({
    enable: Joi.boolean().optional(),
    nameserver: Joi.array().items(Joi.string()).optional(),
    fallback: Joi.array().items(Joi.string()).optional()
  })
    .unknown(true)
    .optional()
}).unknown(true);

const isValidGoCompatibleRegex = (pattern) => {
  if (typeof pattern !== 'string' || pattern.trim() === '') return true;
  try {
    // Strip Go/PCRE inline case-insensitive modifiers like (?i) before testing in JS RegExp
    const normalized = pattern.replace(/\(\?-?[imsU]+\)/g, '');
    new RegExp(normalized);
    return true;
  } catch {
    return false;
  }
};

export const validateConfig = (config) => {
  const errors = [];
  const warnings = [];
  const errorDetails = [];
  const warningDetails = [];

  const pushError = (message, detail = {}) => {
    errors.push(message);
    errorDetails.push({
      message,
      ...detail
    });
  };

  const pushWarning = (message, detail = {}) => {
    warnings.push(message);
    warningDetails.push({
      message,
      ...detail
    });
  };

  const { error } = configSchema.validate(config, {
    abortEarly: false,
    allowUnknown: true
  });

  if (error) {
    error.details.forEach((detail) => {
      const keyPath = detail.path.join('.');
      if (keyPath === 'port') {
        pushError('HTTP端口 (port) 必须在 1-65535 之间', { type: 'config', field: 'port' });
        return;
      }
      if (keyPath === 'socks-port') {
        pushError('SOCKS端口 (socks-port) 必须在 1-65535 之间', { type: 'config', field: 'socks-port' });
        return;
      }
      if (keyPath === 'mixed-port') {
        pushError('混合端口 (mixed-port) 必须在 1-65535 之间', { type: 'config', field: 'mixed-port' });
        return;
      }
      if (keyPath === 'proxies') {
        pushError('代理列表 (proxies) 必须是数组', { type: 'proxies', field: 'proxies' });
        return;
      }
      if (keyPath === 'proxy-groups') {
        pushError('代理组 (proxy-groups) 必须是数组', { type: 'proxy-groups', field: 'proxy-groups' });
        return;
      }
      if (keyPath === 'rules') {
        pushError('规则列表 (rules) 必须是数组', { type: 'rules', field: 'rules' });
        return;
      }
      // Skip duplicate Joi messages for array item fields handled below with clearer Chinese diagnostics
      if (
        keyPath.startsWith('proxies.') ||
        keyPath.startsWith('proxy-groups.') ||
        keyPath.startsWith('rules.')
      ) {
        return;
      }
      pushError(detail.message);
    });
  }

  if (!config.mode) {
    pushWarning('运行模式 (mode) 未指定，将使用默认值 rule', { type: 'config', field: 'mode' });
  } else if (!['rule', 'global', 'direct'].includes(config.mode)) {
    pushError('运行模式 (mode) 必须是 rule、global 或 direct 之一', { type: 'config', field: 'mode' });
  }

  const hasProxyProviders =
    config['proxy-providers'] &&
    typeof config['proxy-providers'] === 'object' &&
    !Array.isArray(config['proxy-providers']) &&
    Object.keys(config['proxy-providers']).length > 0;

  if (hasProxyProviders) {
    for (const [providerName, provider] of Object.entries(config['proxy-providers'])) {
      if (!provider || typeof provider !== 'object') {
        pushError(`代理订阅 "${providerName}": 配置必须是对象`, {
          type: 'proxy-provider',
          field: providerName
        });
        continue;
      }
      const pType = provider.type || 'http';
      if (!['http', 'file', 'inline'].includes(pType)) {
        pushError(`代理订阅 "${providerName}": type 必须是 http、file 或 inline`, {
          type: 'proxy-provider',
          field: `${providerName}.type`
        });
      }
      if (pType === 'http' && (!provider.url || typeof provider.url !== 'string')) {
        pushError(`代理订阅 "${providerName}": http 类型必须提供有效的 url`, {
          type: 'proxy-provider',
          field: `${providerName}.url`
        });
      }
      if (pType === 'file' && (!provider.path || typeof provider.path !== 'string')) {
        pushError(`代理订阅 "${providerName}": file 类型必须提供 path`, {
          type: 'proxy-provider',
          field: `${providerName}.path`
        });
      }
    }
  }

  if (Array.isArray(config.proxies)) {
    config.proxies.forEach((proxy, index) => {
      if (!proxy || typeof proxy !== 'object') {
        pushError(`代理 #${index + 1}: 必须是对象`, { type: 'proxy', index });
        return;
      }
      if (!proxy.name) {
        pushError(`代理 #${index + 1}: 缺少 name 字段`, { type: 'proxy', index, field: 'name' });
      }
      if (!proxy.type) {
        pushError(`代理 "${proxy.name || index + 1}": 缺少 type 字段`, {
          type: 'proxy',
          index,
          field: 'type'
        });
      }

      const isBuiltin = proxy.type && BUILTIN_SPECIAL_PROXY_TYPES.has(String(proxy.type).toLowerCase());
      if (!isBuiltin) {
        if (!proxy.server) {
          pushError(`代理 "${proxy.name || index + 1}": 缺少 server 字段`, {
            type: 'proxy',
            index,
            field: 'server'
          });
        }
        if (!proxy.port) {
          pushError(`代理 "${proxy.name || index + 1}": 缺少 port 字段`, {
            type: 'proxy',
            index,
            field: 'port'
          });
        } else if (proxy.port < 1 || proxy.port > 65535) {
          pushError(`代理 "${proxy.name || index + 1}": port 必须在 1-65535 之间`, {
            type: 'proxy',
            index,
            field: 'port'
          });
        }
      }
    });
  } else if (!hasProxyProviders) {
    pushWarning('未配置代理节点 (proxies) 或代理订阅 (proxy-providers)', {
      type: 'proxies',
      field: 'proxies'
    });
  }

  if (Array.isArray(config['proxy-groups'])) {
    config['proxy-groups'].forEach((group, index) => {
      if (!group || typeof group !== 'object') {
        pushError(`代理组 #${index + 1}: 必须是对象`, { type: 'proxy-group', index });
        return;
      }
      if (!group.name) {
        pushError(`代理组 #${index + 1}: 缺少 name 字段`, { type: 'proxy-group', index, field: 'name' });
      }
      if (!group.type) {
        pushError(`代理组 "${group.name || index + 1}": 缺少 type 字段`, {
          type: 'proxy-group',
          index,
          field: 'type'
        });
      } else if (!VALID_PROXY_GROUP_TYPES.includes(group.type)) {
        pushError(
          `代理组 "${group.name || index + 1}": type 必须是 ${VALID_PROXY_GROUP_TYPES.join('、')} 之一`,
          { type: 'proxy-group', index, field: 'type' }
        );
      }

      const hasProxies = Array.isArray(group.proxies) && group.proxies.length > 0;
      const hasProviders = Array.isArray(group.use) && group.use.length > 0;
      const hasIncludeAll =
        group['include-all'] === true ||
        group['include-all-proxies'] === true ||
        group['include-all-providers'] === true;

      if (!hasProxies && !hasProviders && !hasIncludeAll) {
        pushError(
          `代理组 "${group.name || index + 1}": 必须配置 proxies、use (代理订阅) 或开启 include-all`,
          {
            type: 'proxy-group',
            index,
            field: 'proxies'
          }
        );
      }

      if (group.filter && !isValidGoCompatibleRegex(group.filter)) {
        pushWarning(`代理组 "${group.name || index + 1}": filter 正则表达式可能存在语法问题`, {
          type: 'proxy-group',
          index,
          field: 'filter'
        });
      }
      if (group['exclude-filter'] && !isValidGoCompatibleRegex(group['exclude-filter'])) {
        pushWarning(`代理组 "${group.name || index + 1}": exclude-filter 正则表达式可能存在语法问题`, {
          type: 'proxy-group',
          index,
          field: 'exclude-filter'
        });
      }
    });
  } else {
    pushWarning('未配置代理组 (proxy-groups)', { type: 'proxy-groups', field: 'proxy-groups' });
  }

  if (
    config['rule-providers'] &&
    typeof config['rule-providers'] === 'object' &&
    !Array.isArray(config['rule-providers'])
  ) {
    for (const [ruleName, provider] of Object.entries(config['rule-providers'])) {
      if (!provider || typeof provider !== 'object') {
        pushError(`规则集 "${ruleName}": 配置必须是对象`, {
          type: 'rule-provider',
          field: ruleName
        });
        continue;
      }
      const rType = provider.type || 'http';
      if (!['http', 'file', 'inline'].includes(rType)) {
        pushError(`规则集 "${ruleName}": type 必须是 http、file 或 inline`, {
          type: 'rule-provider',
          field: `${ruleName}.type`
        });
      }
      if (
        provider.behavior &&
        !['domain', 'ipcidr', 'classical'].includes(String(provider.behavior))
      ) {
        pushError(`规则集 "${ruleName}": behavior 必须是 domain、ipcidr 或 classical`, {
          type: 'rule-provider',
          field: `${ruleName}.behavior`
        });
      }
      if (rType === 'http' && (!provider.url || typeof provider.url !== 'string')) {
        pushError(`规则集 "${ruleName}": http 类型必须提供 url`, {
          type: 'rule-provider',
          field: `${ruleName}.url`
        });
      }
    }
  }

  if (Array.isArray(config.rules)) {
    if (config.rules.length === 0) {
      pushWarning('规则列表 (rules) 为空', { type: 'rules', field: 'rules' });
    }
    config.rules.forEach((rule, index) => {
      if (typeof rule !== 'string') {
        pushError(`规则 #${index + 1}: 必须是字符串`, { type: 'rule', index, field: 'rule' });
      } else if (rule.split(',').length < 2) {
        pushError(`规则 #${index + 1} "${rule}": 格式不正确`, { type: 'rule', index, field: 'rule' });
      }
    });
  } else {
    pushWarning('未配置规则 (rules)，所有流量将使用默认策略', {
      type: 'rules',
      field: 'rules'
    });
  }

  if (config.dns && config.dns.enable === true) {
    if (
      !config.dns.nameserver ||
      !Array.isArray(config.dns.nameserver) ||
      config.dns.nameserver.length === 0
    ) {
      pushWarning('DNS已启用但未配置 nameserver', { type: 'dns', field: 'nameserver' });
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    errorDetails,
    warningDetails
  };
};

export const validateSingboxRaw = (content) => {
  const errors = [];
  const warnings = [];
  try {
    const parsed = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      errors.push('sing-box 配置根节点必须是 JSON 对象');
    } else {
      if (!Array.isArray(parsed.outbounds) || parsed.outbounds.length === 0) {
        warnings.push('未检测到 outbounds 数组或 outbounds 为空');
      }
      if (!parsed.route || typeof parsed.route !== 'object') {
        warnings.push('未配置 route 路由模块');
      }
      if (!parsed.dns || typeof parsed.dns !== 'object') {
        warnings.push('未配置 dns 模块');
      }
    }
  } catch (err) {
    errors.push(`JSON 语法错误: ${err.message}`);
  }
  return { valid: errors.length === 0, errors, warnings };
};

export const validateDaeRaw = (content) => {
  const errors = [];
  const warnings = [];
  const text = String(content || '');
  const lines = text.split(/\r?\n/);

  let braceDepth = 0;
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    for (let j = 0; j < line.length; j += 1) {
      const ch = line[j];
      if (ch === '#' && !inSingleQuote && !inDoubleQuote) break;
      if (ch === "'" && !inDoubleQuote) inSingleQuote = !inSingleQuote;
      else if (ch === '"' && !inSingleQuote) inDoubleQuote = !inDoubleQuote;
      else if (!inSingleQuote && !inDoubleQuote) {
        if (ch === '{') braceDepth += 1;
        else if (ch === '}') {
          braceDepth -= 1;
          if (braceDepth < 0) {
            errors.push(`第 ${i + 1} 行存在多余的闭合花括号 "}"`);
            braceDepth = 0;
          }
        }
      }
    }
  }

  if (braceDepth !== 0) {
    errors.push(`花括号不匹配：尚有 ${braceDepth} 个 "{" 未闭合`);
  }
  if (!/\bglobal\s*\{/.test(text)) {
    warnings.push('未检测到 global { ... } 配置块');
  }
  if (!/\brouting\s*\{/.test(text)) {
    warnings.push('未检测到 routing { ... } 路由块');
  }

  return { valid: errors.length === 0, errors, warnings };
};
