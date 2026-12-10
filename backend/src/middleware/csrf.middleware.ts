import crypto from 'node:crypto';
import type { Request, RequestHandler } from 'express';
import { appConfig } from '../config/app.config.js';
import { authConfig } from '../config/auth.config.js';
import { sanitizeDatabaseError } from '../database/pool.js';
import { resolveRequestOrigin, verifyCsrfToken } from '../modules/auth/csrf.service.js';
import { hashOpaqueToken } from '../modules/auth/opaqueToken.service.js';
import {
  refreshTokenRepository,
  type RefreshTokenRepositoryContract,
} from '../modules/auth/repositories/refreshToken.repository.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from '../modules/auth/repositories/securityEvent.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { logger } from '../utils/logger.js';

export interface TrustedOriginOptions {
  allowMissingOrigin?: boolean;
  getAllowedOrigins?: () => readonly string[];
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
}

export interface CsrfMiddlewareDependencies {
  getAllowedOrigins?: () => readonly string[];
  getCsrfCookieName?: () => string;
  getCsrfHeaderName?: () => string;
  getCsrfSecret?: () => string;
  getRefreshCookieName?: () => string;
  refreshTokenRepo?: Pick<RefreshTokenRepositoryContract, 'findByTokenHash'>;
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
  /**
   * When true (e.g. idempotent /auth/logout), missing refresh cookies still allow
   * clearing client cookies provided Origin/Referer is trusted.
   */
  allowMissingRefreshSession?: boolean;
}

function constantTimeStringMatch(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'utf8');
  const bufB = Buffer.from(b, 'utf8');
  if (bufA.length !== bufB.length) {
    return false;
  }
  return crypto.timingSafeEqual(bufA, bufB);
}

async function logCsrfDenial(
  securityEventRepo: Pick<SecurityEventRepositoryContract, 'record'>,
  req: Request,
  reason: string,
  userId: string | null = null,
  sessionId: string | null = null,
): Promise<void> {
  const userAgent =
    typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;
  try {
    await securityEventRepo.record({
      userId,
      sessionId,
      eventType: 'ACCESS_DENIED',
      ipAddress: req.ip ?? null,
      userAgent,
      metadata: {
        category: 'csrf',
        reason,
        path: req.originalUrl,
        method: req.method,
      },
    });
  } catch (err) {
    logger.warn(
      { errMessage: sanitizeDatabaseError(err) },
      'Failed recording CSRF ACCESS_DENIED event',
    );
  }
}

export function createTrustedOriginMiddleware(
  options: TrustedOriginOptions = {},
): RequestHandler {
  const allowMissingOrigin = options.allowMissingOrigin ?? false;
  const getAllowedOrigins = options.getAllowedOrigins ?? (() => appConfig.corsOrigins);
  const securityEventRepo = options.securityEventRepo ?? securityEventRepository;

  return asyncHandler(async (req, _res, next) => {
    const resolved = resolveRequestOrigin(req.headers);

    if (!resolved.present) {
      if (allowMissingOrigin) {
        next();
        return;
      }
      await logCsrfDenial(securityEventRepo, req, 'missing_origin_header', req.user?.id ?? null, req.authSessionId ?? null);
      throw ApiError.forbidden('Untrusted request origin');
    }

    const allowed = new Set(getAllowedOrigins());
    if (!resolved.origin || !allowed.has(resolved.origin)) {
      await logCsrfDenial(
        securityEventRepo,
        req,
        'untrusted_origin',
        req.user?.id ?? null,
        req.authSessionId ?? null,
      );
      throw ApiError.forbidden('Untrusted request origin');
    }

    next();
  });
}

