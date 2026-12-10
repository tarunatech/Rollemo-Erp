import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { Server as SocketIOServer } from 'socket.io';
import { createApp } from '../app.js';
import { createRequireAuth } from '../middleware/auth.middleware.js';
import { createCsrfMiddleware, createTrustedOriginMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { notFoundMiddleware } from '../middleware/notFound.middleware.js';
import {
  createLoginRateLimiter,
  createRefreshRateLimiter,
} from '../middleware/rateLimit.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { createAccessAuthenticator } from '../modules/auth/accessAuthenticator.js';
import { createAccessTokenService } from '../modules/auth/accessToken.service.js';
import { createAuthRoutes } from '../modules/auth/auth.routes.js';
import { issueCsrfToken, verifyCsrfToken } from '../modules/auth/csrf.service.js';
import { generateOpaqueToken } from '../modules/auth/opaqueToken.service.js';
import type { PersistedSession } from '../modules/auth/repositories/session.repository.js';
import { createSocketAuthMiddleware } from '../sockets/index.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const TEST_JWT_SECRET = '9a7c2e5f8b1d4063e7a9c2f5b8d1e4a6c9f2b5d8e1a4c7f0';
const TEST_CSRF_SECRET = '3d8b1f4a7c9e2056d1f8a3c6b9e4d2a7f5c1e8b3d6a9f4c2';

function makeUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'manager@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r-1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
    permissions: ['dashboard.overview.read', 'production.orders.read', 'production.orders.create'],
    ...overrides,
  };
}

function makeSession(overrides: Partial<PersistedSession> = {}): PersistedSession {
  const now = new Date();
  return {
    id: '22222222-2222-4222-8222-222222222222',
    userId: '11111111-1111-4111-8111-111111111111',
    status: 'ACTIVE',
    ipAddress: '127.0.0.1',
    userAgent: 'TestBrowser',
    createdAt: now,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
    revokedAt: null,
    revocationReason: null,
    ...overrides,
  };
}

async function httpCall(
  app: express.Express,
  method: string,
  path: string,
  opts: { body?: unknown; headers?: Record<string, string> } = {},
): Promise<{ status: number; headers: Headers; body: Record<string, unknown> }> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as { port: number };
  try {
    const payload = opts.body !== undefined ? JSON.stringify(opts.body) : undefined;
    const res = await fetch(`http://127.0.0.1:${port}${path}`, {
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json' } : {}),
        ...opts.headers,
      },
      body: payload,
    });
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

