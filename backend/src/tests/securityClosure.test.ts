import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import cookieParser from 'cookie-parser';
import express, { Router } from 'express';
import { resolveEffectivePermissions } from '../database/rbac.utils.js';
import { createRequireAuth } from '../middleware/auth.middleware.js';
import { createCsrfMiddleware, createTrustedOriginMiddleware } from '../middleware/csrf.middleware.js';
import { errorMiddleware } from '../middleware/error.middleware.js';
import { notFoundMiddleware } from '../middleware/notFound.middleware.js';
import {
  createLoginRateLimiter,
  createRefreshRateLimiter,
  getTrustedClientIp,
} from '../middleware/rateLimit.middleware.js';
import { createRbacMiddleware } from '../middleware/rbac.middleware.js';
import { createAccessAuthenticator } from '../modules/auth/accessAuthenticator.js';
import { createAccessTokenService } from '../modules/auth/accessToken.service.js';
import { createAuthController } from '../modules/auth/auth.controller.js';
import { createAuthRoutes } from '../modules/auth/auth.routes.js';
import { createAuthService } from '../modules/auth/auth.service.js';
import { issueCsrfToken, verifyCsrfToken } from '../modules/auth/csrf.service.js';
import { generateOpaqueToken, hashOpaqueToken } from '../modules/auth/opaqueToken.service.js';
import { createPasswordService } from '../modules/auth/password.service.js';
import { createRefreshTokenService } from '../modules/auth/refreshToken.service.js';
import type { PersistedRefreshToken } from '../modules/auth/repositories/refreshToken.repository.js';
import type { PersistedSession } from '../modules/auth/repositories/session.repository.js';
import type { AuthUserRecord } from '../modules/auth/repositories/user.repository.js';
import { createSessionService } from '../modules/auth/session.service.js';
import {
  disconnectSessionSockets,
  disconnectUserSockets,
  initSocketServer,
  type AuthenticatedSocketData,
} from '../sockets/index.js';
import type { AuthenticatedUser } from '../types/api.types.js';

const TEST_JWT_SECRET = '9a7c2e5f8b1d4063e7a9c2f5b8d1e4a6c9f2b5d8e1a4c7f0';
const TEST_CSRF_SECRET = '3d8b1f4a7c9e2056d1f8a3c6b9e4d2a7f5c1e8b3d6a9f4c2';

function makeUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'admin@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r-1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
    permissions: ['production.orders.read', 'production.orders.create'],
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
): Promise<{ status: number; headers: Headers; setCookies: string[]; body: Record<string, unknown> }> {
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
    const setCookies =
      typeof (res.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === 'function'
        ? (res.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : [];
    return {
      status: res.status,
      headers: res.headers,
      setCookies,
      body: text ? (JSON.parse(text) as Record<string, unknown>) : {},
    };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

function parseSetCookieMap(setCookies: string[]): Record<string, { value: string; raw: string }> {
  const result: Record<string, { value: string; raw: string }> = {};
  for (const raw of setCookies) {
    const firstPart = raw.split(';')[0] ?? '';
    const eqIdx = firstPart.indexOf('=');
    if (eqIdx > 0) {
      const name = firstPart.slice(0, eqIdx).trim();
      const value = decodeURIComponent(firstPart.slice(eqIdx + 1).trim());
      result[name] = { value, raw };
    }
  }
  return result;
}

/**
 * Minimal Engine.IO v4 HTTP long-polling handshake helper to test real Socket.IO server middleware,
 * room membership, and server-initiated session/user disconnection without external client packages.
 */
async function connectSocketViaEioPolling(
  baseUrl: string,
  token?: string,
  extraAuth: Record<string, unknown> = {},
): Promise<{
  connected: boolean;
  sid: string;
  connectPayload: string;
  pollNext: () => Promise<string>;
}> {
  const openRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  const openText = await openRes.text();
  const openJson = JSON.parse(openText.slice(1)) as { sid: string };
  const sid = openJson.sid;

  const authPayload = token !== undefined ? { token, ...extraAuth } : { ...extraAuth };
  const postRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
    body: `40${JSON.stringify(authPayload)}`,
  });
  assert.equal(postRes.status, 200);

  const pollNext = async (): Promise<string> => {
    const pollRes = await fetch(
      `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
    );
    return pollRes.text();
  };

  const packet = await pollNext();
  const connected = packet.startsWith('40');
  return { connected, sid, connectPayload: packet, pollNext };
}

describe('Phase 3C.1 CSRF security closure', () => {
  const sessionId = '22222222-2222-4222-8222-222222222222';
  const otherSessionId = '33333333-3333-4333-8333-333333333333';
  const { rawToken: rawRefresh, tokenHash: refreshHash } = generateOpaqueToken();
  const { rawToken: expiredRefresh, tokenHash: expiredRefreshHash } = generateOpaqueToken();

  function buildCsrfTestApp(options: { onLogoutCalled?: () => void } = {}) {
    const recordedEvents: Array<{ metadata?: Record<string, unknown> }> = [];
    const csrfMiddleware = createCsrfMiddleware({
      allowMissingRefreshSession: false,
      refreshTokenRepo: {
        findByTokenHash: async (hash: string) =>
          hash === refreshHash ? ({ sessionId } as PersistedRefreshToken) : null,
      },
      securityEventRepo: {
        record: async (input) => {
          recordedEvents.push({ metadata: input.metadata as Record<string, unknown> });
        },
      },
      getAllowedOrigins: () => ['http://localhost:5173'],
      getCsrfSecret: () => TEST_CSRF_SECRET,
    });

    const logoutCsrfMiddleware = createCsrfMiddleware({
      allowMissingRefreshSession: true,
      refreshTokenRepo: {
        findByTokenHash: async (hash: string) => {
          if (hash === refreshHash) return { sessionId } as PersistedRefreshToken;
          if (hash === expiredRefreshHash) {
            return {
              sessionId: '44444444-4444-4444-8444-444444444444',
            } as PersistedRefreshToken;
          }
          return null;
        },
      },
      securityEventRepo: {
        record: async (input) => {
          recordedEvents.push({ metadata: input.metadata as Record<string, unknown> });
        },
      },
      getAllowedOrigins: () => ['http://localhost:5173'],
      getCsrfSecret: () => TEST_CSRF_SECRET,
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    app.post('/refresh', csrfMiddleware, (_req, res) => res.status(200).json({ ok: true }));
    app.post('/logout', logoutCsrfMiddleware, (_req, res) => {
      options.onLogoutCalled?.();
      res.status(200).json({ loggedOut: true });
    });
    app.use(errorMiddleware);

    return { app, recordedEvents };
  }

  it('rejects missing cookie, missing header, mismatch, invalid HMAC, and cross-session CSRF tokens with 403', async () => {
    const { app } = buildCsrfTestApp();
    const validToken = issueCsrfToken(sessionId, TEST_CSRF_SECRET);
    const otherSessionToken = issueCsrfToken(otherSessionId, TEST_CSRF_SECRET);
    const badHmac = `${validToken.split('.')[0]}.${'0'.repeat(64)}`;

    // 1. Missing CSRF cookie
    const missingCookie = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rawRefresh}`,
        'X-CSRF-Token': validToken,
      },
    });
    assert.equal(missingCookie.status, 403);

    // 2. Missing X-CSRF-Token header
    const missingHeader = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${validToken}`,
      },
    });
    assert.equal(missingHeader.status, 403);

    // 3. Cookie / header mismatch
    const mismatch = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${validToken}`,
        'X-CSRF-Token': issueCsrfToken(sessionId, TEST_CSRF_SECRET),
      },
    });
    assert.equal(mismatch.status, 403);

    // 4. Invalid HMAC signature
    const invalidSig = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${badHmac}`,
        'X-CSRF-Token': badHmac,
      },
    });
    assert.equal(invalidSig.status, 403);

    // 5. Token bound to another session
    const wrongSession = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${otherSessionToken}`,
        'X-CSRF-Token': otherSessionToken,
      },
    });
    assert.equal(wrongSession.status, 403);
  });

  it('validates untrusted Origin, Referer fallback, invalid Referer, and cross-origin logout', async () => {
    const { app } = buildCsrfTestApp();
    const validToken = issueCsrfToken(sessionId, TEST_CSRF_SECRET);

    // Untrusted Origin
    const badOrigin = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Origin: 'https://evil.example',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${validToken}`,
        'X-CSRF-Token': validToken,
      },
    });
    assert.equal(badOrigin.status, 403);

    // Missing Origin + valid Referer fallback -> 200
    const refererOk = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Referer: 'http://localhost:5173/dashboard/production',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${validToken}`,
        'X-CSRF-Token': validToken,
      },
    });
    assert.equal(refererOk.status, 200);

    // Missing Origin + invalid Referer -> 403
    const refererBad = await httpCall(app, 'POST', '/refresh', {
      headers: {
        Referer: 'https://attacker.example/form.html',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${validToken}`,
        'X-CSRF-Token': validToken,
      },
    });
    assert.equal(refererBad.status, 403);

    // Cross-origin logout attempt even without refresh cookie -> 403
    const crossOriginLogout = await httpCall(app, 'POST', '/logout', {
      headers: {
        Origin: 'https://evil.example',
      },
    });
    assert.equal(crossOriginLogout.status, 403);
  });

  it('handles logout CSRF across missing, partial/invalid CSRF, expired RT, and valid RT with invalid CSRF', async () => {
    let logoutCalls = 0;
    const { app } = buildCsrfTestApp({
      onLogoutCalled: () => {
        logoutCalls += 1;
      },
    });

    // Missing refresh cookie & missing CSRF tokens with trusted Origin -> 200 idempotent clear
    const bareLogout = await httpCall(app, 'POST', '/logout', {
      headers: { Origin: 'http://localhost:5173' },
    });
    assert.equal(bareLogout.status, 200);
    assert.equal(logoutCalls, 1);

    // Missing refresh cookie, but supplied mismatched/partial CSRF -> 403 (regression check)
    const partialCsrfLogout = await httpCall(app, 'POST', '/logout', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_csrf=${issueCsrfToken(sessionId, TEST_CSRF_SECRET)}`,
        'X-CSRF-Token': 'tampered-header',
      },
    });
    assert.equal(partialCsrfLogout.status, 403);

    // Expired refresh cookie present in DB + invalid CSRF -> 403
    const wrongForExpired = issueCsrfToken(sessionId, TEST_CSRF_SECRET);
    const expiredRtInvalidCsrf = await httpCall(app, 'POST', '/logout', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${expiredRefresh}; rollamo_csrf=${wrongForExpired}`,
        'X-CSRF-Token': wrongForExpired,
      },
    });
    assert.equal(expiredRtInvalidCsrf.status, 403);

    // Valid active refresh cookie present + invalid CSRF -> 403 (and handler NOT invoked)
    const wrongForActive = issueCsrfToken(otherSessionId, TEST_CSRF_SECRET);
    const validRtInvalidCsrf = await httpCall(app, 'POST', '/logout', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rawRefresh}; rollamo_csrf=${wrongForActive}`,
        'X-CSRF-Token': wrongForActive,
      },
    });
    assert.equal(validRtInvalidCsrf.status, 403);
    assert.equal(logoutCalls, 1);
  });
});

