import type { RequestHandler } from 'express';
import {
  accessAuthenticator,
  type AccessAuthenticator,
} from '../modules/auth/accessAuthenticator.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from '../modules/auth/repositories/securityEvent.repository.js';
import { sanitizeDatabaseError } from '../database/pool.js';
import { ApiError } from '../utils/ApiError.js';
import { asyncHandler } from '../utils/asyncHandler.js';
import { logger } from '../utils/logger.js';

export interface RequireAuthDependencies {
  authenticator?: Pick<AccessAuthenticator, 'authenticateAccessToken'>;
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
}

export function extractBearerToken(authorizationHeader: string | undefined): string | null {
  if (typeof authorizationHeader !== 'string') {
    return null;
  }
  const match = /^Bearer\s+(\S+)$/i.exec(authorizationHeader.trim());
  return match?.[1] ?? null;
}

export function createRequireAuth(deps: RequireAuthDependencies = {}): RequestHandler {
  const authenticator = deps.authenticator ?? accessAuthenticator;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  return asyncHandler(async (req, _res, next) => {
    const token = extractBearerToken(req.headers.authorization);
    const userAgent =
      typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;

    if (!token) {
      try {
        await securityEventRepo.record({
          userId: null,
          sessionId: null,
          eventType: 'ACCESS_DENIED',
          ipAddress: req.ip ?? null,
          userAgent,
          metadata: {
            category: 'session',
            reason: 'missing_bearer_token',
            path: req.originalUrl,
          },
        });
      } catch (err) {
        logger.warn(
          { errMessage: sanitizeDatabaseError(err) },
          'Failed logging missing bearer token event',
        );
      }
      throw ApiError.unauthorized('Authentication required');
    }

    const result = await authenticator.authenticateAccessToken(token, {
      transport: 'http',
      ipAddress: req.ip ?? null,
      userAgent,
      path: req.originalUrl,
    });

    req.user = result.user;
    req.authSessionId = result.sessionId;
    next();
  });
}

export const requireAuth: RequestHandler = createRequireAuth();

export {
  createRbacMiddleware,
  requireAllPermissions,
  requireAnyPermission,
  requirePermission,
} from './rbac.middleware.js';
