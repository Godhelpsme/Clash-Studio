import express from 'express';
import cors from 'cors';
import path from 'path';
import { fileURLToPath } from 'url';
import * as crypto from 'node:crypto';
import { createRequire } from 'node:module';
import pinoHttp from 'pino-http';
import * as Sentry from '@sentry/node';
import authRoutes from './routes/auth.routes.js';
import filesRoutes from './routes/files.routes.js';
import configRoutes from './routes/config.routes.js';
import studioRoutes from './routes/studio.routes.js';
import subRoutes from './routes/sub.routes.js';
import { configDir, publicDir } from './services/path.service.js';
import { logger } from './services/logger.service.js';
import { errorHandler } from './middleware/error.middleware.js';
import {
  ensureDatabaseReady,
  getActiveStorageDriver,
  isDatabaseStorageDriver
} from './services/storage.service.js';
import { syncWebdavScheduler } from './services/webdav.service.js';

const require = createRequire(import.meta.url);

let cookieParser = null;
try {
  cookieParser = require('cookie-parser');
} catch {
  cookieParser = null;
}

let cookieLib = null;
try {
  cookieLib = require('cookie');
} catch {
  cookieLib = null;
}

const fallbackCookieParser = () => (req, res, next) => {
  if (req.cookies) return next();

  const header = req.headers?.cookie;
  const headerValue = Array.isArray(header) ? header[0] : header;

  if (typeof headerValue !== 'string' || headerValue.trim() === '' || !cookieLib) {
    req.cookies = {};
    return next();
  }

  req.cookies = cookieLib.parse(headerValue);
  return next();
};

