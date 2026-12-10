import { sanitizeDatabaseError } from '../../database/pool.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { accessTokenService } from './accessToken.service.js';
import type { AccessTokenClaims, AccessTokenServiceContract } from './auth.types.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from './repositories/securityEvent.repository.js';
import {
  isSessionCurrentlyActive,
  sessionRepository,
  type SessionRepositoryContract,
} from './repositories/session.repository.js';
import {
  userRepository,
  type UserRepositoryContract,
} from './repositories/user.repository.js';

export interface AccessAuthContext {
  transport: 'http' | 'socket';
  ipAddress?: string | null;
  userAgent?: string | null;
  path?: string;
}

export interface AuthenticatedSessionContext {
  user: AuthenticatedUser;
  sessionId: string;
  claims: AccessTokenClaims;
}

export interface AccessAuthenticatorDependencies {
  accessTokenSvc?: Pick<AccessTokenServiceContract, 'verifyAccessToken'>;
  sessionRepo?: Pick<SessionRepositoryContract, 'findById'>;
  userRepo?: Pick<UserRepositoryContract, 'findAuthoritativeContextById'>;
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
  now?: () => Date;
}

export function createAccessAuthenticator(deps: AccessAuthenticatorDependencies = {}) {
  const accessTokenSvc = deps.accessTokenSvc ?? accessTokenService;
  const sessionRepo = deps.sessionRepo ?? sessionRepository;
  const userRepo = deps.userRepo ?? userRepository;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;
  const getNow = deps.now ?? (() => new Date());

  async function safeLogDenial(
    context: AccessAuthContext,
    userId: string | null,
    sessionId: string | null,
    reason: string,
    extra: Record<string, unknown> = {},
  ): Promise<void> {
    try {
      await securityEventRepo.record({
        userId,
        sessionId,
        eventType: 'ACCESS_DENIED',
        ipAddress: context.ipAddress ?? null,
        userAgent: context.userAgent ?? null,
        metadata: {
          category: context.transport === 'socket' ? 'socket_auth' : 'session',
          reason,
          ...(context.path ? { path: context.path } : {}),
          ...extra,
        },
      });
    } catch (err) {
      logger.warn(
        { errMessage: sanitizeDatabaseError(err) },
        'Non-fatal failure recording ACCESS_DENIED security event',
      );
    }
  }

  return {
    async authenticateAccessToken(
      rawToken: string,
      context: AccessAuthContext,
    ): Promise<AuthenticatedSessionContext> {
      let claims: AccessTokenClaims;
      try {
        claims = accessTokenSvc.verifyAccessToken(rawToken);
      } catch {
        await safeLogDenial(context, null, null, 'invalid_or_expired_jwt');
        throw ApiError.unauthorized('Authentication required');
      }

      let session;
      let user: AuthenticatedUser | null;
      try {
        session = await sessionRepo.findById(claims.sid);
      } catch (err) {
        logger.error(
          { errMessage: sanitizeDatabaseError(err) },
          'Failed loading session during access authentication',
        );
        throw ApiError.unauthorized('Authentication required');
      }

      const now = getNow();
      if (!session || session.userId !== claims.sub || !isSessionCurrentlyActive(session, now)) {
        await safeLogDenial(
          context,
          claims.sub,
          session?.id ?? null,
          'invalid_or_revoked_session',
        );
        throw ApiError.unauthorized('Authentication required');
      }

      try {
        user = await userRepo.findAuthoritativeContextById(claims.sub);
      } catch (err) {
        logger.error(
          { errMessage: sanitizeDatabaseError(err) },
          'Failed loading user context during access authentication',
        );
        throw ApiError.unauthorized('Authentication required');
      }

      if (!user || user.status !== 'ACTIVE') {
        await safeLogDenial(context, claims.sub, session.id, 'user_inactive', {
          userStatus: user?.status ?? 'MISSING',
        });
        throw ApiError.unauthorized('Authentication required');
      }

      return {
        user,
        sessionId: session.id,
        claims,
      };
    },
  };
}

export type AccessAuthenticator = ReturnType<typeof createAccessAuthenticator>;
export const accessAuthenticator = createAccessAuthenticator();