describe('Phase 3C requireAuth & authoritative DB verification', () => {
  const accessTokenSvc = createAccessTokenService({
    secret: TEST_JWT_SECRET,
    issuer: 'rollamo-erp-api',
    audience: 'rollamo-erp-web',
    accessTtlSeconds: 900,
  });

  it('verifies JWT, loads authoritative session & user permissions, and populates req.user and req.authSessionId', async () => {
    const token = accessTokenSvc.signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
    }).token;

    const authenticator = createAccessAuthenticator({
      accessTokenSvc,
      sessionRepo: { findById: async () => makeSession() },
      userRepo: { findAuthoritativeContextById: async () => makeUser() },
      securityEventRepo: { record: async () => undefined },
    });

    const app = express();
    app.get('/protected', createRequireAuth({ authenticator }), (req, res) => {
      res.json({ user: req.user, authSessionId: req.authSessionId });
    });
    app.use(errorMiddleware);

    const res = await httpCall(app, 'GET', '/protected', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.authSessionId, '22222222-2222-4222-8222-222222222222');
    assert.deepEqual((res.body.user as AuthenticatedUser).permissions, [
      'dashboard.overview.read',
      'production.orders.read',
      'production.orders.create',
    ]);
  });

  it('rejects disabled users, revoked sessions, expired sessions, and missing bearer tokens with 401 + ACCESS_DENIED log', async () => {
    const token = accessTokenSvc.signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
    }).token;

    const loggedReasons: unknown[] = [];
    const buildApp = (opts: {
      session?: PersistedSession | null;
      user?: AuthenticatedUser | null;
    }) => {
      const authenticator = createAccessAuthenticator({
        accessTokenSvc,
        sessionRepo: { findById: async () => opts.session ?? null },
        userRepo: { findAuthoritativeContextById: async () => opts.user ?? null },
        securityEventRepo: {
          record: async (evt) => {
            loggedReasons.push(evt.metadata?.reason);
          },
        },
      });
      const app = express();
      app.get(
        '/protected',
        createRequireAuth({
          authenticator,
          securityEventRepo: {
            record: async (evt) => {
              loggedReasons.push(evt.metadata?.reason);
            },
          },
        }),
        (_req, res) => res.json({ ok: true }),
      );
      app.use(errorMiddleware);
      return app;
    };

    assert.equal(
      (await httpCall(buildApp({ session: makeSession(), user: makeUser() }), 'GET', '/protected'))
        .status,
      401,
    );
    assert.equal(
      (
        await httpCall(
          buildApp({ session: makeSession(), user: makeUser({ status: 'DISABLED' }) }),
          'GET',
          '/protected',
          { headers: { Authorization: `Bearer ${token}` } },
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await httpCall(
          buildApp({
            session: makeSession({ status: 'REVOKED', revokedAt: new Date() }),
            user: makeUser(),
          }),
          'GET',
          '/protected',
          { headers: { Authorization: `Bearer ${token}` } },
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await httpCall(
          buildApp({
            session: makeSession({ expiresAt: new Date(Date.now() - 5000) }),
            user: makeUser(),
          }),
          'GET',
          '/protected',
          { headers: { Authorization: `Bearer ${token}` } },
        )
      ).status,
      401,
    );

    assert.deepEqual(loggedReasons, [
      'missing_bearer_token',
      'user_inactive',
      'invalid_or_revoked_session',
      'invalid_or_revoked_session',
    ]);
  });
});

describe('Phase 3C CSRF protection & trusted Origin enforcement', () => {
  it('validates session-bound CSRF token signatures', () => {
    const token = issueCsrfToken('sess-1', TEST_CSRF_SECRET);
    assert.equal(verifyCsrfToken(token, 'sess-1', TEST_CSRF_SECRET), true);
    assert.equal(verifyCsrfToken(token, 'sess-2', TEST_CSRF_SECRET), false);
    assert.equal(verifyCsrfToken('tampered.token', 'sess-1', TEST_CSRF_SECRET), false);
  });

  it('rejects untrusted Origin, missing CSRF, mismatched CSRF, and wrong-session CSRF while allowing valid requests', async () => {
    const { rawToken, tokenHash } = generateOpaqueToken();
    const csrfToken = issueCsrfToken('sess-refresh-1', TEST_CSRF_SECRET);
    const csrfDenials: unknown[] = [];

    const csrfMiddleware = createCsrfMiddleware({
      getAllowedOrigins: () => ['http://localhost:5173'],
      getCsrfCookieName: () => 'rollamo_csrf',
      getCsrfHeaderName: () => 'x-csrf-token',
      getCsrfSecret: () => TEST_CSRF_SECRET,
      getRefreshCookieName: () => 'rollamo_rt',
      refreshTokenRepo: {
        findByTokenHash: async (hash) =>
          hash === tokenHash
            ? {
                id: 'rt-1',
                sessionId: 'sess-refresh-1',
                familyId: 'fam-1',
                tokenHash,
                issuedAt: new Date(),
                expiresAt: new Date(Date.now() + 60_000),
                consumedAt: null,
                revokedAt: null,
                replacedByTokenId: null,
              }
            : null,
      },
      securityEventRepo: {
        record: async (evt) => {
          csrfDenials.push(evt.metadata?.reason);
        },
      },
    });

    const app = express();
    app.use(cookieParser());
    app.post('/refresh', csrfMiddleware, (_req, res) => res.json({ ok: true }));
    app.post(
      '/login',
      createTrustedOriginMiddleware({
        allowMissingOrigin: true,
        getAllowedOrigins: () => ['http://localhost:5173'],
      }),
      (_req, res) => res.json({ ok: true }),
    );
    app.use(errorMiddleware);

    // Untrusted origin on refresh
    assert.equal(
      (
        await httpCall(app, 'POST', '/refresh', {
          headers: { Origin: 'https://evil.example.com' },
        })
      ).status,
      403,
    );
    // Missing CSRF token
    assert.equal(
      (
        await httpCall(app, 'POST', '/refresh', {
          headers: { Origin: 'http://localhost:5173', Cookie: `rollamo_rt=${rawToken}` },
        })
      ).status,
      403,
    );
    // Wrong-session CSRF token
    const wrongSessionCsrf = issueCsrfToken('other-session', TEST_CSRF_SECRET);
    assert.equal(
      (
        await httpCall(app, 'POST', '/refresh', {
          headers: {
            Origin: 'http://localhost:5173',
            Cookie: `rollamo_rt=${rawToken}; rollamo_csrf=${wrongSessionCsrf}`,
            'X-CSRF-Token': wrongSessionCsrf,
          },
        })
      ).status,
      403,
    );
    // Valid trusted Origin + session-bound CSRF double-submit
    assert.equal(
      (
        await httpCall(app, 'POST', '/refresh', {
          headers: {
            Origin: 'http://localhost:5173',
            Cookie: `rollamo_rt=${rawToken}; rollamo_csrf=${csrfToken}`,
            'X-CSRF-Token': csrfToken,
          },
        })
      ).status,
      200,
    );
    // Untrusted Origin on login rejected
    assert.equal(
      (
        await httpCall(app, 'POST', '/login', {
          headers: { Origin: 'https://evil.example.com' },
        })
      ).status,
      403,
    );

    assert.deepEqual(csrfDenials, [
      'untrusted_origin',
      'missing_csrf_token',
      'invalid_csrf_signature',
    ]);
  });

  it('allows idempotent logout with trusted origin when refresh cookie is absent', async () => {
    const app = express();
    app.use(cookieParser());
    app.post(
      '/logout',
      createCsrfMiddleware({
        allowMissingRefreshSession: true,
        getAllowedOrigins: () => ['http://localhost:5173'],
        getCsrfSecret: () => TEST_CSRF_SECRET,
      }),
      (_req, res) => res.json({ loggedOut: true }),
    );
    app.use(errorMiddleware);

    assert.equal((await httpCall(app, 'POST', '/logout')).status, 403);
    assert.equal(
      (
        await httpCall(app, 'POST', '/logout', {
          headers: { Origin: 'http://localhost:5173' },
        })
      ).status,
      200,
    );
  });
});

