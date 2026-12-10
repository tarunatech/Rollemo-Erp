import { and, eq, inArray, isNull } from 'drizzle-orm';
import { getDb, type DatabaseTransaction, type DbExecutor } from '../../../database/index.js';
import { refreshTokens } from '../../../database/schema/index.js';
import { ApiError } from '../../../utils/ApiError.js';
import { clampTokenExpiryToSession } from '../opaqueToken.service.js';

export interface PersistedRefreshToken {
  id: string;
  sessionId: string;
  familyId: string;
  tokenHash: string;
  issuedAt: Date;
  expiresAt: Date;
  consumedAt: Date | null;
  revokedAt: Date | null;
  replacedByTokenId: string | null;
}

export interface CreateRefreshTokenInput {
  sessionId: string;
  familyId: string;
  tokenHash: string;
  expiresAt: Date;
  sessionExpiresAt: Date;
}

/**
 * Repository for hashed refresh-token records and rotation invariants.
 *
 * Rotation invariant (`refresh_tokens_active_family_uq`):
 * Only ONE row per `family_id` may have `consumed_at IS NULL AND revoked_at IS NULL`.
 * Callers performing rotation MUST run inside a single `DatabaseTransaction`:
 *   1. `consumeIfActive(oldTokenId, now, tx)` (sets `consumed_at` first, acquiring row lock)
 *   2. `createToken(..., tx)` (inserts replacement while active-family slot is free)
 *   3. `linkReplacement(oldTokenId, newToken.id, tx)`
 *
 * Security trade-off: A concurrent second request presenting the same unconsumed token
 * blocks on step 1, sees 0 updated rows after commit, and triggers family revocation.
 * Frontend interceptors must serialize refresh calls per tab to avoid accidental races.
 */
export interface RefreshTokenRepositoryContract {
  createToken(
    input: CreateRefreshTokenInput,
    tx: DatabaseTransaction,
  ): Promise<PersistedRefreshToken>;
  findByTokenHash(tokenHash: string, tx?: DbExecutor): Promise<PersistedRefreshToken | null>;
  consumeIfActive(
    tokenId: string,
    consumedAt: Date,
    tx: DatabaseTransaction,
  ): Promise<PersistedRefreshToken | null>;
  linkReplacement(
    oldTokenId: string,
    newTokenId: string,
    tx: DatabaseTransaction,
  ): Promise<void>;
  revokeFamily(familyId: string, revokedAt: Date, tx: DatabaseTransaction): Promise<number>;
  revokeBySessionIds(
    sessionIds: readonly string[],
    revokedAt: Date,
    tx: DatabaseTransaction,
  ): Promise<number>;
}

export function createRefreshTokenRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): RefreshTokenRepositoryContract {
  return {
    async createToken(
      input: CreateRefreshTokenInput,
      tx: DatabaseTransaction,
    ): Promise<PersistedRefreshToken> {
      const now = new Date();
      if (input.sessionExpiresAt.getTime() <= now.getTime()) {
        throw ApiError.unauthorized('Session has expired');
      }

      const boundedExpiresAt = clampTokenExpiryToSession(
        input.expiresAt,
        input.sessionExpiresAt,
      );

      const [created] = await tx
        .insert(refreshTokens)
        .values({
          sessionId: input.sessionId,
          familyId: input.familyId,
          tokenHash: input.tokenHash,
          expiresAt: boundedExpiresAt,
        })
        .returning();

      return created!;
    },

    async findByTokenHash(
      tokenHash: string,
      tx?: DbExecutor,
    ): Promise<PersistedRefreshToken | null> {
      const executor = tx ?? getExecutor();
      const rows = await executor
        .select()
        .from(refreshTokens)
        .where(eq(refreshTokens.tokenHash, tokenHash))
        .limit(1);

      return rows[0] ?? null;
    },

    async consumeIfActive(
      tokenId: string,
      consumedAt: Date,
      tx: DatabaseTransaction,
    ): Promise<PersistedRefreshToken | null> {
      const rows = await tx
        .update(refreshTokens)
        .set({ consumedAt })
        .where(
          and(
            eq(refreshTokens.id, tokenId),
            isNull(refreshTokens.consumedAt),
            isNull(refreshTokens.revokedAt),
          ),
        )
        .returning();

      return rows[0] ?? null;
    },

    async linkReplacement(
      oldTokenId: string,
      newTokenId: string,
      tx: DatabaseTransaction,
    ): Promise<void> {
      await tx
        .update(refreshTokens)
        .set({ replacedByTokenId: newTokenId })
        .where(eq(refreshTokens.id, oldTokenId));
    },

    async revokeFamily(
      familyId: string,
      revokedAt: Date,
      tx: DatabaseTransaction,
    ): Promise<number> {
      const updated = await tx
        .update(refreshTokens)
        .set({ revokedAt })
        .where(and(eq(refreshTokens.familyId, familyId), isNull(refreshTokens.revokedAt)))
        .returning({ id: refreshTokens.id });

      return updated.length;
    },

    async revokeBySessionIds(
      sessionIds: readonly string[],
      revokedAt: Date,
      tx: DatabaseTransaction,
    ): Promise<number> {
      if (sessionIds.length === 0) {
        return 0;
      }

      const updated = await tx
        .update(refreshTokens)
        .set({ revokedAt })
        .where(
          and(
            inArray(refreshTokens.sessionId, [...sessionIds]),
            isNull(refreshTokens.revokedAt),
          ),
        )
        .returning({ id: refreshTokens.id });

      return updated.length;
    },
  };
}

export const refreshTokenRepository = createRefreshTokenRepository();
