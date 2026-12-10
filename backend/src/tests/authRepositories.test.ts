import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { DatabaseTransaction, DbExecutor } from '../database/index.js';
import { bootstrapInitialSuperAdmin } from '../database/seeds/bootstrapAdmin.js';
import {
  clampTokenExpiryToSession,
  generateOpaqueToken,
  hashOpaqueToken,
  OPAQUE_TOKEN_BYTES,
} from '../modules/auth/opaqueToken.service.js';
import { createRefreshTokenRepository } from '../modules/auth/repositories/refreshToken.repository.js';
import { createSecurityEventRepository } from '../modules/auth/repositories/securityEvent.repository.js';
import {
  createSessionRepository,
  isSessionCurrentlyActive,
} from '../modules/auth/repositories/session.repository.js';
import {
  assembleAuthoritativeUserContext,
  createUserRepository,
} from '../modules/auth/repositories/user.repository.js';

/**
 * NOTE ON CONCURRENCY GUARANTEES:
 * Unit tests here use mocked Drizzle executors to verify query inputs, sanitization,
 * fixed-expiry bounds, idempotency, and rollback handling without touching Supabase.
 * Multi-client race serialization relies on PostgreSQL row-level locks (`UPDATE ... WHERE
 * consumed_at IS NULL AND revoked_at IS NULL`, `SELECT ... FOR UPDATE`) and unique indexes
 * (`users_email_lower_uq`, `user_roles_pk`, `refresh_tokens_token_hash_uq`,
 * `refresh_tokens_active_family_uq`).
 */

function createMockSelectBuilder(rowsQueue: unknown[][]) {
  let idx = 0;
  const makeChain = (): Record<string, unknown> => {
    const resultRows = rowsQueue[idx] ?? [];
    const chain: Record<string, unknown> = {
      from: () => chain,
      leftJoin: () => chain,
      where: () => chain,
      orderBy: () => chain,
      limit: () => chain,
      for: () => Promise.resolve(resultRows),
      then: (resolve: (v: unknown) => void, reject?: (e: unknown) => void) =>
        Promise.resolve(resultRows).then(resolve, reject),
    };
    idx += 1;
    return chain;
  };
  return makeChain;
}

describe('Phase 3B.2 opaque refresh-token service', () => {
  it('generates 32-byte base64url unique opaque tokens and 64-char SHA-256 hex hashes', () => {
    const t1 = generateOpaqueToken();
    const t2 = generateOpaqueToken();

    assert.equal(Buffer.from(t1.rawToken, 'base64url').length, OPAQUE_TOKEN_BYTES);
    assert.equal(t1.rawToken.length, 43);
    assert.equal(t1.tokenHash.length, 64);
    assert.match(t1.tokenHash, /^[a-f0-9]{64}$/);
    assert.notEqual(t1.rawToken, t2.rawToken);
    assert.notEqual(t1.tokenHash, t2.tokenHash);
    assert.equal(hashOpaqueToken(t1.rawToken), t1.tokenHash);
  });

  it('rejects malformed, empty, or wrong-length opaque tokens safely', () => {
    assert.throws(() => hashOpaqueToken(''), /Invalid refresh token/);
    assert.throws(() => hashOpaqueToken('short-token'), /Invalid refresh token/);
    assert.throws(() => hashOpaqueToken('!'.repeat(43)), /Invalid refresh token/);
    assert.throws(() => hashOpaqueToken('a'.repeat(44)), /Invalid refresh token/);
  });

  it('clamps refresh-token expiry so it never exceeds fixed session expiry', () => {
    const sessionExp = new Date('2026-12-16T00:00:00.000Z');
    const withinSession = new Date('2026-12-12T00:00:00.000Z');
    const pastSession = new Date('2026-12-20T00:00:00.000Z');

    assert.equal(
      clampTokenExpiryToSession(withinSession, sessionExp).toISOString(),
      withinSession.toISOString(),
    );
    assert.equal(
      clampTokenExpiryToSession(pastSession, sessionExp).toISOString(),
      sessionExp.toISOString(),
    );
  });
});