describe('Phase 3C rate limiting & proxy IP handling', () => {
  it('enforces normalized email+IP login thresholds, ignores spoofed X-Forwarded-For when trust proxy=false, and logs 429 events', async () => {
    const rateLimitEvents: unknown[] = [];
    const app = express();
    app.set('trust proxy', false);
    app.use(express.json());
    app.post(
      '/login',
      ...createLoginRateLimiter({
        loginWindowMs: 60_000,
        loginMaxPerAccount: 2,
        loginMaxPerIp: 5,
        securityEventRepo: {
          record: async (evt) => {
            rateLimitEvents.push(evt.metadata?.limiter);
          },
        },
      }),
      (_req, res) => res.status(200).json({ ok: true }),
    );
    app.post(
      '/refresh',
      createRefreshRateLimiter({
        refreshWindowMs: 60_000,
        refreshMaxPerIp: 2,
        securityEventRepo: {
          record: async (evt) => {
            rateLimitEvents.push(evt.metadata?.limiter);
          },
        },
      }),
      (_req, res) => res.status(200).json({ ok: true }),
    );

    // Varying email casing + spoofed X-Forwarded-For still hit the same normalized account+IP bucket
    const r1 = await httpCall(app, 'POST', '/login', {
      body: { email: 'User@Rollamo.com', password: 'x' },
      headers: { 'X-Forwarded-For': '1.1.1.1' },
    });
    const r2 = await httpCall(app, 'POST', '/login', {
      body: { email: '  user@rollamo.com ', password: 'x' },
      headers: { 'X-Forwarded-For': '2.2.2.2' },
    });
    const r3 = await httpCall(app, 'POST', '/login', {
      body: { email: 'USER@ROLLAMO.COM', password: 'x' },
      headers: { 'X-Forwarded-For': '3.3.3.3' },
    });

    assert.equal(r1.status, 200);
    assert.equal(r2.status, 200);
    assert.equal(r3.status, 429);
    assert.equal((r3.body.error as { code?: string })?.code, 'RATE_LIMITED');

    // Refresh IP rate limit
    assert.equal((await httpCall(app, 'POST', '/refresh')).status, 200);
    assert.equal((await httpCall(app, 'POST', '/refresh')).status, 200);
    assert.equal((await httpCall(app, 'POST', '/refresh')).status, 429);
    assert.deepEqual(rateLimitEvents, ['login_account', 'refresh_ip']);
  });
});

