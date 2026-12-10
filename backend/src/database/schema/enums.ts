import { pgEnum } from 'drizzle-orm/pg-core';

export const userStatusEnum = pgEnum('user_status', ['ACTIVE', 'DISABLED', 'LOCKED']);

export const sessionStatusEnum = pgEnum('session_status', ['ACTIVE', 'REVOKED', 'EXPIRED']);

export const securityEventTypeEnum = pgEnum('security_event_type', [
  'LOGIN_SUCCESS',
  'LOGIN_FAILED',
  'LOGOUT',
  'LOGOUT_ALL',
  'TOKEN_REFRESH',
  'TOKEN_REUSE_DETECTED',
  'SESSION_REVOKED',
  'ACCOUNT_LOCKED',
  'ACCOUNT_STATUS_CHANGED',
  'ROLE_ASSIGNED',
  'ROLE_REVOKED',
  'PERMISSION_CHANGED',
  'ACCESS_DENIED',
]);
