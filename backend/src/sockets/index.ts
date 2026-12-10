import type { Server as HttpServer } from 'node:http';
import { Server as SocketIOServer, type Socket } from 'socket.io';
import { appConfig } from '../config/app.config.js';
import { sanitizeDatabaseError } from '../database/pool.js';
import { extractBearerToken } from '../middleware/auth.middleware.js';
import {
  accessAuthenticator,
  type AccessAuthenticator,
} from '../modules/auth/accessAuthenticator.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from '../modules/auth/repositories/securityEvent.repository.js';
import type { AuthenticatedUser } from '../types/api.types.js';
import { logger } from '../utils/logger.js';

export interface AuthenticatedSocketData {
  user?: AuthenticatedUser;
  sessionId?: string;
}

export interface SocketAuthDependencies {
  authenticator?: Pick<AccessAuthenticator, 'authenticateAccessToken'>;
  securityEventRepo?: Pick<SecurityEventRepositoryContract, 'record'>;
}

const PERMISSION_KEY_PATTERN = /^[a-z0-9_]+\.[a-z0-9_]+\.[a-z0-9_]+$/;

let ioInstance: SocketIOServer | null = null;
/**
 * Server-side in-memory store holding each socket's handshake access token so
 * incoming events can re-validate authoritative DB session & user state without
 * ever exposing the token on `socket.data` or returning it to clients.
 */
const socketAccessTokens = new WeakMap<Socket, string>();

function extractSocketAccessToken(socket: Socket): string | null {
  const authToken = (socket.handshake.auth as { token?: unknown } | undefined)?.token;
  if (typeof authToken === 'string' && authToken.trim().length > 0) {
    return authToken.trim();
  }
  const authHeader = socket.handshake.headers?.authorization;
  return extractBearerToken(typeof authHeader === 'string' ? authHeader : undefined);
}

function getSocketMetadata(socket: Socket): { ipAddress: string | null; userAgent: string | null } {
  const userAgent =
    typeof socket.handshake.headers?.['user-agent'] === 'string'
      ? socket.handshake.headers['user-agent']
      : null;
  const ipAddress = socket.handshake.address || null;
  return { ipAddress, userAgent };
}

function disconnectSingleSocketSafely(socket: Socket, reason: string): void {
  socketAccessTokens.delete(socket);
  const data = socket.data as AuthenticatedSocketData;
  data.user = undefined;
  data.sessionId = undefined;
  try {
    if (typeof socket.disconnect === 'function') {
      socket.disconnect(true);
    }
  } catch (error) {
    logger.warn(
      {
        socketId: socket.id,
        reason,
        errorMessage: error instanceof Error ? error.message : 'Socket disconnection failed',
      },
      'Failed forcing disconnect on invalidated socket',
    );
  }
}

/**
 * Socket.IO handshake authentication middleware.
 * Rejects unauthenticated connections, verifies JWT & authoritative DB session/user status,
 * attaches `socket.data.user` and `socket.data.sessionId` (never trusting client claims),
 * and joins `user:<id>` and `session:<id>` rooms synchronously before connection completes.
 */
export function createSocketAuthMiddleware(deps: SocketAuthDependencies = {}) {
  const authenticator = deps.authenticator ?? accessAuthenticator;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  return async (socket: Socket, next: (err?: Error) => void): Promise<void> => {
    const rawToken = extractSocketAccessToken(socket);
    const { ipAddress, userAgent } = getSocketMetadata(socket);

    if (!rawToken) {
      try {
        await securityEventRepo.record({
          userId: null,
          sessionId: null,
          eventType: 'ACCESS_DENIED',
          ipAddress,
          userAgent,
          metadata: {
            category: 'socket_auth',
            reason: 'missing_access_token',
          },
        });
      } catch (err) {
        logger.warn(
          { errMessage: sanitizeDatabaseError(err) },
          'Failed recording Socket.IO missing-token event',
        );
      }
      next(new Error('Authentication required'));
      return;
    }

    try {
      const verified = await authenticator.authenticateAccessToken(rawToken, {
        transport: 'socket',
        ipAddress,
        userAgent,
        path: 'socket.io',
      });

      const data = socket.data as AuthenticatedSocketData;
      data.user = verified.user;
      data.sessionId = verified.sessionId;
      socketAccessTokens.set(socket, rawToken);

      // Join user & session rooms during handshake middleware BEFORE 'connection' fires
      // so there is zero race window between connection and room-based revocation.
      if (typeof socket.join === 'function') {
        try {
          await socket.join([`user:${verified.user.id}`, `session:${verified.sessionId}`]);
        } catch (joinError) {
          socketAccessTokens.delete(socket);
          data.user = undefined;
          data.sessionId = undefined;
          logger.warn(
            {
              socketId: socket.id,
              userId: verified.user.id,
              sessionId: verified.sessionId,
              errorMessage:
                joinError instanceof Error ? joinError.message : 'Socket room join failed',
            },
            'Failed joining authenticated socket rooms during handshake',
          );
          try {
            await securityEventRepo.record({
              userId: verified.user.id,
              sessionId: verified.sessionId,
              eventType: 'ACCESS_DENIED',
              ipAddress,
              userAgent,
              metadata: {
                category: 'socket_auth',
                reason: 'room_join_failed',
              },
            });
          } catch {
            // Non-fatal logging error
          }
          next(new Error('Authentication required'));
          return;
        }
      }

      next();
    } catch {
      next(new Error('Authentication required'));
    }
  };
}

