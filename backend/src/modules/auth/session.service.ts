import { authConfig } from '../../config/auth.config.js';
import { withTransaction, type DatabaseTransaction, type DbExecutor } from '../../database/index.js';
import { disconnectSessionSockets, disconnectUserSockets } from '../../sockets/index.js';
import type { SessionStatus } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { logger } from '../../utils/logger.js';
import { hashOpaqueToken } from './opaqueToken.service.js';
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
  type PersistedSession,
  type SessionRepositoryContract,
} from './repositories/session.repository.js';

export interface SessionSummaryDto {
  id: string;
  status: SessionStatus;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  isCurrent: boolean;
}

export interface CreateSessionParams {
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  now?: Date;
}

export interface LogoutParams {
  rawRefreshToken?: string;
  actorUserId?: string;
  actorSessionId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface LogoutAllParams {
  userId: string;
  actorSessionId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface RevokeIndividualSessionParams {
  userId: string;
  sessionId: string;
  actorSessionId?: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface SessionServiceDependencies {
  sessionRepo?: SessionRepositoryContract;
  refreshTokenRepo?: RefreshTokenRepositoryContract;
  securityEventRepo?: SecurityEventRepositoryContract;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  getRefreshTtlDays?: () => number;
  disconnectSession?: (sessionId: string) => void;
  disconnectUser?: (userId: string) => void;
}

export function createSessionService(deps: SessionServiceDependencies = {}) {
  const sessionRepo = deps.sessionRepo ?? sessionRepository;
  const refreshTokenRepo = deps.refreshTokenRepo ?? refreshTokenRepository;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;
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
        'Database session revocation succeeded, but socket disconnect threw an error',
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
        'Database logout-all succeeded, but socket disconnect threw an error',
      );
    }
  }

  function computeFixedSessionExpiry(now: Date): Date {
    const ttlMs = getRefreshTtlDays() * 24 * 60 * 60 * 1000;
    return new Date(now.getTime() + ttlMs);
  }