describe('Phase 3B.2 UserRepository & authoritative context', () => {
  it('normalizes email during lookup and returns null for blank input', async () => {
    let selectCalled = false;
    const fakeExecutor = {
      select: () => {
        selectCalled = true;
        return {
          from: () => ({
            where: () => ({
              limit: async () => [
                {
                  id: 'u-1',
                  email: 'operator@rollamo.com',
                  passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash',
                  status: 'ACTIVE',
                  lastLoginAt: null,
                  passwordChangedAt: null,
                  createdAt: new Date(),
                  updatedAt: new Date(),
                },
              ],
            }),
          }),
        };
      },
    } as unknown as DbExecutor;

    const repo = createUserRepository(() => fakeExecutor);
    assert.equal(await repo.findByNormalizedEmail('   '), null);
    assert.equal(selectCalled, false);

    const user = await repo.findByNormalizedEmail('  Operator@Rollamo.COM ');
    assert.equal(selectCalled, true);
    assert.equal(user?.email, 'operator@rollamo.com');
  });

  it('computes unioned deduplicated permissions and clears authorization for disabled/locked users', () => {
    const activeContext = assembleAuthoritativeUserContext([
      {
        userId: 'u-1',
        email: 'lead@rollamo.com',
        status: 'ACTIVE',
        employeeProfileId: null,
        roleId: 'r-1',
        roleCode: 'PRODUCTION_MANAGER',
        roleName: 'Production Manager',
        roleIsActive: true,
        permissionKey: 'dashboard.overview.read',
        permissionIsActive: true,
      },
      {
        userId: 'u-1',
        email: 'lead@rollamo.com',
        status: 'ACTIVE',
        employeeProfileId: null,
        roleId: 'r-1',
        roleCode: 'PRODUCTION_MANAGER',
        roleName: 'Production Manager',
        roleIsActive: true,
        permissionKey: 'production.orders.create',
        permissionIsActive: true,
      },
      {
        userId: 'u-1',
        email: 'lead@rollamo.com',
        status: 'ACTIVE',
        employeeProfileId: null,
        roleId: 'r-2',
        roleCode: 'QUALITY_HEAD',
        roleName: 'Quality Head',
        roleIsActive: true,
        permissionKey: 'dashboard.overview.read',
        permissionIsActive: true,
      },
      {
        userId: 'u-1',
        email: 'lead@rollamo.com',
        status: 'ACTIVE',
        employeeProfileId: null,
        roleId: 'r-2',
        roleCode: 'QUALITY_HEAD',
        roleName: 'Quality Head',
        roleIsActive: true,
        permissionKey: 'quality.inspections.approve',
        permissionIsActive: false,
      },
    ]);

    assert.equal(activeContext?.employeeProfileId, null);
    assert.equal(activeContext?.roles.length, 2);
    assert.deepEqual(activeContext?.permissions, [
      'dashboard.overview.read',
      'production.orders.create',
    ]);

    const lockedContext = assembleAuthoritativeUserContext([
      {
        userId: 'u-2',
        email: 'locked@rollamo.com',
        status: 'LOCKED',
        employeeProfileId: 'emp-1',
        roleId: 'r-1',
        roleCode: 'PRODUCTION_MANAGER',
        roleName: 'Production Manager',
        roleIsActive: true,
        permissionKey: 'dashboard.overview.read',
        permissionIsActive: true,
      },
    ]);
    assert.deepEqual(lockedContext?.roles, []);
    assert.deepEqual(lockedContext?.permissions, []);
  });
});

describe('Phase 3B.2 SessionRepository & fixed lifetime policy', () => {
  it('evaluates active, expired, and revoked session status accurately', () => {
    const now = new Date('2026-12-09T10:00:00.000Z');
    assert.equal(
      isSessionCurrentlyActive(
        { status: 'ACTIVE', revokedAt: null, expiresAt: new Date('2026-12-10T10:00:00.000Z') },
        now,
      ),
      true,
    );
    assert.equal(
      isSessionCurrentlyActive(
        { status: 'ACTIVE', revokedAt: null, expiresAt: new Date('2026-12-09T09:59:59.000Z') },
        now,
      ),
      false,
    );
    assert.equal(
      isSessionCurrentlyActive(
        {
          status: 'REVOKED',
          revokedAt: new Date('2026-12-09T09:00:00.000Z'),
          expiresAt: new Date('2026-12-10T10:00:00.000Z'),
        },
        now,
      ),
      false,
    );
  });

  it('supports idempotent session revocation, touchLastUsed without extending expiresAt, and revokeAllForUser', async () => {
    let revokeCalls = 0;
    let lastTouchSet: Record<string, unknown> | undefined;
    const fakeExecutor = {
      update: () => ({
        set: (values: Record<string, unknown>) => {
          if ('lastUsedAt' in values) {
            lastTouchSet = values;
            return { where: async () => undefined };
          }
          revokeCalls += 1;
          return {
            where: () => ({
              returning: async () => (revokeCalls === 1 ? [{ id: 'sess-1' }] : [{ id: 'sess-2' }]),
            }),
          };
        },
      }),
    } as unknown as DbExecutor;

    const repo = createSessionRepository(() => fakeExecutor);
    const now = new Date();
    await repo.touchLastUsed('sess-1', now);
    assert.deepEqual(lastTouchSet, { lastUsedAt: now });
    assert.equal('expiresAt' in (lastTouchSet ?? {}), false);

    assert.equal(
      await repo.revokeById({ sessionId: 'sess-1', reason: 'USER_LOGOUT', revokedAt: now }),
      true,
    );

    const repoEmpty = createSessionRepository(
      () =>
        ({
          update: () => ({
            set: () => ({
              where: () => ({
                returning: async () => [],
              }),
            }),
          }),
        }) as unknown as DbExecutor,
    );
    assert.equal(
      await repoEmpty.revokeById({ sessionId: 'sess-1', reason: 'USER_LOGOUT', revokedAt: now }),
      false,
    );

    const revokedIds = await repo.revokeAllForUser({
      userId: 'u-1',
      reason: 'USER_LOGOUT_ALL',
      revokedAt: now,
    });
    assert.deepEqual(revokedIds, ['sess-2']);
  });
});