export function createCsrfMiddleware(deps: CsrfMiddlewareDependencies = {}): RequestHandler {
  const getAllowedOrigins = deps.getAllowedOrigins ?? (() => appConfig.corsOrigins);
  const getCsrfCookieName = deps.getCsrfCookieName ?? (() => authConfig.csrf.cookieName);
  const getCsrfHeaderName = deps.getCsrfHeaderName ?? (() => authConfig.csrf.headerName);
  const getCsrfSecret = deps.getCsrfSecret ?? (() => authConfig.csrf.getSecret());
  const getRefreshCookieName =
    deps.getRefreshCookieName ?? (() => authConfig.refreshToken.cookieName);
  const refreshTokenRepo = deps.refreshTokenRepo ?? refreshTokenRepository;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;
  const allowMissingRefreshSession = deps.allowMissingRefreshSession ?? false;

  return asyncHandler(async (req, _res, next) => {
    // 1. Validate Origin / Referer strictly against configured trusted origins.
    const resolvedOrigin = resolveRequestOrigin(req.headers);
    const allowed = new Set(getAllowedOrigins());
    if (!resolvedOrigin.present || !resolvedOrigin.origin || !allowed.has(resolvedOrigin.origin)) {
      await logCsrfDenial(
        securityEventRepo,
        req,
        resolvedOrigin.present ? 'untrusted_origin' : 'missing_origin_header',
        req.user?.id ?? null,
        req.authSessionId ?? null,
      );
      throw ApiError.forbidden('Invalid request origin');
    }

    const cookies = (req.cookies ?? {}) as Record<string, unknown>;
    const refreshCookieRaw = cookies[getRefreshCookieName()];
    const hasRefreshCookie = typeof refreshCookieRaw === 'string' && refreshCookieRaw.length > 0;

    // 2. Resolve the bound session context for CSRF signature verification.
    let boundSessionId: string | null = req.authSessionId ?? null;

    if (!boundSessionId && hasRefreshCookie) {
      try {
        const tokenHash = hashOpaqueToken(refreshCookieRaw);
        const tokenRecord = await refreshTokenRepo.findByTokenHash(tokenHash);
        boundSessionId = tokenRecord?.sessionId ?? null;
      } catch {
        boundSessionId = null;
      }
    }

    // 3. Require matching double-submit cookie & header bound via HMAC-SHA256 to the session.
    const csrfCookieRaw = cookies[getCsrfCookieName()];
    const headerVal = req.headers[getCsrfHeaderName()];
    const csrfHeaderRaw = Array.isArray(headerVal) ? headerVal[0] : headerVal;

    // For idempotent logout when neither a refresh session/cookie nor any CSRF token is present,
    // a verified trusted Origin suffices. If partial/invalid CSRF values are supplied, reject below.
    const hasCsrfCookie = typeof csrfCookieRaw === 'string' && csrfCookieRaw.length > 0;
    const hasCsrfHeader = typeof csrfHeaderRaw === 'string' && csrfHeaderRaw.length > 0;
    if (!boundSessionId && allowMissingRefreshSession && !hasRefreshCookie && !hasCsrfCookie && !hasCsrfHeader) {
      next();
      return;
    }

    if (
      !hasCsrfCookie ||
      !hasCsrfHeader
    ) {
      await logCsrfDenial(
        securityEventRepo,
        req,
        'missing_csrf_token',
        req.user?.id ?? null,
        boundSessionId,
      );
      throw ApiError.forbidden('Invalid CSRF token');
    }

    if (!constantTimeStringMatch(csrfCookieRaw, csrfHeaderRaw)) {
      await logCsrfDenial(
        securityEventRepo,
        req,
        'csrf_token_mismatch',
        req.user?.id ?? null,
        boundSessionId,
      );
      throw ApiError.forbidden('Invalid CSRF token');
    }

    // If logout has an unrecognized/stale refresh cookie, allow idempotent clear only if Origin is trusted
    // and double-submit matches; otherwise require valid session-bound HMAC signature.
    if (!boundSessionId && allowMissingRefreshSession) {
      next();
      return;
    }

    if (!boundSessionId || !verifyCsrfToken(csrfHeaderRaw, boundSessionId, getCsrfSecret())) {
      await logCsrfDenial(
        securityEventRepo,
        req,
        'invalid_csrf_signature',
        req.user?.id ?? null,
        boundSessionId,
      );
      throw ApiError.forbidden('Invalid CSRF token');
    }

    next();
  });
}

export const requireTrustedOriginForLogin = createTrustedOriginMiddleware({
  allowMissingOrigin: true,
});

export const requireCsrf = createCsrfMiddleware({
  allowMissingRefreshSession: false,
});

export const requireCsrfForLogout = createCsrfMiddleware({
  allowMissingRefreshSession: true,
});
