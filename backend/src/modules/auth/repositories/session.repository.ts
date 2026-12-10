import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import { sessions } from '../../../database/schema/index.js';
import type { SessionStatus } from '../../../types/api.types.js';

/**
 * Session Expiration Policy: FIXED SESSION LIFETIME.
 *
 * - A session's `expiresAt` is computed once at login (`now + REFRESH_TOKEN_TTL_DAYS`).
 * - Refresh-token rotation updates `lastUsedAt` only; it NEVER extends `sessions.expiresAt`.
 * - Refresh tokens issued for a session are strictly clamped to `<= session.expiresAt`.
 */
export interface PersistedSession {
  id: string;
  userId: string;
  status: SessionStatus;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: Date;
  lastUsedAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
  revocationReason: string | null;
}

export interface CreateSessionInput {
  userId: string;
  ipAddress?: string | null;
  userAgent?: string | null;
  expiresAt: Date;
}

export interface RevokeSessionInput {
  sessionId: string;
  userId?: string;
  reason: string;
  revokedAt: Date;
}

export interface RevokeAllUserSessionsInput {
  userId: string;
  reason: string;
  revokedAt: Date;
  exceptSessionId?: string;
}

export interface SessionRepositoryContract {
  create(input: CreateSessionInput, tx?: DbExecutor): Promise<PersistedSession>;
  findById(sessionId: string, tx?: DbExecutor): Promise<PersistedSession | null>;
  findActiveById(sessionId: string, now: Date, tx?: DbExecutor): Promise<PersistedSession | null>;
  touchLastUsed(sessionId: string, at: Date, tx?: DbExecutor): Promise<void>;
  listActiveByUserId(userId: string, now: Date, tx?: DbExecutor): Promise<PersistedSession[]>;
  revokeById(input: RevokeSessionInput, tx?: DbExecutor): Promise<boolean>;
  revokeAllForUser(input: RevokeAllUserSessionsInput, tx?: DbExecutor): Promise<string[]>;
}

export function isSessionCurrentlyActive(
  session: Pick<PersistedSession, 'status' | 'revokedAt' | 'expiresAt'>,
  now: Date,
): boolean {
  return (
    session.status === 'ACTIVE' &&
    session.revokedAt === null &&
    session.expiresAt.getTime() > now.getTime()
  );
}

export function createSessionRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): SessionRepositoryContract {
  return {
    async create(input: CreateSessionInput, tx?: DbExecutor): Promise<PersistedSession> {
      const executor = tx ?? getExecutor();
      const [created] = await executor
        .insert(sessions)
        .values({
          userId: input.userId,
          status: 'ACTIVE',
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          expiresAt: input.expiresAt,
        })
        .returning();

      return created!;
    },

    async findById(sessionId: string, tx?: DbExecutor): Promise<PersistedSession | null> {
      const executor = tx ?? getExecutor();
      const rows = await executor
        .select()
        .from(sessions)
        .where(eq(sessions.id, sessionId))
        .limit(1);

      return rows[0] ?? null;
    },

    async findActiveById(
      sessionId: string,
      now: Date,
      tx?: DbExecutor,
    ): Promise<PersistedSession | null> {
      const executor = tx ?? getExecutor();
      const rows = await executor
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.id, sessionId),
            eq(sessions.status, 'ACTIVE'),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
        .limit(1);

      return rows[0] ?? null;
    },

    async touchLastUsed(sessionId: string, at: Date, tx?: DbExecutor): Promise<void> {
      const executor = tx ?? getExecutor();
      await executor
        .update(sessions)
        .set({ lastUsedAt: at })
        .where(and(eq(sessions.id, sessionId), eq(sessions.status, 'ACTIVE')));
    },

    async listActiveByUserId(
      userId: string,
      now: Date,
      tx?: DbExecutor,
    ): Promise<PersistedSession[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select()
        .from(sessions)
        .where(
          and(
            eq(sessions.userId, userId),
            eq(sessions.status, 'ACTIVE'),
            isNull(sessions.revokedAt),
            gt(sessions.expiresAt, now),
          ),
        )
        .orderBy(desc(sessions.lastUsedAt));
    },

    async revokeById(input: RevokeSessionInput, tx?: DbExecutor): Promise<boolean> {
      const executor = tx ?? getExecutor();
      const conditions = [
        eq(sessions.id, input.sessionId),
        eq(sessions.status, 'ACTIVE'),
        isNull(sessions.revokedAt),
      ];
      if (input.userId) {
        conditions.push(eq(sessions.userId, input.userId));
      }

      const updated = await executor
        .update(sessions)
        .set({
          status: 'REVOKED',
          revokedAt: input.revokedAt,
          revocationReason: input.reason,
        })
        .where(and(...conditions))
        .returning({ id: sessions.id });

      return updated.length > 0;
    },

    async revokeAllForUser(
      input: RevokeAllUserSessionsInput,
      tx?: DbExecutor,
    ): Promise<string[]> {
      const executor = tx ?? getExecutor();
      const conditions = [
        eq(sessions.userId, input.userId),
        eq(sessions.status, 'ACTIVE'),
        isNull(sessions.revokedAt),
      ];
      if (input.exceptSessionId) {
        conditions.push(ne(sessions.id, input.exceptSessionId));
      }

      const updated = await executor
        .update(sessions)
        .set({
          status: 'REVOKED',
          revokedAt: input.revokedAt,
          revocationReason: input.reason,
        })
        .where(and(...conditions))
        .returning({ id: sessions.id });

      return updated.map((row) => row.id);
    },
  };
}

export const sessionRepository = createSessionRepository();
