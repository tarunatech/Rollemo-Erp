import pino from 'pino';

export const LOGGER_REDACT_PATHS = [
  'req.headers.authorization',
  'req.headers.cookie',
  'res.headers["set-cookie"]',
  'req.body.password',
  'req.body.currentPassword',
  'req.body.newPassword',
  'req.body.refreshToken',
  'req.body.token',
  '*.password',
  '*.passwordHash',
  '*.currentPassword',
  '*.newPassword',
  '*.token',
  '*.accessToken',
  '*.refreshToken',
  '*.jwt',
  '*.secret',
  '*.cookieSecret',
  '*.databaseUrl',
  '*.connectionString',
  'password',
  'passwordHash',
  'token',
  'accessToken',
  'refreshToken',
  'jwt',
  'authorization',
] as const;

const VALID_LOG_LEVELS = new Set(['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent']);
const logLevel =
  process.env.LOG_LEVEL && VALID_LOG_LEVELS.has(process.env.LOG_LEVEL)
    ? process.env.LOG_LEVEL
    : 'info';

export const logger = pino({
  level: logLevel,
  base: {
    service: 'rollamo-erp-api',
    env: process.env.NODE_ENV ?? 'development',
  },
  redact: {
    paths: [...LOGGER_REDACT_PATHS],
    censor: '[REDACTED]',
  },
});
