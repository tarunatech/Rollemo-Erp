import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { RolePermissionsPage } from '@/modules/admin/pages/RolePermissionsPage';
import { AuditLedgerPage } from '@/modules/settings/pages/AuditLedgerPage';
import { RbacSyncPage } from '@/modules/settings/pages/RbacSyncPage';
import { SettingsHubPage } from '@/modules/settings/pages/SettingsHubPage';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const updateSettingsMutateMock = vi.fn().mockResolvedValue([]);
const executeRbacSyncMutateMock = vi.fn().mockResolvedValue({
  alreadyInSync: false,
  addedPermissions: ['settings.rbac.sync'],
});
const assignRolePermsMutateMock = vi.fn().mockResolvedValue({});

const mockOverview = {
  organization: {
    name: 'Rollamo Die & Tool',
    legalName: 'Rollamo Die & Tool Pvt. Ltd.',
    code: 'ROLLAMO-ENG',
    defaultCurrency: 'INR',
    timezone: 'Asia/Kolkata',
  },
  systemInfo: {
    application: 'Rollamo Engineering ERP',
    architectureVersion: 'v3.0',
    environment: 'production',
    organizationCode: 'ROLLAMO-ENG',
    organizationName: 'Rollamo Die & Tool',
    timezone: 'Asia/Kolkata',
    locale: 'en-IN',
    defaultCurrency: 'INR',
    securityPosture: {
      csrfProtectionEnabled: true,
      httpOnlySessionCookies: true,
      cookieSameSitePolicy: 'lax',
      appendOnlyAuditTriggersEnabled: true,
    },
  },
  counts: {
    totalUsers: 12,
    totalRoles: 5,
    activeRoles: 5,
    totalAuditEntries: 42,
  },
  rbacSync: {
    isInSync: false,
    missingPermissionsCount: 1,
    missingRolesCount: 0,
    superAdminMissingCount: 1,
    catalogPermissionCount: 118,
    databasePermissionCount: 117,
  },
  recentAuditEntries: [],
};

