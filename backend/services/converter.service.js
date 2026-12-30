import dns from 'node:dns/promises';
import http from 'node:http';
import https from 'node:https';
import net from 'node:net';
import { parseBatchProxyLinks } from '../vendor/proxy-converter-core/index.js';
import { base64DecodeUtf8 } from '../vendor/proxy-converter-core/core/utils.js';
import { parseYAML } from './yaml.service.js';

const MAX_REMOTE_SUB_BYTES = 5 * 1024 * 1024; // 5MB
const DEFAULT_FETCH_TIMEOUT_MS = 15000;
const MAX_REDIRECTS = 3;

const CLOUD_METADATA_HOSTNAMES = new Set([
  'metadata.google.internal',
  'metadata.goog',
  'instance-data',
  'metadata.tencentyun.com',
  'metadata.azure.com'
]);

const isPrivateOrReservedIPv4 = (ip) => {
  const parts = ip.split('.').map((n) => Number.parseInt(n, 10));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) {
    return true;
  }
  const [a, b, c] = parts;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true; // link-local & cloud metadata
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true; // IETF / TEST-NET-1
  if (a === 198 && (b === 18 || b === 19)) return true; // benchmark
  if (a === 198 && b === 51 && c === 100) return true; // TEST-NET-2
  if (a === 203 && b === 0 && c === 113) return true; // TEST-NET-3
  if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT & Alibaba metadata 100.100.100.200
  if (a >= 224) return true; // multicast / reserved
  return false;
};

export const parseIPv6Groups = (rawIp) => {
  const ip = String(rawIp || '').trim().toLowerCase();
  if (!ip || ip.includes('%') || !net.isIPv6(ip)) return null;

  let working = ip;
  const lastColon = working.lastIndexOf(':');
  if (lastColon >= 0 && working.slice(lastColon + 1).includes('.')) {
    const v4Str = working.slice(lastColon + 1);
    if (!net.isIPv4(v4Str)) return null;
    const [a, b, c, d] = v4Str.split('.').map((n) => Number.parseInt(n, 10));
    const hi = ((a << 8) | b).toString(16);
    const lo = ((c << 8) | d).toString(16);
    working = `${working.slice(0, lastColon)}:${hi}:${lo}`;
  }

  const doubleColonParts = working.split('::');
  if (doubleColonParts.length > 2) return null;

  const left = doubleColonParts[0] ? doubleColonParts[0].split(':') : [];
  const right =
    doubleColonParts.length === 2 && doubleColonParts[1] ? doubleColonParts[1].split(':') : [];

  const missing = doubleColonParts.length === 2 ? 8 - (left.length + right.length) : 0;
  if (
    (doubleColonParts.length === 2 && missing < 1) ||
    (doubleColonParts.length === 1 && left.length !== 8)
  ) {
    return null;
  }

  const full = [...left, ...Array(missing).fill('0'), ...right];
  if (full.length !== 8) return null;

  const groups = full.map((h) => Number.parseInt(h, 16));
  if (groups.some((n) => !Number.isInteger(n) || n < 0 || n > 0xffff)) return null;
  return groups;
};

const groupsToIPv4 = (hiWord, loWord) =>
  `${(hiWord >> 8) & 0xff}.${hiWord & 0xff}.${(loWord >> 8) & 0xff}.${loWord & 0xff}`;

const isPrivateOrReservedIPv6 = (ip) => {
  const g = parseIPv6Groups(ip);
  if (!g) return true;

  // :: (unspecified) or ::1 (loopback)
  if (g.slice(0, 7).every((x) => x === 0) && (g[7] === 0 || g[7] === 1)) return true;

  // ::ffff:0:0/96 (IPv4-mapped IPv6, including hex form ::ffff:7f00:1)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
    return isPrivateOrReservedIPv4(groupsToIPv4(g[6], g[7]));
  }

  // ::/96 (deprecated IPv4-compatible IPv6 ::a.b.c.d)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) {
    return isPrivateOrReservedIPv4(groupsToIPv4(g[6], g[7]));
  }

  // ::ffff:0:0:0/96 (IPv4-translated)
  if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0xffff && g[5] === 0) {
    return isPrivateOrReservedIPv4(groupsToIPv4(g[6], g[7]));
  }

  // 64:ff9b::/96 or 64:ff9b:1::/48 (NAT64)
  if (g[0] === 0x0064 && g[1] === 0xff9b) {
    return isPrivateOrReservedIPv4(groupsToIPv4(g[6], g[7]));
  }

  // 2002::/16 (6to4 embeds IPv4 in g[1], g[2])
  if (g[0] === 0x2002) {
    return isPrivateOrReservedIPv4(groupsToIPv4(g[1], g[2]));
  }

  // 0100::/64 (discard), 2001:0000::/32 (Teredo), 2001:2::/48 (benchmark), 2001:db8::/32 (docs)
  if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
  if (g[0] === 0x2001 && (g[1] === 0x0000 || g[1] === 0x0002 || g[1] === 0x0db8)) return true;

  // fc00::/7 (Unique Local)
  if ((g[0] & 0xfe00) === 0xfc00) return true;

  // fe80::/10 (Link-Local)
  if ((g[0] & 0xffc0) === 0xfe80) return true;

  // ff00::/8 (Multicast)
  if ((g[0] & 0xff00) === 0xff00) return true;

  return false;
};