const devDefaultOrigins = ['http://localhost:5173', 'http://127.0.0.1:5173'];
const parseAllowedOrigins = (rawAllowedOrigins) =>
  String(rawAllowedOrigins || '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

export const createApp = () => {
  const app = express();

  // 避免 Windows 本地 WFP 网络过滤驱动（如 AdGuard）在短连接 Connection: close 下重置本地回环套接字
  app.use((req, res, next) => {
    const isTestRunner =
      process.execArgv.includes('--test') ||
      Boolean(process.env.NODE_TEST_CONTEXT) ||
      process.env.NODE_ENV === 'test' ||
      process.env.TEST_KEEP_ALIVE === 'true';
    if (isTestRunner && req.headers.connection === 'close') {
      req.headers.connection = 'keep-alive';
      res.shouldKeepAlive = true;
    }
    next();
  });

  // Sentry v8 兼容初始化（移除 v7 已废弃的 Sentry.Handlers.* 调用）
  const sentryDsn = process.env.SENTRY_DSN;
  if (sentryDsn && sentryDsn.trim() !== '') {
    const integrations = [];
    if (typeof Sentry.httpIntegration === 'function') {
      integrations.push(Sentry.httpIntegration());
    }
    if (typeof Sentry.expressIntegration === 'function') {
      integrations.push(Sentry.expressIntegration());
    }

    Sentry.init({
      dsn: sentryDsn,
      environment: process.env.SENTRY_ENVIRONMENT || process.env.NODE_ENV || 'development',
      release: process.env.SENTRY_RELEASE,
      integrations,
      tracesSampleRate: process.env.NODE_ENV === 'production' ? 0.1 : 1.0
    });
  }

  if (process.env.TRUST_PROXY === 'true') {
    app.set('trust proxy', 1);
  }

  app.disable('x-powered-by');

  app.use(
    pinoHttp({
      logger,
      quietReqLogger: true,
      customAttributeKeys: {
        reqId: 'requestId'
      },
      customSuccessObject: (req, res, loggableObject) => ({
        ...loggableObject,
        statusCode: res.statusCode
      }),
      customErrorObject: (req, res, err, loggableObject) => ({
        ...loggableObject,
        statusCode: res.statusCode
      }),
      genReqId: (req) => {
        const header = req.headers['x-request-id'];
        const headerValue = Array.isArray(header) ? header[0] : header;
        if (typeof headerValue === 'string' && headerValue.trim() !== '') return headerValue.trim();
        return typeof crypto.randomUUID === 'function'
          ? crypto.randomUUID()
          : crypto.randomBytes(16).toString('hex');
      }
    })
  );

  app.use((req, res, next) => {
    if (req.id) {
      res.setHeader('X-Request-Id', req.id);
    }
    next();
  });

  const isProd = process.env.NODE_ENV === 'production';
  const allowedOrigins = process.env.ALLOWED_ORIGINS
    ? parseAllowedOrigins(process.env.ALLOWED_ORIGINS)
    : isProd
      ? []
      : devDefaultOrigins;

  const corsOptions = {
    origin: allowedOrigins.length > 0 ? allowedOrigins : false,
    credentials: false,
    optionsSuccessStatus: 200
  };

  app.use(cors(corsOptions));
  app.use(cookieParser ? cookieParser() : fallbackCookieParser());

  // 跨站请求伪造 (CSRF) 防护：当请求携带浏览器 Origin 头且通过 Cookie 鉴权执行写操作时，必须同源或在白名单内
  const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
  app.use('/api', (req, res, next) => {
    if (SAFE_METHODS.has(req.method)) return next();

    const originHeader = req.headers.origin;
    if (!originHeader || typeof originHeader !== 'string') return next();

    // 若显式使用 Authorization: Bearer 令牌而非浏览器自动附加的 Cookie，则不受浏览器自动带 Cookie 的 CSRF 影响
    const hasBearerHeader =
      typeof req.headers.authorization === 'string' &&
      req.headers.authorization.startsWith('Bearer ');
    if (hasBearerHeader && !req.cookies?.auth_token) return next();

    let originHost = '';
    try {
      originHost = new URL(originHeader).host;
    } catch {
      return res.status(403).json({ success: false, error: 'Invalid Origin header' });
    }

    const requestHost = req.headers.host || '';
    const isSameHost = originHost && requestHost && originHost === requestHost;
    const isWhitelistedOrigin = allowedOrigins.includes(originHeader);

    if (!isSameHost && !isWhitelistedOrigin) {
      return res
        .status(403)
        .json({ success: false, error: 'Cross-origin state-mutating request blocked (CSRF)' });
    }

    return next();
  });

  app.use(express.json({ limit: '10mb' }));
  app.use(express.static(publicDir));

  // Public token-authenticated client subscription & ruleset delivery
  app.use('/api/sub', subRoutes);

  // Admin / Editor APIs
  app.use('/api/auth', authRoutes);
  app.use('/api/files', filesRoutes);
  app.use('/api/config', configRoutes);
  app.use('/api/studio', studioRoutes);

  // API 404 处理，避免被 SPA fallback 吞掉
  app.use('/api', (req, res) => {
    res.status(404).json({ success: false, error: 'Not Found' });
  });

  app.get('*', async (req, res) => {
    let html =
      '<!DOCTYPE html><html lang="zh-CN"><head><meta charset="UTF-8"><title>Clash Studio</title></head><body><div id="app"></div></body></html>';
    try {
      const { readFile } = await import('node:fs/promises');
      html = await readFile(path.join(publicDir, 'index.html'), 'utf8');
    } catch {
      // use fallback shell
    }
    // 使用 chunked 传输避免本地 WFP 过滤驱动（如 AdGuard 脚本注入）改写 HTML 后导致 Content-Length 不一致
    res.status(200);
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Transfer-Encoding', 'chunked');
    res.write(html);
    res.end();
  });

  if (sentryDsn && sentryDsn.trim() !== '') {
    if (typeof Sentry.setupExpressErrorHandler === 'function') {
      Sentry.setupExpressErrorHandler(app);
    } else if (Sentry.Handlers?.errorHandler) {
      app.use(Sentry.Handlers.errorHandler());
    }
  }

  app.use(errorHandler);

  return app;
};

export const startServer = ({ port = process.env.PORT || 3000 } = {}) => {
  const app = createApp();

  const activeDriver = getActiveStorageDriver();
  if (isDatabaseStorageDriver(activeDriver)) {
    (async () => {
      const maxAttempts = 8;
      for (let attempt = 1; attempt <= maxAttempts; attempt += 1) {
        try {
          await ensureDatabaseReady();
          logger.info({ driver: activeDriver }, '数据库存储引擎初始化与本地共享目录同步完成');
          return;
        } catch (err) {
          if (attempt === maxAttempts) {
            logger.error({ driver: activeDriver, error: err.message }, '数据库存储引擎初始化失败');
            return;
          }
          logger.warn(
            { driver: activeDriver, attempt, error: err.message },
            '等待数据库就绪，2秒后重试...'
          );
          await new Promise((r) => setTimeout(r, 2000));
        }
      }
    })();
  }

  syncWebdavScheduler().catch((err) =>
    logger.warn({ error: err.message }, 'WebDAV 定时备份调度器启动告警')
  );

  const server = app.listen(port, () => {
    logger.info(
      {
        port,
        storageDriver: getActiveStorageDriver(),
        configDir
      },
      `Clash Studio running on http://localhost:${port}`
    );
  });

  return { app, server };
};

const isDirectRun =
  typeof process.argv[1] === 'string' &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isDirectRun) {
  startServer();
}
