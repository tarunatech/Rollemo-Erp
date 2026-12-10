import type { CookieOptions, Request, Response } from 'express';
import { appConfig } from '../../config/app.config.js';
import { authConfig } from '../../config/auth.config.js';
import type { ApiSuccessResponse, AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import { authService, type AuthService } from './auth.service.js';
import { issueCsrfToken } from './csrf.service.js';
import { refreshTokenService, type RefreshTokenService } from './refreshToken.service.js';
import {
  sessionService,
  type SessionService,
  type SessionSummaryDto,
} from './session.service.js';

export interface AuthControllerDependencies {
  authSvc?: Pick<AuthService, 'login' | 'getCurrentUser'>;
  refreshTokenSvc?: Pick<RefreshTokenService, 'rotateRefreshToken'>;
  sessionSvc?: Pick<
    SessionService,
    'logout' | 'logoutAll' | 'listUserSessions' | 'revokeIndividualSession'
  >;
  issueCsrf?: (sessionId: string) => string;
  getCookieConfig?: () => {
    cookieName: string;
    csrfCookieName: string;
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
    path: string;
  };
}

function getClientIp(req: Request): string | null {
  return req.ip ?? null;
}

function getUserAgent(req: Request): string | null {
  const header = req.headers['user-agent'];
  return typeof header === 'string' ? header : null;
}

export function createAuthController(deps: AuthControllerDependencies = {}) {
  const authSvc = deps.authSvc ?? authService;
  const refreshTokenSvc = deps.refreshTokenSvc ?? refreshTokenService;
  const sessionSvc = deps.sessionSvc ?? sessionService;
  const createCsrfForSession = deps.issueCsrf ?? ((sessionId: string) => issueCsrfToken(sessionId));
  const getCookieSettings =
    deps.getCookieConfig ??
    (() => ({
      cookieName: authConfig.refreshToken.cookieName,
      csrfCookieName: authConfig.csrf.cookieName,
      secure: authConfig.cookie.secure,
      sameSite: authConfig.cookie.sameSite,
      path: `${appConfig.apiPrefix}/auth`,
    }));

  function getBaseRefreshCookieOptions(): CookieOptions {
    const cfg = getCookieSettings();
    return {
      httpOnly: true,
      secure: cfg.secure,
      sameSite: cfg.sameSite,
      path: cfg.path,
    };
  }

  function getBaseCsrfCookieOptions(): CookieOptions {
    const cfg = getCookieSettings();
    return {
      httpOnly: false,
      secure: cfg.secure,
      sameSite: cfg.sameSite,
      path: '/',
    };
  }

  function setAuthCookies(
    res: Response,
    sessionId: string,
    rawRefreshToken: string,
    expiresAt: Date,
  ): string {
    const cfg = getCookieSettings();
    const maxAge = Math.max(0, expiresAt.getTime() - Date.now());
    const csrfToken = createCsrfForSession(sessionId);

    res.cookie(cfg.cookieName, rawRefreshToken, {
      ...getBaseRefreshCookieOptions(),
      maxAge,
    });
    res.cookie(cfg.csrfCookieName, csrfToken, {
      ...getBaseCsrfCookieOptions(),
      maxAge,
    });
    res.setHeader('X-CSRF-Token', csrfToken);
    return csrfToken;
  }

  function clearAuthCookies(res: Response): void {
    const cfg = getCookieSettings();
    res.clearCookie(cfg.cookieName, getBaseRefreshCookieOptions());
    res.clearCookie(cfg.csrfCookieName, getBaseCsrfCookieOptions());
  }

  function readRefreshCookie(req: Request): string | undefined {
    const cfg = getCookieSettings();
    const cookies = req.cookies as Record<string, unknown> | undefined;
    const raw = cookies?.[cfg.cookieName];
    return typeof raw === 'string' && raw.length > 0 ? raw : undefined;
  }

  return {
    login: asyncHandler(async (req: Request, res: Response) => {
      const { email, password } = req.body as { email: string; password: string };
      const result = await authSvc.login({
        email,
        password,
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      const csrfToken = setAuthCookies(
        res,
        result.sessionId,
        result.refreshToken,
        result.refreshTokenExpiresAt,
      );

      const payload: ApiSuccessResponse<{
        accessToken: string;
        expiresInSeconds: number;
        csrfToken: string;
        user: AuthenticatedUser;
      }> = {
        success: true,
        data: {
          accessToken: result.accessToken,
          expiresInSeconds: result.expiresInSeconds,
          csrfToken,
          user: result.user,
        },
      };

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    }),

    refresh: asyncHandler(async (req: Request, res: Response) => {
      const rawRefreshToken = readRefreshCookie(req);
      if (!rawRefreshToken) {
        clearAuthCookies(res);
        throw ApiError.unauthorized('Invalid or expired refresh token');
      }

      try {
        const result = await refreshTokenSvc.rotateRefreshToken({
          rawRefreshToken,
          ipAddress: getClientIp(req),
          userAgent: getUserAgent(req),
        });

        const csrfToken = setAuthCookies(
          res,
          result.sessionId,
          result.refreshToken,
          result.refreshTokenExpiresAt,
        );

        const payload: ApiSuccessResponse<{
          accessToken: string;
          expiresInSeconds: number;
          csrfToken: string;
          user: AuthenticatedUser;
        }> = {
          success: true,
          data: {
            accessToken: result.accessToken,
            expiresInSeconds: result.expiresInSeconds,
            csrfToken,
            user: result.user,
          },
        };

        res.setHeader('Cache-Control', 'no-store');
        res.status(200).json(payload);
      } catch (err) {
        clearAuthCookies(res);
        throw err;
      }
    }),

    logout: asyncHandler(async (req: Request, res: Response) => {
      const rawRefreshToken = readRefreshCookie(req);
      await sessionSvc.logout({
        rawRefreshToken,
        actorUserId: req.user?.id,
        actorSessionId: req.authSessionId,
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      clearAuthCookies(res);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        success: true,
        data: { loggedOut: true },
      });
    }),

    logoutAll: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) {
        throw ApiError.unauthorized('Authentication required');
      }

      const { revokedCount } = await sessionSvc.logoutAll({
        userId: req.user.id,
        actorSessionId: req.authSessionId,
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      clearAuthCookies(res);
      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        success: true,
        data: { revokedSessions: revokedCount },
      });
    }),

    me: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) {
        throw ApiError.unauthorized('Authentication required');
      }

      const user = await authSvc.getCurrentUser(req.user.id);
      const payload: ApiSuccessResponse<{ user: AuthenticatedUser }> = {
        success: true,
        data: { user },
      };

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    }),

    listSessions: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) {
        throw ApiError.unauthorized('Authentication required');
      }

      const sessions = await sessionSvc.listUserSessions(req.user.id, req.authSessionId);
      const payload: ApiSuccessResponse<{ sessions: SessionSummaryDto[] }> = {
        success: true,
        data: { sessions },
      };

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json(payload);
    }),

    revokeSession: asyncHandler(async (req: Request, res: Response) => {
      if (!req.user) {
        throw ApiError.unauthorized('Authentication required');
      }

      const { sessionId } = req.params as { sessionId: string };
      await sessionSvc.revokeIndividualSession({
        userId: req.user.id,
        sessionId,
        actorSessionId: req.authSessionId,
        ipAddress: getClientIp(req),
        userAgent: getUserAgent(req),
      });

      if (req.authSessionId && req.authSessionId === sessionId) {
        clearAuthCookies(res);
      }

      res.setHeader('Cache-Control', 'no-store');
      res.status(200).json({
        success: true,
        data: { revoked: true },
      });
    }),
  };
}

export const authController = createAuthController();
