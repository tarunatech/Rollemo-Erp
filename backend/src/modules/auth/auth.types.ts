import type { SessionStatus } from '../../types/api.types.js';

export interface Argon2Params {
  memoryCost: number;
  timeCost: number;
  parallelism: number;
  hashLength: number;
}

export interface PasswordPolicy {
  minLength: number;
  maxLength: number;
}

export interface PasswordServiceContract {
  hashPassword(plainPassword: string): Promise<string>;
  verifyPassword(plainPassword: string, passwordHash: string): Promise<boolean>;
  needsRehash(passwordHash: string): boolean;
  getPolicy(): PasswordPolicy;
  getArgon2Params(): Argon2Params;
}

export interface AccessTokenClaims {
  sub: string;
  sid: string;
  jti: string;
  iss: string;
  aud: string;
  iat: number;
  exp: number;
}

export interface IssueAccessTokenInput {
  userId: string;
  sessionId: string;
}

export interface IssuedAccessToken {
  token: string;
  jti: string;
  expiresAt: Date;
  expiresInSeconds: number;
}

export interface AccessTokenServiceContract {
  signAccessToken(input: IssueAccessTokenInput): IssuedAccessToken;
  verifyAccessToken(token: string, options?: { clockTimestamp?: number }): AccessTokenClaims;
}

/**
 * Architectural port for Phase 3B session lifecycle management.
 * Implemented in Phase 3B; defined here to establish clear service boundaries.
 */
export interface SessionRecord {
  id: string;
  userId: string;
  status: SessionStatus;
  expiresAt: Date;
  revokedAt: Date | null;
}

export interface SessionLifecyclePort {
  createSession(input: {
    userId: string;
    ipAddress?: string | null;
    userAgent?: string | null;
    expiresAt: Date;
  }): Promise<SessionRecord>;
  findActiveSession(sessionId: string): Promise<SessionRecord | null>;
  revokeSession(sessionId: string, reason: string): Promise<void>;
  revokeAllUserSessions(userId: string, reason: string): Promise<number>;
}

/**
 * Architectural port for Phase 3B refresh-token rotation & reuse detection.
 * Implemented in Phase 3B; defined here to establish clear service boundaries.
 */
export interface RefreshTokenLifecyclePort {
  issueInitialToken(input: {
    sessionId: string;
    expiresAt: Date;
  }): Promise<{ rawToken: string; familyId: string }>;
  rotateToken(input: {
    rawToken: string;
    nextExpiresAt: Date;
  }): Promise<{ rawToken: string; sessionId: string; userId: string }>;
  revokeFamily(familyId: string, reason: string): Promise<void>;
}