const mockSettingsGeneral = [
  {
    id: 'set-1',
    category: 'ORGANIZATION',
    key: 'org.default_timezone',
    value: 'Asia/Kolkata',
    description: 'Default IANA timezone',
    isPublic: true,
    isSensitive: false,
    updatedBy: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const mockSettingsSecurity = [
  {
    id: 'set-sec-1',
    category: 'SECURITY',
    key: 'security.session_ttl_days',
    value: 7,
    description: 'Session lifetime in days',
    isPublic: false,
    isSensitive: true,
    updatedBy: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const mockSyncPreview = {
  catalogPermissionCount: 118,
  catalogRoleCount: 6,
  databasePermissionCount: 117,
  databaseRoleCount: 7,
  missingPermissions: [
    {
      key: 'reports.people.read',
      module: 'reports',
      resource: 'people',
      action: 'read',
      description: 'View people reports',
    },
  ],
  reactivatedPermissionKeys: [],
  missingSystemRoles: [],
  superAdminMissingPermissionKeys: ['reports.people.read'],
  preservedCustomRoleCodes: ['CUSTOM_QA', 'PRODUCTION_MANAGER'],
  isInSync: false,
};

const mockAuditResponse = {
  data: [
    {
      id: 'aud-1',
      eventSource: 'AUDIT_LOG',
      eventCategory: 'SYSTEM',
      outcome: 'SUCCESS',
      organizationContext: 'PRIMARY',
      actorUserId: 'u-1',
      actorEmail: 'super@rollamo.in',
      action: 'SECURITY_SETTINGS_UPDATED',
      module: 'settings',
      entityType: 'organization_settings',
      entityId: 'security.session_ttl_days',
      previousValues: { 'security.session_ttl_days': '[REDACTED]' },
      updatedValues: { 'security.session_ttl_days': '[REDACTED]' },
      metadata: { reason: 'ISO audit' },
      ipAddress: '127.0.0.1',
      userAgent: 'Vitest',
      createdAt: '2026-12-18T10:00:00Z',
      isSensitiveRedacted: true,
    },
  ],
  meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
};

const mockRoleDetail = {
  id: 'role-custom',
  code: 'CUSTOM_QA',
  name: 'Custom QA',
  description: 'QA role',
  isSystem: false,
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  permissions: [
    {
      id: 'perm-1',
      key: 'dashboard.overview.read',
      module: 'dashboard',
      resource: 'overview',
      action: 'read',
      description: 'View dashboard',
      isActive: true,
    },
  ],
};

const mockPermissionsList = [
  ...mockRoleDetail.permissions,
  {
    id: 'perm-2',
    key: 'settings.security.update',
    module: 'settings',
    resource: 'security',
    action: 'update',
    description: 'Update security policy',
    isActive: true,
  },
];

vi.mock('@/modules/admin/hooks/useAdmin', () => ({
  useSettingsOverviewQuery: () => ({
    data: mockOverview,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSettingsSystemInfoQuery: () => ({
    data: mockOverview.systemInfo,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSettingsQuery: (category?: string) => ({
    data: category === 'SECURITY' ? mockSettingsSecurity : mockSettingsGeneral,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useSettingsHistoryQuery: () => ({
    data: {
      data: mockAuditResponse.data,
      meta: mockAuditResponse.meta,
    },
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUpdateSettingsMutation: () => ({
    mutateAsync: updateSettingsMutateMock,
    isPending: false,
  }),
  useRbacSyncPreviewQuery: () => ({
    data: mockSyncPreview,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useExecuteRbacSyncMutation: () => ({
    mutateAsync: executeRbacSyncMutateMock,
    isPending: false,
  }),
  useAuditLogsQuery: () => ({
    data: mockAuditResponse,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useRoleDetailQuery: () => ({
    data: mockRoleDetail,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  usePermissionsListQuery: () => ({
    data: mockPermissionsList,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useAssignRolePermissionsMutation: () => ({
    mutateAsync: assignRolePermsMutateMock,
    isPending: false,
  }),
}));

let container: HTMLDivElement;
let root: Root;

function renderWithQuery(ui: React.ReactElement, initialEntries: string[] = ['/settings']) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
}

describe('Module 26 — System Settings, Roles & Audit Ledger Frontend', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    vi.clearAllMocks();
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    useAuthStore.getState().setUnauthenticated();
  });

  it('registers /settings and /settings/rbac-sync in MODULE_NAVIGATION with RBAC filtering', () => {
    const paths = MODULE_NAVIGATION.map((item) => item.path);
    expect(paths).toContain(ROUTES.SETTINGS);
    expect(paths).toContain(ROUTES.SETTINGS_RBAC_SYNC);
  });

  it('hides Security Policy tab for general settings users and requires audit reason for security saves', () => {
    // Non-security user
    useAuthStore.getState().setAuthenticated({
      id: 'u-gen',
      email: 'ops@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['settings.system.read', 'settings.system.update'],
    });
    renderWithQuery(<SettingsHubPage />);
    expect(container.textContent).toContain('Rollamo Die & Tool');
    expect(container.textContent).not.toContain('Security Policy');

    // Security admin switches to Security Policy, edits, opens reason modal, confirms >= 3 chars
    useAuthStore.getState().setAuthenticated({
      id: 'u-sec',
      email: 'super@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
      permissions: [
        'settings.system.read',
        'settings.system.update',
        'settings.security.read',
        'settings.security.update',
        'settings.audit.read',
        'settings.rbac.sync',
      ],
    });
    renderWithQuery(<SettingsHubPage />);
    expect(container.textContent).toContain('Security Policy');

    const secTab = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Security Policy'),
    )!;
    act(() => {
      secTab.click();
    });
    expect(container.textContent).toContain('security.session_ttl_days');

    const saveBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save security Settings'),
    )!;
    act(() => {
      saveBtn.click();
    });
    expect(document.body.textContent).toContain('Confirm Security Policy Change');

    const reasonInput = document.body.querySelector(
      'input[placeholder="e.g. Enforce stricter session lifetime"]',
    ) as HTMLInputElement;
    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(reasonInput, 'Compliance audit requirement');
      reasonInput.dispatchEvent(new Event('input', { bubbles: true }));
    });
    const confirmBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Confirm Security Update'),
    )!;
    act(() => {
      confirmBtn.click();
    });
    expect(updateSettingsMutateMock).toHaveBeenCalledWith({
      settings: [{ key: 'security.session_ttl_days', value: 7 }],
      reason: 'Compliance audit requirement',
    });
  });

  it('renders RBAC catalog sync preview and triggers idempotent sync', () => {
    useAuthStore.getState().setAuthenticated({
      id: 'u-sa',
      email: 'super@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-sa', code: 'SUPER_ADMIN', name: 'Super Admin' }],
      permissions: ['settings.rbac.sync', 'settings.permissions.read'],
    });

    renderWithQuery(<RbacSyncPage />, ['/settings/rbac-sync']);
    expect(container.textContent).toContain('Drift Detected');
    expect(container.textContent).toContain('reports.people.read');
    expect(container.textContent).toContain('CUSTOM_QA');

    const syncBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Synchronize RBAC Catalog'),
    )!;
    act(() => {
      syncBtn.click();
    });
    expect(executeRbacSyncMutateMock).toHaveBeenCalledTimes(1);
  });

  it('renders unified Audit Ledger with redaction badge and snapshot inspection modal', () => {
    useAuthStore.getState().setAuthenticated({
      id: 'u-audit',
      email: 'auditor@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['settings.audit.read'],
    });

    renderWithQuery(<AuditLedgerPage />, ['/settings/audit-ledger']);
    expect(container.textContent).toContain('SECURITY_SETTINGS_UPDATED');
    expect(container.textContent).toContain('Redacted');

    const inspectBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Inspect'),
    )!;
    act(() => {
      inspectBtn.click();
    });
    expect(document.body.textContent).toContain('Audit Event Snapshot');
    expect(document.body.textContent).toContain('[REDACTED]');
  });

  it('disables out-of-scope permissions for non-SuperAdmin editors on RolePermissionsPage', () => {
    useAuthStore.getState().setAuthenticated({
      id: 'u-delegate',
      email: 'delegate@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-other', code: 'ROLE_DELEGATE', name: 'Role Delegate' }],
      permissions: [
        'settings.roles.read',
        'settings.roles.assign_permissions',
        'dashboard.overview.read',
      ],
    });

    renderWithQuery(
      <Routes>
        <Route path="/settings/roles/:roleId/permissions" element={<RolePermissionsPage />} />
      </Routes>,
      ['/settings/roles/role-custom/permissions'],
    );

    expect(container.textContent).toContain('Outside your scope');
    const checkboxes = container.querySelectorAll('input[type="checkbox"]');
    expect(checkboxes.length).toBe(2);
    expect((checkboxes[1] as HTMLInputElement).disabled).toBe(true);
  });
});
