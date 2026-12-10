import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express from 'express';
import { createApp } from '../app.js';
import type { DatabaseTransaction } from '../database/index.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { notFoundMiddleware } from '../middleware/notFound.middleware.js';
import { createAccessTokenService } from '../modules/auth/accessToken.service.js';
import { createAuthController } from '../modules/auth/auth.controller.js';
import { createAuthRoutes } from '../modules/auth/auth.routes.js';
import { createAuthService } from '../modules/auth/auth.service.js';
import { loginValidation, sessionIdParamValidation } from '../modules/auth/auth.validation.js';
import { generateOpaqueToken } from '../modules/auth/opaqueToken.service.js';
import { createRefreshTokenService } from '../modules/auth/refreshToken.service.js';
import type { PersistedRefreshToken } from '../modules/auth/repositories/refreshToken.repository.js';
import type { PersistedSession } from '../modules/auth/repositories/session.repository.js';
import type { AuthUserRecord } from '../modules/auth/repositories/user.repository.js';
import { createSessionService } from '../modules/auth/session.service.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const TEST_SECRET = '9a7c2e5f8b1d4063e7a9c2f5b8d1e4a6c9f2b5d8e1a4c7f0';

function makeAuthUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'operator@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r-1', code: 'OPERATOR', name: 'Operator' }],
    permissions: ['dashboard.overview.read', 'production.orders.read'],
    ...overrides,
  };
}

