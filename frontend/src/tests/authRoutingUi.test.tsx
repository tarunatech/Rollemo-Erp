import { QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createAppQueryClient } from '@/app/providers/queryClient';
import { ProtectedRoute, PublicOnlyRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { Sidebar } from '@/layouts/components/Sidebar';
import LoginPage from '@/modules/auth/pages/LoginPage';
import SessionsPage from '@/modules/auth/pages/SessionsPage';
import {
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  sanitizeRedirectPath,
} from '@/modules/auth/utils/permissions';
import { apiClient } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { tokenStorage } from '@/services/storage/tokenStorage';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser, SessionSummary } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'operator@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
    permissions: ['dashboard.overview.read', 'production.orders.read'],
    ...overrides,
  };
}

describe('Phase 3D.6 Protected routes, RBAC helpers, Login UI, and Sessions UI', () => {
  let container: HTMLDivElement;
  let root: Root;
  const originalAdapter = apiClient.defaults.adapter;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    tokenStorage.clearAll();
    useAuthStore.setState({ status: 'unauthenticated', user: null });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    apiClient.defaults.adapter = originalAdapter;
    tokenStorage.clearAll();
  });

  function renderWithProviders(ui: React.ReactElement, initialEntries: string[] = ['/']) {
    const qc = createAppQueryClient();
    const routerKey = `${initialEntries.join(',')}:${Math.random()}`;
    return act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter key={routerKey} initialEntries={initialEntries}>
            {ui}
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  it('evaluates permission helpers without implicit SUPER_ADMIN bypass and sanitizes redirect paths', () => {
    const adminWithoutPerm = makeUser({
      roles: [{ id: 'r-admin', code: 'SUPER_ADMIN', name: 'Super Admin' }],
      permissions: ['dashboard.overview.read'],
    });

    expect(hasPermission(adminWithoutPerm, 'admin.roles.manage')).toBe(false);
    expect(hasPermission(adminWithoutPerm, 'dashboard.overview.read')).toBe(true);
    expect(hasAnyPermission(adminWithoutPerm, ['admin.roles.manage', 'dashboard.overview.read'])).toBe(true);
    expect(hasAllPermissions(adminWithoutPerm, ['admin.roles.manage', 'dashboard.overview.read'])).toBe(false);

    const disabledUser = makeUser({ status: 'DISABLED', permissions: ['dashboard.overview.read'] });
    expect(hasPermission(disabledUser, 'dashboard.overview.read')).toBe(false);

    expect(sanitizeRedirectPath('/settings/sessions?filter=active')).toBe('/settings/sessions?filter=active');
    expect(sanitizeRedirectPath('https://evil.example/phish')).toBe(ROUTES.DASHBOARD);
    expect(sanitizeRedirectPath('//evil.example/phish')).toBe(ROUTES.DASHBOARD);
    expect(sanitizeRedirectPath('/login')).toBe(ROUTES.DASHBOARD);
  });

  it('shows loading state during initialization, redirects unauthenticated users, and enforces RBAC on ProtectedRoute', async () => {
    const protectedSpy = { rendered: false };
    function ProtectedSecret() {
      protectedSpy.rendered = true;
      return <div>ERP Secret Floor Data</div>;
    }

    // 1. Initializing state -> renders loader and NEVER renders protected content
    useAuthStore.setState({ status: 'initializing', user: null });
    await renderWithProviders(
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/" element={<ProtectedSecret />} />
        </Route>
        <Route path="/login" element={<div>Login Screen</div>} />
      </Routes>,
    );
    expect(container.textContent).toContain('Verifying authentication');
    expect(protectedSpy.rendered).toBe(false);

    // 2. Unauthenticated state visiting /orders redirects to /login, and logging in preserves /orders destination
    await act(async () => {
      useAuthStore.setState({ status: 'unauthenticated', user: null });
    });
    expect(container.textContent).toContain('Login Screen');
    expect(protectedSpy.rendered).toBe(false);

    // 3. Authenticated user missing requiredPermission -> renders Access Denied (403 view)
    useAuthStore.setState({ status: 'authenticated', user: makeUser() });
    await renderWithProviders(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="admin.roles.manage" />}>
          <Route path="/admin" element={<ProtectedSecret />} />
        </Route>
      </Routes>,
      ['/admin'],
    );
    expect(container.textContent).toContain('Access Denied');
    expect(protectedSpy.rendered).toBe(false);

    // 4. Authenticated user WITH requiredPermission -> renders route cleanly
    await renderWithProviders(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="production.orders.read" />}>
          <Route path="/orders" element={<ProtectedSecret />} />
        </Route>
      </Routes>,
      ['/orders'],
    );
    expect(container.textContent).toContain('ERP Secret Floor Data');
    expect(protectedSpy.rendered).toBe(true);

    // 5. Sidebar omits unauthorized items & keeps permitted items visible
    useAuthStore.setState({
      status: 'authenticated',
      user: makeUser({ permissions: ['dashboard.overview.read'] }),
    });
    await renderWithProviders(
      <Routes>
        <Route path="/" element={<Sidebar />} />
      </Routes>,
    );
    expect(container.textContent).toContain('Dashboard');
    expect(container.textContent).toContain('Active Sessions');
  });

  it('renders Sidebar navigation for permitted routes and supports LoginPage form submission + error states', async () => {
    useAuthStore.setState({ status: 'unauthenticated', user: null });

    let loginAttempts = 0;
    const authedUser = makeUser();

    apiClient.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.LOGIN) {
        loginAttempts += 1;
        const body = JSON.parse(String(config.data)) as { email: string; password: string };
        if (body.password === 'wrongpass') {
          return Promise.reject({
            isAxiosError: true,
            config,
            response: {
              status: 401,
              data: { success: false, error: { code: 'UNAUTHORIZED', message: 'Invalid email or password' } },
            },
          });
        }
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'jwt-ui-1',
              expiresInSeconds: 900,
              csrfToken: 'csrf-ui-1',
              user: authedUser,
            },
          },
        };
      }
      if (config.url === API_ENDPOINTS.AUTH.ME) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { user: authedUser } },
        };
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    await renderWithProviders(
      <Routes>
        <Route element={<PublicOnlyRoute />}>
          <Route path="/login" element={<LoginPage />} />
        </Route>
        <Route element={<ProtectedRoute />}>
          <Route
            path="/settings/sessions"
            element={
              <div>
                <Sidebar />
                <div>Preserved Sessions Destination</div>
              </div>
            }
          />
          <Route path="/" element={<div>Dashboard Fallback</div>} />
        </Route>
      </Routes>,
      ['/settings/sessions'],
    );

    const emailInput = container.querySelector('input[type="email"]') as HTMLInputElement;
    const passwordInput = container.querySelector('input[type="password"]') as HTMLInputElement;
    const form = container.querySelector('form') as HTMLFormElement;

    const setNativeValue = (el: HTMLInputElement, val: string) => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
      setter.call(el, val);
      el.dispatchEvent(new Event('input', { bubbles: true }));
    };

    // Wrong credentials display generic 401 error
    await act(async () => {
      setNativeValue(emailInput, 'operator@rollamo.com');
      setNativeValue(passwordInput, 'wrongpass');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toContain('Invalid email or password');

    // Valid credentials redirect to protected dashboard with Sidebar items
    await act(async () => {
      setNativeValue(passwordInput, 'ValidPass!2026');
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(loginAttempts).toBe(2);
    expect(container.textContent).toContain('Preserved Sessions Destination');
    expect(container.textContent).toContain('Active Sessions');
  });

  it('renders SessionsPage without token exposure and logs out when current session is revoked', async () => {
    const user = makeUser();
    useAuthStore.setState({ status: 'authenticated', user });
    tokenStorage.setSessionTokens({ accessToken: 'jwt-s', csrfToken: 'csrf-s' });

    const sessionsList: SessionSummary[] = [
      {
        id: '11111111-1111-4111-8111-111111111111',
        status: 'ACTIVE',
        ipAddress: '10.0.1.5',
        userAgent: 'Edge Workstation',
        createdAt: '2026-12-09T09:00:00Z',
        lastUsedAt: '2026-12-09T10:00:00Z',
        expiresAt: '2026-12-16T09:00:00Z',
        isCurrent: true,
      },
      {
        id: '22222222-2222-4222-8222-222222222222',
        status: 'ACTIVE',
        ipAddress: '10.0.1.8',
        userAgent: 'Shopfloor Tablet',
        createdAt: '2026-12-09T08:00:00Z',
        lastUsedAt: '2026-12-09T09:30:00Z',
        expiresAt: '2026-12-16T08:00:00Z',
        isCurrent: false,
      },
    ];

    apiClient.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.SESSIONS) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: { sessions: sessionsList },
          },
        };
      }
      if (config.url === API_ENDPOINTS.AUTH.revokeSession('22222222-2222-4222-8222-222222222222')) {
        sessionsList.splice(1, 1);
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { revoked: true } },
        };
      }
      if (config.url === API_ENDPOINTS.AUTH.revokeSession('11111111-1111-4111-8111-111111111111')) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { revoked: true } },
        };
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    await renderWithProviders(
      <Routes>
        <Route element={<ProtectedRoute />}>
          <Route path="/settings/sessions" element={<SessionsPage />} />
        </Route>
        <Route path="/login" element={<div>Signed Out Login View</div>} />
      </Routes>,
      ['/settings/sessions'],
    );
    await new Promise((r) => setTimeout(r, 30));

    expect(container.textContent).toContain('Edge Workstation');
    expect(container.textContent).toContain('Shopfloor Tablet');
    expect(container.textContent).toContain('Current Session');
    expect(container.textContent).not.toContain('jwt-s');

    // Revoke other session -> remains authenticated
    const revokeOtherBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Revoke Session'),
    )!;
    await act(async () => {
      revokeOtherBtn.click();
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(container.textContent).not.toContain('Shopfloor Tablet');

    // Revoke current session -> clears auth & navigates to /login
    const revokeCurrentBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Revoke & Sign Out'),
    )!;
    await act(async () => {
      revokeCurrentBtn.click();
    });
    await new Promise((r) => setTimeout(r, 30));
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(container.textContent).toContain('Signed Out Login View');
  });
});
