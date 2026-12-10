import crypto from 'node:crypto';
import { authConfig } from '../../config/auth.config.js';
import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { disconnectSessionSockets, disconnectUserSockets } from '../../sockets/index.js';
import { logger } from '../../utils/logger.js';
import { accessTokenService } from './accessToken.service.js';
import type { AccessTokenServiceContract } from './auth.types.js';
import {
  clampTokenExpiryToSession,
  generateOpaqueToken,
  hashOpaqueToken,
} from './opaqueToken.service.js';
import {
  refreshTokenRepository,
  type RefreshTokenRepositoryContract,
} from './repositories/refreshToken.repository.js';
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

export interface RotateRefreshTokenInput {
  rawRefreshToken: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  now?: Date;
}

export interface RotateRefreshTokenResult {
  accessToken: string;
  expiresInSeconds: number;
  sessionId: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: AuthenticatedUser;
}

export interface RefreshTokenServiceDependencies {
  refreshTokenRepo?: RefreshTokenRepositoryContract;
  sessionRepo?: SessionRepositoryContract;
  userRepo?: UserRepositoryContract;
  securityEventRepo?: SecurityEventRepositoryContract;
  accessTokenSvc?: AccessTokenServiceContract;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  getRefreshTtlDays?: () => number;
  disconnectSession?: (sessionId: string) => void;
  disconnectUser?: (userId: string) => void;
}

type RotationTransactionOutcome =
  | { status: 'invalid' }
  | { status: 'reuse_detected'; sessionId: string }
  | { status: 'user_inactive'; sessionId: string; userId: string }
  | {
      status: 'rotated';
      sessionId: string;
      newRawToken: string;
      newRefreshExpiresAt: Date;
      user: AuthenticatedUser;
    };

/**
 * Refresh-token lifecycle & rotation service.
 *
 * Security invariants:
 * - Never stores or logs raw opaque tokens.
 * - Executes consumption + replacement creation + link update inside one DB transaction.
 * - Marks the old token consumed BEFORE inserting replacement to satisfy `refresh_tokens_active_family_uq`.
 * - If reuse/concurrent consumption is detected, commits family + session revocation before returning 401.
 * - Does NOT extend fixed session expiry.
 */