function makeUserRecord(overrides: Partial<AuthUserRecord> = {}): AuthUserRecord {
  const now = new Date('2026-12-09T10:00:00.000Z');
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'operator@rollamo.com',
    passwordHash: '$argon2id$v=19$m=65536,t=3,p=1$salt$hash',
    status: 'ACTIVE',
    lastLoginAt: null,
    passwordChangedAt: now,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function sendHttpRequest(
  app: express.Express,
  method: string,
  path: string,
  options: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: http.IncomingHttpHeaders; body: Record<string, unknown> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const address = server.address() as { port: number };

  try {
    const payload = options.body !== undefined ? JSON.stringify(options.body) : undefined;
    const res = await fetch(`http://127.0.0.1:${address.port}${path}`, {
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
        ...options.headers,
      },
      body: payload,
    });
    const text = await res.text();
    const headersObj: Record<string, string | string[]> = {};
    res.headers.forEach((v, k) => {
      headersObj[k] = v;
    });
    const setCookies = res.headers.getSetCookie?.() ?? [];
    if (setCookies.length > 0) {
      headersObj['set-cookie'] = setCookies;
    }
    return {
      status: res.status,
      headers: headersObj as http.IncomingHttpHeaders,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Phase 3B.3 AuthService login workflows', () => {
  const accessTokenSvc = createAccessTokenService({
    secret: TEST_SECRET,
    issuer: 'rollamo-erp-api',
    audience: 'rollamo-erp-web',
    accessTtlSeconds: 900,
  });

  it('logs in valid active user, creates session & refresh token, updates lastLogin, and records LOGIN_SUCCESS', async () => {
    const events: string[] = [];
    let updatedLastLogin = false;
    const sessionExpiresAt = new Date(Date.now() + 7 * 86_400_000);
    const fakeTx = {} as DatabaseTransaction;

    const authSvc = createAuthService({
      userRepo: {
        findByNormalizedEmail: async () => makeUserRecord(),
        findAuthoritativeContextById: async () => makeAuthUser(),
        updateLastLogin: async () => {
          updatedLastLogin = true;
        },
        updatePasswordHash: async () => undefined,
      },
      passwordSvc: {
        verifyPassword: async () => true,
        needsRehash: () => false,
        hashPassword: async () => '$argon2id$rehashed',
      },
      accessTokenSvc,
      sessionSvc: {
        createFixedSession: async () => ({
          id: '22222222-2222-4222-8222-222222222222',
          userId: '11111111-1111-4111-8111-111111111111',
          status: 'ACTIVE',
          ipAddress: '127.0.0.1',
          userAgent: 'TestAgent',
          createdAt: new Date(),
          lastUsedAt: new Date(),
          expiresAt: sessionExpiresAt,
          revokedAt: null,
          revocationReason: null,
        }),
      },
      refreshTokenSvc: {
        issueInitialToken: async () => ({
          rawToken: generateOpaqueToken().rawToken,
          expiresAt: sessionExpiresAt,
          familyId: 'fam-1',
        }),
      },
      securityEventRepo: {
        record: async (evt) => {
          events.push(evt.eventType);
        },
      },
      runInTransaction: async (fn) => fn(fakeTx),
    });

    const res = await authSvc.login({
      email: 'Operator@Rollamo.COM',
      password: 'Valid!Password123',
      ipAddress: '127.0.0.1',
      userAgent: 'TestAgent',
    });

    assert.equal(updatedLastLogin, true);
    assert.deepEqual(events, ['LOGIN_SUCCESS']);
    assert.equal(res.user.email, 'operator@rollamo.com');
    assert.equal('passwordHash' in (res.user as unknown as Record<string, unknown>), false);
    assert.equal(res.expiresInSeconds, 900);

    const verified = accessTokenSvc.verifyAccessToken(res.accessToken);
    assert.equal(verified.sub, res.user.id);
    assert.equal(verified.sid, '22222222-2222-4222-8222-222222222222');
  });

  it('runs dummy Argon2 verification on unknown email and returns identical generic error for unknown, wrong password, disabled, and locked users', async () => {
    const errors: string[] = [];
    let dummyVerifyCalls = 0;
    const failedReasons: unknown[] = [];

    const makeSvc = (user: AuthUserRecord | null, passwordOk: boolean) =>
      createAuthService({
        userRepo: {
          findByNormalizedEmail: async () => user,
          findAuthoritativeContextById: async () => makeAuthUser(),
          updateLastLogin: async () => undefined,
          updatePasswordHash: async () => undefined,
        },
        passwordSvc: {
          verifyPassword: async (_pw, hash) => {
            if (hash === '$argon2id$dummy') dummyVerifyCalls += 1;
            return passwordOk;
          },
          needsRehash: () => false,
          hashPassword: async () => '$argon2id$new',
        },
        getDummyPasswordHash: async () => '$argon2id$dummy',
        securityEventRepo: {
          record: async (evt) => {
            failedReasons.push(evt.metadata?.reason);
          },
        },
      });

    for (const [svc] of [
      [makeSvc(null, false)],
      [makeSvc(makeUserRecord(), false)],
      [makeSvc(makeUserRecord({ status: 'DISABLED' }), true)],
      [makeSvc(makeUserRecord({ status: 'LOCKED' }), true)],
    ]) {
      try {
        await svc.login({ email: 'user@rollamo.com', password: 'WrongPassword123' });
        assert.fail('Expected login to reject');
      } catch (err) {
        errors.push((err as Error).message);
      }
    }

    assert.equal(dummyVerifyCalls, 1);
    assert.equal(new Set(errors).size, 1);
    assert.equal(errors[0], 'Invalid email or password');
    assert.deepEqual(failedReasons, [
      'unknown_account',
      'invalid_credentials',
      'account_inactive',
      'account_inactive',
    ]);
  });

  it('performs transparent password rehash inside login transaction when needsRehash is true', async () => {
    let rehashedTo: string | null = null;
    const fakeTx = {} as DatabaseTransaction;

    const authSvc = createAuthService({
      userRepo: {
        findByNormalizedEmail: async () => makeUserRecord(),
        findAuthoritativeContextById: async () => makeAuthUser(),
        updateLastLogin: async () => undefined,
        updatePasswordHash: async (_id, hash) => {
          rehashedTo = hash;
        },
      },
      passwordSvc: {
        verifyPassword: async () => true,
        needsRehash: () => true,
        hashPassword: async () => '$argon2id$upgraded-hash',
      },
      accessTokenSvc,
      sessionSvc: {
        createFixedSession: async () => ({
          id: '22222222-2222-4222-8222-222222222222',
          userId: '11111111-1111-4111-8111-111111111111',
          status: 'ACTIVE',
          ipAddress: null,
          userAgent: null,
          createdAt: new Date(),
          lastUsedAt: new Date(),
          expiresAt: new Date(Date.now() + 86_400_000),
          revokedAt: null,
          revocationReason: null,
        }),
      },
      refreshTokenSvc: {
        issueInitialToken: async () => ({
          rawToken: generateOpaqueToken().rawToken,
          expiresAt: new Date(Date.now() + 86_400_000),
          familyId: 'fam-1',
        }),
      },
      securityEventRepo: { record: async () => undefined },
      runInTransaction: async (fn) => fn(fakeTx),
    });

    await authSvc.login({ email: 'operator@rollamo.com', password: 'Valid!Password123' });
    assert.equal(rehashedTo, '$argon2id$upgraded-hash');
  });
});

describe('Phase 3B.3 RefreshTokenService rotation & replay detection', () => {
  const accessTokenSvc = createAccessTokenService({
    secret: TEST_SECRET,
    issuer: 'rollamo-erp-api',
    audience: 'rollamo-erp-web',
    accessTtlSeconds: 900,
  });

  function makeSession(overrides: Partial<PersistedSession> = {}): PersistedSession {
    const now = new Date();
    return {
      id: '22222222-2222-4222-8222-222222222222',
      userId: '11111111-1111-4111-8111-111111111111',
      status: 'ACTIVE',
      ipAddress: '127.0.0.1',
      userAgent: 'TestAgent',
      createdAt: now,
      lastUsedAt: now,
      expiresAt: new Date(now.getTime() + 86_400_000),
      revokedAt: null,
      revocationReason: null,
      ...overrides,
    };
  }

  function makeTokenRecord(overrides: Partial<PersistedRefreshToken> = {}): PersistedRefreshToken {
    const now = new Date();
    return {
      id: 'rt-1',
      sessionId: '22222222-2222-4222-8222-222222222222',
      familyId: 'fam-1',
      tokenHash: 'hash-1',
      issuedAt: now,
      expiresAt: new Date(now.getTime() + 86_400_000),
      consumedAt: null,
      revokedAt: null,
      replacedByTokenId: null,
      ...overrides,
    };
  }

  it('rotates active refresh token atomically, links replacement, preserves fixed session expiry, and records TOKEN_REFRESH', async () => {
    const ops: string[] = [];
    let linkedOld = '';
    let linkedNew = '';
    let touchedSession = false;
    const session = makeSession();
    const { rawToken, tokenHash } = generateOpaqueToken();

    const svc = createRefreshTokenService({
      accessTokenSvc,
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
      refreshTokenRepo: {
        findByTokenHash: async () => makeTokenRecord({ tokenHash }),
        consumeIfActive: async (id) => {
          ops.push('consume');
          return makeTokenRecord({ id, tokenHash, consumedAt: new Date() });
        },
        createToken: async (input) => {
          ops.push('create');
          assert.equal(input.expiresAt.getTime() <= session.expiresAt.getTime(), true);
          return makeTokenRecord({ id: 'rt-2', tokenHash: input.tokenHash, expiresAt: input.expiresAt });
        },
        linkReplacement: async (oldId, newId) => {
          ops.push('link');
          linkedOld = oldId;
          linkedNew = newId;
        },
        revokeFamily: async () => 0,
        revokeBySessionIds: async () => 0,
      },
      sessionRepo: {
        create: async () => session,
        findById: async () => session,
        findActiveById: async () => session,
        touchLastUsed: async () => {
          touchedSession = true;
        },
        listActiveByUserId: async () => [session],
        revokeById: async () => true,
        revokeAllForUser: async () => [],
      },
      userRepo: {
        findByNormalizedEmail: async () => null,
        findAuthoritativeContextById: async () => makeAuthUser(),
        updateLastLogin: async () => undefined,
        updatePasswordHash: async () => undefined,
      },
      securityEventRepo: {
        record: async (evt) => {
          ops.push(evt.eventType);
        },
      },
    });

    const rotated = await svc.rotateRefreshToken({ rawRefreshToken: rawToken });
    assert.deepEqual(ops, ['consume', 'create', 'link', 'TOKEN_REFRESH']);
    assert.equal(linkedOld, 'rt-1');
    assert.equal(linkedNew, 'rt-2');
    assert.equal(touchedSession, true);
    assert.notEqual(rotated.refreshToken, rawToken);
    assert.equal(accessTokenSvc.verifyAccessToken(rotated.accessToken).sid, session.id);
  });

  it('detects consumed-token reuse, commits family & session revocation, and rejects with 401', async () => {
    let txCommitted = false;
    let familyRevoked = '';
    let sessionRevokedReason = '';
    const events: string[] = [];
    const { rawToken, tokenHash } = generateOpaqueToken();

    const svc = createRefreshTokenService({
      accessTokenSvc,
      runInTransaction: async (fn) => {
        const res = await fn({} as DatabaseTransaction);
        txCommitted = true;
        return res;
      },
      refreshTokenRepo: {
        findByTokenHash: async () => makeTokenRecord({ tokenHash, consumedAt: new Date(Date.now() - 1000) }),
        consumeIfActive: async () => null,
        createToken: async () => makeTokenRecord(),
        linkReplacement: async () => undefined,
        revokeFamily: async (fid) => {
          familyRevoked = fid;
          return 2;
        },
        revokeBySessionIds: async () => 0,
      },
      sessionRepo: {
        create: async () => makeSession(),
        findById: async () => makeSession(),
        findActiveById: async () => makeSession(),
        touchLastUsed: async () => undefined,
        listActiveByUserId: async () => [],
        revokeById: async (input) => {
          sessionRevokedReason = input.reason;
          return true;
        },
        revokeAllForUser: async () => [],
      },
      userRepo: {
        findByNormalizedEmail: async () => null,
        findAuthoritativeContextById: async () => makeAuthUser(),
        updateLastLogin: async () => undefined,
        updatePasswordHash: async () => undefined,
      },
      securityEventRepo: {
        record: async (evt) => {
          events.push(evt.eventType);
        },
      },
    });

    await assert.rejects(
      () => svc.rotateRefreshToken({ rawRefreshToken: rawToken }),
      /Invalid or expired refresh token/,
    );
    assert.equal(txCommitted, true);
    assert.equal(familyRevoked, 'fam-1');
    assert.equal(sessionRevokedReason, 'REFRESH_TOKEN_REUSE_DETECTED');
    assert.deepEqual(events, ['TOKEN_REUSE_DETECTED']);
  });

  it('rejects unknown, expired, revoked tokens, expired sessions, and disabled users (committing revocation on disabled user)', async () => {
    const { rawToken, tokenHash } = generateOpaqueToken();

    const runCase = async (opts: {
      token: PersistedRefreshToken | null;
      session?: PersistedSession | null;
      user?: AuthenticatedUser | null;
      consumeNull?: boolean;
    }) => {
      let revokedFamily = false;
      let txCommitted = false;
      const svc = createRefreshTokenService({
        accessTokenSvc,
        runInTransaction: async (fn) => {
          const out = await fn({} as DatabaseTransaction);
          txCommitted = true;
          return out;
        },
        refreshTokenRepo: {
          findByTokenHash: async () => opts.token,
          consumeIfActive: async () => (opts.consumeNull ? null : opts.token),
          createToken: async () => makeTokenRecord(),
          linkReplacement: async () => undefined,
          revokeFamily: async () => {
            revokedFamily = true;
            return 1;
          },
          revokeBySessionIds: async () => 0,
        },
        sessionRepo: {
          create: async () => makeSession(),
          findById: async () => (opts.session === undefined ? makeSession() : opts.session),
          findActiveById: async () => makeSession(),
          touchLastUsed: async () => undefined,
          listActiveByUserId: async () => [],
          revokeById: async () => true,
          revokeAllForUser: async () => [],
        },
        userRepo: {
          findByNormalizedEmail: async () => null,
          findAuthoritativeContextById: async () =>
            opts.user === undefined ? makeAuthUser() : opts.user,
          updateLastLogin: async () => undefined,
          updatePasswordHash: async () => undefined,
        },
        securityEventRepo: { record: async () => undefined },
      });

      await assert.rejects(
        () => svc.rotateRefreshToken({ rawRefreshToken: rawToken }),
        /Invalid or expired refresh token/,
      );
      return { revokedFamily, txCommitted };
    };

    await runCase({ token: null });
    await runCase({ token: makeTokenRecord({ tokenHash, expiresAt: new Date(Date.now() - 1000) }) });
    await runCase({ token: makeTokenRecord({ tokenHash, revokedAt: new Date() }) });
    await runCase({
      token: makeTokenRecord({ tokenHash }),
      session: makeSession({ expiresAt: new Date(Date.now() - 1000) }),
    });

    const disabledRes = await runCase({
      token: makeTokenRecord({ tokenHash }),
      user: makeAuthUser({ status: 'DISABLED' }),
    });
    assert.equal(disabledRes.revokedFamily, true);
    assert.equal(disabledRes.txCommitted, true);

    const raceLostRes = await runCase({
      token: makeTokenRecord({ tokenHash }),
      consumeNull: true,
    });
    assert.equal(raceLostRes.revokedFamily, true);
    assert.equal(raceLostRes.txCommitted, true);
  });

  it('propagates transaction rollback when replacement token insert fails', async () => {
    const { rawToken, tokenHash } = generateOpaqueToken();
    let rolledBack = false;

    const svc = createRefreshTokenService({
      accessTokenSvc,
      runInTransaction: async (fn) => {
        try {
          return await fn({} as DatabaseTransaction);
        } catch (err) {
          rolledBack = true;
          throw err;
        }
      },
      refreshTokenRepo: {
        findByTokenHash: async () => makeTokenRecord({ tokenHash }),
        consumeIfActive: async () => makeTokenRecord({ tokenHash, consumedAt: new Date() }),
        createToken: async () => {
          throw new Error('Simulated DB write failure');
        },
        linkReplacement: async () => undefined,
        revokeFamily: async () => 0,
        revokeBySessionIds: async () => 0,
      },
      sessionRepo: {
        create: async () => makeSession(),
        findById: async () => makeSession(),
        findActiveById: async () => makeSession(),
        touchLastUsed: async () => undefined,
        listActiveByUserId: async () => [],
        revokeById: async () => true,
        revokeAllForUser: async () => [],
      },
      userRepo: {
        findByNormalizedEmail: async () => null,
        findAuthoritativeContextById: async () => makeAuthUser(),
        updateLastLogin: async () => undefined,
        updatePasswordHash: async () => undefined,
      },
      securityEventRepo: { record: async () => undefined },
    });

    await assert.rejects(() => svc.rotateRefreshToken({ rawRefreshToken: rawToken }), /Simulated DB/);
    assert.equal(rolledBack, true);
  });
});

describe('Phase 3B.3 SessionService logout & ownership checks', () => {
  it('supports idempotent logout, logout-all, and session ownership enforcement', async () => {
    const { rawToken } = generateOpaqueToken();
    let revokedOnce = false;
    const events: string[] = [];
    const ownedSession: PersistedSession = {
      id: '22222222-2222-4222-8222-222222222222',
      userId: '11111111-1111-4111-8111-111111111111',
      status: 'ACTIVE',
      ipAddress: null,
      userAgent: null,
      createdAt: new Date(),
      lastUsedAt: new Date(),
      expiresAt: new Date(Date.now() + 86_400_000),
      revokedAt: null,
      revocationReason: null,
    };

    const svc = createSessionService({
      runInTransaction: async (fn) => fn({} as DatabaseTransaction),
      refreshTokenRepo: {
        createToken: async () => ({
          id: 'rt-1',
          sessionId: ownedSession.id,
          familyId: 'fam-1',
          tokenHash: 'h',
          issuedAt: new Date(),
          expiresAt: ownedSession.expiresAt,
          consumedAt: null,
          revokedAt: null,
          replacedByTokenId: null,
        }),
        findByTokenHash: async () => ({
          id: 'rt-1',
          sessionId: ownedSession.id,
          familyId: 'fam-1',
          tokenHash: 'h',
          issuedAt: new Date(),
          expiresAt: ownedSession.expiresAt,
          consumedAt: null,
          revokedAt: null,
          replacedByTokenId: null,
        }),
        consumeIfActive: async () => null,
        linkReplacement: async () => undefined,
        revokeFamily: async () => 0,
        revokeBySessionIds: async () => 1,
      },
      sessionRepo: {
        create: async () => ownedSession,
        findById: async (id) => (id === ownedSession.id ? ownedSession : null),
        findActiveById: async () => ownedSession,
        touchLastUsed: async () => undefined,
        listActiveByUserId: async () => [ownedSession],
        revokeById: async () => {
          if (!revokedOnce) {
            revokedOnce = true;
            return true;
          }
          return false;
        },
        revokeAllForUser: async () => ['sess-a', 'sess-b'],
      },
      securityEventRepo: {
        record: async (evt) => {
          events.push(evt.eventType);
        },
      },
    });

    await svc.logout({ rawRefreshToken: rawToken });
    await svc.logout({ rawRefreshToken: rawToken }); // repeated logout -> idempotent
    assert.deepEqual(events, ['LOGOUT']);

    const { revokedCount } = await svc.logoutAll({ userId: ownedSession.userId });
    assert.equal(revokedCount, 2);
    assert.deepEqual(events, ['LOGOUT', 'LOGOUT_ALL']);

    await assert.rejects(
      () =>
        svc.revokeIndividualSession({
          userId: 'other-user-id',
          sessionId: ownedSession.id,
        }),
      /Session not found/,
    );

    revokedOnce = false;
    await svc.revokeIndividualSession({
      userId: ownedSession.userId,
      sessionId: ownedSession.id,
    });
    assert.deepEqual(events, ['LOGOUT', 'LOGOUT_ALL', 'SESSION_REVOKED']);
  });
});

describe('Phase 3B.3 Validation, Cookies & Mounted App Verification', () => {
  it('validates login and sessionId schemas cleanly', () => {
    assert.throws(() => loginValidation.body.parse({ email: 'not-an-email', password: '' }));
    assert.throws(() => sessionIdParamValidation.params.parse({ sessionId: 'not-a-uuid' }));
    const ok = loginValidation.body.parse({ email: '  user@rollamo.com ', password: 'x' });
    assert.equal(ok.email, 'user@rollamo.com');
  });

  it('mounts authRoutes on main Express createApp() with Phase 3C protections enforced', async () => {
    const app = createApp();
    const meRes = await sendHttpRequest(app, 'GET', '/api/v1/auth/me');
    const refreshRes = await sendHttpRequest(app, 'POST', '/api/v1/auth/refresh', {
      headers: { Origin: 'http://localhost:5173' },
    });

    assert.equal(meRes.status, 401);
    assert.equal(refreshRes.status, 403);
  });

  it('sets HttpOnly refresh cookie and session-bound CSRF cookie without exposing refresh token in JSON', async () => {
    const controller = createAuthController({
      issueCsrf: (sid) => `csrf-nonce.${sid}`,
      getCookieConfig: () => ({
        cookieName: 'rollamo_rt',
        csrfCookieName: 'rollamo_csrf',
        secure: true,
        sameSite: 'lax',
        path: '/api/v1/auth',
      }),
      authSvc: {
        login: async () => ({
          accessToken: 'jwt-access-token',
          expiresInSeconds: 900,
          sessionId: 'sess-cookie-1',
          refreshToken: 'opaque-refresh-secret-value',
          refreshTokenExpiresAt: new Date(Date.now() + 86_400_000),
          user: makeAuthUser(),
        }),
        getCurrentUser: async () => makeAuthUser(),
      },
      refreshTokenSvc: {
        rotateRefreshToken: async () => ({
          accessToken: 'jwt-access-token-2',
          expiresInSeconds: 900,
          sessionId: 'sess-cookie-1',
          refreshToken: 'opaque-refresh-secret-value-2',
          refreshTokenExpiresAt: new Date(Date.now() + 86_400_000),
          user: makeAuthUser(),
        }),
      },
      sessionSvc: {
        logout: async () => undefined,
        logoutAll: async () => ({ revokedCount: 1 }),
        listUserSessions: async () => [],
        revokeIndividualSession: async () => undefined,
      },
    });

    const passThrough: express.RequestHandler = (_req, _res, next) => next();
    const testApp = express();
    testApp.use(express.json());
    testApp.use(cookieParser());
    testApp.use(
      '/api/v1/auth',
      createAuthRoutes({
        controller,
        requireAuth: passThrough,
        requireCsrf: passThrough,
        requireCsrfForLogout: passThrough,
        requireTrustedOriginForLogin: passThrough,
        loginRateLimiter: [passThrough],
        refreshRateLimiter: passThrough,
      }),
    );
    testApp.use(notFoundMiddleware);
    testApp.use(errorMiddleware);

    const loginRes = await sendHttpRequest(testApp, 'POST', '/api/v1/auth/login', {
      body: { email: 'operator@rollamo.com', password: 'Valid!Password123' },
    });
    assert.equal(loginRes.status, 200);
    assert.equal(loginRes.headers['cache-control'], 'no-store');
    assert.equal(loginRes.headers['x-csrf-token'], 'csrf-nonce.sess-cookie-1');

    const rawBody = JSON.stringify(loginRes.body);
    assert.equal(rawBody.includes('opaque-refresh-secret-value'), false);
    assert.equal(rawBody.includes('refreshToken'), false);
    assert.equal(rawBody.includes('passwordHash'), false);

    const setCookies = (loginRes.headers['set-cookie'] as string[] | undefined) ?? [];
    const rtCookie = setCookies.find((c) => c.startsWith('rollamo_rt=')) ?? '';
    const csrfCookie = setCookies.find((c) => c.startsWith('rollamo_csrf=')) ?? '';
    assert.ok(rtCookie.includes('rollamo_rt=opaque-refresh-secret-value'));
    assert.ok(rtCookie.includes('HttpOnly'));
    assert.ok(rtCookie.includes('Secure'));
    assert.ok(rtCookie.includes('Path=/api/v1/auth'));
    assert.ok(rtCookie.includes('SameSite=Lax'));
    assert.ok(csrfCookie.includes('rollamo_csrf=csrf-nonce.sess-cookie-1'));
    assert.equal(csrfCookie.includes('HttpOnly'), false);
    assert.ok(csrfCookie.includes('Path=/'));

    const logoutRes = await sendHttpRequest(testApp, 'POST', '/api/v1/auth/logout', {
      headers: { Cookie: 'rollamo_rt=opaque-refresh-secret-value' },
    });
    assert.equal(logoutRes.status, 200);
    const clearCookies = (logoutRes.headers['set-cookie'] as string[] | undefined) ?? [];
    const clearRt = clearCookies.find((c) => c.startsWith('rollamo_rt=')) ?? '';
    const clearCsrf = clearCookies.find((c) => c.startsWith('rollamo_csrf=')) ?? '';
    assert.ok(clearRt.includes('rollamo_rt=;'));
    assert.ok(clearRt.includes('Path=/api/v1/auth'));
    assert.ok(clearRt.includes('HttpOnly'));
    assert.ok(clearRt.includes('Secure'));
    assert.ok(clearCsrf.includes('rollamo_csrf=;'));
    assert.ok(clearCsrf.includes('Path=/'));
  });
});
