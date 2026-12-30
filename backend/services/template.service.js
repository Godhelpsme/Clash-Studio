import fs from 'fs/promises';
import path from 'path';
import yaml from 'js-yaml';
import { templatesDir } from './path.service.js';
import { parseBatchProxyLinks } from '../vendor/proxy-converter-core/index.js';
import {
  convertMihomoProxiesToSingboxOutbounds,
  fetchRemoteSubscription
} from './converter.service.js';
import { parseYAML } from './yaml.service.js';

const TEMPLATE_CATALOG = [
  {
    id: 'mihomo-standard',
    name: 'Mihomo 通用分流配置（推荐新手）',
    coreType: 'mihomo',
    ext: '.yaml',
    relativePath: 'mihomo/config/config.yaml',
    tags: ['Mihomo', 'TUN', 'Fake-IP', '地区自动分组'],
    description: '无锚点直观结构，内置香港/日本/狮城/美国自动测速、故障转移与主流流媒体/AI分流规则。'
  },
  {
    id: 'mihomo-pro-anti-leak',
    name: 'Mihomo 防 DNS 泄漏专业版',
    coreType: 'mihomo',
    ext: '.yaml',
    relativePath: 'mihomo/config/mihomo.yaml',
    tags: ['Mihomo', '防DNS泄漏', 'YAML锚点', 'ECS分流'],
    description: '精细化 nameserver-policy 与 Fake-IP 过滤列表配合，兼顾国内 CDN 就近解析与海外防泄漏。'
  },
  {
    id: 'mihomo-smart',
    name: 'Mihomo Smart 智能权重策略组模板',
    coreType: 'mihomo',
    ext: '.yaml',
    relativePath: 'mihomo/smart/smart.yaml',
    tags: ['Mihomo', 'Smart内核', 'LightGBM', 'Sticky-Sessions'],
    description: '采用 Mihomo Smart 策略组替代传统 url-test，支持连接质量自学习与 LightGBM 权重模型。'
  },
  {
    id: 'mihomo-overwrite',
    name: 'Mihomo 客户端覆写模板 (Overwrite)',
    coreType: 'mihomo',
    ext: '.yaml',
    relativePath: 'mihomo/config/overwrite.yaml',
    tags: ['Mihomo', '覆写', 'Clash Verge / Party'],
    description: '适用于客户端订阅覆写场景，保留机场原始节点并接管策略组与规则集。'
  },
  {
    id: 'mihomo-proxychain',
    name: 'Mihomo 链式代理模板 (dialer-proxy)',
    coreType: 'mihomo',
    ext: '.yaml',
    relativePath: 'mihomo/other/proxychain.yaml',
    tags: ['Mihomo', '链式代理', '中转落地'],
    description: '通过 dialer-proxy 将机场节点作为前置代理、自建独享 IP 节点作为落地出口。'
  },
  {
    id: 'singbox-1.14-windows',
    name: 'sing-box 1.14 官方内核 (Windows)',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.14X/windows.json',
    tags: ['sing-box 1.14', 'Windows', 'TUN', '自动节点填充'],
    description: '适配 sing-box 1.14 官方内核 Windows 桌面端，支持一键将分享链接/订阅解析注入各地区分组。'
  },
  {
    id: 'singbox-1.14-linux',
    name: 'sing-box 1.14 官方内核 (Linux)',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.14X/linux.json',
    tags: ['sing-box 1.14', 'Linux', '透明网关/TUN'],
    description: '适配 Linux 路由/旁路由/桌面环境的 sing-box 1.14 完整分流配置。'
  },
  {
    id: 'singbox-1.14-linux-mini',
    name: 'sing-box 1.14 自建节点精简版 (Linux Mini)',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.14X/linux_mini.json',
    tags: ['sing-box 1.14', '自建VPS', '轻量精简'],
    description: '专为纯自建节点设计的精简 sing-box 1.14 配置，无冗余地区分组。'
  },
  {
    id: 'singbox-1.14-iphone',
    name: 'sing-box 1.14 iOS / SFI 客户端配置',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.14X/iphone.json',
    tags: ['sing-box 1.14', 'iOS', '移动端'],
    description: '针对 iPhone / iPad sing-box 客户端内存与网络特性调优的 1.14 模板。'
  },
  {
    id: 'singbox-1.14-momo',
    name: 'sing-box 1.14 Momo 路由插件模板',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.14X/momo.json',
    tags: ['sing-box 1.14', 'OpenWrt', 'Momo'],
    description: '适配 OpenWrt Momo 插件的 sing-box 1.14 规则模板。'
  },
  {
    id: 'singbox-1.14-ref1nd',
    name: 'sing-box 1.14 reF1nd 分支增强版',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.14X/reF1nd.json',
    tags: ['sing-box 1.14', 'reF1nd分支'],
    description: '适配 sing-box reF1nd 定制分支特性的客户端配置。'
  },
  {
    id: 'singbox-1.13-default',
    name: 'sing-box 1.13 通用客户端配置',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.13X/config.json',
    tags: ['sing-box 1.13', '稳定版'],
    description: '适配 sing-box 1.13.x 系列官方内核的通用分流模板。'
  },
  {
    id: 'singbox-1.12-default',
    name: 'sing-box 1.12 经典客户端配置',
    coreType: 'singbox',
    ext: '.json',
    relativePath: 'singbox/1.12.x/config.json',
    tags: ['sing-box 1.12', '旧版兼容'],
    description: '兼容 sing-box 1.12.x 版本的客户端配置模板。'
  },
  {
    id: 'dae-standard',
    name: 'dae eBPF 透明代理完整配置',
    coreType: 'dae',
    ext: '.dae',
    relativePath: 'dae/config.dae',
    tags: ['dae', 'Linux eBPF', '透明代理'],
    description: '高性能 Linux eBPF 透明代理配置，内置国内外 DoH DNS 分流与主流业务策略组。'
  },
  {
    id: 'dae-mini',
    name: 'dae eBPF 透明代理极简配置',
    coreType: 'dae',
    ext: '.dae',
    relativePath: 'dae/config.min.dae',
    tags: ['dae', '极简', 'Linux eBPF'],
    description: '仅保留核心国内外分流与最低移动平均延迟策略的精简 dae 配置。'
  },
  {
    id: 'honk-standard',
    name: 'honk 分支透明代理完整配置 (支持 Mihomo 订阅 & score)',
    coreType: 'honk',
    ext: '.dae',
    relativePath: 'honk/config.dae',
    tags: ['honk', '支持Mihomo订阅', 'score评分策略'],
    description: '适配 dae 增强分支 honk，原生支持拉取 Mihomo 格式订阅与按连接质量评分选路。'
  },
  {
    id: 'honk-mini',
    name: 'honk 分支透明代理精简配置',
    coreType: 'honk',
    ext: '.dae',
    relativePath: 'honk/config.min.dae',
    tags: ['honk', '精简'],
    description: 'honk 分支轻量级透明代理模板。'
  }
];

