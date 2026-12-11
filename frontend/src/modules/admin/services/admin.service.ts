import {
  apiDelete,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  apiPut,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { SessionSummary, UserStatus } from '@/types/api.types';
import type {
  AdminUserDetail,
  AdminUserSummary,
  AuditLogItem,
  DocumentResetCycle,
  DocumentSequenceItem,
  EmployeeProfile,
  EmploymentStatus,
  NotificationCategory,
  NotificationItem,
  OrganizationProfile,
  PermissionItem,
  RoleDetail,
  RoleSummary,
  SettingCategory,
  SystemSettingItem,
  UpdateOrganizationPayload,
} from '../types/admin.types';

export const adminService = {
  // Organization
  getOrganization(): Promise<OrganizationProfile> {
    return apiGet<OrganizationProfile>(API_ENDPOINTS.ADMIN.ORGANIZATION);
  },

  updateOrganization(payload: UpdateOrganizationPayload): Promise<OrganizationProfile> {
    return apiPut<OrganizationProfile, UpdateOrganizationPayload>(
      API_ENDPOINTS.ADMIN.ORGANIZATION,
      payload,
    );
  },

  // System Settings
  listSettings(category?: SettingCategory): Promise<SystemSettingItem[]> {
    return apiGet<SystemSettingItem[]>(API_ENDPOINTS.ADMIN.SETTINGS, {
      params: category ? { category } : undefined,
    });
  },

  updateSettings(
    settings: Array<{ key: string; value: unknown }>,
  ): Promise<SystemSettingItem[]> {
    return apiPut<SystemSettingItem[]>(API_ENDPOINTS.ADMIN.SETTINGS, { settings });
  },

  // Users
  listUsers(params: {
    page?: number;
    limit?: number;
    search?: string;
    status?: UserStatus;
    roleId?: string;
  }): Promise<PaginatedResult<AdminUserSummary>> {
    return apiGetPaginated<AdminUserSummary>(API_ENDPOINTS.ADMIN.USERS, { params });
  },

  getUser(userId: string): Promise<AdminUserDetail> {
    return apiGet<AdminUserDetail>(API_ENDPOINTS.ADMIN.userDetail(userId));
  },

  createUser(payload: {
    email: string;
    password: string;
    status: UserStatus;
    roleIds?: string[];
  }): Promise<AdminUserDetail> {
    return apiPost<AdminUserDetail>(API_ENDPOINTS.ADMIN.USERS, payload);
  },

  updateUser(
    userId: string,
    payload: { email?: string; status?: UserStatus },
  ): Promise<AdminUserDetail> {
    return apiPatch<AdminUserDetail>(API_ENDPOINTS.ADMIN.userDetail(userId), payload);
  },

  assignUserRoles(userId: string, roleIds: string[]): Promise<AdminUserDetail> {
    return apiPut<AdminUserDetail>(API_ENDPOINTS.ADMIN.userRoles(userId), { roleIds });
  },

  listUserSessions(userId: string): Promise<SessionSummary[]> {
    return apiGet<SessionSummary[]>(API_ENDPOINTS.ADMIN.userSessions(userId));
  },

  revokeUserSession(userId: string, sessionId: string): Promise<{ revoked: boolean }> {
    return apiDelete<{ revoked: boolean }>(
      API_ENDPOINTS.ADMIN.revokeUserSession(userId, sessionId),
    );
  },

  resetUserPassword(userId: string, newPassword: string): Promise<{ reset: boolean }> {
    return apiPost<{ reset: boolean }>(API_ENDPOINTS.ADMIN.resetUserPassword(userId), {
      newPassword,
    });
  },

  // Employees
  listEmployees(params: {
    page?: number;
    limit?: number;
    search?: string;
    department?: string;
    employmentStatus?: EmploymentStatus;
    linkedOnly?: boolean;
  }): Promise<PaginatedResult<EmployeeProfile>> {
    return apiGetPaginated<EmployeeProfile>(API_ENDPOINTS.ADMIN.EMPLOYEES, { params });
  },

  createEmployee(payload: {
    employeeCode: string;
    firstName: string;
    lastName: string;
    designation?: string | null;
    department?: string | null;
    phone?: string | null;
    email?: string | null;
    employmentStatus: EmploymentStatus;
    joinedAt?: string | null;
    userId?: string | null;
  }): Promise<EmployeeProfile> {
    return apiPost<EmployeeProfile>(API_ENDPOINTS.ADMIN.EMPLOYEES, payload);
  },

  updateEmployee(
    employeeId: string,
    payload: Partial<{
      employeeCode: string;
      firstName: string;
      lastName: string;
      designation: string | null;
      department: string | null;
      phone: string | null;
      email: string | null;
      employmentStatus: EmploymentStatus;
      joinedAt: string | null;
      userId: string | null;
    }>,
  ): Promise<EmployeeProfile> {
    return apiPatch<EmployeeProfile>(API_ENDPOINTS.ADMIN.employeeDetail(employeeId), payload);
  },

  // Roles & Permissions
  listRoles(): Promise<RoleSummary[]> {
    return apiGet<RoleSummary[]>(API_ENDPOINTS.ADMIN.ROLES);
  },

  getRole(roleId: string): Promise<RoleDetail> {
    return apiGet<RoleDetail>(API_ENDPOINTS.ADMIN.roleDetail(roleId));
  },

  createRole(payload: {
    code: string;
    name: string;
    description?: string | null;
    isActive?: boolean;
    permissionIds?: string[];
  }): Promise<RoleDetail> {
    return apiPost<RoleDetail>(API_ENDPOINTS.ADMIN.ROLES, payload);
  },

  updateRole(
    roleId: string,
    payload: { name?: string; description?: string | null; isActive?: boolean },
  ): Promise<RoleDetail> {
    return apiPatch<RoleDetail>(API_ENDPOINTS.ADMIN.roleDetail(roleId), payload);
  },

  assignRolePermissions(roleId: string, permissionIds: string[]): Promise<RoleDetail> {
    return apiPut<RoleDetail>(API_ENDPOINTS.ADMIN.rolePermissions(roleId), { permissionIds });
  },

  listPermissions(): Promise<PermissionItem[]> {
    return apiGet<PermissionItem[]>(API_ENDPOINTS.ADMIN.PERMISSIONS);
  },

  // Document Sequences
  listDocumentSequences(): Promise<DocumentSequenceItem[]> {
    return apiGet<DocumentSequenceItem[]>(API_ENDPOINTS.ADMIN.DOCUMENT_SEQUENCES);
  },

  upsertDocumentSequence(payload: {
    documentType: string;
    prefix: string;
    padding: number;
    resetCycle: DocumentResetCycle;
    currentPeriod: string;
    nextNumber?: number;
    isActive?: boolean;
  }): Promise<DocumentSequenceItem> {
    return apiPut<DocumentSequenceItem>(API_ENDPOINTS.ADMIN.DOCUMENT_SEQUENCES, payload);
  },

  // Audit Logs
  listAuditLogs(params: {
    page?: number;
    limit?: number;
    module?: string;
    action?: string;
    search?: string;
    fromDate?: string;
    toDate?: string;
  }): Promise<PaginatedResult<AuditLogItem>> {
    return apiGetPaginated<AuditLogItem>(API_ENDPOINTS.ADMIN.AUDIT_LOGS, { params });
  },

  // Notifications
  listNotifications(params: {
    page?: number;
    limit?: number;
    unreadOnly?: boolean;
    category?: NotificationCategory;
  }): Promise<PaginatedResult<NotificationItem>> {
    return apiGetPaginated<NotificationItem>(API_ENDPOINTS.NOTIFICATIONS.LIST, { params });
  },

  getUnreadNotificationCount(): Promise<{ unreadCount: number }> {
    return apiGet<{ unreadCount: number }>(API_ENDPOINTS.NOTIFICATIONS.UNREAD_COUNT);
  },

  markNotificationRead(id: string): Promise<NotificationItem> {
    return apiPatch<NotificationItem>(API_ENDPOINTS.NOTIFICATIONS.markRead(id));
  },

  markAllNotificationsRead(): Promise<{ updatedCount: number }> {
    return apiPost<{ updatedCount: number }>(API_ENDPOINTS.NOTIFICATIONS.READ_ALL);
  },
};