describe('Phase 3C.1 rate-limit closure', () => {
  it('enforces login IP limit, IP+normalized-email limit across case/whitespace, and Retry-After header', async () => {
    const events: string[] = [];
    const loginLimiter = createLoginRateLimiter({
      loginWindowMs: 60_000,
      loginMaxPerIp: 5,
      loginMaxPerAccount: 3,
      securityEventRepo: {
        record: async (evt) => {
          events.push(String((evt.metadata as { limiter?: string }).limiter));
        },
      },
    });

    const app = express();
    app.set('trust proxy', false);
    app.use(express.json());
    app.post('/login', ...loginLimiter, (_req, res) => res.status(200).json({ ok: true }));

    // Account limit (3): vary case & whitespace for the same account -> 4th returns 429
    const variants = [
      'Manager@Rollamo.com',
      '  manager@rollamo.com ',
      'MANAGER@ROLLAMO.COM',
      'manager@rollamo.com',
    ];
    for (let i = 0; i < 3; i += 1) {
      const ok = await httpCall(app, 'POST', '/login', {
        body: { email: variants[i], password: 'x' },
      });
      assert.equal(ok.status, 200);
    }
    const acctBlocked = await httpCall(app, 'POST', '/login', {
      body: { email: variants[3], password: 'x' },
    });
    assert.equal(acctBlocked.status, 429);
    assert.equal((acctBlocked.body as { error: { code: string } }).error.code, 'RATE_LIMITED');
    assert.equal(acctBlocked.headers.get('retry-after'), '60');
    assert.ok(events.includes('login_account'));

    // Different account from same IP hits IP limit (max 5 total, already 4 counted above -> 5th allowed, 6th blocked)
    const fifth = await httpCall(app, 'POST', '/login', {
      body: { email: 'other1@rollamo.com', password: 'x' },
    });
    assert.equal(fifth.status, 200);

    // Spoofed X-Forwarded-For with trust proxy=false STILL hits login_ip limit on 6th request
    const ipBlocked = await httpCall(app, 'POST', '/login', {
      headers: { 'X-Forwarded-For': '203.0.113.99' },
      body: { email: 'other2@rollamo.com', password: 'x' },
    });
    assert.equal(ipBlocked.status, 429);
    assert.equal(ipBlocked.headers.get('retry-after'), '60');
    assert.ok(events.includes('login_ip'));
  });

  it('enforces refresh IP limit, explicit trust proxy=1 IP resolution, and IPv6 prefix normalization', async () => {
    const refreshLimiter = createRefreshRateLimiter({
      refreshWindowMs: 30_000,
      refreshMaxPerIp: 2,
      securityEventRepo: { record: async () => {} },
    });

    const app = express();
    app.set('trust proxy', 1);
    app.post('/refresh', refreshLimiter, (_req, res) => res.status(200).json({ ok: true }));

    // Client A (198.51.100.10): 2 allowed, 3rd returns 429
    assert.equal(
      (await httpCall(app, 'POST', '/refresh', { headers: { 'X-Forwarded-For': '198.51.100.10' } })).status,
      200,
    );
    assert.equal(
      (await httpCall(app, 'POST', '/refresh', { headers: { 'X-Forwarded-For': '198.51.100.10' } })).status,
      200,
    );
    const thirdClientA = await httpCall(app, 'POST', '/refresh', {
      headers: { 'X-Forwarded-For': '198.51.100.10' },
    });
    assert.equal(thirdClientA.status, 429);
    assert.equal(thirdClientA.headers.get('retry-after'), '30');

    // Client B (198.51.100.20) resolves separately when trust proxy=1 -> 200
    assert.equal(
      (await httpCall(app, 'POST', '/refresh', { headers: { 'X-Forwarded-For': '198.51.100.20' } })).status,
      200,
    );

    // IPv6 addresses sharing the same /56 subnet normalize to the same rate-limit key
    const v6a = getTrustedClientIp({ ip: '2001:db8:abcd:1001::1' } as express.Request);
    const v6b = getTrustedClientIp({ ip: '2001:db8:abcd:1099::99' } as express.Request);
    assert.equal(v6a, v6b);
  });
});