const SMART_TOOLKIT_FILES = [
  {
    name: 'train_flexible.py',
    relativePath: 'mihomo/smart/train_flexible.py',
    language: 'python',
    description: '基于 LightGBM + StandardScaler/RobustScaler 训练 Mihomo Smart 策略组 Model.bin 权重模型脚本'
  },
  {
    name: 'go_parser.py',
    relativePath: 'mihomo/smart/go_parser.py',
    language: 'python',
    description: '自动从 Mihomo Go 源码 transform.go 提取特征顺序的辅助解析器'
  },
  {
    name: 'transform.go',
    relativePath: 'mihomo/smart/transform.go',
    language: 'go',
    description: 'Mihomo Smart 内核特征变换参考定义文件'
  },
  {
    name: 'z-substore-scripts.md',
    relativePath: 'singbox/1.14X/z-substore-scripts.md',
    language: 'markdown',
    description: 'sing-box 1.14 外部 Sub-Store 远程组合订阅脚本参数参考'
  }
];

export const listTemplates = async () => {
  const available = [];
  for (const item of TEMPLATE_CATALOG) {
    const absPath = path.join(templatesDir, item.relativePath);
    try {
      const stats = await fs.stat(absPath);
      if (stats.isFile()) {
        available.push({
          ...item,
          size: stats.size
        });
      }
    } catch {
      // skip missing file
    }
  }
  return available;
};

export const readTemplate = async (templateId) => {
  const entry = TEMPLATE_CATALOG.find((t) => t.id === templateId);
  if (!entry) {
    const err = new Error(`Template not found: ${templateId}`);
    err.status = 404;
    throw err;
  }

  const absPath = path.join(templatesDir, entry.relativePath);
  const content = await fs.readFile(absPath, 'utf8');
  return {
    template: entry,
    content
  };
};

export const getSmartToolkitFiles = async () => {
  const results = [];
  for (const f of SMART_TOOLKIT_FILES) {
    const absPath = path.join(templatesDir, f.relativePath);
    try {
      const stats = await fs.stat(absPath);
      if (stats.isFile()) {
        results.push({ ...f, size: stats.size });
      }
    } catch {
      // ignore missing
    }
  }
  return results;
};

export const readSmartToolkitFile = async (name) => {
  const entry = SMART_TOOLKIT_FILES.find((f) => f.name === name);
  if (!entry) {
    const err = new Error(`Toolkit file not found: ${name}`);
    err.status = 404;
    throw err;
  }
  const absPath = path.join(templatesDir, entry.relativePath);
  const content = await fs.readFile(absPath, 'utf8');
  return { ...entry, content };
};

