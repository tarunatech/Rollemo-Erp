import type { RequestHandler } from 'express';
import type { UserRole } from '../types/api.types.js';
import { ApiError } from '../utils/ApiError.js';

/**
 * Extension point for JWT authentication.
 * Replace token verification logic when the Auth module is implemented.
 */
export const requireAuth: RequestHandler = (req, _res, next) => {
  const authHeader = req.headers.authorization;
  if (!authHeader?.startsWith('Bearer ')) {
    next(ApiError.unauthorized('Missing or invalid Authorization header'));
    return;
  }

  // Future: verify JWT and attach decoded user to req.user
  next(ApiError.unauthorized('Authentication module not yet enabled'));
};

/**
 * Extension point for Role-Based Access Control (RBAC).
 */
export function requireRole(...allowedRoles: UserRole[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(ApiError.unauthorized());
      return;
    }

    if (!allowedRoles.includes(req.user.role)) {
      next(ApiError.forbidden(`Requires one of: ${allowedRoles.join(', ')}`));
      return;
    }

    next();
  };
}