/**
 * Per-event Socket.IO packet middleware attached to every authenticated socket.
 * Re-validates authoritative session and user status before any event handler executes,
 * guaranteeing that even if room-based disconnect fails, a revoked/disabled socket cannot
 * execute protected operations.
 */
export function createSocketEventAuthMiddleware(deps: SocketAuthDependencies = {}) {
  const authenticator = deps.authenticator ?? accessAuthenticator;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  return (socket: Socket) =>
    async (packet: [string, ...unknown[]], next: (err?: Error) => void): Promise<void> => {
      const [eventName] = packet;
      const rawToken = socketAccessTokens.get(socket) ?? extractSocketAccessToken(socket);
      const { ipAddress, userAgent } = getSocketMetadata(socket);
      const data = socket.data as AuthenticatedSocketData;

      if (!rawToken || !data.user || !data.sessionId) {
        try {
          await securityEventRepo.record({
            userId: data.user?.id ?? null,
            sessionId: data.sessionId ?? null,
            eventType: 'ACCESS_DENIED',
            ipAddress,
            userAgent,
            metadata: {
              category: 'socket_auth',
              reason: 'unauthenticated_socket_event',
              eventName,
            },
          });
        } catch {
          // Non-fatal logging error
        }
        disconnectSingleSocketSafely(socket, 'missing_socket_auth_context');
        next(new Error('Authentication required'));
        return;
      }

      try {
        const verified = await authenticator.authenticateAccessToken(rawToken, {
          transport: 'socket',
          ipAddress,
          userAgent,
          path: `socket.io:${eventName}`,
        });

        data.user = verified.user;
        data.sessionId = verified.sessionId;
        next();
      } catch {
        disconnectSingleSocketSafely(socket, `revoked_or_inactive_event:${eventName}`);
        next(new Error('Authentication required'));
      }
    };
}

/**
 * Reusable RBAC guard for protected client-to-server Socket.IO events.
 * Re-validates active DB session/user state and checks authoritative server-side permissions,
 * never trusting client event payload claims.
 */