const INFO_NODE_REGEX =
  /官网|剩余|流量|套餐|免费|订阅|到期时间|直连|[0-9]+(?:\.[0-9]+)?\s*GB|Expire\s*Date|Traffic|ExpireDate/i;

const REGION_MATCHERS = {
  hk: /🇭🇰|\bHK\b|香港|港|Hong\s*Kong/i,
  jp: /🇯🇵|\bJP\b|日本|日|Japan/i,
  sg: /🇸🇬|\bSG\b|新加坡|狮城|坡|Singapore/i,
  us: /🇺🇸|🇺🇲|\bUS\b|美国|美|United\s*States|America/i
};

const rewriteHostedRuleUrlsInText = (text, hostedRulesBaseUrl) => {
  if (!hostedRulesBaseUrl) return text;
  const base = hostedRulesBaseUrl.replace(/\/+$/, '');
  return text.replace(
    /(?:https:\/\/gh-proxy\.com\/)?https:\/\/raw\.githubusercontent\.com\/qichiyuhub\/rule\/refs\/heads\/main\/rules\//g,
    `${base}/`
  );
};

const injectMihomoTemplate = (rawContent, { subscriptionUrl, proxies, hostedRulesBaseUrl }) => {
  let content = rawContent;

  if (subscriptionUrl && subscriptionUrl.trim() !== '') {
    const cleanSub = subscriptionUrl
      .trim()
      .replace(/[\r\n]+/g, '')
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"');
    content = content
      .replace(/"订阅url"/g, `"${cleanSub}"`)
      .replace(/"订阅URL"/g, `"${cleanSub}"`)
      .replace(/"机场订阅填到这里，两端引号不要去掉，不要填写到下方链接里去！！"/g, `"${cleanSub}"`);
  }

  if (Array.isArray(proxies) && proxies.length > 0) {
    const proxyLines = proxies.map((p) => {
      const flowJson = yaml.dump(p, { flowLevel: 0, lineWidth: -1, noRefs: true }).trim();
      return `  - ${flowJson}`;
    });

    if (/^proxies:\s*$/m.test(content)) {
      content = content.replace(/^proxies:\s*$/m, `proxies:\n${proxyLines.join('\n')}`);
    } else {
      content += `\nproxies:\n${proxyLines.join('\n')}\n`;
    }
  }

  if (hostedRulesBaseUrl) {
    content = rewriteHostedRuleUrlsInText(content, hostedRulesBaseUrl);
  }

  return content;
};

const injectSingboxTemplate = (rawContent, { proxies, hostedRulesBaseUrl }) => {
  let text = rawContent;
  if (hostedRulesBaseUrl) {
    text = rewriteHostedRuleUrlsInText(text, hostedRulesBaseUrl);
  }

  const parsed = JSON.parse(text);
  const { outbounds: convertedOutbounds, skipped } = convertMihomoProxiesToSingboxOutbounds(proxies);

  if (convertedOutbounds.length > 0 && Array.isArray(parsed.outbounds)) {
    const validNodeTags = convertedOutbounds
      .map((o) => o.tag)
      .filter((tag) => !INFO_NODE_REGEX.test(tag));
    const allTags = validNodeTags.length > 0 ? validNodeTags : convertedOutbounds.map((o) => o.tag);

    const hkTags = allTags.filter((t) => REGION_MATCHERS.hk.test(t));
    const jpTags = allTags.filter((t) => REGION_MATCHERS.jp.test(t));
    const sgTags = allTags.filter((t) => REGION_MATCHERS.sg.test(t));
    const usTags = allTags.filter((t) => REGION_MATCHERS.us.test(t));

    const hasRegionalGroups = parsed.outbounds.some((o) =>
      ['香港手动', '日本手动', '狮城手动', '美国手动', '手动选择', '自动选择'].includes(o?.tag)
    );

    if (hasRegionalGroups) {
      for (const ob of parsed.outbounds) {
        if (!ob || typeof ob !== 'object') continue;
        if (ob.tag === '香港手动') ob.outbounds = hkTags.length > 0 ? hkTags : ['直连'];
        else if (ob.tag === '日本手动') ob.outbounds = jpTags.length > 0 ? jpTags : ['直连'];
        else if (ob.tag === '狮城手动') ob.outbounds = sgTags.length > 0 ? sgTags : ['直连'];
        else if (ob.tag === '美国手动') ob.outbounds = usTags.length > 0 ? usTags : ['直连'];
        else if (ob.tag === '手动选择' || ob.tag === '自动选择') {
          ob.outbounds = allTags;
        }
      }
    } else {
      // Mini template (e.g. linux_mini.json): replace demo ZJ-US-* nodes and populate 默认代理
      parsed.outbounds = parsed.outbounds.filter(
        (o) => !String(o?.tag || '').startsWith('ZJ-US-')
      );
      const defaultGroup = parsed.outbounds.find((o) => o?.tag === '默认代理');
      if (defaultGroup && Array.isArray(defaultGroup.outbounds)) {
        defaultGroup.outbounds = allTags;
      }
    }

    const directIdx = parsed.outbounds.findIndex((o) => o?.tag === '直连');
    if (directIdx >= 0) {
      parsed.outbounds.splice(directIdx, 0, ...convertedOutbounds);
    } else {
      parsed.outbounds.push(...convertedOutbounds);
    }
  }

  return {
    content: JSON.stringify(parsed, null, 2),
    injectedCount: convertedOutbounds.length,
    skippedCount: skipped.length
  };
};

