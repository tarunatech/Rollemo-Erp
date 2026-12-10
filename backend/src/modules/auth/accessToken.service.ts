import crypto from 'node:crypto';
import jwt, { type JwtPayload } from 'jsonwebtoken';
import {
  ALLOWED_JWT_ALGORITHMS,
  authConfig,
  type AllowedJwtAlgorithm,
} from '../../config/auth.config.js';
import { ApiError } from '../../utils/ApiError.js';
import type {
  AccessTokenClaims,
  AccessTokenServiceContract,
  IssueAccessTokenInput,
  IssuedAccessToken,
} from './auth.types.js';

export interface CreateAccessTokenServiceOptions {
  secret?: string;
  issuer?: string;
  audience?: string;
  accessTtlSeconds?: number;
  allowedAlgorithms?: readonly AllowedJwtAlgorithm[];
}

function parseJwtHeaderAlgorithm(token: string): string | null {
  const segments = token.split('.');
  if (segments.length !== 3 || segments.some((s) => s.length === 0)) {
    return null;
  }
  try {
    const decodedHeader = Buffer.from(segments[0]!, 'base64url').toString('utf8');
    const parsed = JSON.parse(decodedHeader) as { alg?: unknown };
    return typeof parsed.alg === 'string' ? parsed.alg : null;
  } catch {
    return null;
  }
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === 'string' && value.trim().length > 0;
}

/**
 * Short-lived JWT access-token signing and strict verification service.
 * Enforces an explicit algorithm allowlist (HS256 only), issuer, audience,
 * expiry, and required structural claims (`sub`, `sid`, `jti`, `iat`, `exp`).
 */
export function createAccessTokenService(
  options: CreateAccessTokenServiceOptions = {},
): AccessTokenServiceContract {
  const getSecret = (): string => {
    const secret = options.secret ?? authConfig.jwt.getAccessSecret();
    if (!secret || secret.length < 32) {
      throw new Error('JWT access secret must be at least 32 characters');
    }
    return secret;
  };

  const issuer = options.issuer ?? authConfig.jwt.issuer;
  const audience = options.audience ?? authConfig.jwt.audience;
  const accessTtlSeconds = options.accessTtlSeconds ?? authConfig.jwt.accessTtlSeconds;
  const allowedAlgorithms = options.allowedAlgorithms ?? ALLOWED_JWT_ALGORITHMS;
  const signingAlgorithm: AllowedJwtAlgorithm = allowedAlgorithms[0] ?? 'HS256';

  return {
    signAccessToken(input: IssueAccessTokenInput): IssuedAccessToken {
      if (!isNonEmptyString(input.userId) || !isNonEmptyString(input.sessionId)) {
        throw ApiError.badRequest('userId and sessionId are required to sign access token');
      }

      const secret = getSecret();
      const jti = crypto.randomUUID();
      const nowMs = Date.now();
      const expiresAt = new Date(nowMs + accessTtlSeconds * 1000);

      const token = jwt.sign(
        { sid: input.sessionId },
        secret,
        {
          algorithm: signingAlgorithm,
          subject: input.userId,
          jwtid: jti,
          issuer,
          audience,
          expiresIn: accessTtlSeconds,
        },
      );

      return {
        token,
        jti,
        expiresAt,
        expiresInSeconds: accessTtlSeconds,
      };
    },

    verifyAccessToken(
      token: string,
      verifyOptions?: { clockTimestamp?: number },
    ): AccessTokenClaims {
      if (typeof token !== 'string' || token.trim().length === 0) {
        throw ApiError.unauthorized('Invalid or expired access token');
      }

      const headerAlg = parseJwtHeaderAlgorithm(token);
      if (!headerAlg || !allowedAlgorithms.includes(headerAlg as AllowedJwtAlgorithm)) {
        throw ApiError.unauthorized('Invalid or expired access token');
      }

      const secret = getSecret();
      let payload: string | JwtPayload;
      try {
        payload = jwt.verify(token, secret, {
          algorithms: [...allowedAlgorithms],
          issuer,
          audience,
          ...(verifyOptions?.clockTimestamp !== undefined
            ? { clockTimestamp: verifyOptions.clockTimestamp }
            : {}),
        });
      } catch {
        throw ApiError.unauthorized('Invalid or expired access token');
      }

      if (typeof payload !== 'object' || payload === null) {
        throw ApiError.unauthorized('Invalid or expired access token');
      }

      const record = payload as JwtPayload & { sid?: unknown };
      if (
        !isNonEmptyString(record.sub) ||
        !isNonEmptyString(record.sid) ||
        !isNonEmptyString(record.jti) ||
        !isNonEmptyString(record.iss) ||
        !isNonEmptyString(record.aud) ||
        typeof record.iat !== 'number' ||
        typeof record.exp !== 'number'
      ) {
        throw ApiError.unauthorized('Invalid or expired access token');
      }

      return {
        sub: record.sub,
        sid: record.sid,
        jti: record.jti,
        iss: record.iss,
        aud: record.aud,
        iat: record.iat,
        exp: record.exp,
      };
    },
  };
}

export const accessTokenService: AccessTokenServiceContract = new Proxy(
  {} as AccessTokenServiceContract,
  {
    get(_target, prop) {
      const instance = createAccessTokenService();
      const value = Reflect.get(instance, prop, instance);
      return typeof value === 'function' ? value.bind(instance) : value;
    },
  },
);