export function createRefreshTokenService(deps: RefreshTokenServiceDependencies = {}) {
  const refreshTokenRepo = deps.refreshTokenRepo ?? refreshTokenRepository;
  const sessionRepo = deps.sessionRepo ?? sessionRepository;
  const userRepo = deps.userRepo ?? userRepository;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;
  const accessTokenSvc = deps.accessTokenSvc ?? accessTokenService;
  const runTx = deps.runInTransaction ?? withTransaction;
  const getRefreshTtlDays = deps.getRefreshTtlDays ?? (() => authConfig.refreshToken.ttlDays);
  const disconnectSession = deps.disconnectSession ?? disconnectSessionSockets;
  const disconnectUser = deps.disconnectUser ?? disconnectUserSockets;

  function safeDisconnectSession(sessionId: string): void {
    try {
      disconnectSession(sessionId);
    } catch (error) {
      logger.warn(
        {
          sessionId,
          errorMessage: error instanceof Error ? error.message : 'Socket disconnection failed',
        },
        'Database token reuse revocation succeeded, but socket disconnect threw an error',
      );
    }
  }

  function safeDisconnectUser(userId: string): void {
    try {
      disconnectUser(userId);
    } catch (error) {
      logger.warn(
        {
          userId,
          errorMessage: error instanceof Error ? error.message : 'Socket disconnection failed',
        },
        'Database inactive-user revocation succeeded, but socket disconnect threw an error',
      );
    }
  }

  function computeRequestedTokenExpiry(now: Date): Date {
    return new Date(now.getTime() + getRefreshTtlDays() * 24 * 60 * 60 * 1000);
  }

  return {
    async issueInitialToken(
      input: {
        sessionId: string;
        sessionExpiresAt: Date;
        now?: Date;
      },
      tx: DatabaseTransaction,
    ): Promise<{ rawToken: string; expiresAt: Date; familyId: string }> {
      const now = input.now ?? new Date();
      const familyId = crypto.randomUUID();
      const { rawToken, tokenHash } = generateOpaqueToken();
      const created = await refreshTokenRepo.createToken(
        {
          sessionId: input.sessionId,
          familyId,
          tokenHash,
          expiresAt: clampTokenExpiryToSession(
            computeRequestedTokenExpiry(now),
            input.sessionExpiresAt,
          ),
          sessionExpiresAt: input.sessionExpiresAt,
        },
        tx,
      );

      return {
        rawToken,
        expiresAt: created.expiresAt,
        familyId,
      };
    },

    async revokeFamilyAndSession(
      input: {
        familyId: string;
        sessionId: string;
        userId?: string | null;
        reason: string;
        eventType: 'TOKEN_REUSE_DETECTED' | 'SESSION_REVOKED';
        ipAddress?: string | null;
        userAgent?: string | null;
        now?: Date;
      },
      tx: DatabaseTransaction,
    ): Promise<void> {
      const now = input.now ?? new Date();
      await refreshTokenRepo.revokeFamily(input.familyId, now, tx);
      await sessionRepo.revokeById(
        {
          sessionId: input.sessionId,
          reason: input.reason,
          revokedAt: now,
        },
        tx,
      );
      await securityEventRepo.record(
        {
          userId: input.userId ?? null,
          sessionId: input.sessionId,
          eventType: input.eventType,
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          metadata: {
            familyId: input.familyId,
            reason: input.reason,
          },
        },
        tx,
      );
    },

    async rotateRefreshToken(input: RotateRefreshTokenInput): Promise<RotateRefreshTokenResult> {
      const tokenHash = hashOpaqueToken(input.rawRefreshToken);
      const now = input.now ?? new Date();

      const outcome = await runTx<RotationTransactionOutcome>(async (tx) => {
        const tokenRecord = await refreshTokenRepo.findByTokenHash(tokenHash, tx);
        if (!tokenRecord) {
          return { status: 'invalid' };
        }

        const session = await sessionRepo.findById(tokenRecord.sessionId, tx);
        if (!session) {
          return { status: 'invalid' };
        }

        if (tokenRecord.revokedAt !== null) {
          return { status: 'invalid' };
        }

        // Consumed token presented again -> replay/reuse attack; revoke entire family & session and commit.
        if (tokenRecord.consumedAt !== null) {
          await refreshTokenRepo.revokeFamily(tokenRecord.familyId, now, tx);
          await sessionRepo.revokeById(
            {
              sessionId: session.id,
              reason: 'REFRESH_TOKEN_REUSE_DETECTED',
              revokedAt: now,
            },
            tx,
          );
          await securityEventRepo.record(
            {
              userId: session.userId,
              sessionId: session.id,
              eventType: 'TOKEN_REUSE_DETECTED',
              ipAddress: input.ipAddress ?? null,
              userAgent: input.userAgent ?? null,
              metadata: {
                familyId: tokenRecord.familyId,
                reason: 'consumed_token_replayed',
              },
            },
            tx,
          );
          return { status: 'reuse_detected', sessionId: session.id };
        }

        if (
          tokenRecord.expiresAt.getTime() <= now.getTime() ||
          !isSessionCurrentlyActive(session, now)
        ) {
          return { status: 'invalid' };
        }

        const authoritativeUser = await userRepo.findAuthoritativeContextById(session.userId, tx);
        if (!authoritativeUser || authoritativeUser.status !== 'ACTIVE') {
          await refreshTokenRepo.revokeFamily(tokenRecord.familyId, now, tx);
          await sessionRepo.revokeById(
            {
              sessionId: session.id,
              reason: 'USER_ACCOUNT_INACTIVE',
              revokedAt: now,
            },
            tx,
          );
          await securityEventRepo.record(
            {
              userId: session.userId,
              sessionId: session.id,
              eventType: 'SESSION_REVOKED',
              ipAddress: input.ipAddress ?? null,
              userAgent: input.userAgent ?? null,
              metadata: {
                reason: 'user_account_inactive',
                userStatus: authoritativeUser?.status ?? 'MISSING',
              },
            },
            tx,
          );
          return { status: 'user_inactive', sessionId: session.id, userId: session.userId };
        }

        // Step 1 of rotation invariant: consume old token BEFORE inserting replacement.
        const consumed = await refreshTokenRepo.consumeIfActive(tokenRecord.id, now, tx);
        if (!consumed) {
          // Lost concurrent race against another transaction -> revoke entire family & session.
          await refreshTokenRepo.revokeFamily(tokenRecord.familyId, now, tx);
          await sessionRepo.revokeById(
            {
              sessionId: session.id,
              reason: 'REFRESH_TOKEN_REUSE_DETECTED',
              revokedAt: now,
            },
            tx,
          );
          await securityEventRepo.record(
            {
              userId: session.userId,
              sessionId: session.id,
              eventType: 'TOKEN_REUSE_DETECTED',
              ipAddress: input.ipAddress ?? null,
              userAgent: input.userAgent ?? null,
              metadata: {
                familyId: tokenRecord.familyId,
                reason: 'concurrent_token_consumption',
              },
            },
            tx,
          );
          return { status: 'reuse_detected', sessionId: session.id };
        }

        // Step 2: insert replacement inside the same transaction (bounded to fixed session expiry).
        const { rawToken: newRawToken, tokenHash: newTokenHash } = generateOpaqueToken();
        const replacement = await refreshTokenRepo.createToken(
          {
            sessionId: session.id,
            familyId: tokenRecord.familyId,
            tokenHash: newTokenHash,
            expiresAt: clampTokenExpiryToSession(
              computeRequestedTokenExpiry(now),
              session.expiresAt,
            ),
            sessionExpiresAt: session.expiresAt,
          },
          tx,
        );

        // Step 3: link replacement chain and update session lastUsedAt (fixed expiresAt unchanged).
        await refreshTokenRepo.linkReplacement(tokenRecord.id, replacement.id, tx);
        await sessionRepo.touchLastUsed(session.id, now, tx);
        await securityEventRepo.record(
          {
            userId: authoritativeUser.id,
            sessionId: session.id,
            eventType: 'TOKEN_REFRESH',
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
          },
          tx,
        );

        return {
          status: 'rotated',
          sessionId: session.id,
          newRawToken,
          newRefreshExpiresAt: replacement.expiresAt,
          user: authoritativeUser,
        };
      });

      if (outcome.status === 'reuse_detected') {
        safeDisconnectSession(outcome.sessionId);
        throw ApiError.unauthorized('Invalid or expired refresh token');
      }

      if (outcome.status === 'user_inactive') {
        safeDisconnectUser(outcome.userId);
        throw ApiError.unauthorized('Invalid or expired refresh token');
      }

      if (outcome.status !== 'rotated') {
        throw ApiError.unauthorized('Invalid or expired refresh token');
      }

      const accessToken = accessTokenSvc.signAccessToken({
        userId: outcome.user.id,
        sessionId: outcome.sessionId,
      });

      return {
        accessToken: accessToken.token,
        expiresInSeconds: accessToken.expiresInSeconds,
        sessionId: outcome.sessionId,
        refreshToken: outcome.newRawToken,
        refreshTokenExpiresAt: outcome.newRefreshExpiresAt,
        user: outcome.user,
      };
    },
  };
}

export type RefreshTokenService = ReturnType<typeof createRefreshTokenService>;
export const refreshTokenService = createRefreshTokenService();
