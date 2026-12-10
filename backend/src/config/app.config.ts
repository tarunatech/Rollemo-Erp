import { env } from './env.js';

const normalizedPrefix = env.API_PREFIX.endsWith('/v1')
  ? env.API_PREFIX
  : `${env.API_PREFIX.replace(/\/+$/, '')}/v1`;

export const appConfig = {
  name: 'Rollamo Engineering ERP API',
  version: '1.0.0',
  apiPrefix: normalizedPrefix,
  corsOrigins: [...env.CORS_ORIGINS] as string[],
  pagination: {
    defaultLimit: 25,
    maxLimit: 100,
  },
  compression: {
    thresholdBytes: 1024,
  },
};