describe('Phase 3C.1 RBAC enforcement closure', () => {
  it('computes union & deduplicated effective permissions and denies without implicit SUPER_ADMIN bypass', async () => {
    const union = resolveEffectivePermissions({
      userStatus: 'ACTIVE',
      assignedRoles: [
        {
          roleId: 'r1',
          roleCode: 'PRODUCTION_MANAGER',
          roleIsActive: true,
          permissions: [
            { key: 'dashboard.overview.read', isActive: true },
            { key: 'production.orders.read', isActive: true },
          ],
        },
        {
          roleId: 'r2',
          roleCode: 'QUALITY_MANAGER',
          roleIsActive: true,
          permissions: [
            { key: 'dashboard.overview.read', isActive: true },
            { key: 'quality.inspections.approve', isActive: true },
          ],
        },
      ],
    });
    assert.deepEqual(union, [
      'dashboard.overview.read',
      'production.orders.read',
      'quality.inspections.approve',
    ]);

    const accessTokenSvc = createAccessTokenService({
      secret: TEST_JWT_SECRET,
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      accessTtlSeconds: 900,
    });
    const session = makeSession();

    // Token signed with authoritative DB context lacking admin.roles.manage
    let userStatus: 'ACTIVE' | 'DISABLED' = 'ACTIVE';
    let sessionStatus: 'ACTIVE' | 'REVOKED' = 'ACTIVE';
    const authenticator = createAccessAuthenticator({
      accessTokenSvc,
      sessionRepo: {
        findById: async () => ({ ...session, status: sessionStatus }),
      },
      userRepo: {
        findAuthoritativeContextById: async () =>
          makeUser({
            email: 'superadmin@rollamo.com',
            status: userStatus,
            roles: [],
            permissions: union,
          }),
      },
      securityEventRepo: { record: async () => {} },
    });

    const requireAuth = createRequireAuth({
      authenticator,
      securityEventRepo: { record: async () => {} },
    });
    const rbac = createRbacMiddleware({
      securityEventRepo: { record: async () => {} },
    });

    const app = express();
    app.use(express.json());
    app.get('/single', requireAuth, rbac.requirePermission('production.orders.read'), (_req, res) =>
      res.status(200).json({ ok: true }),
    );
    app.post('/admin', requireAuth, rbac.requirePermission('admin.roles.manage'), (_req, res) =>
      res.status(200).json({ ok: true }),
    );
    app.get('/no-auth-rbac', rbac.requirePermission('dashboard.overview.read'), (_req, res) =>
      res.status(200).json({ ok: true }),
    );
    app.use(errorMiddleware);

    const token = accessTokenSvc.signAccessToken({
      userId: '11111111-1111-4111-8111-111111111111',
      sessionId: session.id,
    }).token;

    // Valid single permission granted via role union -> 200
    assert.equal(
      (await httpCall(app, 'GET', '/single', { headers: { Authorization: `Bearer ${token}` } })).status,
      200,
    );

    // Missing permission returns 403 even if email looks privileged & body injects SUPER_ADMIN claims
    const adminAttempt = await httpCall(app, 'POST', '/admin', {
      headers: { Authorization: `Bearer ${token}` },
      body: { roles: ['SUPER_ADMIN'], permissions: ['admin.roles.manage'] },
    });
    assert.equal(adminAttempt.status, 403);

    // Missing req.user context directly hitting RBAC returns 401
    assert.equal((await httpCall(app, 'GET', '/no-auth-rbac')).status, 401);

    // Revoked session -> 401
    sessionStatus = 'REVOKED';
    assert.equal(
      (await httpCall(app, 'GET', '/single', { headers: { Authorization: `Bearer ${token}` } })).status,
      401,
    );

    // Disabled user -> 401
    sessionStatus = 'ACTIVE';
    userStatus = 'DISABLED';
    assert.equal(
      (await httpCall(app, 'GET', '/single', { headers: { Authorization: `Bearer ${token}` } })).status,
      401,
    );

    // Fast startup validation errors for empty and malformed permission requirements
    assert.throws(() => rbac.requireAnyPermission([]));
    assert.throws(() => rbac.requireAllPermissions([]));
    assert.throws(() => rbac.requirePermission('invalid'));
    assert.throws(() => rbac.requirePermission('UpperCase.res.read'));
  });
});

