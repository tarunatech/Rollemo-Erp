import { withTransaction, type DatabaseTransaction } from '../../database/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';
import { accessTokenService } from './accessToken.service.js';
import type { AccessTokenServiceContract, PasswordServiceContract } from './auth.types.js';
import { passwordService } from './password.service.js';
import {
  refreshTokenService,
  type RefreshTokenService,
} from './refreshToken.service.js';
import {
  securityEventRepository,
  type SecurityEventRepositoryContract,
} from './repositories/securityEvent.repository.js';
import {
  userRepository,
  type UserRepositoryContract,
} from './repositories/user.repository.js';
import { sessionService, type SessionService } from './session.service.js';

export interface LoginInput {
  email: string;
  password: string;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface LoginResult {
  accessToken: string;
  expiresInSeconds: number;
  sessionId: string;
  refreshToken: string;
  refreshTokenExpiresAt: Date;
  user: AuthenticatedUser;
}

export interface AuthServiceDependencies {
  userRepo?: UserRepositoryContract;
  passwordSvc?: Pick<PasswordServiceContract, 'verifyPassword' | 'needsRehash' | 'hashPassword'>;
  accessTokenSvc?: AccessTokenServiceContract;
  sessionSvc?: Pick<SessionService, 'createFixedSession'>;
  refreshTokenSvc?: Pick<RefreshTokenService, 'issueInitialToken'>;
  securityEventRepo?: SecurityEventRepositoryContract;
  runInTransaction?: <T>(fn: (tx: DatabaseTransaction) => Promise<T>) => Promise<T>;
  getDummyPasswordHash?: () => Promise<string>;
}

const GENERIC_LOGIN_ERROR = 'Invalid email or password';

type LoginTxOutcome =
  | { status: 'inactive' }
  | {
      status: 'authenticated';
      sessionId: string;
      refreshToken: string;
      refreshTokenExpiresAt: Date;
      user: AuthenticatedUser;
    };

export function createAuthService(deps: AuthServiceDependencies = {}) {
  const userRepo = deps.userRepo ?? userRepository;
  const pwdSvc = deps.passwordSvc ?? passwordService;
  const accessTokenSvc = deps.accessTokenSvc ?? accessTokenService;
  const sessionSvc = deps.sessionSvc ?? sessionService;
  const refreshTokenSvc = deps.refreshTokenSvc ?? refreshTokenService;
  const securityEventRepo = deps.securityEventRepo ?? securityEventRepository;
  const runTx = deps.runInTransaction ?? withTransaction;

  let cachedDummyHash: string | null = null;
  const getDummyHash =
    deps.getDummyPasswordHash ??
    (async () => {
      if (!cachedDummyHash) {
        cachedDummyHash = await pwdSvc.hashPassword('Rollamo!DummyTimingBaseline2026');
      }
      return cachedDummyHash;
    });

  return {
    async login(input: LoginInput): Promise<LoginResult> {
      const user = await userRepo.findByNormalizedEmail(input.email);

      if (!user) {
        // Perform dummy Argon2id verification to reduce timing discrepancy for unknown emails.
        const dummyHash = await getDummyHash();
        await pwdSvc.verifyPassword(input.password, dummyHash);
        await securityEventRepo.record({
          userId: null,
          eventType: 'LOGIN_FAILED',
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          metadata: { reason: 'unknown_account' },
        });
        throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
      }

      const passwordValid = await pwdSvc.verifyPassword(input.password, user.passwordHash);
      if (!passwordValid) {
        await securityEventRepo.record({
          userId: user.id,
          eventType: 'LOGIN_FAILED',
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          metadata: { reason: 'invalid_credentials' },
        });
        throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
      }

      if (user.status !== 'ACTIVE') {
        await securityEventRepo.record({
          userId: user.id,
          eventType: 'LOGIN_FAILED',
          ipAddress: input.ipAddress ?? null,
          userAgent: input.userAgent ?? null,
          metadata: { reason: 'account_inactive', userStatus: user.status },
        });
        throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
      }

      const upgradedPasswordHash = pwdSvc.needsRehash(user.passwordHash)
        ? await pwdSvc.hashPassword(input.password)
        : null;

      const now = new Date();
      const txOutcome = await runTx<LoginTxOutcome>(async (tx) => {
        const authoritativeUser = await userRepo.findAuthoritativeContextById(user.id, tx);
        if (!authoritativeUser || authoritativeUser.status !== 'ACTIVE') {
          await securityEventRepo.record(
            {
              userId: user.id,
              eventType: 'LOGIN_FAILED',
              ipAddress: input.ipAddress ?? null,
              userAgent: input.userAgent ?? null,
              metadata: {
                reason: 'account_inactive',
                userStatus: authoritativeUser?.status ?? 'MISSING',
              },
            },
            tx,
          );
          return { status: 'inactive' };
        }

        if (upgradedPasswordHash) {
          await userRepo.updatePasswordHash(user.id, upgradedPasswordHash, now, tx);
        }

        const session = await sessionSvc.createFixedSession(
          {
            userId: user.id,
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
            now,
          },
          tx,
        );

        const initialRefresh = await refreshTokenSvc.issueInitialToken(
          {
            sessionId: session.id,
            sessionExpiresAt: session.expiresAt,
            now,
          },
          tx,
        );

        await userRepo.updateLastLogin(user.id, now, tx);
        await securityEventRepo.record(
          {
            userId: user.id,
            sessionId: session.id,
            eventType: 'LOGIN_SUCCESS',
            ipAddress: input.ipAddress ?? null,
            userAgent: input.userAgent ?? null,
          },
          tx,
        );

        return {
          status: 'authenticated',
          sessionId: session.id,
          refreshToken: initialRefresh.rawToken,
          refreshTokenExpiresAt: initialRefresh.expiresAt,
          user: authoritativeUser,
        };
      });

      if (txOutcome.status !== 'authenticated') {
        throw ApiError.unauthorized(GENERIC_LOGIN_ERROR);
      }

      const issuedAccess = accessTokenSvc.signAccessToken({
        userId: txOutcome.user.id,
        sessionId: txOutcome.sessionId,
      });

      return {
        accessToken: issuedAccess.token,
        expiresInSeconds: issuedAccess.expiresInSeconds,
        sessionId: txOutcome.sessionId,
        refreshToken: txOutcome.refreshToken,
        refreshTokenExpiresAt: txOutcome.refreshTokenExpiresAt,
        user: txOutcome.user,
      };
    },

    async getCurrentUser(userId: string): Promise<AuthenticatedUser> {
      const authoritativeUser = await userRepo.findAuthoritativeContextById(userId);
      if (!authoritativeUser || authoritativeUser.status !== 'ACTIVE') {
        throw ApiError.unauthorized('Authentication required');
      }
      return authoritativeUser;
    },
  };
}

export type AuthService = ReturnType<typeof createAuthService>;
export const authService = createAuthService();
