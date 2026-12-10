import type { Request, RequestHandler, Response } from 'express';
import rateLimit, { ipKeyGenerator } from 'express-rate-limit';
import { authConfig } from '../config/auth.config.js';
import { sanitizeDatabaseError } from '../database/pool.js';
import { normalizeEmail } from '../database/rbac.utils.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from '../modules/auth/repositories/securityEvent.repository.js';
import type { ApiErrorResponse } from '../types/api.types.js';
import { logger } from '../utils/logger.js';

export interface RateLimiterDependencies {
  loginWindowMs?: number;
  loginMaxPerAccount?: number;
  loginMaxPerIp?: number;
  refreshWindowMs?: number;
  refreshMaxPerIp?: number;
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
}

/**
 * Resolves client IP strictly from Express `req.ip`, which respects the validated
 * `TRUST_PROXY` configuration (`app.set('trust proxy', env.TRUST_PROXY)`).
 * Arbitrary `X-Forwarded-For` headers are ignored unless Express trust-proxy allows them.
 */
export function getTrustedClientIp(req: Request): string {
  const rawIp = req.ip || req.socket?.remoteAddress || '';
  if (!rawIp) {
    return 'unknown';
  }
  return ipKeyGenerator(rawIp);
}

function sendRateLimitResponse(
  res: Response,
  windowMs: number,
  message = 'Too many requests, please try again later.',
): void {
  const retryAfterSeconds = Math.max(1, Math.ceil(windowMs / 1000));
  if (!res.getHeader('Retry-After')) {
    res.setHeader('Retry-After', String(retryAfterSeconds));
  }
  const payload: ApiErrorResponse = {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message,
    },
  };
  res.status(429).json(payload);
}

function recordRateLimitEvent(
  securityEventRepo: Pick<SecurityEventRepositoryContract, 'record'>,
  req: Request,
  limiter: 'login_ip' | 'login_account' | 'refresh_ip',
): void {
  const userAgent =
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;

  void securityEventRepo
    .record({
      userId: null,
      sessionId: null,
      eventType: 'ACCESS_DENIED',
      ipAddress: getTrustedClientIp(req),
      userAgent,
      metadata: {
        category: 'rate_limit',
        limiter,
        path: req.originalUrl,
        method: req.method,
      },
    })
    .catch((err) => {
      logger.warn(
        { errMessage: sanitizeDatabaseError(err) },
        'Failed recording rate-limit ACCESS_DENIED event',
      );
    });
}

/**
 * Builds two-layer login rate limiting (per trusted IP + per trusted IP & normalized email).
 * Note: Uses express-rate-limit's single-instance MemoryStore for dev / single-node VPS.
 * Multi-instance horizontal scaling will require a shared Redis store in a future phase.
 */
export function createLoginRateLimiter(deps: RateLimiterDependencies = {}): RequestHandler[] {
  const windowMs = deps.loginWindowMs ?? authConfig.rateLimit.loginWindowMs;
  const maxPerIp = deps.loginMaxPerIp ?? authConfig.rateLimit.loginMaxPerIp;
  const maxPerAccount = deps.loginMaxPerAccount ?? authConfig.rateLimit.loginMaxPerAccount;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  const ipLimiter = rateLimit({
    windowMs,
    limit: maxPerIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    keyGenerator: (req) => getTrustedClientIp(req),
    handler: (req, res) => {
      recordRateLimitEvent(securityEventRepo, req, 'login_ip');
      sendRateLimitResponse(res, windowMs);
    },
  });

  const accountLimiter = rateLimit({
    windowMs,
    limit: maxPerAccount,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    keyGenerator: (req) => {
      const ip = getTrustedClientIp(req);
      const rawEmail = (req.body as { email?: unknown } | undefined)?.email;
      const normalized = typeof rawEmail === 'string' ? normalizeEmail(rawEmail) : '';
      return `${ip}:${normalized || 'anonymous'}`;
    },
    handler: (req, res) => {
      recordRateLimitEvent(securityEventRepo, req, 'login_account');
      sendRateLimitResponse(res, windowMs);
    },
  });

  return [ipLimiter, accountLimiter];
}

export function createRefreshRateLimiter(deps: RateLimiterDependencies = {}): RequestHandler {
  const windowMs = deps.refreshWindowMs ?? authConfig.rateLimit.refreshWindowMs;
  const maxPerIp = deps.refreshMaxPerIp ?? authConfig.rateLimit.refreshMaxPerIp;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  return rateLimit({
    windowMs,
    limit: maxPerIp,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    skipSuccessfulRequests: false,
    keyGenerator: (req) => getTrustedClientIp(req),
    handler: (req, res) => {
      recordRateLimitEvent(securityEventRepo, req, 'refresh_ip');
      sendRateLimitResponse(res, windowMs);
    },
  });
}

export const loginRateLimiter = createLoginRateLimiter();
export const refreshRateLimiter = createRefreshRateLimiter();