describe('Phase 3C.1 Socket.IO lifecycle, rooms, and DB-authoritative revocation', () => {
  it('verifies handshake rejection/acceptance, room membership, and real disconnection on session/user revocation', async () => {
    const accessTokenSvc = createAccessTokenService({
      secret: TEST_JWT_SECRET,
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      accessTtlSeconds: 900,
    });
    const expiredSvc = createAccessTokenService({
      secret: TEST_JWT_SECRET,
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      accessTtlSeconds: -10,
    });

    const userId = '11111111-1111-4111-8111-111111111111';
    const sessionA = '22222222-2222-4222-8222-222222222222';
    const sessionB = '33333333-3333-4333-8333-333333333333';
    const sessions = new Map<string, PersistedSession>([
      [sessionA, makeSession({ id: sessionA, userId })],
      [sessionB, makeSession({ id: sessionB, userId })],
    ]);
    let userStatus: 'ACTIVE' | 'DISABLED' = 'ACTIVE';

    const authenticator = createAccessAuthenticator({
      accessTokenSvc,
      sessionRepo: { findById: async (id) => sessions.get(id) ?? null },
      userRepo: {
        findAuthoritativeContextById: async () =>
          makeUser({ id: userId, status: userStatus, permissions: ['dashboard.overview.read'] }),
      },
      securityEventRepo: { record: async () => {} },
    });

    const httpServer = http.createServer();
    const io = initSocketServer(httpServer, {
      authenticator,
      securityEventRepo: { record: async () => {} },
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = httpServer.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      // Missing token -> rejected (44 packet from Engine.IO)
      const missingRes = await connectSocketViaEioPolling(baseUrl);
      assert.equal(missingRes.connected, false);

      // Malformed token -> rejected
      const malformedRes = await connectSocketViaEioPolling(baseUrl, 'not.a.jwt');
      assert.equal(malformedRes.connected, false);

      // Expired token -> rejected
      const expiredToken = expiredSvc.signAccessToken({ userId, sessionId: sessionA }).token;
      const expiredRes = await connectSocketViaEioPolling(baseUrl, expiredToken);
      assert.equal(expiredRes.connected, false);

      // Valid token for sessionA + spoofed client claims -> accepted with authoritative context
      const tokenA = accessTokenSvc.signAccessToken({ userId, sessionId: sessionA }).token;
      const tokenB = accessTokenSvc.signAccessToken({ userId, sessionId: sessionB }).token;
      const connA = await connectSocketViaEioPolling(baseUrl, tokenA, {
        userId: '99999999-9999-4999-8999-999999999999',
        roles: ['SUPER_ADMIN'],
        permissions: ['*'],
      });
      const connB = await connectSocketViaEioPolling(baseUrl, tokenB);
      assert.equal(connA.connected, true);
      assert.equal(connB.connected, true);

      // Wait one tick for async connection room join handler to settle
      await new Promise((r) => setTimeout(r, 40));

      const sockets = await io.fetchSockets();
      assert.equal(sockets.length, 2);
      for (const s of sockets) {
        const data = s.data as AuthenticatedSocketData;
        assert.equal(data.user?.id, userId);
        assert.deepEqual(data.user?.permissions, ['dashboard.overview.read']);
        assert.ok(s.rooms.has(`user:${userId}`));
        assert.ok(s.rooms.has(`session:${data.sessionId}`));
      }

      // Disconnect ONLY sessionA; sessionB stays connected
      disconnectSessionSockets(sessionA);
      await new Promise((r) => setTimeout(r, 40));
      const remainingAfterA = await io.fetchSockets();
      assert.equal(remainingAfterA.length, 1);
      assert.equal((remainingAfterA[0]?.data as AuthenticatedSocketData).sessionId, sessionB);

      // Revoked session cannot connect on new handshake
      sessions.set(sessionA, makeSession({ id: sessionA, userId, status: 'REVOKED' }));
      const revokedConn = await connectSocketViaEioPolling(baseUrl, tokenA);
      assert.equal(revokedConn.connected, false);

      // Disconnect all user sockets -> 0 sockets remain
      disconnectUserSockets(userId);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal((await io.fetchSockets()).length, 0);

      // Disabled user -> handshake rejected
      userStatus = 'DISABLED';
      const disabledConn = await connectSocketViaEioPolling(baseUrl, tokenB);
      assert.equal(disabledConn.connected, false);
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    }
  });

  it('keeps DB revocation authoritative when socket disconnection throws', async () => {
    const userId = '11111111-1111-4111-8111-111111111111';
    const sessionA = makeSession({ id: '22222222-2222-4222-8222-222222222222', userId });
    const sessionStore = new Map<string, PersistedSession>([[sessionA.id, { ...sessionA }]]);

    const svc = createSessionService({
      sessionRepo: {
        create: async () => sessionA,
        findById: async (id) => sessionStore.get(id) ?? null,
        findActiveById: async (id, now) => {
          const s = sessionStore.get(id);
          return s && s.status === 'ACTIVE' && s.expiresAt > now ? s : null;
        },
        listActiveByUserId: async (uid, now) =>
          Array.from(sessionStore.values()).filter(
            (s) => s.userId === uid && s.status === 'ACTIVE' && s.expiresAt > now,
          ),
        touchLastUsed: async () => {},
        revokeById: async ({ sessionId, userId: uid, reason, revokedAt }) => {
          const existing = sessionStore.get(sessionId);
          if (!existing || existing.userId !== uid || existing.status !== 'ACTIVE') return false;
          existing.status = 'REVOKED';
          existing.revocationReason = reason;
          existing.revokedAt = revokedAt ?? new Date();
          return true;
        },
        revokeAllForUser: async ({ userId: uid, reason, revokedAt }) => {
          const ids: string[] = [];
          for (const s of sessionStore.values()) {
            if (s.userId === uid && s.status === 'ACTIVE') {
              s.status = 'REVOKED';
              s.revocationReason = reason;
              s.revokedAt = revokedAt ?? new Date();
              ids.push(s.id);
            }
          }
          return ids;
        },
      },
      refreshTokenRepo: {
        createToken: async () => {
          throw new Error('unused');
        },
        findByTokenHash: async () => null,
        consumeIfActive: async () => null,
        linkReplacement: async () => {},
        revokeFamily: async () => 0,
        revokeBySessionIds: async () => 0,
      },
      securityEventRepo: { record: async () => {} },
      runInTransaction: async (fn) => fn({} as never),
      disconnectSession: () => {
        throw new Error('Redis socket adapter offline');
      },
      disconnectUser: () => {
        throw new Error('Redis socket adapter offline');
      },
    });

    // Revoke individual session succeeds despite disconnect throwing
    await svc.revokeIndividualSession({ userId, sessionId: sessionA.id });
    assert.equal(sessionStore.get(sessionA.id)?.status, 'REVOKED');

    // Reset and test logoutAll when disconnectUser throws
    sessionStore.set(sessionA.id, makeSession({ id: sessionA.id, userId, status: 'ACTIVE' }));
    const res = await svc.logoutAll({ userId });
    assert.equal(res.revokedCount, 1);
    assert.equal(sessionStore.get(sessionA.id)?.status, 'REVOKED');
  });
});

describe('Phase 3C.1 mounted /api/v1/auth route integration', () => {
  it('enforces full login -> me -> sessions -> refresh -> revokeSession -> logout -> logoutAll security lifecycle', async () => {
    const pwdSvc = createPasswordService({
      argon2: {
        memoryCost: 16_384,
        timeCost: 2,
        parallelism: 1,
      },
    });
    const passwordHash = await pwdSvc.hashPassword('StrongErpPass!2026');
    const accessTokenSvc = createAccessTokenService({
      secret: TEST_JWT_SECRET,
      issuer: 'rollamo-erp-api',
      audience: 'rollamo-erp-web',
      accessTtlSeconds: 900,
    });

    const userId = '11111111-1111-4111-8111-111111111111';
    const otherSessionId = '99999999-9999-4999-8999-999999999999';
    const authUser: AuthUserRecord = {
      id: userId,
      email: 'admin@rollamo.com',
      passwordHash,
      status: 'ACTIVE',
      lastLoginAt: null,
      passwordChangedAt: null,
      createdAt: new Date(),
      updatedAt: new Date(),
    };

    const sessions = new Map<string, PersistedSession>([
      [
        otherSessionId,
        makeSession({
          id: otherSessionId,
          userId: '88888888-8888-4888-8888-888888888888',
        }),
      ],
    ]);
    const tokensByHash = new Map<string, PersistedRefreshToken>();

    const sessionRepo = {
      create: async (input: {
        userId: string;
        ipAddress?: string | null;
        userAgent?: string | null;
        expiresAt: Date;
      }): Promise<PersistedSession> => {
        const s: PersistedSession = {
          id: crypto.randomUUID(),
          userId: input.userId,
          status: 'ACTIVE',
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          createdAt: new Date(),
          lastUsedAt: new Date(),
          expiresAt: input.expiresAt,
          revokedAt: null,
          revocationReason: null,
        };
        sessions.set(s.id, s);
        return s;
      },
      findById: async (id: string) => sessions.get(id) ?? null,
      findActiveById: async (id: string, now: Date) => {
        const s = sessions.get(id);
        return s && s.status === 'ACTIVE' && s.expiresAt > now ? s : null;
      },
      listActiveByUserId: async (uid: string, now: Date) =>
        Array.from(sessions.values()).filter(
          (s) => s.userId === uid && s.status === 'ACTIVE' && s.expiresAt > now,
        ),
      touchLastUsed: async () => {},
      revokeById: async ({
        sessionId: sid,
        userId: uid,
        reason,
        revokedAt,
      }: {
        sessionId: string;
        userId?: string;
        reason: string;
        revokedAt: Date;
      }) => {
        const s = sessions.get(sid);
        if (!s || (uid && s.userId !== uid) || s.status !== 'ACTIVE') return false;
        s.status = 'REVOKED';
        s.revocationReason = reason;
        s.revokedAt = revokedAt;
        return true;
      },
      revokeAllForUser: async ({
        userId: uid,
        reason,
        revokedAt,
      }: {
        userId: string;
        reason: string;
        revokedAt: Date;
      }) => {
        const ids: string[] = [];
        for (const s of sessions.values()) {
          if (s.userId === uid && s.status === 'ACTIVE') {
            s.status = 'REVOKED';
            s.revocationReason = reason;
            s.revokedAt = revokedAt;
            ids.push(s.id);
          }
        }
        return ids;
      },
    };

    const refreshTokenRepo = {
      createToken: async (input: {
        sessionId: string;
        familyId: string;
        tokenHash: string;
        expiresAt: Date;
        sessionExpiresAt: Date;
      }): Promise<PersistedRefreshToken> => {
        const clamped =
          input.expiresAt.getTime() > input.sessionExpiresAt.getTime()
            ? input.sessionExpiresAt
            : input.expiresAt;
        const rec: PersistedRefreshToken = {
          id: crypto.randomUUID(),
          sessionId: input.sessionId,
          familyId: input.familyId,
          tokenHash: input.tokenHash,
          issuedAt: new Date(),
          expiresAt: clamped,
          consumedAt: null,
          revokedAt: null,
          replacedByTokenId: null,
        };
        tokensByHash.set(rec.tokenHash, rec);
        return rec;
      },
      findByTokenHash: async (hash: string) => tokensByHash.get(hash) ?? null,
      consumeIfActive: async (id: string, consumedAt: Date) => {
        for (const t of tokensByHash.values()) {
          if (t.id === id && !t.consumedAt && !t.revokedAt) {
            t.consumedAt = consumedAt;
            return t;
          }
        }
        return null;
      },
      linkReplacement: async (id: string, replacementId: string) => {
        for (const t of tokensByHash.values()) {
          if (t.id === id) t.replacedByTokenId = replacementId;
        }
      },
      revokeFamily: async (familyId: string, revokedAt: Date) => {
        let count = 0;
        for (const t of tokensByHash.values()) {
          if (t.familyId === familyId && !t.revokedAt) {
            t.revokedAt = revokedAt;
            count += 1;
          }
        }
        return count;
      },
      revokeBySessionIds: async (sessionIds: readonly string[], revokedAt: Date) => {
        let count = 0;
        for (const t of tokensByHash.values()) {
          if (sessionIds.includes(t.sessionId) && !t.revokedAt) {
            t.revokedAt = revokedAt;
            count += 1;
          }
        }
        return count;
      },
    };

    const userRepo = {
      findByNormalizedEmail: async (email: string) =>
        email.trim().toLowerCase() === authUser.email ? authUser : null,
      findAuthoritativeContextById: async (id: string) =>
        id === userId ? makeUser({ id: userId, permissions: ['dashboard.overview.read'] }) : null,
      updateLastLogin: async () => {},
      updatePasswordHash: async () => {},
    };
    const securityEventRepo = { record: async () => {} };
    const runInTransaction = async <T>(fn: (tx: never) => Promise<T>) => fn({} as never);

    const sessionSvc = createSessionService({
      sessionRepo,
      refreshTokenRepo,
      securityEventRepo,
      runInTransaction,
      getRefreshTtlDays: () => 7,
    });
    const refreshTokenSvc = createRefreshTokenService({
      refreshTokenRepo,
      sessionRepo,
      userRepo,
      securityEventRepo,
      accessTokenSvc,
      runInTransaction,
      getRefreshTtlDays: () => 7,
    });
    const authSvc = createAuthService({
      userRepo,
      passwordSvc: pwdSvc,
      accessTokenSvc,
      sessionSvc,
      refreshTokenSvc,
      securityEventRepo,
      runInTransaction,
    });
    const controller = createAuthController({
      authSvc,
      refreshTokenSvc,
      sessionSvc,
      issueCsrf: (sid) => issueCsrfToken(sid, TEST_CSRF_SECRET),
      getCookieConfig: () => ({
        cookieName: 'rollamo_rt',
        csrfCookieName: 'rollamo_csrf',
        secure: false,
        sameSite: 'lax',
        path: '/api/v1/auth',
      }),
    });

    const authenticator = createAccessAuthenticator({
      accessTokenSvc,
      sessionRepo,
      userRepo,
      securityEventRepo,
    });
    const requireAuth = createRequireAuth({ authenticator, securityEventRepo });
    const requireCsrf = createCsrfMiddleware({
      allowMissingRefreshSession: false,
      refreshTokenRepo,
      securityEventRepo,
      getAllowedOrigins: () => ['http://localhost:5173'],
      getCsrfSecret: () => TEST_CSRF_SECRET,
    });
    const requireCsrfForLogout = createCsrfMiddleware({
      allowMissingRefreshSession: true,
      refreshTokenRepo,
      securityEventRepo,
      getAllowedOrigins: () => ['http://localhost:5173'],
      getCsrfSecret: () => TEST_CSRF_SECRET,
    });
    const requireTrustedOriginForLogin = createTrustedOriginMiddleware({
      allowMissingOrigin: true,
      securityEventRepo,
      getAllowedOrigins: () => ['http://localhost:5173'],
    });

    const authRouter = createAuthRoutes({
      controller,
      requireAuth,
      requireCsrf,
      requireCsrfForLogout,
      requireTrustedOriginForLogin,
      loginRateLimiter: createLoginRateLimiter({
        loginWindowMs: 60_000,
        loginMaxPerIp: 10,
        loginMaxPerAccount: 10,
        securityEventRepo,
      }),
      refreshRateLimiter: createRefreshRateLimiter({
        refreshWindowMs: 60_000,
        refreshMaxPerIp: 10,
        securityEventRepo,
      }),
    });

    const app = express();
    app.use(cookieParser());
    app.use(express.json());
    const apiV1 = Router();
    apiV1.use('/auth', authRouter);
    app.use('/api/v1', apiV1);
    app.use(notFoundMiddleware);
    app.use(errorMiddleware);

    // 1. Login with untrusted origin -> 403
    const badLogin = await httpCall(app, 'POST', '/api/v1/auth/login', {
      headers: { Origin: 'https://evil.example' },
      body: { email: 'admin@rollamo.com', password: 'StrongErpPass!2026' },
    });
    assert.equal(badLogin.status, 403);

    // 2. Valid login -> 200, HttpOnly rollamo_rt + rollamo_csrf + X-CSRF-Token + accessToken
    const loginRes = await httpCall(app, 'POST', '/api/v1/auth/login', {
      headers: { Origin: 'http://localhost:5173' },
      body: { email: '  Admin@Rollamo.com  ', password: 'StrongErpPass!2026' },
    });
    assert.equal(loginRes.status, 200);
    const loginCookies = parseSetCookieMap(loginRes.setCookies);
    const rt1 = loginCookies.rollamo_rt!.value;
    const csrf1 = loginCookies.rollamo_csrf!.value;
    assert.ok(loginCookies.rollamo_rt!.raw.includes('HttpOnly'));
    assert.ok(loginCookies.rollamo_rt!.raw.includes('Path=/api/v1/auth'));
    assert.equal(loginRes.headers.get('x-csrf-token'), csrf1);

    const loginData = (loginRes.body as { data: { accessToken: string; csrfToken: string } }).data;
    const token1 = loginData.accessToken;
    assert.equal(loginData.csrfToken, csrf1);

    // 3. GET /me & GET /sessions with Bearer token -> 200
    const meRes = await httpCall(app, 'GET', '/api/v1/auth/me', {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert.equal(meRes.status, 200);

    const sessionsRes = await httpCall(app, 'GET', '/api/v1/auth/sessions', {
      headers: { Authorization: `Bearer ${token1}` },
    });
    assert.equal(sessionsRes.status, 200);
    const sessionList = (
      sessionsRes.body as { data: { sessions: Array<{ id: string; isCurrent: boolean }> } }
    ).data.sessions;
    assert.equal(sessionList.length, 1);
    assert.equal(sessionList[0]?.isCurrent, true);
    const currentSessionId = sessionList[0]!.id;
    assert.equal(verifyCsrfToken(csrf1, currentSessionId, TEST_CSRF_SECRET), true);

    // 4. Refresh without CSRF -> 403; Refresh with valid CSRF -> 200 and rotates both cookies
    const refreshNoCsrf = await httpCall(app, 'POST', '/api/v1/auth/refresh', {
      headers: { Origin: 'http://localhost:5173', Cookie: `rollamo_rt=${rt1}` },
    });
    assert.equal(refreshNoCsrf.status, 403);

    const refreshOk = await httpCall(app, 'POST', '/api/v1/auth/refresh', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rt1}; rollamo_csrf=${csrf1}`,
        'X-CSRF-Token': csrf1,
      },
    });
    assert.equal(refreshOk.status, 200);
    const refreshCookies = parseSetCookieMap(refreshOk.setCookies);
    const rt2 = refreshCookies.rollamo_rt!.value;
    const csrf2 = refreshCookies.rollamo_csrf!.value;
    const token2 = (refreshOk.body as { data: { accessToken: string } }).data.accessToken;
    assert.notEqual(rt2, rt1);
    assert.equal(verifyCsrfToken(csrf2, currentSessionId, TEST_CSRF_SECRET), true);

    // 5. DELETE /sessions/:otherUserSessionId requires CSRF (without CSRF -> 403) and enforces ownership (with CSRF -> 404)
    const delOtherNoCsrf = await httpCall(app, 'DELETE', `/api/v1/auth/sessions/${otherSessionId}`, {
      headers: { Origin: 'http://localhost:5173', Authorization: `Bearer ${token2}` },
    });
    assert.equal(delOtherNoCsrf.status, 403);

    const delOtherOwned = await httpCall(app, 'DELETE', `/api/v1/auth/sessions/${otherSessionId}`, {
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: `Bearer ${token2}`,
        Cookie: `rollamo_csrf=${csrf2}`,
        'X-CSRF-Token': csrf2,
      },
    });
    assert.equal(delOtherOwned.status, 404);

    // 6. Second login session for logout-all verification
    const login2Res = await httpCall(app, 'POST', '/api/v1/auth/login', {
      headers: { Origin: 'http://localhost:5173' },
      body: { email: 'admin@rollamo.com', password: 'StrongErpPass!2026' },
    });
    assert.equal(login2Res.status, 200);
    const login2Cookies = parseSetCookieMap(login2Res.setCookies);
    const tokenSecondSession = (login2Res.body as { data: { accessToken: string } }).data.accessToken;

    // 7. POST /logout revokes session 1 & clears cookies
    const logoutRes = await httpCall(app, 'POST', '/api/v1/auth/logout', {
      headers: {
        Origin: 'http://localhost:5173',
        Cookie: `rollamo_rt=${rt2}; rollamo_csrf=${csrf2}`,
        'X-CSRF-Token': csrf2,
      },
    });
    assert.equal(logoutRes.status, 200);
    const clearedCookies = parseSetCookieMap(logoutRes.setCookies);
    assert.equal(clearedCookies.rollamo_rt?.value, '');
    assert.equal(clearedCookies.rollamo_csrf?.value, '');

    // Session 1 JWT now immediately rejected -> 401
    assert.equal(
      (await httpCall(app, 'GET', '/api/v1/auth/me', { headers: { Authorization: `Bearer ${token2}` } })).status,
      401,
    );

    // 8. POST /logout-all on session 2 requires CSRF and revokes remaining user sessions -> 200, then /me returns 401
    const logoutAllNoCsrf = await httpCall(app, 'POST', '/api/v1/auth/logout-all', {
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: `Bearer ${tokenSecondSession}`,
      },
    });
    assert.equal(logoutAllNoCsrf.status, 403);

    const logoutAllOk = await httpCall(app, 'POST', '/api/v1/auth/logout-all', {
      headers: {
        Origin: 'http://localhost:5173',
        Authorization: `Bearer ${tokenSecondSession}`,
        Cookie: `rollamo_csrf=${login2Cookies.rollamo_csrf!.value}`,
        'X-CSRF-Token': login2Cookies.rollamo_csrf!.value,
      },
    });
    assert.equal(logoutAllOk.status, 200);
    assert.equal(
      (
        await httpCall(app, 'GET', '/api/v1/auth/me', {
          headers: { Authorization: `Bearer ${tokenSecondSession}` },
        })
      ).status,
      401,
    );
  });
});
