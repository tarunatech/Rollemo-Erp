import axios, { AxiosError, type AxiosAdapter, type InternalAxiosRequestConfig } from 'axios';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { appConfig } from '@/app/config/app.config';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { attachInterceptors, detachInterceptors } from '@/services/api/interceptors';
import { tokenStorage } from '@/services/storage/tokenStorage';
import { installMockBrowserGlobals } from '@/tests/helpers/mockBrowserAuthEnv';
import type { AuthenticatedUser } from '@/types/api.types';

function makeUser(): AuthenticatedUser {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    email: 'manager@rollamo.com',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
    permissions: ['production.orders.read'],
  };
}

function makeAxiosError(
  status: number,
  code: string,
  message: string,
  config: InternalAxiosRequestConfig,
) {
  return new AxiosError(message, 'ERR_BAD_REQUEST', config, undefined, {
    status,
    statusText: String(status),
    headers: {},
    config,
    data: {
      success: false,
      error: { code, message },
    },
  });
}

describe('Phase 3D.6 Axios auth interceptors & single-flight refresh', () => {
  let restoreBrowserEnv: (() => void) | undefined;

  beforeEach(() => {
    restoreBrowserEnv = installMockBrowserGlobals().restore;
    tokenStorage.clearAll();
    document.cookie = `${appConfig.csrfCookieName}=; expires=Thu, 01 Jan 1970 00:00:00 GMT; path=/`;
    localStorage.clear();
    sessionStorage.clear();
  });

  afterEach(() => {
    tokenStorage.clearAll();
    restoreBrowserEnv?.();
  });

  it('attaches Bearer token and X-CSRF-Token only to same-API requests and enforces withCredentials', async () => {
    const client = axios.create({ baseURL: 'http://localhost:5000/api/v1' });
    const captured: Array<{
      url?: string;
      auth?: string;
      csrf?: string;
      withCredentials?: boolean;
    }> = [];

    client.defaults.adapter = async (config) => {
      captured.push({
        url: config.url,
        auth: config.headers?.get('Authorization') as string | undefined,
        csrf: config.headers?.get('X-CSRF-Token') as string | undefined,
        withCredentials: config.withCredentials,
      });
      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { success: true, data: { ok: true } },
      };
    };

    attachInterceptors(client);
    tokenStorage.setSessionTokens({ accessToken: 'jwt-1', csrfToken: 'csrf-1' });

    await client.get('/auth/me');
    await client.post('/auth/logout');
    await client.post('/auth/login', { email: 'a@b.com', password: 'secret' });
    await client.post('https://external.example.com/webhook', { hello: 'world' });

    expect(captured[0]).toMatchObject({
      url: '/auth/me',
      auth: 'Bearer jwt-1',
      csrf: undefined,
      withCredentials: true,
    });
    expect(captured[1]).toMatchObject({
      url: '/auth/logout',
      auth: 'Bearer jwt-1',
      csrf: 'csrf-1',
      withCredentials: true,
    });
    expect(captured[2]).toMatchObject({
      url: '/auth/login',
      auth: undefined,
      csrf: undefined,
      withCredentials: true,
    });
    expect(captured[3]).toMatchObject({
      url: 'https://external.example.com/webhook',
      auth: undefined,
      csrf: undefined,
    });

    detachInterceptors(client);
  });

  it('serializes simultaneous 401 failures into one refresh call and retries all waiting requests with the new token', async () => {
    const client = axios.create({ baseURL: 'http://localhost:5000/api/v1' });
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem');
    let refreshCalls = 0;

    const adapter: AxiosAdapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.REFRESH) {
        refreshCalls += 1;
        await new Promise((r) => setTimeout(r, 20));
        expect(config.headers?.get('X-CSRF-Token')).toBe('csrf-old');
        expect(config.withCredentials).toBe(true);
        return {
          status: 200,
          statusText: 'OK',
          headers: { 'x-csrf-token': 'csrf-rotated' },
          config,
          data: {
            success: true,
            data: {
              accessToken: 'jwt-fresh',
              expiresInSeconds: 900,
              csrfToken: 'csrf-rotated',
              user: makeUser(),
            },
          },
        };
      }

      const authHeader = config.headers?.get('Authorization');
      if (authHeader === 'Bearer jwt-expired') {
        throw makeAxiosError(401, 'UNAUTHORIZED', 'Authentication required', config);
      }

      expect(authHeader).toBe('Bearer jwt-fresh');
      if (config.url === '/orders') {
        expect(config.headers?.get('X-CSRF-Token')).toBe('csrf-rotated');
      }

      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: { success: true, data: { path: config.url } },
      };
    };

    client.defaults.adapter = adapter;
    attachInterceptors(client);
    tokenStorage.setSessionTokens({ accessToken: 'jwt-expired', csrfToken: 'csrf-old' });

    const results = await Promise.all([
      client.get('/auth/me'),
      client.post('/orders', { qty: 10 }),
      client.get('/health'),
    ]);

    expect(refreshCalls).toBe(1);
    expect(results.map((r) => r.data.data.path)).toEqual(['/auth/me', '/orders', '/health']);
    expect(tokenStorage.getAccessToken()).toBe('jwt-fresh');
    expect(tokenStorage.getCsrfToken()).toBe('csrf-rotated');
    expect(localSetSpy).not.toHaveBeenCalled();

    detachInterceptors(client);
  });

  it('clears auth state and rejects all waiting requests when single-flight refresh fails', async () => {
    const client = axios.create({ baseURL: 'http://localhost:5000/api/v1' });
    const onSessionInvalidated = vi.fn();
    let refreshCalls = 0;

    client.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.REFRESH) {
        refreshCalls += 1;
        throw makeAxiosError(401, 'UNAUTHORIZED', 'Invalid or expired refresh token', config);
      }
      throw makeAxiosError(401, 'UNAUTHORIZED', 'Authentication required', config);
    };

    attachInterceptors(client, { onSessionInvalidated });
    tokenStorage.setSessionTokens({ accessToken: 'jwt-expired', csrfToken: 'csrf-1' });

    const settled = await Promise.allSettled([client.get('/auth/me'), client.get('/orders')]);

    expect(refreshCalls).toBe(1);
    expect(settled.every((item) => item.status === 'rejected')).toBe(true);
    expect(tokenStorage.getAccessToken()).toBeNull();
    expect(tokenStorage.getCsrfToken()).toBeNull();
    expect(onSessionInvalidated).toHaveBeenCalledTimes(1);

    detachInterceptors(client);
  });

  it('retries a request at most once and never refreshes on login or refresh failures', async () => {
    const client = axios.create({ baseURL: 'http://localhost:5000/api/v1' });
    let refreshCalls = 0;
    let protectedCalls = 0;

    client.defaults.adapter = async (config) => {
      if (config.url === API_ENDPOINTS.AUTH.REFRESH) {
        refreshCalls += 1;
        if (refreshCalls === 1) {
          return {
            status: 200,
            statusText: 'OK',
            headers: {},
            config,
            data: {
              success: true,
              data: {
                accessToken: 'jwt-2',
                expiresInSeconds: 900,
                csrfToken: 'csrf-2',
                user: makeUser(),
              },
            },
          };
        }
        throw makeAxiosError(401, 'UNAUTHORIZED', 'Invalid refresh', config);
      }

      if (config.url === '/protected-persistent-401') {
        protectedCalls += 1;
      }

      throw makeAxiosError(401, 'UNAUTHORIZED', 'Authentication required', config);
    };

    // Call attachInterceptors twice to verify no duplicate registration occurs
    attachInterceptors(client);
    attachInterceptors(client);

    tokenStorage.setSessionTokens({ accessToken: 'jwt-1', csrfToken: 'csrf-1' });

    await expect(client.get('/protected-persistent-401')).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(protectedCalls).toBe(2); // Initial + at most 1 retry
    expect(refreshCalls).toBe(1);

    // Login failure must NOT trigger refresh
    await expect(client.post(API_ENDPOINTS.AUTH.LOGIN, { email: 'a@b.com', password: 'bad' })).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(refreshCalls).toBe(1);

    // Direct refresh failure must NOT loop
    await expect(client.post(API_ENDPOINTS.AUTH.REFRESH)).rejects.toMatchObject({
      statusCode: 401,
    });
    expect(refreshCalls).toBe(2);

    detachInterceptors(client);
  });
});