export const isDisallowedTargetIp = (ip) => {
  const family = net.isIP(ip);
  if (family === 4) return isPrivateOrReservedIPv4(ip);
  if (family === 6) return isPrivateOrReservedIPv6(ip);
  return true;
};

export const isCloudMetadataIp = (ip) => {
  const family = net.isIP(ip);
  if (family === 4) {
    const [a, b, c, d] = ip.split('.').map((n) => Number.parseInt(n, 10));
    if (a === 169 && b === 254) return true;
    if (a === 100 && b === 100 && c === 100 && d === 200) return true;
    return false;
  }
  if (family === 6) {
    const g = parseIPv6Groups(ip);
    if (!g) return false;
    // AWS IMDSv2 IPv6 fd00:ec2::254
    if (
      g[0] === 0xfd00 &&
      g[1] === 0x0ec2 &&
      g[2] === 0 &&
      g[3] === 0 &&
      g[4] === 0 &&
      g[5] === 0 &&
      g[6] === 0 &&
      g[7] === 0x0254
    ) {
      return true;
    }
    // IPv4-mapped metadata ::ffff:169.254.x.x or ::ffff:100.100.100.200
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0xffff) {
      return isCloudMetadataIp(groupsToIPv4(g[6], g[7]));
    }
  }
  return false;
};

export const assertNotCloudMetadataUrl = async (rawUrl) => {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    const err = new Error('无效的 URL 格式');
    err.status = 400;
    throw err;
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  if (CLOUD_METADATA_HOSTNAMES.has(hostname)) {
    const err = new Error('禁止访问云实例元数据服务地址');
    err.status = 403;
    throw err;
  }

  if (net.isIP(hostname)) {
    if (isCloudMetadataIp(hostname)) {
      const err = new Error('禁止访问云实例元数据 IP 地址');
      err.status = 403;
      throw err;
    }
    return parsed;
  }

  try {
    const records = await dns.lookup(hostname, { all: true });
    for (const rec of records || []) {
      if (isCloudMetadataIp(rec.address)) {
        const err = new Error('目标域名解析指向云实例元数据地址，已拦截');
        err.status = 403;
        throw err;
      }
    }
  } catch (err) {
    if (err?.status === 403) throw err;
    // Leave standard DNS unreachable errors to the caller's connection handler
  }

  return parsed;
};

export const assertSafeRemoteUrl = async (rawUrl) => {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('无效的订阅 URL 格式');
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('订阅 URL 仅支持 http 或 https 协议');
  }

  if (process.env.ALLOW_PRIVATE_SUB_URLS === 'true') {
    return { url: parsed, pinnedAddress: null, pinnedFamily: null };
  }

  const hostname = parsed.hostname.replace(/^\[|\]$/g, '');
  if (
    !hostname ||
    hostname.toLowerCase() === 'localhost' ||
    hostname.toLowerCase().endsWith('.localhost') ||
    CLOUD_METADATA_HOSTNAMES.has(hostname.toLowerCase())
  ) {
    throw new Error('禁止访问本地回环或内部元数据地址');
  }

  const literalFamily = net.isIP(hostname);
  if (literalFamily) {
    if (isDisallowedTargetIp(hostname)) {
      throw new Error('禁止访问内网或保留 IP 地址');
    }
    return { url: parsed, pinnedAddress: hostname, pinnedFamily: literalFamily };
  }

  let records;
  try {
    records = await dns.lookup(hostname, { all: true });
  } catch {
    throw new Error(`无法解析订阅域名: ${hostname}`);
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new Error(`无法解析订阅域名: ${hostname}`);
  }

  for (const record of records) {
    if (isDisallowedTargetIp(record.address)) {
      throw new Error('订阅域名解析结果包含内网或保留地址，已拦截请求');
    }
  }

  return {
    url: parsed,
    pinnedAddress: records[0].address,
    pinnedFamily: records[0].family
  };
};

