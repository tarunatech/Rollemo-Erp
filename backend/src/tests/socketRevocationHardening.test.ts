import assert from 'node:assert/strict';
import http from 'node:http';
import { describe, it } from 'node:test';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { createAccessAuthenticator } from '../modules/auth/accessAuthenticator.js';
import { createAccessTokenService } from '../modules/auth/accessToken.service.js';
import { generateOpaqueToken } from '../modules/auth/opaqueToken.service.js';
import { createRefreshTokenService } from '../modules/auth/refreshToken.service.js';
import type { PersistedRefreshToken } from '../modules/auth/repositories/refreshToken.repository.js';
import type { PersistedSession } from '../modules/auth/repositories/session.repository.js';
import { createSessionService } from '../modules/auth/session.service.js';
import {
  createSocketAuthMiddleware,
  createSocketPermissionGuard,
  disconnectSessionSockets,
  disconnectUserSockets,
  initSocketServer,
  type AuthenticatedSocketData,
} from '../sockets/index.js';
import type { AuthenticatedUser, UserStatus } from '../types/api.types.js';

const TEST_JWT_SECRET = '9a7c2e5f8b1d4063e7a9c2f5b8d1e4a6c9f2b5d8e1a4c7f0';

function makeUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'operator@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r-1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
    permissions: ['production.orders.read', 'production.orders.update'],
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
    userAgent: 'TestSocketClient',
    createdAt: now,
    lastUsedAt: now,
    expiresAt: new Date(now.getTime() + 86_400_000),
    revokedAt: null,
    revocationReason: null,
    ...overrides,
  };
}

async function connectEioClient(
  baseUrl: string,
  token: string,
): Promise<{
  connected: boolean;
  sid: string;
  emitEvent: (eventName: string, payload?: unknown, ackId?: number) => Promise<number>;
  pollNext: () => Promise<string>;
}> {
  const openRes = await fetch(`${baseUrl}/socket.io/?EIO=4&transport=polling`);
  const openText = await openRes.text();
  const { sid } = JSON.parse(openText.slice(1)) as { sid: string };

  const authPost = await fetch(
    `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
    {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: `40${JSON.stringify({ token })}`,
    },
  );
  assert.equal(authPost.status, 200);

  const pollNext = async (): Promise<string> => {
    const res = await fetch(
      `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
    );
    return res.text();
  };

  const connectPacket = await pollNext();
  return {
    connected: connectPacket.startsWith('40'),
    sid,
    emitEvent: async (eventName: string, payload: unknown = {}, ackId?: number) => {
      const prefix = ackId !== undefined ? `42${ackId}` : '42';
      const res = await fetch(
        `${baseUrl}/socket.io/?EIO=4&transport=polling&sid=${encodeURIComponent(sid)}`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
          body: `${prefix}${JSON.stringify([eventName, payload])}`,
        },
      );
      return res.status;
    },
    pollNext,
  };
}

