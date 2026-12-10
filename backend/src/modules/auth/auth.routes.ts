import { Router, type RequestHandler } from 'express';
import { requireAuth as defaultRequireAuth } from '../../middleware/auth.middleware.js';
import {
  requireCsrf as defaultRequireCsrf,
  requireCsrfForLogout as defaultRequireCsrfForLogout,
  requireTrustedOriginForLogin as defaultRequireTrustedOriginForLogin,
} from '../../middleware/csrf.middleware.js';
import {
  loginRateLimiter as defaultLoginRateLimiter,
  refreshRateLimiter as defaultRefreshRateLimiter,
} from '../../middleware/rateLimit.middleware.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { authController } from './auth.controller.js';
import { loginValidation, sessionIdParamValidation } from './auth.validation.js';

export interface AuthRoutesDependencies {
  controller?: typeof authController;
  requireAuth?: RequestHandler;
  requireCsrf?: RequestHandler;
  requireCsrfForLogout?: RequestHandler;
  requireTrustedOriginForLogin?: RequestHandler;
  loginRateLimiter?: RequestHandler[];
  refreshRateLimiter?: RequestHandler;
}

export function createAuthRoutes(deps: AuthRoutesDependencies = {}): Router {
  const controller = deps.controller ?? authController;
  const requireAuth = deps.requireAuth ?? defaultRequireAuth;
  const requireCsrf = deps.requireCsrf ?? defaultRequireCsrf;
  const requireCsrfForLogout = deps.requireCsrfForLogout ?? defaultRequireCsrfForLogout;
  const requireTrustedOriginForLogin =
    deps.requireTrustedOriginForLogin ?? defaultRequireTrustedOriginForLogin;
  const loginRateLimiter = deps.loginRateLimiter ?? defaultLoginRateLimiter;
  const refreshRateLimiter = deps.refreshRateLimiter ?? defaultRefreshRateLimiter;

  const router = Router();

  router.post(
    '/login',
    ...loginRateLimiter,
    requireTrustedOriginForLogin,
    validateRequest(loginValidation),
    controller.login,
  );
  router.post('/refresh', refreshRateLimiter, requireCsrf, controller.refresh);
  router.post('/logout', requireCsrfForLogout, controller.logout);
  router.post('/logout-all', requireAuth, requireCsrf, controller.logoutAll);
  router.get('/me', requireAuth, controller.me);
  router.get('/sessions', requireAuth, controller.listSessions);
  router.delete(
    '/sessions/:sessionId',
    requireAuth,
    requireCsrf,
    validateRequest(sessionIdParamValidation),
    controller.revokeSession,
  );

  return router;
}

export const authRoutes = createAuthRoutes();