const requestWithPinnedDns = (
  parsedUrl,
  { pinnedAddress, pinnedFamily, headers = {}, timeoutMs = DEFAULT_FETCH_TIMEOUT_MS, maxBytes = MAX_REMOTE_SUB_BYTES }
) =>
  new Promise((resolve, reject) => {
    const isHttps = parsedUrl.protocol === 'https:';
    const transport = isHttps ? https : http;
    const defaultPort = isHttps ? 443 : 80;

    const reqOpts = {
      protocol: parsedUrl.protocol,
      hostname: parsedUrl.hostname.replace(/^\[|\]$/g, ''),
      port: parsedUrl.port ? Number(parsedUrl.port) : defaultPort,
      path: `${parsedUrl.pathname}${parsedUrl.search}`,
      method: 'GET',
      headers: {
        Host: parsedUrl.host,
        ...headers
      },
      ...(isHttps ? { servername: parsedUrl.hostname.replace(/^\[|\]$/g, '') } : {}),
      ...(pinnedAddress
        ? {
            lookup: (_host, opts, cb) => {
              if (typeof opts === 'function') {
                return opts(null, pinnedAddress, pinnedFamily);
              }
              if (opts && opts.all) {
                return cb(null, [{ address: pinnedAddress, family: pinnedFamily }]);
              }
              return cb(null, pinnedAddress, pinnedFamily);
            }
          }
        : {})
    };

    const req = transport.request(reqOpts, (res) => {
      const status = res.statusCode || 0;
      const resHeaders = res.headers || {};

      if ([301, 302, 303, 307, 308].includes(status)) {
        res.resume();
        resolve({ status, headers: resHeaders, bodyBuffer: Buffer.alloc(0) });
        return;
      }

      const contentLength = Number(resHeaders['content-length'] || 0);
      if (contentLength > maxBytes) {
        req.destroy();
        reject(new Error('远程订阅内容超过 5MB 大小限制'));
        return;
      }

      const chunks = [];
      let totalBytes = 0;

      res.on('data', (chunk) => {
        totalBytes += chunk.length;
        if (totalBytes > maxBytes) {
          req.destroy();
          reject(new Error('远程订阅内容超过 5MB 大小限制'));
          return;
        }
        chunks.push(chunk);
      });

      res.on('end', () => {
        resolve({
          status,
          headers: resHeaders,
          bodyBuffer: Buffer.concat(chunks)
        });
      });

      res.on('error', reject);
    });

    req.setTimeout(timeoutMs, () => {
      req.destroy(new Error(`远程订阅请求超时 (${timeoutMs}ms)`));
    });

    req.on('error', reject);
    req.end();
  });

const parseSubscriptionUserInfo = (headerVal) => {
  const str = Array.isArray(headerVal) ? headerVal[0] : headerVal;
  if (!str || typeof str !== 'string') return null;
  const info = {};
  for (const part of str.split(';')) {
    const [k, v] = part.split('=').map((s) => s?.trim());
    if (k && v !== undefined) {
      const num = Number(v);
      info[k] = Number.isFinite(num) ? num : v;
    }
  }
  return Object.keys(info).length > 0 ? info : null;
};