  return {
    computeFixedSessionExpiry,

    async createFixedSession(
      params: CreateSessionParams,
      tx?: DbExecutor,
    ): Promise<PersistedSession> {
      const now = params.now ?? new Date();
      const expiresAt = computeFixedSessionExpiry(now);
      return sessionRepo.create(
        {
          userId: params.userId,
          ipAddress: params.ipAddress ?? null,
          userAgent: params.userAgent ?? null,
          expiresAt,
        },
        tx,
      );
    },

    async validateActiveSession(
      sessionId: string,
      now: Date = new Date(),
      tx?: DbExecutor,
    ): Promise<PersistedSession> {
      const session = await sessionRepo.findById(sessionId, tx);
      if (!session || !isSessionCurrentlyActive(session, now)) {
        throw ApiError.unauthorized('Session is invalid or expired');
      }
      return session;
    },

    async listUserSessions(
      userId: string,
      currentSessionId?: string,
      now: Date = new Date(),
    ): Promise<SessionSummaryDto[]> {
      const active = await sessionRepo.listActiveByUserId(userId, now);
      return active.map((s) => ({
        id: s.id,
        status: s.status,
        ipAddress: s.ipAddress,
        userAgent: s.userAgent,
        createdAt: s.createdAt,
        lastUsedAt: s.lastUsedAt,
        expiresAt: s.expiresAt,
        isCurrent: Boolean(currentSessionId && s.id === currentSessionId),
      }));
    },

    async revokeSession(
      input: {
        sessionId: string;
        userId?: string;
        reason: string;
        ipAddress?: string | null;
        userAgent?: string | null;
      },
      tx: DatabaseTransaction,
    ): Promise<boolean> {
      const now = new Date();
      const revoked = await sessionRepo.revokeById(
        {
          sessionId: input.sessionId,
          userId: input.userId,
          reason: input.reason,
          revokedAt: now,
        },
        tx,
      );

      if (revoked) {
        await refreshTokenRepo.revokeBySessionIds([input.sessionId], now, tx);
      }
      return revoked;
    },

    async revokeIndividualSession(params: RevokeIndividualSessionParams): Promise<void> {
      const now = new Date();
      const outcome = await runTx(async (tx) => {
        const existing = await sessionRepo.findById(params.sessionId, tx);
        if (!existing || existing.userId !== params.userId) {
          return { found: false as const };
        }

        const revoked = await sessionRepo.revokeById(
          {
            sessionId: params.sessionId,
            userId: params.userId,
            reason: 'USER_REVOKED_SESSION',
            revokedAt: now,
          },
          tx,
        );

        if (revoked) {
          await refreshTokenRepo.revokeBySessionIds([params.sessionId], now, tx);
          await securityEventRepo.record(
            {
              userId: params.userId,
              sessionId: params.actorSessionId ?? params.sessionId,
              eventType: 'SESSION_REVOKED',
              ipAddress: params.ipAddress ?? null,
              userAgent: params.userAgent ?? null,
              metadata: { targetSessionId: params.sessionId },
            },
            tx,
          );
        }

        return { found: true as const, revoked };
      });

      if (!outcome.found) {
        throw ApiError.notFound('Session not found');
      }

      if (outcome.revoked) {
        safeDisconnectSession(params.sessionId);
      }
    },

    async logout(params: LogoutParams): Promise<void> {
      let targetSessionId = params.actorSessionId;
      let targetUserId = params.actorUserId;

      if (params.rawRefreshToken) {
        let tokenHash: string;
        try {
          tokenHash = hashOpaqueToken(params.rawRefreshToken);
        } catch {
          // Idempotent logout: malformed/stale cookie still clears client cookie cleanly.
          return;
        }

        const tokenRecord = await refreshTokenRepo.findByTokenHash(tokenHash);
        if (tokenRecord) {
          targetSessionId = tokenRecord.sessionId;
        }
      }

      if (!targetSessionId) {
        return;
      }

      const now = new Date();
      const shouldDisconnect = await runTx(async (tx) => {
        const session = await sessionRepo.findById(targetSessionId!, tx);
        if (!session) {
          return false;
        }
        if (params.actorUserId && session.userId !== params.actorUserId) {
          return false;
        }

        targetUserId = targetUserId ?? session.userId;
        const revoked = await sessionRepo.revokeById(
          {
            sessionId: session.id,
            userId: session.userId,
            reason: 'USER_LOGOUT',
            revokedAt: now,
          },
          tx,
        );

        if (revoked) {
          await refreshTokenRepo.revokeBySessionIds([session.id], now, tx);
          await securityEventRepo.record(
            {
              userId: targetUserId,
              sessionId: session.id,
              eventType: 'LOGOUT',
              ipAddress: params.ipAddress ?? null,
              userAgent: params.userAgent ?? null,
            },
            tx,
          );
        }

        return true;
      });

      if (shouldDisconnect) {
        safeDisconnectSession(targetSessionId);
      }
    },

    async logoutAll(params: LogoutAllParams): Promise<{ revokedCount: number }> {
      const now = new Date();
      const revokedIds = await runTx(async (tx) => {
        const ids = await sessionRepo.revokeAllForUser(
          {
            userId: params.userId,
            reason: 'USER_LOGOUT_ALL',
            revokedAt: now,
          },
          tx,
        );

        if (ids.length > 0) {
          await refreshTokenRepo.revokeBySessionIds(ids, now, tx);
        }

        await securityEventRepo.record(
          {
            userId: params.userId,
            sessionId: params.actorSessionId ?? null,
            eventType: 'LOGOUT_ALL',
            ipAddress: params.ipAddress ?? null,
            userAgent: params.userAgent ?? null,
            metadata: { revokedSessionCount: ids.length },
          },
          tx,
        );

        return ids;
      });

      safeDisconnectUser(params.userId);
      return { revokedCount: revokedIds.length };
    },
  };
}

export type SessionService = ReturnType<typeof createSessionService>;
export const sessionService = createSessionService();