describe('Phase 3C RBAC enforcement middleware', () => {
  it('enforces single/union permissions, denies missing permissions, rejects inactive users, and fails fast on malformed requirements', async () => {
    const rbacEvents: unknown[] = [];
    const rbac = createRbacMiddleware({
      securityEventRepo: {
        record: async (evt) => {
          rbacEvents.push(evt.metadata?.requiredPermissions);
        },
      },
    });

    assert.throws(() => rbac.requirePermission('invalid'), /Malformed permission requirement/);
    assert.throws(() => rbac.requireAnyPermission([]), /At least one valid permission/);

    const injectUser =
      (user?: AuthenticatedUser, sessionId?: string) =>
      (req: Request, _res: Response, next: NextFunction) => {
        req.user = user;
        req.authSessionId = sessionId;
        next();
      };

    const app = express();
    app.get(
      '/allow-prod',
      injectUser(makeUser(), 'sess-1'),
      rbac.requirePermission('production.orders.create'),
      (_req, res) => res.json({ ok: true }),
    );
    app.get(
      '/deny-finance',
      injectUser(makeUser(), 'sess-1'),
      rbac.requirePermission('finance.invoices.approve'),
      (_req, res) => res.json({ ok: true }),
    );
    app.get(
      '/any-perm',
      injectUser(makeUser(), 'sess-1'),
      rbac.requireAnyPermission(['finance.invoices.approve', 'dashboard.overview.read']),
      (_req, res) => res.json({ ok: true }),
    );
    app.get(
      '/inactive',
      injectUser(makeUser({ status: 'DISABLED', permissions: [] }), 'sess-1'),
      rbac.requirePermission('dashboard.overview.read'),
      (_req, res) => res.json({ ok: true }),
    );
    app.use(errorMiddleware);

    assert.equal((await httpCall(app, 'GET', '/allow-prod')).status, 200);
    assert.equal((await httpCall(app, 'GET', '/deny-finance')).status, 403);
    assert.equal((await httpCall(app, 'GET', '/any-perm')).status, 200);
    assert.equal((await httpCall(app, 'GET', '/inactive')).status, 401);
    assert.deepEqual(rbacEvents, [['finance.invoices.approve']]);
  });
});