describe('Phase 3B.2 RefreshTokenRepository & SecurityEventRepository', () => {
  it('rejects expired session on createToken and bounds token expiry to sessionExpiry', async () => {
    let insertedValues: Record<string, unknown> | undefined;
    const fakeTx = {
      insert: () => ({
        values: (vals: Record<string, unknown>) => {
          insertedValues = vals;
          return {
            returning: async () => [{ id: 'rt-1', ...vals }],
          };
        },
      }),
    } as unknown as DatabaseTransaction;

    const repo = createRefreshTokenRepository();
    await assert.rejects(
      () =>
        repo.createToken(
          {
            sessionId: 'sess-1',
            familyId: 'fam-1',
            tokenHash: 'a'.repeat(64),
            expiresAt: new Date(Date.now() + 60_000),
            sessionExpiresAt: new Date(Date.now() - 1_000),
          },
          fakeTx,
        ),
      /Session has expired/,
    );

    const sessionExp = new Date(Date.now() + 300_000);
    const farExp = new Date(Date.now() + 900_000);
    await repo.createToken(
      {
        sessionId: 'sess-1',
        familyId: 'fam-1',
        tokenHash: 'b'.repeat(64),
        expiresAt: farExp,
        sessionExpiresAt: sessionExp,
      },
      fakeTx,
    );
    assert.equal((insertedValues?.expiresAt as Date).getTime(), sessionExp.getTime());
  });

  it('performs atomic consumeIfActive, links replacement, and revokes families/sessions', async () => {
    let updateStep = 0;
    const fakeTx = {
      update: () => ({
        set: () => ({
          where: () => ({
            returning: async () => {
              updateStep += 1;
              if (updateStep === 1) return [{ id: 'rt-1', familyId: 'fam-1' }];
              if (updateStep === 2) return []; // simulated race loser
              return [{ id: 'rt-1' }, { id: 'rt-2' }];
            },
          }),
        }),
      }),
    } as unknown as DatabaseTransaction;

    const repo = createRefreshTokenRepository();
    const first = await repo.consumeIfActive('rt-1', new Date(), fakeTx);
    assert.equal(first?.id, 'rt-1');

    const second = await repo.consumeIfActive('rt-1', new Date(), fakeTx);
    assert.equal(second, null);

    await repo.linkReplacement('rt-1', 'rt-2', fakeTx);
    const revokedCount = await repo.revokeFamily('fam-1', new Date(), fakeTx);
    assert.equal(revokedCount, 2);

    assert.equal(await repo.revokeBySessionIds([], new Date(), fakeTx), 0);
    assert.equal(await repo.revokeBySessionIds(['sess-1'], new Date(), fakeTx), 2);
  });

  it('sanitizes metadata in SecurityEventRepository before insertion', async () => {
    let storedRow: Record<string, unknown> | undefined;
    const fakeExecutor = {
      insert: () => ({
        values: async (val: Record<string, unknown>) => {
          storedRow = val;
        },
      }),
    } as unknown as DbExecutor;

    const repo = createSecurityEventRepository(() => fakeExecutor);
    await repo.record({
      userId: 'u-1',
      eventType: 'LOGIN_FAILED',
      metadata: {
        reason: 'bad_password',
        password: 'PlainPassword123!',
        refreshToken: 'secret-token',
      },
    });

    assert.deepEqual(storedRow?.metadata, {
      reason: 'bad_password',
      password: '[REDACTED]',
      refreshToken: '[REDACTED]',
    });
  });
});