export const parseSubscriptionPayload = async (rawContent) => {
  const text = String(rawContent || '').trim();
  if (!text) {
    return { format: 'empty', proxies: [], shareLinks: [], errors: ['订阅返回内容为空'] };
  }

  // 1. Direct share links
  const directLines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && l.includes('://') && !l.startsWith('#'));

  if (directLines.length > 0 && !text.includes('proxies:')) {
    const parsed = parseBatchProxyLinks(directLines);
    return {
      format: 'share-links',
      proxies: parsed.proxies,
      shareLinks: directLines,
      errors: parsed.errors
    };
  }

  // 2. Base64 encoded share links
  const compact = text.replace(/\s+/g, '');
  if (!text.includes('proxies:') && !text.startsWith('{')) {
    const decoded = base64DecodeUtf8(compact);
    if (decoded && decoded.includes('://')) {
      const decodedLines = decoded
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => l && l.includes('://') && !l.startsWith('#'));
      const parsed = parseBatchProxyLinks(decodedLines);
      return {
        format: 'base64',
        proxies: parsed.proxies,
        shareLinks: decodedLines,
        errors: parsed.errors
      };
    }
  }

  // 3. Clash JSON format
  if (text.startsWith('{')) {
    try {
      const jsonObj = JSON.parse(text);
      if (Array.isArray(jsonObj?.proxies)) {
        return {
          format: 'clash-json',
          proxies: jsonObj.proxies,
          shareLinks: [],
          errors: []
        };
      }
    } catch {
      // fall through to YAML
    }
  }

  // 4. Clash / Mihomo YAML format
  try {
    const yamlObj = await parseYAML(text);
    if (yamlObj && typeof yamlObj === 'object' && Array.isArray(yamlObj.proxies)) {
      const validProxies = yamlObj.proxies.filter(
        (p) => p && typeof p === 'object' && p.name && p.type && p.server
      );
      return {
        format: 'mihomo-yaml',
        proxies: validProxies,
        shareLinks: [],
        errors: []
      };
    }
  } catch (err) {
    return {
      format: 'unknown',
      proxies: [],
      shareLinks: [],
      errors: [`无法识别订阅内容格式: ${err.message}`]
    };
  }

  return {
    format: 'unknown',
    proxies: [],
    shareLinks: [],
    errors: ['未在订阅内容中找到有效代理节点（支持 Base64、分享链接或 Clash/Mihomo YAML）']
  };
};

export const fetchRemoteSubscription = async (
  rawUrl,
  { userAgent = 'clash.meta/v1.19.10 ClashStudio/1.0', timeoutMs = DEFAULT_FETCH_TIMEOUT_MS } = {}
) => {
  let currentUrl = rawUrl;
  let result = null;

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    const { url: safeUrl, pinnedAddress, pinnedFamily } = await assertSafeRemoteUrl(currentUrl);
    result = await requestWithPinnedDns(safeUrl, {
      pinnedAddress,
      pinnedFamily,
      headers: {
        'User-Agent': userAgent,
        Accept: '*/*'
      },
      timeoutMs,
      maxBytes: MAX_REMOTE_SUB_BYTES
    });

    if ([301, 302, 303, 307, 308].includes(result.status)) {
      const locHeader = result.headers.location;
      const location = Array.isArray(locHeader) ? locHeader[0] : locHeader;
      if (!location) {
        throw new Error(`远程订阅重定向缺少 Location 头 (HTTP ${result.status})`);
      }
      currentUrl = new URL(location, safeUrl.href).href;
      continue;
    }
    break;
  }

  if (!result) {
    throw new Error('订阅请求未能完成');
  }

  if ([301, 302, 303, 307, 308].includes(result.status)) {
    throw new Error('远程订阅重定向次数过多');
  }

  if (result.status < 200 || result.status >= 300) {
    throw new Error(`远程订阅请求失败 (HTTP ${result.status})`);
  }

  const rawText = result.bodyBuffer.toString('utf8');
  const userInfo = parseSubscriptionUserInfo(result.headers['subscription-userinfo']);
  const parsed = await parseSubscriptionPayload(rawText);

  return {
    ...parsed,
    userInfo,
    byteLength: result.bodyBuffer.length
  };
};

const buildSingboxTls = (proxy) => {
  const sni = proxy.servername || proxy.sni || proxy.server;
  const insecure = Boolean(proxy['skip-cert-verify']);
  const alpn = Array.isArray(proxy.alpn) ? proxy.alpn : undefined;

  const tls = {
    enabled: true,
    server_name: sni,
    insecure
  };

  if (alpn && alpn.length > 0) {
    tls.alpn = alpn;
  }

  if (proxy['client-fingerprint']) {
    tls.utls = {
      enabled: true,
      fingerprint: String(proxy['client-fingerprint'])
    };
  }

  if (proxy['reality-opts'] && typeof proxy['reality-opts'] === 'object') {
    tls.reality = {
      enabled: true,
      public_key: proxy['reality-opts']['public-key'] || '',
      short_id: proxy['reality-opts']['short-id'] || ''
    };
    if (!tls.utls) {
      tls.utls = { enabled: true, fingerprint: 'chrome' };
    }
  }

  return tls;
};

const buildSingboxTransport = (proxy) => {
  const netType = String(proxy.network || '').toLowerCase();
  if (netType === 'ws') {
    const wsOpts = proxy['ws-opts'] || {};
    const transport = {
      type: 'ws',
      path: wsOpts.path || '/'
    };
    if (wsOpts.headers && Object.keys(wsOpts.headers).length > 0) {
      transport.headers = wsOpts.headers;
    }
    return transport;
  }
  if (netType === 'grpc') {
    const grpcOpts = proxy['grpc-opts'] || {};
    return {
      type: 'grpc',
      service_name: grpcOpts['grpc-service-name'] || ''
    };
  }
  if (netType === 'h2' || netType === 'http') {
    const h2Opts = proxy['h2-opts'] || proxy['http-opts'] || {};
    return {
      type: 'http',
      host: Array.isArray(h2Opts.host) ? h2Opts.host : h2Opts.host ? [h2Opts.host] : undefined,
      path: h2Opts.path || '/'
    };
  }
  return undefined;
};

