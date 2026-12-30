import { parentPort } from 'worker_threads';
import yaml from 'js-yaml';

const DEFAULT_MAX_ALIAS_COUNT = 200;

const maxAliasCountRaw = Number(process.env.YAML_MAX_ALIAS_COUNT);
const maxAliasCount = Number.isFinite(maxAliasCountRaw) ? Math.max(0, maxAliasCountRaw) : DEFAULT_MAX_ALIAS_COUNT;

const loadOptions = {
  schema: yaml.DEFAULT_SCHEMA,
  json: true,
  maxAliasCount
};

const countYamlAliasNodes = (content) => {
  // 统计 `*alias` 形式的别名节点，用于兜底限制 YAML Bomb（js-yaml 4.1.0 无内建 maxAliasCount 选项）。
  const matches = content.match(/(^|[\s\[{,:])\*[0-9A-Za-z_-]+/gm);
  return matches ? matches.length : 0;
};

const isPlainObject = (val) =>
  val !== null && typeof val === 'object' && !Array.isArray(val) && !(val instanceof Date);

const DANGEROUS_PROTO_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

const resolveYamlMergeKeys = (node, seen = new WeakSet()) => {
  if (Array.isArray(node)) {
    return node.map((item) => resolveYamlMergeKeys(item, seen));
  }
  if (!isPlainObject(node)) {
    return node;
  }
  if (seen.has(node)) {
    return node;
  }
  seen.add(node);

  const merged = {};
  if (Object.prototype.hasOwnProperty.call(node, '<<')) {
    const mergeVal = node['<<'];
    const sources = Array.isArray(mergeVal) ? mergeVal : [mergeVal];
    for (const src of sources) {
      const resolvedSrc = resolveYamlMergeKeys(src, seen);
      if (isPlainObject(resolvedSrc)) {
        for (const [sKey, sVal] of Object.entries(resolvedSrc)) {
          if (!DANGEROUS_PROTO_KEYS.has(sKey)) {
            merged[sKey] = sVal;
          }
        }
      }
    }
  }

  for (const [key, value] of Object.entries(node)) {
    if (key === '<<' || DANGEROUS_PROTO_KEYS.has(key)) continue;
    merged[key] = resolveYamlMergeKeys(value, seen);
  }

  return merged;
};

const handleMessage = (message) => {
  const { id, action, payload, options } = message;

  try {
    if (action === 'load') {
      const aliasCount = countYamlAliasNodes(payload.content);
      if (aliasCount > maxAliasCount) {
        throw new Error(`YAML aliases exceed limit (${aliasCount} > ${maxAliasCount})`);
      }

      const rawResult = yaml.load(payload.content, loadOptions);
      const result = resolveYamlMergeKeys(rawResult);
      parentPort.postMessage({ id, success: true, result });
      return;
    }

    if (action === 'dump') {
      const result = yaml.dump(payload.config, options);
      parentPort.postMessage({ id, success: true, result });
      return;
    }

    parentPort.postMessage({ id, success: false, error: 'Unknown action' });
  } catch (error) {
    parentPort.postMessage({ id, success: false, error: error.message });
  }
};

parentPort.on('message', handleMessage);