describe('Phase 3B.2 CLI Super Admin bootstrap guards', () => {
  it('aborts when active SUPER_ADMIN role is missing or inactive', async () => {
    const fakeTx = {
      select: createMockSelectBuilder([[]]),
    } as unknown as DatabaseTransaction;

    await assert.rejects(
      () =>
        bootstrapInitialSuperAdmin(
          { email: 'admin@rollamo.com', password: 'Strong!AdminPassword123' },
          { runInTransaction: async (fn) => fn(fakeTx) },
        ),
      /Active SUPER_ADMIN role not found/,
    );
  });

  it('aborts when a SUPER_ADMIN assignment already exists', async () => {
    const fakeTx = {
      select: createMockSelectBuilder([
        [{ id: 'role-sa', code: 'SUPER_ADMIN', isActive: true, isSystem: true }],
        [{ userId: 'existing-admin' }],
      ]),
    } as unknown as DatabaseTransaction;

    await assert.rejects(
      () =>
        bootstrapInitialSuperAdmin(
          { email: 'admin@rollamo.com', password: 'Strong!AdminPassword123' },
          { runInTransaction: async (fn) => fn(fakeTx) },
        ),
      /Initial SUPER_ADMIN user already exists/,
    );
  });

  it('aborts when normalized email already exists regardless of status', async () => {
    const fakeTx = {
      select: createMockSelectBuilder([
        [{ id: 'role-sa', code: 'SUPER_ADMIN', isActive: true, isSystem: true }],
        [],
        [{ id: 'disabled-user-1' }],
      ]),
    } as unknown as DatabaseTransaction;

    await assert.rejects(
      () =>
        bootstrapInitialSuperAdmin(
          { email: '  Admin@Rollamo.COM ', password: 'Strong!AdminPassword123' },
          { runInTransaction: async (fn) => fn(fakeTx) },
        ),
      /already exists and cannot be overwritten or reactivated/,
    );
  });

  it('creates user, SUPER_ADMIN assignment, and security event atomically and rolls back on failure', async () => {
    const inserts: Array<Record<string, unknown>> = [];
    const recordedEvents: Array<Record<string, unknown>> = [];

    const okTx = {
      select: createMockSelectBuilder([
        [{ id: 'role-sa', code: 'SUPER_ADMIN', isActive: true, isSystem: true }],
        [],
        [],
      ]),
      insert: () => ({
        values: (vals: Record<string, unknown>) => {
          inserts.push(vals);
          return {
            returning: async () => [{ id: 'u-admin-1', email: vals.email }],
          };
        },
      }),
    } as unknown as DatabaseTransaction;

    const result = await bootstrapInitialSuperAdmin(
      { email: '  Admin@Rollamo.COM ', password: 'Strong!AdminPassword123' },
      {
        runInTransaction: async (fn) => fn(okTx),
        passwordSvc: { hashPassword: async () => '$argon2id$mockedhash' },
        securityEventRepo: {
          record: async (evt) => {
            recordedEvents.push(evt as unknown as Record<string, unknown>);
          },
        },
      },
    );

    assert.deepEqual(result, {
      userId: 'u-admin-1',
      email: 'admin@rollamo.com',
      roleCode: 'SUPER_ADMIN',
    });
    assert.equal(inserts.length, 2);
    assert.equal(inserts[0]?.email, 'admin@rollamo.com');
    assert.equal(inserts[0]?.status, 'ACTIVE');
    assert.equal(inserts[1]?.assignedBy, null);
    assert.equal(recordedEvents[0]?.eventType, 'ROLE_ASSIGNED');

    // Simulated transaction rollback on mid-transaction failure
    let rolledBack = false;
    let insertCount = 0;
    const failingTx = {
      select: createMockSelectBuilder([
        [{ id: 'role-sa', code: 'SUPER_ADMIN', isActive: true, isSystem: true }],
        [],
        [],
      ]),
      insert: () => ({
        values: () => {
          insertCount += 1;
          if (insertCount === 2) {
            return Promise.reject(new Error('Simulated DB constraint failure'));
          }
          return {
            returning: async () => [{ id: 'u-admin-1', email: 'admin@rollamo.com' }],
          };
        },
      }),
    } as unknown as DatabaseTransaction;

    await assert.rejects(
      () =>
        bootstrapInitialSuperAdmin(
          { email: 'admin@rollamo.com', password: 'Strong!AdminPassword123' },
          {
            runInTransaction: async (fn) => {
              try {
                return await fn(failingTx);
              } catch (err) {
                rolledBack = true;
                throw err;
              }
            },
            passwordSvc: { hashPassword: async () => '$argon2id$mockedhash' },
          },
        ),
      /Simulated DB constraint failure/,
    );
    assert.equal(rolledBack, true);
  });
});
