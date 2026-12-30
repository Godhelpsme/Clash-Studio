import { Router } from 'express';
import path from 'path';
import { verifySubToken } from '../services/sub.service.js';
import { readConfigFileRawContent } from '../services/file.service.js';
import { readRuleset } from '../services/ruleset.service.js';

const router = Router();

const subTokenFailures = new Map();
const MAX_SUB_FAILURES = 20;
const SUB_BLOCK_WINDOW_MS = 15 * 60 * 1000;
const MAX_TRACKED_SUB_IPS = 2000;

const pruneSubFailures = (nowMs) => {
  for (const [ip, rec] of subTokenFailures.entries()) {
    if (!rec || nowMs - rec.lastAttempt >= SUB_BLOCK_WINDOW_MS) {
      subTokenFailures.delete(ip);
    }
  }
};

const requireValidSubToken = async (req, res, next) => {
  try {
    const clientIp = req.ip || req.socket?.remoteAddress || 'unknown';
    const nowMs = Date.now();
    pruneSubFailures(nowMs);

    const failureRec = subTokenFailures.get(clientIp);
    if (failureRec && failureRec.count >= MAX_SUB_FAILURES) {
      return res
        .status(429)
        .json({ success: false, error: 'Too many invalid subscription token attempts' });
    }

    const { token } = req.params;
    const ok = await verifySubToken(token);
    if (!ok) {
      if (!subTokenFailures.has(clientIp) && subTokenFailures.size >= MAX_TRACKED_SUB_IPS) {
        const oldestKey = subTokenFailures.keys().next().value;
        if (oldestKey !== undefined) subTokenFailures.delete(oldestKey);
      }
      subTokenFailures.set(clientIp, {
        count: (failureRec?.count || 0) + 1,
        lastAttempt: nowMs
      });
      return res.status(403).json({ success: false, error: 'Invalid subscription token' });
    }

    if (failureRec) subTokenFailures.delete(clientIp);
    return next();
  } catch (error) {
    return res.status(500).json({ success: false, error: error.message });
  }
};

router.get('/:token/config/:filename', requireValidSubToken, async (req, res) => {
  try {
    const { filename } = req.params;
    const content = await readConfigFileRawContent(filename);
    const ext = path.extname(filename).toLowerCase();

    if (ext === '.json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    } else if (ext === '.yaml' || ext === '.yml') {
      res.setHeader('Content-Type', 'text/yaml; charset=utf-8');
    } else {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    }

    res.setHeader('Profile-Update-Interval', '24');
    if (req.query.download === '1') {
      res.setHeader(
        'Content-Disposition',
        `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`
      );
    } else {
      res.setHeader(
        'Content-Disposition',
        `inline; filename*=UTF-8''${encodeURIComponent(filename)}`
      );
    }

    return res.send(content);
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({
      success: false,
      error: error.payload?.error || error.message || 'Failed to serve config subscription'
    });
  }
});

router.get('/:token/rules/:filename', requireValidSubToken, async (req, res) => {
  try {
    const { filename } = req.params;
    const { content } = await readRuleset(filename);
    const ext = path.extname(filename).toLowerCase();

    if (ext === '.json') {
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
    } else {
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    }

    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.send(content);
  } catch (error) {
    const status = error.status || 500;
    return res.status(status).json({
      success: false,
      error: error.payload?.error || error.message || 'Failed to serve ruleset'
    });
  }
});

export default router;
