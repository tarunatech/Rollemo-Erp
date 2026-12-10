import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appConfig } from '@/app/config/app.config';
import { authService, resetAuthInitializationForTests } from '@/modules/auth/services/auth.service';
import { apiClient } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { tokenStorage } from '@/services/storage/tokenStorage';
import { registerAuthCacheInvalidator, useAuthStore } from '@/store/auth.store';
import { installMockBrowserGlobals } from '@/tests/helpers/mockBrowserAuthEnv';
import type { AuthenticatedUser, SessionSummary } from '@/types/api.types';

function makeUser(overrides: Partial<AuthenticatedUser> = {}): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'planner@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
    permissions: ['production.orders.read', 'dashboard.overview.read'],
    ...overrides,
  };
}

describe('Phase 3D.6 AuthService lifecycle, reload initialization, and session revocation', () => {
  const originalAdapter = apiClient.defaults.adapter;
  let restoreBrowserEnv: (() => void) | undefined;

  beforeEach(() => {
    restoreBrowserEnv = installMockBrowserGlobals().restore;
    resetAuthInitializationForTests();
    tokenStorage.clearAll();
    document.cookie = `${appConfig.csrfCookieName}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    useAuthStore.setState({ status: 'unknown', user: null });
    registerAuthCacheInvalidator(null);
  });

  afterEach(() => {
    apiClient.defaults.adapter = originalAdapter;
    tokenStorage.clearAll();
    registerAuthCacheInvalidator(null);
    restoreBrowserEnv?.();
  });

  it('logs in, stores access and CSRF tokens in memory, fetches /me, and authenticates store', async () => {
    const user = makeUser();
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem');
    const calls: string[] = [];

    apiClient.defaults.adapter = async (config) => {
      calls.push(`${config.method?.toUpperCase()} ${config.url}`);
      if (config.url === API_ENDPOINTS.AUTH.LOGIN) {
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'x-csrf-token': 'csrf-login-1' },
          config,
          data: {
            success: true,
            data: {
              accessToken: 'jwt-login-1',
              expiresInSeconds: 900,
              csrfToken: 'csrf-login-1',
              user,
            },
          },
        };
      }
      if (config.url === API_ENDPOINTS.AUTH.ME) {
        expect(config.headers?.get('Authorization')).toBe('Bearer jwt-login-1');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { user } },
        };
      }
      throw new Error(`Unexpected call: ${config.url}`);
    };

    const result = await authService.login({
      email: 'planner@rollamo.com',
      password: 'ValidPassword!123',
    });

    expect(result).toEqual(user);
    expect(calls).toEqual(['POST /auth/login', 'GET /auth/me']);
    expect(tokenStorage.getAccessToken()).toBe('jwt-login-1');
    expect(tokenStorage.getCsrfToken()).toBe('csrf-login-1');
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(useAuthStore.getState().user).toEqual(user);
    expect(localSetSpy).not.toHaveBeenCalled();
  });

  it('clears auth state if /me fails right after login or initialization', async () => {
    const cacheClearSpy = vi.fn();
    registerAuthCacheInvalidator(cacheClearSpy);

    apiClient.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.LOGIN) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'jwt-1',
              expiresInSeconds: 900,
              csrfToken: 'csrf-1',
              user: makeUser(),
            },
          },
        };
      }
      return Promise.reject({
        isAxiosError: true,
        config,
        response: {
          status: 401,
          data: { success: false, error: { code: 'UNAUTHORIZED', message: 'Authentication required' } },
        },
      });
    };

    await expect(
      authService.login({ email: 'planner@rollamo.com', password: 'ValidPassword!123' }),
    ).rejects.toMatchObject({ statusCode: 401 });

    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getCsrfToken()).toBeNull();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().user).toBeNull();
    expect(cacheClearSpy).toHaveBeenCalled();
  });

  it('restores authenticated session on browser reload using non-HttpOnly CSRF cookie + refresh -> /me', async () => {
    const user = makeUser();
    document.cookie = `${appConfig.csrfCookieName}=${encodeURIComponent('nonce123.sig456')}; path=/`;

    apiClient.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.REFRESH) {
        expect(config.withCredentials).toBe(true);
        expect(config.headers?.get('X-CSRF-Token')).toBe('nonce123.sig456');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: {
              accessToken: 'jwt-restored',
              expiresInSeconds: 900,
              csrfToken: 'csrf-rotated-2',
              user,
            },
          },
        };
      }
      if (config.url === API_ENDPOINTS.AUTH.ME) {
        expect(config.headers?.get('Authorization')).toBe('Bearer jwt-restored');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { user } },
        };
      }
      throw new Error(`Unexpected URL ${config.url}`);
    };

    // Simulate concurrent initialization calls (e.g. StrictMode double mount)
    const [u1, u2] = await Promise.all([
      authService.initializeSession(),
      authService.initializeSession(),
    ]);

    expect(u1).toEqual(user);
    expect(u2).toEqual(user);
    expect(useAuthStore.getState().status).toBe('authenticated');
    expect(tokenStorage.getAccessToken()).toBe('jwt-restored');
    expect(tokenStorage.getCsrfToken()).toBe('csrf-rotated-2');
  });

  it('transitions cleanly to unauthenticated on expired refresh token or disabled/locked user', async () => {
    document.cookie = `${appConfig.csrfCookieName}=${encodeURIComponent('stale-csrf')}; path=/`;
    apiClient.defaults.adapter = async (config) =>
      Promise.reject({
        isAxiosError: true,
        config,
        response: {
          status: 401,
          data: {
            success: false,
            error: { code: 'UNAUTHORIZED', message: 'Invalid or expired refresh token' },
          },
        },
      });

    const res = await authService.initializeSession();
    expect(res).toBeNull();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(useAuthStore.getState().user).toBeNull();
    expect(tokenStorage.getAccessToken()).toBeNull();
  });

  it('clears local tokens and cache on logout even if network request fails, and supports logoutAll + session listing', async () => {
    const cacheClearSpy = vi.fn();
    registerAuthCacheInvalidator(cacheClearSpy);

    const sessionsFixture: SessionSummary[] = [
      {
        id: '22222222-2222-4222-8222-222222222222',
        status: 'ACTIVE',
        ipAddress: '127.0.0.1',
        userAgent: 'Chrome Windows',
        createdAt: '2026-12-09T10:00:00Z',
        lastUsedAt: '2026-12-09T10:05:00Z',
        expiresAt: '2026-12-16T10:00:00Z',
        isCurrent: true,
      },
    ];

    useAuthStore.getState().setAuthenticated(makeUser());
    tokenStorage.setSessionTokens({ accessToken: 'jwt-live', csrfToken: 'csrf-live' });

    apiClient.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.SESSIONS) {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { sessions: sessionsFixture } },
        };
      }
      if (config.url === API_ENDPOINTS.AUTH.LOGOUT) {
        expect(config.headers?.get('X-CSRF-Token')).toBe('csrf-live');
        expect(config.withCredentials).toBe(true);
        return Promise.reject({ isAxiosError: true, config }); // network failure!
      }
      if (config.url === API_ENDPOINTS.AUTH.LOGOUT_ALL) {
        expect(config.headers?.get('Authorization')).toBe('Bearer jwt-live2');
        expect(config.headers?.get('X-CSRF-Token')).toBe('csrf-live2');
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: { success: true, data: { revokedSessions: 2 } },
        };
      }
      throw new Error(`Unexpected ${config.url}`);
    };

    expect(await authService.listSessions()).toEqual(sessionsFixture);

    await authService.logout();
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getCsrfToken()).toBeNull();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(cacheClearSpy).toHaveBeenCalledTimes(1);

    useAuthStore.getState().setAuthenticated(makeUser());
    tokenStorage.setSessionTokens({ accessToken: 'jwt-live2', csrfToken: 'csrf-live2' });
    const count = await authService.logoutAll();
    expect(count).toBe(2);
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(useAuthStore.getState().status).toBe('unauthenticated');
    expect(cacheClearSpy).toHaveBeenCalledTimes(2);
  });
});
