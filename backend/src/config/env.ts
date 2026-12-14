import 'dotenv/config';
import { z } from 'zod';
import { resolveAndValidateStorageRoot } from '../modules/documents/storage/storagePath.js';

const PLACEHOLDER_SECRET_PATTERNS = [
  'change_me',
  'placeholder',
  'dev_access_secret',
  'dev_refresh_secret',
  'dev_cookie_secret',
  'secret',
  'password',
] as const;

function isValidPostgresUrl(value: string): boolean {
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'postgres:' || parsed.protocol === 'postgresql:') &&
      Boolean(parsed.hostname) &&
      parsed.pathname.length > 1
    );
  } catch {
    return false;
  }
}

function isLoopbackHost(hostname: string): boolean {
  const normalized = hostname.toLowerCase();
  return normalized === 'localhost' || normalized === '127.0.0.1' || normalized === '::1';
}

function isValidHttpOrigin(origin: string): boolean {
  if (origin === '*') return false;
  try {
    const parsed = new URL(origin);
    return (parsed.protocol === 'http:' || parsed.protocol === 'https:') && parsed.origin === origin;
  } catch {
    return false;
  }
}

function containsPlaceholderSecret(value: string): boolean {
  const lower = value.toLowerCase();
  return PLACEHOLDER_SECRET_PATTERNS.some((pattern) => lower.includes(pattern));
}

function hasLowEntropySecret(value: string): boolean {
  return new Set(value).size < 8;
}

export type TrustProxySetting = boolean | number | string | string[];

export function parseTrustProxyValue(raw: string): TrustProxySetting {
  const trimmed = raw.trim();
  if (trimmed === 'false' || trimmed === '0') {
    return false;
  }
  if (/^\d+$/.test(trimmed)) {
    const hops = Number.parseInt(trimmed, 10);
    if (hops >= 1 && hops <= 10) {
      return hops;
    }
    throw new Error('TRUST_PROXY hop count must be between 0 and 10');
  }
  if (trimmed === 'loopback' || trimmed === 'linklocal' || trimmed === 'uniquelocal') {
    return trimmed;
  }
  if (trimmed === 'true') {
    throw new Error(
      'TRUST_PROXY=true trusts all proxies blindly; specify hop count (e.g. 1), "loopback", or explicit proxy IPs',
    );
  }

  const ips = trimmed
    .split(',')
    .map((entry) => entry.trim())
    .filter(Boolean);
  if (ips.length === 0) {
    throw new Error('TRUST_PROXY cannot be empty');
  }
  return ips.length === 1 ? ips[0]! : ips;
}

const trustProxySchema = z
  .string()
  .default('false')
  .transform((val, ctx) => {
    try {
      return parseTrustProxyValue(val);
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        message: err instanceof Error ? err.message : 'Invalid TRUST_PROXY value',
      });
      return z.NEVER;
    }
  });

const sslModeSchema = z.enum(['disable', 'verify-full']);

const runtimeEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(5000),
    API_PREFIX: z.string().startsWith('/').default('/api/v1'),

    DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'DATABASE_URL is required')
      .refine(isValidPostgresUrl, 'DATABASE_URL must be a valid postgresql:// or postgres:// connection URI'),
    MIGRATION_DATABASE_URL: z
      .string()
      .trim()
      .optional()
      .refine(
        (val) => !val || isValidPostgresUrl(val),
        'MIGRATION_DATABASE_URL must be a valid postgresql:// or postgres:// connection URI',
      ),

    DB_SSL_MODE: sslModeSchema.optional(),
    DB_SSL_CA_PATH: z.string().trim().min(1).optional(),
    DB_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
    DB_POOL_IDLE_TIMEOUT_MS: z.coerce.number().int().min(1000).default(30_000),
    DB_POOL_CONNECTION_TIMEOUT_MS: z.coerce.number().int().min(500).default(5_000),

    FRONTEND_URL: z.string().url().default('http://localhost:5173'),
    CORS_ORIGINS: z.string().trim().optional(),

    TRUST_PROXY: trustProxySchema,

    // Authentication & cryptographic parameters (no insecure secret defaults).
    JWT_ACCESS_SECRET: z.string().optional(),
    JWT_ISSUER: z.string().trim().min(1).default('rollamo-erp-api'),
    JWT_AUDIENCE: z.string().trim().min(1).default('rollamo-erp-web'),
    JWT_ACCESS_TTL_SECONDS: z.coerce.number().int().min(60).max(3600).default(900),

    REFRESH_TOKEN_TTL_DAYS: z.coerce.number().int().min(1).max(90).default(7),
    REFRESH_COOKIE_NAME: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]+$/, 'REFRESH_COOKIE_NAME must be alphanumeric/underscore/dash')
      .default('rollamo_rt'),
    CSRF_COOKIE_NAME: z
      .string()
      .trim()
      .regex(/^[a-zA-Z0-9_-]+$/, 'CSRF_COOKIE_NAME must be alphanumeric/underscore/dash')
      .default('rollamo_csrf'),

    // Authentication rate-limiting bounds (single-instance MemoryStore in Phase 3C).
    LOGIN_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(900_000),
    LOGIN_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(200).default(10),
    LOGIN_IP_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(500).default(30),
    REFRESH_RATE_LIMIT_WINDOW_MS: z.coerce.number().int().min(1000).max(3_600_000).default(900_000),
    REFRESH_RATE_LIMIT_MAX: z.coerce.number().int().min(1).max(500).default(30),

    // OWASP Argon2id baseline: 64 MiB memory, 3 iterations, 1 lane.
    ARGON2_MEMORY_COST: z.coerce.number().int().min(19_456).max(262_144).default(65_536),
    ARGON2_TIME_COST: z.coerce.number().int().min(2).max(10).default(3),
    ARGON2_PARALLELISM: z.coerce.number().int().min(1).max(4).default(1),

    // NIST SP 800-63B bounds: 12-char min for internal ERP accounts, 128-char max for DoS safety.
    PASSWORD_MIN_LENGTH: z.coerce.number().int().min(8).max(64).default(12),
    PASSWORD_MAX_LENGTH: z.coerce.number().int().min(64).max(256).default(128),

    COOKIE_SECRET: z.string().optional(),
    COOKIE_SECURE: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    COOKIE_SAME_SITE: z.enum(['lax', 'strict', 'none']).default('lax'),

    MAX_FILE_SIZE: z.coerce.number().int().positive().max(104_857_600).default(10_485_760),
    STORAGE_TYPE: z.enum(['local', 's3']).default('local'),
    UPLOAD_DIR: z.string().trim().optional(),

    LOG_LEVEL: z.enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']).default('info'),
  })
  .superRefine((data, ctx) => {
    const dbHost = new URL(data.DATABASE_URL).hostname;
    const isProd = data.NODE_ENV === 'production';

    if (data.PASSWORD_MAX_LENGTH <= data.PASSWORD_MIN_LENGTH) {
      ctx.addIssue({
        code: 'custom',
        path: ['PASSWORD_MAX_LENGTH'],
        message: 'PASSWORD_MAX_LENGTH must be greater than PASSWORD_MIN_LENGTH',
      });
    }

    const validateSecretField = (
      key: 'COOKIE_SECRET' | 'JWT_ACCESS_SECRET',
      value: string | undefined,
    ) => {
      if (isProd) {
        if (!value || value.length < 32) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} must be at least 32 characters in production`,
          });
        } else if (containsPlaceholderSecret(value) || hasLowEntropySecret(value)) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} must be a high-entropy non-placeholder value in production`,
          });
        }
      } else if (value !== undefined) {
        if (value.length < 32) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} must be at least 32 characters when provided`,
          });
        } else if (containsPlaceholderSecret(value)) {
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: `${key} must not contain placeholder or example values`,
          });
        }
      }
    };

    validateSecretField('COOKIE_SECRET', data.COOKIE_SECRET);
    validateSecretField('JWT_ACCESS_SECRET', data.JWT_ACCESS_SECRET);

    if (isProd) {
      if (!data.CORS_ORIGINS || data.CORS_ORIGINS.trim().length === 0) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: 'CORS_ORIGINS is required in production and cannot fall back to localhost',
        });
      }

      if (data.COOKIE_SECURE === false) {
        ctx.addIssue({
          code: 'custom',
          path: ['COOKIE_SECURE'],
          message: 'COOKIE_SECURE cannot be false in production',
        });
      }

      if (!isLoopbackHost(dbHost) && data.DB_SSL_MODE === 'disable') {
        ctx.addIssue({
          code: 'custom',
          path: ['DB_SSL_MODE'],
          message: 'DB_SSL_MODE=disable is not permitted for non-local databases in production',
        });
      }
    }

    if (data.COOKIE_SAME_SITE === 'none' && data.COOKIE_SECURE !== true) {
      ctx.addIssue({
        code: 'custom',
        path: ['COOKIE_SECURE'],
        message: 'COOKIE_SECURE must be true when COOKIE_SAME_SITE is "none"',
      });
    }

    try {
      resolveAndValidateStorageRoot(data.UPLOAD_DIR, {
        nodeEnv: data.NODE_ENV,
        explicitUploadDirProvided:
          typeof data.UPLOAD_DIR === 'string' && data.UPLOAD_DIR.trim().length > 0,
      });
    } catch (err) {
      ctx.addIssue({
        code: 'custom',
        path: ['UPLOAD_DIR'],
        message: err instanceof Error ? err.message : 'Invalid UPLOAD_DIR configuration',
      });
    }

    const rawOrigins = data.CORS_ORIGINS ?? (isProd ? '' : 'http://localhost:5173');
    const origins = rawOrigins
      .split(',')
      .map((origin) => origin.trim())
      .filter(Boolean);

    if (origins.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['CORS_ORIGINS'],
        message: 'At least one valid CORS origin is required',
      });
    }

    for (const origin of origins) {
      if (!isValidHttpOrigin(origin)) {
        ctx.addIssue({
          code: 'custom',
          path: ['CORS_ORIGINS'],
          message: `Invalid CORS origin "${origin}". Wildcards (*) and paths are not allowed.`,
        });
      }
    }
  });

export interface Env
  extends Omit<
    z.infer<typeof runtimeEnvSchema>,
    'CORS_ORIGINS' | 'DB_SSL_MODE' | 'COOKIE_SECURE' | 'UPLOAD_DIR'
  > {
  CORS_ORIGINS: readonly string[];
  DB_SSL_MODE: 'disable' | 'verify-full';
  COOKIE_SECURE: boolean;
  UPLOAD_DIR: string;
}

export function parseEnv(rawEnv: NodeJS.ProcessEnv): Env {
  const parsed = runtimeEnvSchema.safeParse(rawEnv);

  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    throw new Error(`Invalid environment configuration: ${JSON.stringify(fieldErrors)}`);
  }

  const data = parsed.data;
  const dbHost = new URL(data.DATABASE_URL).hostname;
  const resolvedSslMode: 'disable' | 'verify-full' =
    data.DB_SSL_MODE ?? (isLoopbackHost(dbHost) ? 'disable' : 'verify-full');

  const resolvedOrigins = (data.CORS_ORIGINS ?? 'http://localhost:5173')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  const resolvedCookieSecure = data.COOKIE_SECURE ?? data.NODE_ENV === 'production';
  const resolvedUploadDir = resolveAndValidateStorageRoot(data.UPLOAD_DIR, {
    nodeEnv: data.NODE_ENV,
    explicitUploadDirProvided:
      typeof data.UPLOAD_DIR === 'string' && data.UPLOAD_DIR.trim().length > 0,
  });

  return {
    ...data,
    CORS_ORIGINS: resolvedOrigins,
    DB_SSL_MODE: resolvedSslMode,
    COOKIE_SECURE: resolvedCookieSecure,
    UPLOAD_DIR: resolvedUploadDir,
  };
}

const migrationEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
    MIGRATION_DATABASE_URL: z
      .string()
      .trim()
      .min(1, 'MIGRATION_DATABASE_URL is required for migrations (no fallback to DATABASE_URL)')
      .refine(
        isValidPostgresUrl,
        'MIGRATION_DATABASE_URL must be a valid postgresql:// or postgres:// connection URI',
      ),
    DB_SSL_MODE: sslModeSchema.optional(),
    DB_SSL_CA_PATH: z.string().trim().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    const host = new URL(data.MIGRATION_DATABASE_URL).hostname;
    if (data.NODE_ENV === 'production' && !isLoopbackHost(host) && data.DB_SSL_MODE === 'disable') {
      ctx.addIssue({
        code: 'custom',
        path: ['DB_SSL_MODE'],
        message: 'DB_SSL_MODE=disable is not permitted for non-local migration databases in production',
      });
    }
  });

export interface MigrationEnv {
  NODE_ENV: 'development' | 'production' | 'test';
  MIGRATION_DATABASE_URL: string;
  DB_SSL_MODE: 'disable' | 'verify-full';
  DB_SSL_CA_PATH?: string;
}

export function parseMigrationEnv(rawEnv: NodeJS.ProcessEnv): MigrationEnv {
  const parsed = migrationEnvSchema.safeParse(rawEnv);
  if (!parsed.success) {
    const fieldErrors = parsed.error.flatten().fieldErrors;
    throw new Error(`Invalid migration environment configuration: ${JSON.stringify(fieldErrors)}`);
  }

  const host = new URL(parsed.data.MIGRATION_DATABASE_URL).hostname;
  return {
    ...parsed.data,
    DB_SSL_MODE: parsed.data.DB_SSL_MODE ?? (isLoopbackHost(host) ? 'disable' : 'verify-full'),
  };
}

let cachedEnv: Env | null = null;

export function getEnv(): Env {
  if (cachedEnv) return cachedEnv;
  try {
    cachedEnv = parseEnv(process.env);
    return cachedEnv;
  } catch (err) {
    console.error(err instanceof Error ? err.message : 'Invalid environment configuration');
    process.exit(1);
  }
}

export const env: Env = new Proxy({} as Env, {
  get(_target, prop) {
    return Reflect.get(getEnv(), prop);
  },
});
