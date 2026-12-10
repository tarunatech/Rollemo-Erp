import type { RequestHandler } from 'express';
import { sanitizeDatabaseError } from '../database/pool.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from '../modules/auth/repositories/securityEvent.repository.js';
import { ApiError } from '../utils/ApiError.js';
import { logger } from '../utils/logger.js';

const PERMISSION_KEY_PATTERN = /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+$/;

function assertValidPermissionKeys(keys: readonly string[]): void {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error('At least one valid permission key (module.resource.action) is required');
  }
  for (const key of keys) {
    if (typeof key !== 'string' || !PERMISSION_KEY_PATTERN.test(key)) {
      throw new Error(`Malformed permission requirement: "${String(key)}"`);
    }
  }
}

export interface RbacMiddlewareDependencies {
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
}

export function createRbacMiddleware(deps: RbacMiddlewareDependencies = {}) {
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  function buildGuard(
    mode: 'all' | 'any',
    requiredPermissions: readonly string[],
  ): RequestHandler {
    assertValidPermissionKeys(requiredPermissions);
    const normalizedRequired = Array.from(new Set(requiredPermissions));

    return (req, _res, next) => {
      if (!req.user || !req.authSessionId || req.user.status !== 'ACTIVE') {
        next(ApiError.unauthorized('Authentication required'));
        return;
      }

      const granted = new Set(req.user.permissions);
      const allowed =
        mode === 'all'
          ? normalizedRequired.every((key) => granted.has(key))
          : normalizedRequired.some((key) => granted.has(key));

      if (!allowed) {
        const userAgent =
          typeof req.headers['user-agent'] === 'string' ? req.headers['user-agent'] : null;

        void securityEventRepo
          .record({
            userId: req.user.id,
            sessionId: req.authSessionId,
            eventType: 'ACCESS_DENIED',
            ipAddress: req.ip ?? null,
            userAgent,
            metadata: {
              category: 'rbac',
              mode,
              requiredPermissions: normalizedRequired,
              path: req.originalUrl,
              method: req.method,
            },
          })
          .catch((err) => {
            logger.warn(
              { errMessage: sanitizeDatabaseError(err) },
              'Failed recording RBAC ACCESS_DENIED event',
            );
          });

        next(ApiError.forbidden('Insufficient permissions'));
        return;
      }

      next();
    };
  }

  return {
    requirePermission(permissionKey: string): RequestHandler {
      return buildGuard('all', [permissionKey]);
    },
    requireAnyPermission(permissionKeys: readonly string[]): RequestHandler {
      return buildGuard('any', permissionKeys);
    },
    requireAllPermissions(permissionKeys: readonly string[]): RequestHandler {
      return buildGuard('all', permissionKeys);
    },
  };
}

const defaultRbac = createRbacMiddleware();

export const requirePermission = defaultRbac.requirePermission;
export const requireAnyPermission = defaultRbac.requireAnyPermission;
export const requireAllPermissions = defaultRbac.requireAllPermissions;