export const convertMihomoProxyToSingboxOutbound = (proxy) => {
  if (!proxy || typeof proxy !== 'object' || !proxy.name || !proxy.type) return null;
  const type = String(proxy.type).toLowerCase();
  const tag = String(proxy.name);
  const server = String(proxy.server || '');
  const server_port = Number(proxy.port) || 443;

  if (!server) return null;

  if (type === 'ss' || type === 'shadowsocks') {
    return {
      tag,
      type: 'shadowsocks',
      server,
      server_port,
      method: proxy.cipher || 'aes-256-gcm',
      password: String(proxy.password ?? '')
    };
  }

  if (type === 'vmess') {
    const outbound = {
      tag,
      type: 'vmess',
      server,
      server_port,
      uuid: String(proxy.uuid || ''),
      security: proxy.cipher || 'auto',
      alter_id: Number(proxy.alterId) || 0
    };
    if (proxy.tls) outbound.tls = buildSingboxTls(proxy);
    const transport = buildSingboxTransport(proxy);
    if (transport) outbound.transport = transport;
    return outbound;
  }

  if (type === 'vless') {
    const outbound = {
      tag,
      type: 'vless',
      server,
      server_port,
      uuid: String(proxy.uuid || '')
    };
    if (proxy.flow) outbound.flow = String(proxy.flow);
    if (proxy.tls || proxy['reality-opts']) outbound.tls = buildSingboxTls(proxy);
    const transport = buildSingboxTransport(proxy);
    if (transport) outbound.transport = transport;
    return outbound;
  }

  if (type === 'trojan') {
    const outbound = {
      tag,
      type: 'trojan',
      server,
      server_port,
      password: String(proxy.password ?? ''),
      tls: buildSingboxTls(proxy)
    };
    const transport = buildSingboxTransport(proxy);
    if (transport) outbound.transport = transport;
    return outbound;
  }

  if (type === 'hysteria2' || type === 'hy2') {
    const outbound = {
      tag,
      type: 'hysteria2',
      server,
      server_port,
      password: String(proxy.password ?? ''),
      tls: buildSingboxTls(proxy)
    };
    if (proxy.obfs) {
      outbound.obfs = {
        type: String(proxy.obfs),
        password: String(proxy['obfs-password'] || '')
      };
    }
    if (proxy.up) outbound.up_mbps = Number.parseInt(String(proxy.up), 10) || undefined;
    if (proxy.down) outbound.down_mbps = Number.parseInt(String(proxy.down), 10) || undefined;
    return outbound;
  }

  if (type === 'hysteria') {
    return {
      tag,
      type: 'hysteria',
      server,
      server_port,
      auth_str: String(proxy['auth-str'] || proxy.auth_str || ''),
      up_mbps: Number.parseInt(String(proxy.up || '100'), 10) || 100,
      down_mbps: Number.parseInt(String(proxy.down || '100'), 10) || 100,
      tls: buildSingboxTls(proxy)
    };
  }

  if (type === 'tuic') {
    return {
      tag,
      type: 'tuic',
      server,
      server_port,
      uuid: String(proxy.uuid || ''),
      password: String(proxy.password ?? ''),
      congestion_control: proxy['congestion-controller'] || 'bbr',
      udp_relay_mode: proxy['udp-relay-mode'] || 'native',
      tls: buildSingboxTls(proxy)
    };
  }

  return null;
};

export const convertMihomoProxiesToSingboxOutbounds = (proxies = []) => {
  const usedTags = new Set();
  const outbounds = [];
  const skipped = [];

  for (const proxy of proxies) {
    const converted = convertMihomoProxyToSingboxOutbound(proxy);
    if (!converted) {
      skipped.push(proxy?.name || '(unnamed)');
      continue;
    }
    let tag = converted.tag;
    let suffix = 1;
    while (usedTags.has(tag)) {
      tag = `${converted.tag}-${suffix++}`;
    }
    converted.tag = tag;
    usedTags.add(tag);
    outbounds.push(converted);
  }

  return { outbounds, skipped };
};