export function createSocketPermissionGuard(deps: SocketAuthDependencies = {}) {
  const authenticator = deps.authenticator ?? accessAuthenticator;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;

  return function protectSocketEvent<TArgs extends unknown[]>(
    socket: Socket,
    requiredPermission: string,
    handler: (
      ctx: { user: AuthenticatedUser; sessionId: string },
      ...args: TArgs
    ) => unknown | Promise<unknown>,
  ): (...args: TArgs) => Promise<void> {
    if (!PERMISSION_KEY_PATTERN.test(requiredPermission)) {
      throw new Error(
        `Malformed socket permission requirement: "${String(requiredPermission)}"`,
      );
    }

    return async (...args: TArgs): Promise<void> => {
      const rawToken = socketAccessTokens.get(socket) ?? extractSocketAccessToken(socket);
      const { ipAddress, userAgent } = getSocketMetadata(socket);
      const data = socket.data as AuthenticatedSocketData;

      const sendAckError = (code: 'UNAUTHORIZED' | 'FORBIDDEN', message: string): void => {
        const maybeAck = args.length > 0 ? args[args.length - 1] : undefined;
        if (typeof maybeAck === 'function') {
          (maybeAck as (res: { success: false; error: { code: string; message: string } }) => void)({
            success: false,
            error: { code, message },
          });
        }
      };

      let verifiedUser: AuthenticatedUser;
      let verifiedSessionId: string;

      if (!rawToken || !data.user || !data.sessionId) {
        disconnectSingleSocketSafely(socket, 'missing_socket_auth_for_protected_event');
        sendAckError('UNAUTHORIZED', 'Authentication required');
        return;
      }

      try {
        const verified = await authenticator.authenticateAccessToken(rawToken, {
          transport: 'socket',
          ipAddress,
          userAgent,
          path: `socket.io:${requiredPermission}`,
        });
        verifiedUser = verified.user;
        verifiedSessionId = verified.sessionId;
        data.user = verifiedUser;
        data.sessionId = verifiedSessionId;
      } catch {
        disconnectSingleSocketSafely(socket, `revoked_socket_for:${requiredPermission}`);
        sendAckError('UNAUTHORIZED', 'Authentication required');
        return;
      }

      if (!verifiedUser.permissions.includes(requiredPermission)) {
        try {
          await securityEventRepo.record({
            userId: verifiedUser.id,
            sessionId: verifiedSessionId,
            eventType: 'ACCESS_DENIED',
            ipAddress,
            userAgent,
            metadata: {
              category: 'socket_rbac',
              requiredPermission,
            },
          });
        } catch (err) {
          logger.warn(
            { errMessage: sanitizeDatabaseError(err) },
            'Failed recording Socket.IO RBAC denial event',
          );
        }
        sendAckError('FORBIDDEN', 'Insufficient permissions');
        return;
      }

      await handler({ user: verifiedUser, sessionId: verifiedSessionId }, ...args);
    };
  };
}

/**
 * Initializes Socket.IO separately from Express REST routes with mandatory JWT + DB session auth.
 *
 * Disconnect/revocation behavior:
 * - Handshake rejects invalid/expired JWTs, inactive users, revoked/expired sessions, or failed room joins.
 * - Rooms `user:<id>` and `session:<id>` are joined inside handshake middleware before `connection` fires.
 * - Every connected socket synchronously registers per-event revalidation (`socket.use`) so revoked or
 *   disabled sockets are rejected and torn down even if disconnect adapter signaling failed.
 */
export function initSocketServer(
  httpServer: HttpServer,
  deps: SocketAuthDependencies = {},
): SocketIOServer {
  ioInstance = new SocketIOServer(httpServer, {
    cors: {
      origin: appConfig.corsOrigins,
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  ioInstance.use(createSocketAuthMiddleware(deps));
  const buildEventGuard = createSocketEventAuthMiddleware(deps);

  ioInstance.on('connection', (socket) => {
    const data = socket.data as AuthenticatedSocketData;
    const userId = data.user?.id;
    const sessionId = data.sessionId;

    if (!userId || !sessionId || !socketAccessTokens.has(socket)) {
      disconnectSingleSocketSafely(socket, 'incomplete_handshake_context');
      return;
    }

    // Synchronous registration guarantees no incoming event can bypass DB session/user revalidation.
    socket.use(buildEventGuard(socket));

    logger.debug({ socketId: socket.id, userId, sessionId }, 'Authenticated socket client connected');

    socket.on('disconnect', (reason) => {
      socketAccessTokens.delete(socket);
      logger.debug({ socketId: socket.id, userId, reason }, 'Socket client disconnected');
    });
  });

  return ioInstance;
}

export function disconnectSessionSockets(sessionId: string): void {
  try {
    ioInstance?.in(`session:${sessionId}`).disconnectSockets(true);
  } catch (error) {
    logger.warn(
      {
        sessionId,
        errorMessage: error instanceof Error ? error.message : 'Socket disconnection failed',
      },
      'Failed to disconnect sockets for revoked session',
    );
  }
}

export function disconnectUserSockets(userId: string): void {
  try {
    ioInstance?.in(`user:${userId}`).disconnectSockets(true);
  } catch (error) {
    logger.warn(
      {
        userId,
        errorMessage: error instanceof Error ? error.message : 'Socket disconnection failed',
      },
      'Failed to disconnect sockets for user logout-all',
    );
  }
}

export function getSocketServer(): SocketIOServer | null {
  return ioInstance;
}

export async function closeSocketServer(): Promise<void> {
  if (!ioInstance) return;
  await new Promise<void>((resolve) => {
    ioInstance?.close(() => resolve());
  });
  ioInstance = null;
}