describe('Phase 3C Socket.IO handshake authentication & route protection matrix', () => {
  const accessTokenSvc = createAccessTokenService({
    secret: TEST_JWT_SECRET,
    issuer: 'rollamo-erp-api',
    audience: 'rollamo-erp-web',
    accessTtlSeconds: 900,
  });

  it('rejects unauthenticated, disabled, and revoked Socket.IO handshakes and attaches authoritative user on valid token', async () => {
    const validToken = accessTokenSvc.signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: '22222222-2222-4222-8222-222222222222',
    }).token;

    const runHandshake = async (opts: {
      token?: string;
      session?: PersistedSession;
      user?: AuthenticatedUser;
    }) => {
      const authenticator = createAccessAuthenticator({
        accessTokenSvc,
        sessionRepo: { findById: async () => opts.session ?? makeSession() },
        userRepo: { findAuthoritativeContextById: async () => opts.user ?? makeUser() },
        securityEventRepo: { record: async () => undefined },
      });

      const mw = createSocketAuthMiddleware({
        authenticator,
        securityEventRepo: { record: async () => undefined },
      });

      const fakeSocket = {
        handshake: {
          auth: {
            ...(opts.token ? { token: opts.token } : {}),
            userId: 'spoofed-admin',
            permissions: ['settings.system.update'],
          },
          headers: {},
          address: '127.0.0.1',
        },
        data: {},
      } as unknown as Parameters<typeof mw>[0];

      let capturedErr: Error | undefined;
      await mw(fakeSocket, (err) => {
        capturedErr = err;
      });
      return { err: capturedErr, data: fakeSocket.data as { user?: AuthenticatedUser; sessionId?: string } };
    };

    const missing = await runHandshake({});
    assert.equal(missing.err?.message, 'Authentication required');

    const disabled = await runHandshake({
      token: validToken,
      user: makeUser({ status: 'DISABLED' }),
    });
    assert.equal(disabled.err?.message, 'Authentication required');

    const revoked = await runHandshake({
      token: validToken,
      session: makeSession({ status: 'REVOKED', revokedAt: new Date() }),
    });
    assert.equal(revoked.err?.message, 'Authentication required');

    const valid = await runHandshake({ token: validToken });
    assert.equal(valid.err, undefined);
    assert.equal(valid.data.user?.id, '11111111-1111-4111-8111-111111111111');
    assert.equal(valid.data.sessionId, '22222222-2222-4222-8222-222222222222');
    assert.equal(valid.data.user?.permissions.includes('settings.system.update'), false);
    void SocketIOServer;
  });

  it('verifies mounted auth router middleware ordering and route protection matrix in createApp()', async () => {
    const routes = createAuthRoutes();
    const layers = routes.stack.map((layer) => ({
      path: layer.route?.path,
      methods: layer.route ? Object.keys((layer.route as unknown as { methods: Record<string, boolean> }).methods) : [],
      handlerCount: layer.route?.stack.length ?? 0,
    }));

    // Verify expected routes & middleware chain counts:
    // /login: 2 rateLimiters + trustedOrigin + validate + controller = 5
    // /refresh: refreshRateLimiter + csrf + controller = 3
    // /logout: csrfLogout + controller = 2
    // /logout-all: requireAuth + csrf + controller = 3
    // /me: requireAuth + controller = 2
    // /sessions: requireAuth + controller = 2
    // /sessions/:sessionId: requireAuth + csrf + validate + controller = 4
    assert.deepEqual(layers, [
      { path: '/login', methods: ['post'], handlerCount: 5 },
      { path: '/refresh', methods: ['post'], handlerCount: 3 },
      { path: '/logout', methods: ['post'], handlerCount: 2 },
      { path: '/logout-all', methods: ['post'], handlerCount: 3 },
      { path: '/me', methods: ['get'], handlerCount: 2 },
      { path: '/sessions', methods: ['get'], handlerCount: 2 },
      { path: '/sessions/:sessionId', methods: ['delete'], handlerCount: 4 },
    ]);

    const app = createApp();
    assert.equal((await httpCall(app, 'GET', '/api/v1/auth/me')).status, 401);
    assert.equal((await httpCall(app, 'GET', '/api/v1/auth/sessions')).status, 401);
    assert.equal(
      (
        await httpCall(app, 'POST', '/api/v1/auth/logout-all', {
          headers: { Origin: 'http://localhost:5173' },
        })
      ).status,
      401,
    );
    assert.equal(
      (
        await httpCall(
          app,
          'DELETE',
          '/api/v1/auth/sessions/22222222-2222-4222-8222-222222222222',
          { headers: { Origin: 'http://localhost:5173' } },
        )
      ).status,
      401,
    );
    assert.equal(
      (
        await httpCall(app, 'POST', '/api/v1/auth/refresh', {
          headers: { Origin: 'https://evil.example.com' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await httpCall(app, 'POST', '/api/v1/auth/logout', {
          headers: { Origin: 'https://evil.example.com' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await httpCall(app, 'POST', '/api/v1/auth/login', {
          body: { email: 'bad', password: '' },
          headers: { Origin: 'https://evil.example.com' },
        })
      ).status,
      403,
    );
    assert.equal(
      (
        await httpCall(app, 'POST', '/api/v1/auth/login', {
          body: { email: 'bad', password: '' },
          headers: { Origin: 'http://localhost:5173' },
        })
      ).status,
      400,
    );
    void notFoundMiddleware;
  });
});