const injectDaeTemplate = (rawContent, { subscriptionUrl, rawShareLinks }) => {
  let content = rawContent;

  if (subscriptionUrl && subscriptionUrl.trim() !== '') {
    const cleanSub = subscriptionUrl.trim().replace(/['\r\n{}]/g, '');
    content = content
      .replace(/'https:\/\/example\.com\/sub'/g, `'${cleanSub}'`)
      .replace(/'订阅链接'/g, `'${cleanSub}'`);
  }

  if (Array.isArray(rawShareLinks) && rawShareLinks.length > 0) {
    const nodeEntries = rawShareLinks.map((link, idx) => {
      const safeLink = link.replace(/['\r\n]/g, '');
      return `    node_${idx + 1}: '${safeLink}'`;
    });
    const nodeBlock = `\nnode {\n${nodeEntries.join('\n')}\n}\n`;

    if (/\bsubscription\s*\{[\s\S]*?\n\}/m.test(content)) {
      content = content.replace(/(\bsubscription\s*\{[\s\S]*?\n\})/m, `$1\n${nodeBlock}`);
    } else {
      content = `${nodeBlock}\n${content}`;
    }
  }

  return content;
};

export const renderTemplate = async ({
  templateId,
  subscriptionUrl = '',
  shareLinks = '',
  fetchRemoteNodes = false,
  useHostedRules = false,
  hostedRulesBaseUrl = ''
}) => {
  const { template, content: rawTemplateContent } = await readTemplate(templateId);

  const parsedLocalLinks = shareLinks
    ? parseBatchProxyLinks(shareLinks)
    : { proxies: [], errors: [] };

  const localShareLinkLines = String(shareLinks || '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l.includes('://') && !l.startsWith('#'));

  let remoteProxies = [];
  let remoteShareLinks = [];
  let remoteErrors = [];

  const shouldFetchRemote =
    subscriptionUrl &&
    subscriptionUrl.trim() !== '' &&
    (fetchRemoteNodes || template.coreType === 'singbox');

  if (shouldFetchRemote) {
    const fetched = await fetchRemoteSubscription(subscriptionUrl.trim());
    remoteProxies = fetched.proxies || [];
    remoteShareLinks = fetched.shareLinks || [];
    remoteErrors = fetched.errors || [];
  }

  const combinedProxies = [...remoteProxies, ...parsedLocalLinks.proxies];
  const combinedShareLinks = [...remoteShareLinks, ...localShareLinkLines];
  const effectiveRulesBase = useHostedRules ? hostedRulesBaseUrl : '';

  let renderedContent = rawTemplateContent;
  let injectedNodesCount = 0;
  let parsedConfig = null;

  if (template.coreType === 'mihomo') {
    const proxiesToEmbed =
      fetchRemoteNodes || !subscriptionUrl ? combinedProxies : parsedLocalLinks.proxies;
    renderedContent = injectMihomoTemplate(rawTemplateContent, {
      subscriptionUrl,
      proxies: proxiesToEmbed,
      hostedRulesBaseUrl: effectiveRulesBase
    });
    injectedNodesCount = proxiesToEmbed.length;
    parsedConfig = await parseYAML(renderedContent);
  } else if (template.coreType === 'singbox') {
    const sbResult = injectSingboxTemplate(rawTemplateContent, {
      proxies: combinedProxies,
      hostedRulesBaseUrl: effectiveRulesBase
    });
    renderedContent = sbResult.content;
    injectedNodesCount = sbResult.injectedCount;
    parsedConfig = JSON.parse(renderedContent);
  } else {
    renderedContent = injectDaeTemplate(rawTemplateContent, {
      subscriptionUrl,
      rawShareLinks: localShareLinkLines.length > 0 ? localShareLinkLines : combinedShareLinks
    });
    injectedNodesCount =
      localShareLinkLines.length > 0 ? localShareLinkLines.length : combinedShareLinks.length;
  }

  return {
    template,
    content: renderedContent,
    config: parsedConfig,
    injectedNodesCount,
    warnings: [...(parsedLocalLinks.errors || []), ...(remoteErrors || [])]
  };
};
