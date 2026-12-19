import type { AssignedRoleSummary, SessionSummary, UserStatus } from '@/types/api.types';

export interface OrganizationProfile {
  id: string;
  name: string;
  legalName: string;
  code: string;
  gstin: string | null;
  registeredAddress: string | null;
  country: string;
  state: string | null;
  city: string | null;
  contactEmail: string | null;
  contactNumber: string | null;
  website: string | null;
  defaultCurrency: string;
  timezone: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type UpdateOrganizationPayload = Omit<
  OrganizationProfile,
  'id' | 'createdAt' | 'updatedAt'
>;

export type SettingCategory = 'ORGANIZATION' | 'OPERATIONAL' | 'SECURITY' | 'FINANCIAL';

export interface SystemSettingItem {
  id: string;
  category: SettingCategory;
  key: string;
  value: unknown;
  description: string | null;
  isPublic: boolean;
  isSensitive?: boolean;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SettingsSystemInfo {
  application: string;
  architectureVersion: string;
  environment: string;
  organizationCode: string;
  organizationName: string;
  timezone: string;
  locale: string;
  defaultCurrency: string;
  securityPosture: {
    csrfProtectionEnabled: boolean;
    httpOnlySessionCookies: boolean;
    cookieSameSitePolicy: string;
    appendOnlyAuditTriggersEnabled: boolean;
  };
}

export interface SettingsOverview {
  organization: {
    name: string;
    legalName: string;
    code: string;
    defaultCurrency: string;
    timezone: string;
  } | null;
  systemInfo: SettingsSystemInfo | null;
  counts: {
    totalUsers: number | null;
    totalRoles: number | null;
    activeRoles: number | null;
    totalAuditEntries: number | null;
  };
  rbacSync: {
    isInSync: boolean;
    missingPermissionsCount: number;
    missingRolesCount: number;
    superAdminMissingCount: number;
    catalogPermissionCount: number;
    databasePermissionCount: number;
  } | null;
  recentAuditEntries: AuditLedgerItem[];
}

export interface RbacSyncPreview {
  catalogPermissionCount: number;
  catalogRoleCount: number;
  databasePermissionCount: number;
  databaseRoleCount: number;
  missingPermissions: Array<{
    key: string;
    module: string;
    resource: string;
    action: string;
    description: string;
  }>;
  reactivatedPermissionKeys: string[];
  missingSystemRoles: Array<{
    code: string;
    name: string;
    isSystem: boolean;
  }>;
  superAdminMissingPermissionKeys: string[];
  preservedCustomRoleCodes: string[];
  isInSync: boolean;
}

export interface RbacSyncResult {
  alreadyInSync: boolean;
  addedPermissions: string[];
  reactivatedPermissions: string[];
  addedRoles: string[];
  superAdminGrantedPermissions: string[];
  preservedCustomRoleCodes: string[];
  totalCatalogPermissions: number;
  syncedAt: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  status: UserStatus;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
  employeeProfile: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string | null;
    designation: string | null;
  } | null;
  roles: AssignedRoleSummary[];
}

export interface AdminUserDetail {
  id: string;
  email: string;
  status: UserStatus;
  lastLoginAt: string | null;
  passwordChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
  employeeProfileId: string | null;
  roles: AssignedRoleSummary[];
  effectivePermissions: string[];
  activeSessions: SessionSummary[];
}

export type EmploymentStatus = 'ACTIVE' | 'INACTIVE' | 'ON_LEAVE' | 'TERMINATED';

export interface EmployeeProfile {
  id: string;
  userId: string | null;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  phone: string | null;
  email: string | null;
  employmentStatus: EmploymentStatus;
  isActive: boolean;
  joinedAt: string | null;
  createdAt: string;
  updatedAt: string;
  linkedUser?: {
    id: string;
    email: string;
    status: UserStatus;
  } | null;
}

export interface RoleSummary {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  permissionCount: number;
  userCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PermissionItem {
  id: string;
  key: string;
  module: string;
  resource: string;
  action: string;
  description: string | null;
  isActive: boolean;
}

export interface RoleDetail {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
  permissions: PermissionItem[];
}

export type DocumentResetCycle = 'FINANCIAL_YEAR' | 'CALENDAR_YEAR' | 'NONE';

export interface DocumentSequenceItem {
  id: string;
  documentType: string;
  prefix: string;
  padding: number;
  resetCycle: DocumentResetCycle;
  currentPeriod: string;
  nextNumber: number;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export type AuditEventSource = 'AUDIT_LOG' | 'SECURITY_EVENT';
export type AuditEventCategory = 'SYSTEM' | 'RBAC' | 'USER' | 'SECURITY' | 'BUSINESS';
export type AuditEventOutcome = 'SUCCESS' | 'FAILURE' | 'DENIED';

export interface AuditLogItem {
  id: string;
  actorUserId: string | null;
  actorEmail: string | null;
  action: string;
  module: string;
  entityType: string;
  entityId: string | null;
  previousValues: Record<string, unknown> | null;
  updatedValues: Record<string, unknown> | null;
  metadata: Record<string, unknown>;
  ipAddress: string | null;
  userAgent: string | null;
  createdAt: string;
}

export interface AuditLedgerItem extends AuditLogItem {
  eventSource?: AuditEventSource;
  eventCategory?: AuditEventCategory;
  outcome?: AuditEventOutcome;
  organizationContext?: string;
  isSensitiveRedacted?: boolean;
}

export interface SettingsHistoryItem extends AuditLogItem {
  isSensitiveRedacted?: boolean;
}

export type NotificationCategory = 'ADMIN' | 'SECURITY' | 'SYSTEM';

export interface NotificationItem {
  id: string;
  recipientUserId: string;
  category: NotificationCategory;
  title: string;
  message: string;
  entityType: string | null;
  entityId: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}
