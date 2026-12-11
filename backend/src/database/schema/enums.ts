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

export const employmentStatusEnum = pgEnum('employment_status', [
  'ACTIVE',
  'INACTIVE',
  'ON_LEAVE',
  'TERMINATED',
]);

export const settingCategoryEnum = pgEnum('setting_category', [
  'ORGANIZATION',
  'OPERATIONAL',
  'SECURITY',
  'FINANCIAL',
]);

export const documentResetCycleEnum = pgEnum('document_reset_cycle', [
  'FINANCIAL_YEAR',
  'CALENDAR_YEAR',
  'NONE',
]);

export const notificationCategoryEnum = pgEnum('notification_category', [
  'ADMIN',
  'SECURITY',
  'SYSTEM',
]);
