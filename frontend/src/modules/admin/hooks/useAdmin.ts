import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { adminService } from '../services/admin.service';
import type {
  AuditEventCategory,
  AuditEventOutcome,
  AuditEventSource,
  DocumentResetCycle,
  EmploymentStatus,
  NotificationCategory,
  SettingCategory,
  UpdateOrganizationPayload,
} from '../types/admin.types';
import type { UserStatus } from '@/types/api.types';

export function useOrganizationQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.admin.organization,
    queryFn: () => adminService.getOrganization(),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
  });
}

export function useUpdateOrganizationMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateOrganizationPayload) => adminService.updateOrganization(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.organization });
      toast.success('Organization profile updated');
    },
  });
}

export function useSettingsOverviewQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.settings.overview,
    queryFn: () => adminService.getSettingsOverview(),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useSettingsSystemInfoQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.settings.systemInfo,
    queryFn: () => adminService.getSettingsSystemInfo(),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
  });
}

export function useSettingsQuery(category?: SettingCategory) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.settings(category),
    queryFn: () => adminService.listSettings(category),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
  });
}

export function useSettingsHistoryQuery(params: {
  page?: number;
  limit?: number;
  search?: string;
  fromDate?: string;
  toDate?: string;
}) {
  return useQuery({
    queryKey: QUERY_KEYS.settings.history(params),
    queryFn: () => adminService.listSettingsHistory(params),
  });
}

export function useUpdateSettingsMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      input:
        | Array<{ key: string; value: unknown }>
        | { settings: Array<{ key: string; value: unknown }>; reason?: string },
    ) => {
      if (Array.isArray(input)) {
        return adminService.updateSettings(input);
      }
      return adminService.updateSettings(input.settings, input.reason);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['admin', 'settings'] });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settings.all });
      toast.success('System settings saved');
    },
  });
}

export function useUsersListQuery(params: {
  page?: number;
  limit?: number;
  search?: string;
  status?: UserStatus;
  roleId?: string;
}) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.users.list(params),
    queryFn: () => adminService.listUsers(params),
  });
}

export function useUserDetailQuery(userId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.users.detail(userId),
    queryFn: () => adminService.getUser(userId),
    enabled: Boolean(userId),
  });
}

export function useCreateUserMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: adminService.createUser,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.all });
      toast.success('User account created');
    },
  });
}

export function useUpdateUserMutation(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: { email?: string; status?: UserStatus; reason?: string }) =>
      adminService.updateUser(userId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.detail(userId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settings.all });
      toast.success('User account updated');
    },
  });
}

export function useAssignUserRolesMutation(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: string[] | { roleIds: string[]; reason?: string }) =>
      Array.isArray(input)
        ? adminService.assignUserRoles(userId, input)
        : adminService.assignUserRoles(userId, input.roleIds, input.reason),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.detail(userId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settings.all });
      toast.success('User roles updated');
    },
  });
}

export function useRevokeUserSessionMutation(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: string) => adminService.revokeUserSession(userId, sessionId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.detail(userId) });
      toast.success('Session revoked');
    },
  });
}

export function useResetUserPasswordMutation(userId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (newPassword: string) => adminService.resetUserPassword(userId, newPassword),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.users.detail(userId) });
      toast.success('Password reset successfully; active sessions revoked');
    },
  });
}

export function useEmployeesListQuery(params: {
  page?: number;
  limit?: number;
  search?: string;
  department?: string;
  employmentStatus?: EmploymentStatus;
  linkedOnly?: boolean;
}) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.employees.list(params),
    queryFn: () => adminService.listEmployees(params),
  });
}

export function useCreateEmployeeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: adminService.createEmployee,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.employees.all });
      toast.success('Employee profile created');
    },
  });
}

export function useUpdateEmployeeMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      employeeId,
      payload,
    }: {
      employeeId: string;
      payload: Parameters<typeof adminService.updateEmployee>[1];
    }) => adminService.updateEmployee(employeeId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.employees.all });
      toast.success('Employee profile updated');
    },
  });
}

export function useRolesListQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.admin.roles.lists(),
    queryFn: () => adminService.listRoles(),
  });
}

export function useRoleDetailQuery(roleId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.roles.detail(roleId),
    queryFn: () => adminService.getRole(roleId),
    enabled: Boolean(roleId),
  });
}

export function usePermissionsListQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.admin.permissions,
    queryFn: () => adminService.listPermissions(),
    staleTime: CACHE_POLICIES.STATIC.staleTime,
  });
}

export function useCreateRoleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: adminService.createRole,
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.roles.all });
      toast.success('Role created');
    },
  });
}

export function useUpdateRoleMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      roleId,
      payload,
    }: {
      roleId: string;
      payload: { name?: string; description?: string | null; isActive?: boolean };
    }) => adminService.updateRole(roleId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.roles.all });
      toast.success('Role updated');
    },
  });
}

export function useAssignRolePermissionsMutation(roleId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: string[] | { permissionIds: string[]; reason?: string }) =>
      Array.isArray(input)
        ? adminService.assignRolePermissions(roleId, input)
        : adminService.assignRolePermissions(roleId, input.permissionIds, input.reason),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.roles.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.roles.detail(roleId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settings.all });
      toast.success('Role permissions updated');
    },
  });
}

export function useRbacSyncPreviewQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.settings.rbacSyncPreview,
    queryFn: () => adminService.previewRbacSync(),
  });
}

export function useExecuteRbacSyncMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (reason?: string) => adminService.executeRbacSync(reason),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.settings.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.roles.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.permissions });
      toast.success('RBAC permission catalog synchronized');
    },
  });
}

export function useDocumentSequencesQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.admin.documentSequences,
    queryFn: () => adminService.listDocumentSequences(),
  });
}

export function useUpsertDocumentSequenceMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: {
      documentType: string;
      prefix: string;
      padding: number;
      resetCycle: DocumentResetCycle;
      currentPeriod: string;
      nextNumber?: number;
      isActive?: boolean;
    }) => adminService.upsertDocumentSequence(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.admin.documentSequences });
      toast.success('Document sequence configuration saved');
    },
  });
}

export function useAuditLogsQuery(params: {
  page?: number;
  limit?: number;
  module?: string;
  action?: string;
  entityType?: string;
  entityId?: string;
  eventSource?: 'ALL' | AuditEventSource;
  eventCategory?: 'ALL' | AuditEventCategory;
  outcome?: 'ALL' | AuditEventOutcome;
  sortBy?: 'createdAt' | 'module' | 'action';
  sortDir?: 'asc' | 'desc';
  search?: string;
  fromDate?: string;
  toDate?: string;
}) {
  return useQuery({
    queryKey: QUERY_KEYS.admin.auditLogs.list(params),
    queryFn: () => adminService.listAuditLogs(params),
  });
}

export function useNotificationsQuery(params: {
  page?: number;
  limit?: number;
  unreadOnly?: boolean;
  category?: NotificationCategory;
}) {
  return useQuery({
    queryKey: QUERY_KEYS.notifications.list(params),
    queryFn: () => adminService.listNotifications(params),
  });
}

export function useUnreadNotificationCountQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.notifications.unreadCount,
    queryFn: () => adminService.getUnreadNotificationCount(),
    enabled,
    staleTime: CACHE_POLICIES.REALTIME.staleTime,
  });
}

export function useMarkNotificationReadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => adminService.markNotificationRead(id),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.notifications.all });
    },
  });
}

export function useMarkAllNotificationsReadMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () => adminService.markAllNotificationsRead(),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.notifications.all });
      toast.success('All notifications marked as read');
    },
  });
}
