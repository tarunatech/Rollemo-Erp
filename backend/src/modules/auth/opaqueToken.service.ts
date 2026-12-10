import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';

export const OPAQUE_TOKEN_BYTES = 32;
// 32 random bytes encoded with unpadded base64url is always 43 URL-safe characters.
const OPAQUE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export interface GeneratedOpaqueToken {
  rawToken: string;
  tokenHash: string;
}

/**
 * Generates a 256-bit cryptographically random opaque refresh token and its SHA-256 hex hash.
 * Raw tokens must never be logged or persisted server-side.
 */
export function generateOpaqueToken(): GeneratedOpaqueToken {
  const rawToken = crypto.randomBytes(OPAQUE_TOKEN_BYTES).toString('base64url');
  const tokenHash = hashOpaqueToken(rawToken);
  return { rawToken, tokenHash };
}

/**
 * Validates opaque refresh-token format and computes its deterministic SHA-256 hex digest.
 */
export function hashOpaqueToken(rawToken: string): string {
  if (typeof rawToken !== 'string' || !OPAQUE_TOKEN_PATTERN.test(rawToken)) {
    throw ApiError.unauthorized('Invalid refresh token');
  }

  const decoded = Buffer.from(rawToken, 'base64url');
  if (decoded.length !== OPAQUE_TOKEN_BYTES) {
    throw ApiError.unauthorized('Invalid refresh token');
  }

  return crypto.createHash('sha256').update(rawToken, 'utf8').digest('hex');
}

/**
 * Enforces the fixed session lifetime invariant: a refresh token must never expire
 * later than its parent session.
 */
export function clampTokenExpiryToSession(
  requestedExpiresAt: Date,
  sessionExpiresAt: Date,
): Date {
  return requestedExpiresAt.getTime() <= sessionExpiresAt.getTime()
    ? requestedExpiresAt
    : new Date(sessionExpiresAt.getTime());
}