function createInMemorySocketEnv() {
  const accessTokenSvc = createAccessTokenService({
    secret: TEST_JWT_SECRET,
    issuer: 'rollamo-erp-api',
    audience: 'rollamo-erp-web',
    accessTtlSeconds: 900,
  });

  const userId = '11111111-1111-4111-8111-111111111111';
  const sessionA = '22222222-2222-4222-8222-222222222222';
  const sessionB = '33333333-3333-4333-8333-333333333333';

  let userStatus: UserStatus = 'ACTIVE';
  let userPermissions = ['production.orders.read', 'production.orders.update'];
  const sessions = new Map<string, PersistedSession>([
    [sessionA, makeSession({ id: sessionA, userId })],
    [sessionB, makeSession({ id: sessionB, userId })],
  ]);
  const tokensByHash = new Map<string, PersistedRefreshToken>();
  const recordedEvents: Array<{ eventType: string; metadata?: Record<string, unknown> }> = [];

  const sessionRepo = {
    create: async () => makeSession(),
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
      sessionId,
      userId: uid,
      reason,
      revokedAt,
    }: {
      sessionId: string;
      userId?: string;
      reason: string;
      revokedAt: Date;
    }) => {
      const s = sessions.get(sessionId);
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

  const userRepo = {
    findByNormalizedEmail: async () => null,
    findAuthoritativeContextById: async (id: string) =>
      id === userId ? makeUser({ id: userId, status: userStatus, permissions: userPermissions }) : null,
    updateLastLogin: async () => {},
    updatePasswordHash: async () => {},
  };

  const refreshTokenRepo = {
    createToken: async (input: {
      sessionId: string;
      familyId: string;
      tokenHash: string;
      expiresAt: Date;
      sessionExpiresAt: Date;
    }): Promise<PersistedRefreshToken> => {
      const rec: PersistedRefreshToken = {
        id: crypto.randomUUID(),
        sessionId: input.sessionId,
        familyId: input.familyId,
        tokenHash: input.tokenHash,
        issuedAt: new Date(),
        expiresAt: input.expiresAt,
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

  const securityEventRepo = {
    record: async (input: { eventType: string; metadata?: Record<string, unknown> }) => {
      recordedEvents.push({ eventType: input.eventType, metadata: input.metadata });
    },
  };

  const authenticator = createAccessAuthenticator({
    accessTokenSvc,
    sessionRepo,
    userRepo,
    securityEventRepo,
  });

  const runInTransaction = async <T>(fn: (tx: never) => Promise<T>) => fn({} as never);

  return {
    accessTokenSvc,
    authenticator,
    sessionRepo,
    userRepo,
    refreshTokenRepo,
    securityEventRepo,
    runInTransaction,
    sessions,
    tokensByHash,
    recordedEvents,
    userId,
    sessionA,
    sessionB,
    setUserStatus: (s: UserStatus) => {
      userStatus = s;
    },
    setUserPermissions: (perms: string[]) => {
      userPermissions = perms;
    },
  };
}

describe('Phase 3C.2 Socket.IO active-connection revocation hardening', () => {
  it('joins user/session rooms synchronously before connection event and rejects handshake when room join fails', async () => {
    const env = createInMemorySocketEnv();
    const httpServer = http.createServer();
    const roomsObservedSynchronously: Array<{ userRoom: boolean; sessionRoom: boolean }> = [];

    const io = initSocketServer(httpServer, {
      authenticator: env.authenticator,
      securityEventRepo: env.securityEventRepo,
    });

    // Downstream 'connection' listener checks rooms synchronously with zero setTimeout delay
    io.on('connection', (socket) => {
      roomsObservedSynchronously.push({
        userRoom: socket.rooms.has(`user:${env.userId}`),
        sessionRoom: socket.rooms.has(`session:${env.sessionA}`),
      });
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = httpServer.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const tokenA = env.accessTokenSvc.signAccessToken({
        userId: env.userId,
        sessionId: env.sessionA,
      }).token;
      const client = await connectEioClient(baseUrl, tokenA);
      assert.equal(client.connected, true);
      assert.deepEqual(roomsObservedSynchronously, [{ userRoom: true, sessionRoom: true }]);
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    }

    // Room-join failure in createSocketAuthMiddleware rejects handshake and cleans context
    const mw = createSocketAuthMiddleware({
      authenticator: env.authenticator,
      securityEventRepo: env.securityEventRepo,
    });
    const validToken = env.accessTokenSvc.signAccessToken({
      userId: env.userId,
      sessionId: env.sessionA,
    }).token;
    const failingJoinSocket = {
      id: 'sock-fail-join',
      handshake: { auth: { token: validToken }, headers: {}, address: '127.0.0.1' },
      data: {} as AuthenticatedSocketData,
      join: async () => {
        throw new Error('Adapter write failed');
      },
    } as unknown as Socket;

    let handshakeErr: Error | undefined;
    await mw(failingJoinSocket, (err) => {
      handshakeErr = err;
    });
    assert.equal(handshakeErr?.message, 'Authentication required');
    assert.equal((failingJoinSocket.data as AuthenticatedSocketData).user, undefined);
    assert.equal((failingJoinSocket.data as AuthenticatedSocketData).sessionId, undefined);
    assert.ok(
      env.recordedEvents.some(
        (e) => e.eventType === 'ACCESS_DENIED' && e.metadata?.reason === 'room_join_failed',
      ),
    );
  });

  it('severs revoked session immediately via sessionService while keeping sibling session operational, and logoutAll severs all user sockets', async () => {
    const env = createInMemorySocketEnv();
    const httpServer = http.createServer();
    const io = initSocketServer(httpServer, {
      authenticator: env.authenticator,
      securityEventRepo: env.securityEventRepo,
    });

    const protectEvent = createSocketPermissionGuard({
      authenticator: env.authenticator,
      securityEventRepo: env.securityEventRepo,
    });

    const handledBySession: string[] = [];
    io.on('connection', (socket) => {
      socket.on(
        'orders:read',
        protectEvent(socket, 'production.orders.read', ({ sessionId }) => {
          handledBySession.push(sessionId);
        }),
      );
    });

    const sessionSvc = createSessionService({
      sessionRepo: env.sessionRepo,
      refreshTokenRepo: env.refreshTokenRepo,
      securityEventRepo: env.securityEventRepo,
      runInTransaction: env.runInTransaction,
      disconnectSession: disconnectSessionSockets,
      disconnectUser: disconnectUserSockets,
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = httpServer.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const tokenA = env.accessTokenSvc.signAccessToken({
        userId: env.userId,
        sessionId: env.sessionA,
      }).token;
      const tokenB = env.accessTokenSvc.signAccessToken({
        userId: env.userId,
        sessionId: env.sessionB,
      }).token;

      const clientA = await connectEioClient(baseUrl, tokenA);
      const clientB = await connectEioClient(baseUrl, tokenB);
      assert.equal(clientA.connected, true);
      assert.equal(clientB.connected, true);
      assert.equal((await io.fetchSockets()).length, 2);

      // Revoke sessionA individually -> socket A disconnected, sibling socket B remains connected & authorized
      await sessionSvc.revokeIndividualSession({
        userId: env.userId,
        sessionId: env.sessionA,
        actorSessionId: env.sessionB,
      });
      await new Promise((r) => setTimeout(r, 40));

      const afterRevoke = await io.fetchSockets();
      assert.equal(afterRevoke.length, 1);
      assert.equal((afterRevoke[0]?.data as AuthenticatedSocketData).sessionId, env.sessionB);

      // Sibling session B continues performing protected socket operations cleanly
      await clientB.emitEvent('orders:read', {});
      await new Promise((r) => setTimeout(r, 40));
      assert.deepEqual(handledBySession, [env.sessionB]);

      // logoutAll revokes remaining sessions and severs all user sockets
      const logoutAllRes = await sessionSvc.logoutAll({
        userId: env.userId,
        actorSessionId: env.sessionB,
      });
      assert.equal(logoutAllRes.revokedCount, 1);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal((await io.fetchSockets()).length, 0);
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    }
  });

  it('blocks protected events and disconnects still-open sockets on session revocation, adapter disconnect failure, disabled user, or locked user', async () => {
    const env = createInMemorySocketEnv();
    const httpServer = http.createServer();
    const io = initSocketServer(httpServer, {
      authenticator: env.authenticator,
      securityEventRepo: env.securityEventRepo,
    });

    const executedEvents: string[] = [];
    const ackResponses: Array<{ success: boolean; error?: { code: string } }> = [];
    const protectEvent = createSocketPermissionGuard({
      authenticator: env.authenticator,
      securityEventRepo: env.securityEventRepo,
    });

    // Startup validation check for malformed RBAC key
    assert.throws(() =>
      protectEvent({} as Socket, 'invalid_key', () => {}),
    );

    io.on('connection', (socket) => {
      socket.on(
        'orders:update',
        protectEvent(socket, 'production.orders.update', ({ user }, _payload, ack) => {
          executedEvents.push(user.id);
          if (typeof ack === 'function') {
            (ack as (res: { success: boolean }) => void)({ success: true });
          }
        }),
      );
      socket.on(
        'admin:danger',
        protectEvent(socket, 'admin.roles.manage', () => {
          executedEvents.push('should-not-run');
        }),
      );
    });

    // Inject failing socket adapter disconnects to simulate Redis/adapter outage after DB revocation
    const resilientSessionSvc = createSessionService({
      sessionRepo: env.sessionRepo,
      refreshTokenRepo: env.refreshTokenRepo,
      securityEventRepo: env.securityEventRepo,
      runInTransaction: env.runInTransaction,
      disconnectSession: () => {
        throw new Error('Simulated adapter disconnect failure');
      },
      disconnectUser: () => {
        throw new Error('Simulated adapter disconnect failure');
      },
    });

    await new Promise<void>((resolve) => httpServer.listen(0, '127.0.0.1', () => resolve()));
    const { port } = httpServer.address() as { port: number };
    const baseUrl = `http://127.0.0.1:${port}`;

    try {
      const tokenA = env.accessTokenSvc.signAccessToken({
        userId: env.userId,
        sessionId: env.sessionA,
      }).token;
      const clientA = await connectEioClient(baseUrl, tokenA);
      assert.equal(clientA.connected, true);

      // 1. Authorized protected event succeeds
      await clientA.emitEvent('orders:update', { userId: 'spoofed' }, 1);
      const ack1Packet = await clientA.pollNext();
      assert.ok(ack1Packet.includes('"success":true'), `Expected ack1 success, got: ${ack1Packet}`);
      assert.equal(executedEvents.length, 1);

      // 2. Missing permission is denied (FORBIDDEN) even with spoofed payload claims
      await clientA.emitEvent('admin:danger', { permissions: ['admin.roles.manage'] }, 2);
      const ack2Packet = await clientA.pollNext();
      const jsonPart = ack2Packet.replace(/^432/, '');
      const parsedAck2 = JSON.parse(jsonPart) as Array<{ success: boolean; error?: { code: string } }>;
      const permDenied = parsedAck2[0]!;
      assert.equal(permDenied.success, false);
      assert.equal(permDenied.error?.code, 'FORBIDDEN');

      // 3. Logout commits DB revocation even though disconnectSession threw -> socket is still physically connected!
      await resilientSessionSvc.logout({
        actorUserId: env.userId,
        actorSessionId: env.sessionA,
      });
      assert.equal(env.sessions.get(env.sessionA)?.status, 'REVOKED');
      assert.equal((await io.fetchSockets()).length, 1); // still open because adapter threw

      // Next protected event MUST fail per-event revalidation, NOT run handler, and sever socket!
      await clientA.emitEvent('orders:update', {}, 3);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(executedEvents.length, 1); // handler did NOT execute
      assert.equal((await io.fetchSockets()).length, 0); // severed by per-event guard!

      // 4. Disabled user invalidation on already-connected socket
      const clientB = await connectEioClient(
        baseUrl,
        env.accessTokenSvc.signAccessToken({ userId: env.userId, sessionId: env.sessionB }).token,
      );
      assert.equal(clientB.connected, true);
      env.setUserStatus('DISABLED');
      await clientB.emitEvent('orders:update', {}, 4);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(executedEvents.length, 1);
      assert.equal((await io.fetchSockets()).length, 0);

      // 5. Locked user invalidation on already-connected socket
      env.setUserStatus('ACTIVE');
      const sessionC = '44444444-4444-4444-8444-444444444444';
      env.sessions.set(sessionC, makeSession({ id: sessionC, userId: env.userId }));
      const clientC = await connectEioClient(
        baseUrl,
        env.accessTokenSvc.signAccessToken({ userId: env.userId, sessionId: sessionC }).token,
      );
      assert.equal(clientC.connected, true);
      env.setUserStatus('LOCKED');
      await clientC.emitEvent('orders:update', {}, 5);
      await new Promise((r) => setTimeout(r, 40));
      assert.equal(executedEvents.length, 1);
      assert.equal((await io.fetchSockets()).length, 0);

      // 6. RefreshTokenService replay & inactive-user paths invoke disconnect hooks safely without breaking DB 401
      const { rawToken, tokenHash } = generateOpaqueToken();
      await env.refreshTokenRepo.createToken({
        sessionId: env.sessionA,
        familyId: 'fam-1',
        tokenHash,
        expiresAt: new Date(Date.now() + 60_000),
        sessionExpiresAt: new Date(Date.now() + 60_000),
      });
      const rec = env.tokensByHash.get(tokenHash)!;
      rec.consumedAt = new Date(); // trigger replay detection
      const disconnectedSessions: string[] = [];
      const rtSvc = createRefreshTokenService({
        refreshTokenRepo: env.refreshTokenRepo,
        sessionRepo: env.sessionRepo,
        userRepo: env.userRepo,
        securityEventRepo: env.securityEventRepo,
        accessTokenSvc: env.accessTokenSvc,
        runInTransaction: env.runInTransaction,
        disconnectSession: (sid) => {
          disconnectedSessions.push(sid);
          throw new Error('Adapter failure during reuse disconnect');
        },
      });
      await assert.rejects(
        () => rtSvc.rotateRefreshToken({ rawRefreshToken: rawToken }),
        /Invalid or expired refresh token/,
      );
      assert.deepEqual(disconnectedSessions, [env.sessionA]);
      void ackResponses;
      void SocketIOServer;
    } finally {
      await new Promise<void>((resolve) => io.close(() => resolve()));
      if (httpServer.listening) {
        await new Promise<void>((resolve) => httpServer.close(() => resolve()));
      }
    }
  });
});
