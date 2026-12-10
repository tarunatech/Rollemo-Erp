import { env, type Env } from './env.js';
export const ALLOWED_JWT_ALGORITHMS = ['HS256'] as const;
export type AllowedJwtAlgorithm = (typeof ALLOWED_JWT_ALGORITHMS)[number];

export interface AuthConfig {
  jwt: {
    issuer: string;
    audience: string;
    accessTtlSeconds: number;
    algorithm: AllowedJwtAlgorithm;
    allowedAlgorithms: readonly AllowedJwtAlgorithm[];
    getAccessSecret: () => string;
  };
  argon2: {
    memoryCost: number;
    timeCost: number;
    parallelism: number;
    hashLength: number;
  };
  passwordPolicy: {
    minLength: number;
    maxLength: number;
  };
  refreshToken: {
    ttlDays: number;
    cookieName: string;
  };
  csrf: {
    cookieName: string;
    headerName: string;
    getSecret: () => string;
  };
  rateLimit: {
    loginWindowMs: number;
    loginMaxPerAccount: number;
    loginMaxPerIp: number;
    refreshWindowMs: number;
    refreshMaxPerIp: number;
  };
  cookie: {
    secure: boolean;
    sameSite: 'lax' | 'strict' | 'none';
  };
}

export function buildAuthConfig(sourceEnv: Env): AuthConfig {
  return {
    jwt: {
      issuer: sourceEnv.JWT_ISSUER,
      audience: sourceEnv.JWT_AUDIENCE,
      accessTtlSeconds: sourceEnv.JWT_ACCESS_TTL_SECONDS,
      algorithm: 'HS256',
      allowedAlgorithms: ALLOWED_JWT_ALGORITHMS,
      getAccessSecret: () => {
        const secret = sourceEnv.JWT_ACCESS_SECRET;
        if (!secret || secret.length < 32) {
          throw new Error(
            'JWT_ACCESS_SECRET is not configured (minimum 32 characters required)',
          );
        }
        return secret;
      },
    },
    argon2: {
      memoryCost: sourceEnv.ARGON2_MEMORY_COST,
      timeCost: sourceEnv.ARGON2_TIME_COST,
      parallelism: sourceEnv.ARGON2_PARALLELISM,
      hashLength: 32,
    },
    passwordPolicy: {
      minLength: sourceEnv.PASSWORD_MIN_LENGTH,
      maxLength: sourceEnv.PASSWORD_MAX_LENGTH,
    },
    refreshToken: {
      ttlDays: sourceEnv.REFRESH_TOKEN_TTL_DAYS,
      cookieName: sourceEnv.REFRESH_COOKIE_NAME,
    },
    csrf: {
      cookieName: sourceEnv.CSRF_COOKIE_NAME,
      headerName: 'x-csrf-token',
      getSecret: () => {
        const secret = sourceEnv.COOKIE_SECRET;
        if (!secret || secret.length < 32) {
          throw new Error(
            'COOKIE_SECRET is not configured for CSRF signing (minimum 32 characters required)',
          );
        }
        return secret;
      },
    },
    rateLimit: {
      loginWindowMs: sourceEnv.LOGIN_RATE_LIMIT_WINDOW_MS,
      loginMaxPerAccount: sourceEnv.LOGIN_RATE_LIMIT_MAX,
      loginMaxPerIp: sourceEnv.LOGIN_IP_RATE_LIMIT_MAX,
      refreshWindowMs: sourceEnv.REFRESH_RATE_LIMIT_WINDOW_MS,
      refreshMaxPerIp: sourceEnv.REFRESH_RATE_LIMIT_MAX,
    },
    cookie: {
      secure: sourceEnv.COOKIE_SECURE,
      sameSite: sourceEnv.COOKIE_SAME_SITE,
    },
  };
}

export const authConfig: AuthConfig = new Proxy({} as AuthConfig, {
  get(_target, prop) {
    return Reflect.get(buildAuthConfig(env), prop);
  },
});
