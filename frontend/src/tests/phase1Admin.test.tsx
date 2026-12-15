import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { Topbar } from '@/layouts/components/Topbar';
import { Input, Select } from '@/components/ui';
import { OrganizationProfilePage } from '@/modules/admin/pages/OrganizationProfilePage';
import { RolesListPage } from '@/modules/admin/pages/RolesListPage';
import { SystemSettingsPage } from '@/modules/admin/pages/SystemSettingsPage';
import { UsersListPage } from '@/modules/admin/pages/UsersListPage';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockOrg = {
  id: 'org-1',
  name: 'Rollamo Die & Tool',
  legalName: 'Rollamo Die & Tool Pvt. Ltd.',
  code: 'ROLLAMO-ENG',
  gstin: null,
  registeredAddress: null,
  country: 'India',
  state: 'Gujarat',
  city: 'Vadodara',
  contactEmail: null,
  contactNumber: null,
  website: null,
  defaultCurrency: 'INR',
  timezone: 'Asia/Kolkata',
  isActive: true,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const mockSettings = [
  {
    id: 's1',
    category: 'ORGANIZATION',
    key: 'org.default_currency',
    value: 'INR',
    description: 'Default currency',
    isPublic: true,
    updatedBy: null,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

const mockUsersData = { data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } };
const mockRolesData = [
  {
    id: 'r1',
    code: 'SUPER_ADMIN',
    name: 'Super Admin',
    description: 'Full access',
    isSystem: true,
    isActive: true,
    permissionCount: 10,
    userCount: 1,
    createdAt: '2026-01-01T00:00:00Z',
    updatedAt: '2026-01-01T00:00:00Z',
  },
];

vi.mock('@/modules/admin/hooks/useAdmin', () => ({
  useOrganizationQuery: () => ({
    data: mockOrg,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUpdateOrganizationMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useSettingsQuery: () => ({
    data: mockSettings,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useUpdateSettingsMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUsersListQuery: () => ({
    data: mockUsersData,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCreateUserMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useRolesListQuery: () => ({
    data: mockRolesData,
    isLoading: false,
    isError: false,
    error: null,
    refetch: vi.fn(),
  }),
  useCreateRoleMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUpdateRoleMutation: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUnreadNotificationCountQuery: () => ({ data: { unreadCount: 3 } }),
}));

describe('Phase 1 ERP Administration Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;

  const renderElement = async (ui: React.ReactElement): Promise<string> => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>{ui}</MemoryRouter>
        </QueryClientProvider>,
      );
    });
    return container.innerHTML;
  };

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);

    useAuthStore.getState().setAuthenticated({
      id: 'u1',
      email: 'admin@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r1', code: 'SUPER_ADMIN', name: 'Super Admin' }],
      permissions: [
        'admin.organization.view',
        'admin.organization.manage',
        'admin.users.view',
        'admin.users.create',
        'admin.roles.view',
        'admin.roles.manage',
        'admin.settings.view',
        'admin.settings.manage',
      ],
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers all administration routes and navigation items', () => {
    const paths = MODULE_NAVIGATION.map((m) => m.path);
    expect(paths).toContain(ROUTES.ADMIN_ORGANIZATION);
    expect(paths).toContain(ROUTES.ADMIN_USERS);
    expect(paths).toContain(ROUTES.ADMIN_EMPLOYEES);
    expect(paths).toContain(ROUTES.ADMIN_ROLES);
    expect(paths).toContain(ROUTES.ADMIN_SETTINGS);
    expect(paths).toContain(ROUTES.ADMIN_DOCUMENT_SEQUENCES);
    expect(paths).toContain(ROUTES.ADMIN_AUDIT_LOGS);
    expect(paths).toContain(ROUTES.ADMIN_NOTIFICATIONS);
  });

  it('removes plant selector from Topbar and displays notification bell with unread count', async () => {
    const html = await renderElement(<Topbar />);
    expect(html).not.toContain('Active Plant Location');
    expect(html).not.toContain('SAVLI-P1');
    expect(html).toContain('aria-label="Notifications"');
    expect(html).toContain('>3<');
  });

  it('enforces permission-protected routes via ProtectedRoute', async () => {
    useAuthStore.getState().setAuthenticated({
      id: 'u2',
      email: 'viewer@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['dashboard.overview.read'],
    });

    const deniedHtml = await renderElement(
      <ProtectedRoute requiredPermissions={['admin.users.view']} requireAll={false}>
        <div>Allowed Content</div>
      </ProtectedRoute>,
    );
    expect(deniedHtml).toContain('Access Denied');
    expect(deniedHtml).not.toContain('Allowed Content');
  });

  it('renders Organization Profile, Users, Roles, and System Settings with permission-gated actions', async () => {
    const orgHtml = await renderElement(<OrganizationProfilePage />);
    expect(orgHtml).toContain('Organization Profile');
    expect(orgHtml).toContain('Save Organization Profile');

    const usersHtml = await renderElement(<UsersListPage />);
    expect(usersHtml).toContain('User Management');
    expect(usersHtml).toContain('Create User');

    const rolesHtml = await renderElement(<RolesListPage />);
    expect(rolesHtml).toContain('Role Management');
    expect(rolesHtml).toContain('Create Role');

    const settingsHtml = await renderElement(<SystemSettingsPage />);
    expect(settingsHtml).toContain('System Settings');
    expect(settingsHtml).toContain('org.default_currency');

    // Strip manage/create permissions and verify mutation buttons are hidden
    useAuthStore.getState().setAuthenticated({
      id: 'u3',
      email: 'auditor@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [],
      permissions: ['admin.users.view', 'admin.roles.view', 'admin.organization.view'],
    });
    expect(await renderElement(<UsersListPage />)).not.toContain('Create User');
    expect(await renderElement(<RolesListPage />)).not.toContain('Create Role');
    expect(await renderElement(<OrganizationProfilePage />)).not.toContain(
      'Save Organization Profile',
    );
  });

  it('renders required asterisks and aria attributes on Input and Select primitives', async () => {
    const html = await renderElement(
      <div>
        <Input label="Customer Name *" error="Customer name is required" />
        <Select label="Currency" required options={[{ value: 'INR', label: 'INR' }]} />
      </div>,
    );
    expect(html).toContain('text-rose-600');
    expect(html).toContain('aria-required="true"');
    expect(html).toContain('aria-invalid="true"');
    expect(html).toContain('Customer name is required');
  });
});
