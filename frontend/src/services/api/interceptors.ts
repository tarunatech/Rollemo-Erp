import {
  AxiosError,
  AxiosHeaders,
  type AxiosInstance,
  type AxiosRequestConfig,
  type InternalAxiosRequestConfig,
} from 'axios';
import { appConfig } from '@/app/config/app.config';
import {
  createCrossTabAuthCoordinator,
  type CrossTabAuthCoordinator,
} from '@/modules/auth/services/crossTabAuthCoordinator';
import { NormalizedApiError } from '@/services/api/errors';
import { tokenStorage as defaultTokenStorage, type TokenStorage } from '@/services/storage/tokenStorage';
import type { ApiErrorResponse, ApiSuccessResponse, AuthTokenResponse } from '@/types/api.types';
import { API_ENDPOINTS } from './endpoints';

export { NormalizedApiError } from './errors';

export interface RetriableRequestConfig extends AxiosRequestConfig {
  _retry?: boolean;
  _skipAuthHeader?: boolean;
  _skipAuthRefresh?: boolean;
}

export interface AttachInterceptorsOptions {
  onSessionInvalidated?: () => void;
  coordinator?: CrossTabAuthCoordinator;
  tokenStore?: TokenStorage;
}

interface AttachedInterceptorHandles {
  requestId: number;
  responseId: number;
  ownsCoordinator: boolean;
  coordinator: CrossTabAuthCoordinator;
}

const attachedClients = new WeakMap<AxiosInstance, AttachedInterceptorHandles>();

export function normalizeAxiosError(error: unknown): NormalizedApiError {
  if (error instanceof NormalizedApiError) {
    return error;
  }

  const axiosErr = error as AxiosError<ApiErrorResponse> | undefined;
  if (axiosErr?.code === 'ERR_CANCELED') {
    return new NormalizedApiError(0, 'REQUEST_CANCELED', 'Request was canceled');
  }

  if (!axiosErr?.response) {
    return new NormalizedApiError(
      0,
      'NETWORK_ERROR',
      'Unable to reach the Rollamo ERP server. Check your connection.',
    );
  }

  const status = axiosErr.response.status;
  const apiError = axiosErr.response.data?.error;

  return new NormalizedApiError(
    status,
    apiError?.code ?? 'API_ERROR',
    apiError?.message ?? axiosErr.message ?? 'Request failed',
    apiError?.details,
  );
}

function getRelativeApiPath(
  config: Pick<AxiosRequestConfig, 'url' | 'baseURL'>,
  client: AxiosInstance,
): { sameApi: boolean; path: string } {
  const rawUrl = (config.url ?? '').trim();
  const baseUrl = (config.baseURL ?? client.defaults.baseURL ?? '').trim();

  if (rawUrl.startsWith('//')) {
    return { sameApi: false, path: rawUrl };
  }

  const isAbsolute = /^[a-zA-Z][a-zA-Z\d+\-.]*:/.test(rawUrl);
  if (!isAbsolute) {
    return {
      sameApi: true,
      path: rawUrl.startsWith('/') ? rawUrl : `/${rawUrl}`,
    };
  }

  const referenceBase = baseUrl || appConfig.apiBaseUrl;
  try {
    const parsedTarget = new URL(rawUrl);
    const parsedBase = new URL(referenceBase);
    const basePath = parsedBase.pathname.replace(/\/+$/, '');
    if (parsedTarget.origin !== parsedBase.origin) {
      return { sameApi: false, path: parsedTarget.pathname };
    }
    if (basePath && parsedTarget.pathname.startsWith(basePath)) {
      const stripped = parsedTarget.pathname.slice(basePath.length);
      return { sameApi: true, path: stripped.startsWith('/') ? stripped : `/${stripped}` };
    }
    return { sameApi: true, path: parsedTarget.pathname };
  } catch {
    return { sameApi: false, path: rawUrl };
  }
}

function isLoginOrRefreshPath(path: string): boolean {
  const clean = path.split('?')[0] ?? path;
  return (
    clean === API_ENDPOINTS.AUTH.LOGIN ||
    clean === API_ENDPOINTS.AUTH.REFRESH ||
    clean.endsWith(API_ENDPOINTS.AUTH.LOGIN) ||
    clean.endsWith(API_ENDPOINTS.AUTH.REFRESH)
  );
}

function isAuthRefreshExcludedPath(path: string): boolean {
  const clean = path.split('?')[0] ?? path;
  return (
    isLoginOrRefreshPath(clean) ||
    clean === API_ENDPOINTS.AUTH.LOGOUT ||
    clean.endsWith(API_ENDPOINTS.AUTH.LOGOUT)
  );
}

function requiresCsrfHeader(path: string, method: string | undefined): boolean {
  const clean = path.split('?')[0] ?? path;
  if (clean === API_ENDPOINTS.AUTH.LOGIN || clean.endsWith(API_ENDPOINTS.AUTH.LOGIN)) {
    return false;
  }

  if (
    clean === API_ENDPOINTS.AUTH.REFRESH ||
    clean === API_ENDPOINTS.AUTH.LOGOUT ||
    clean === API_ENDPOINTS.AUTH.LOGOUT_ALL ||
    clean.startsWith(`${API_ENDPOINTS.AUTH.SESSIONS}/`) ||
    clean.endsWith(API_ENDPOINTS.AUTH.REFRESH) ||
    clean.endsWith(API_ENDPOINTS.AUTH.LOGOUT) ||
    clean.endsWith(API_ENDPOINTS.AUTH.LOGOUT_ALL) ||
    clean.includes('/auth/sessions/')
  ) {
    return true;
  }

  const normalizedMethod = (method ?? 'GET').toUpperCase();
  return !['GET', 'HEAD', 'OPTIONS'].includes(normalizedMethod);
}

export function detachInterceptors(client: AxiosInstance): void {
  const existing = attachedClients.get(client);
  if (existing) {
    client.interceptors.request.eject(existing.requestId);
    client.interceptors.response.eject(existing.responseId);
    if (existing.ownsCoordinator) {
      existing.coordinator.dispose();
    }
    attachedClients.delete(client);
  }
}

/**
 * Registers standardized request auth/CSRF injection, single-flight + cross-tab coordinated
 * refresh retry, and normalized API error handling on an Axios instance without duplicate registration.
 */
export function attachInterceptors(
  client: AxiosInstance,
  options: AttachInterceptorsOptions = {},
): void {
  detachInterceptors(client);

  const tokenStore = options.tokenStore ?? defaultTokenStorage;
  const ownsCoordinator = !options.coordinator;
  const coordinator =
    options.coordinator ??
    createCrossTabAuthCoordinator({
      tokenStore,
      onSessionInvalidated: options.onSessionInvalidated,
    });

  const requestId = client.interceptors.request.use((config: InternalAxiosRequestConfig) => {
    const retriable = config as InternalAxiosRequestConfig & RetriableRequestConfig;
    const { sameApi, path } = getRelativeApiPath(config, client);
    if (!sameApi) {
      return config;
    }

    const headers = AxiosHeaders.from(config.headers);
    config.withCredentials = true;

    const accessToken = tokenStore.getAccessToken();
    if (accessToken && !retriable._skipAuthHeader && !isLoginOrRefreshPath(path)) {
      if (retriable._retry || !headers.has('Authorization')) {
        headers.set('Authorization', `Bearer ${accessToken}`);
      }
    }

    if (requiresCsrfHeader(path, config.method)) {
      const csrfToken = tokenStore.resolveCsrfToken();
      if (csrfToken && (retriable._retry || !headers.has(appConfig.csrfHeaderName))) {
        headers.set(appConfig.csrfHeaderName, csrfToken);
      }
    }

    config.headers = headers;
    return config;
  });

  const responseId = client.interceptors.response.use(
    (response) => response,
    async (error: AxiosError<ApiErrorResponse>) => {
      const originalConfig = error.config as (InternalAxiosRequestConfig & RetriableRequestConfig) | undefined;
      const status = error.response?.status;

      if (originalConfig && status === 401 && !originalConfig._skipAuthRefresh && !originalConfig._retry) {
        const { sameApi, path } = getRelativeApiPath(originalConfig, client);
        if (sameApi && !isAuthRefreshExcludedPath(path)) {
          originalConfig._retry = true;
          const freshAccessToken = await coordinator.runCoordinatedRefresh(async () => {
            const refreshConfig: RetriableRequestConfig = {
              _skipAuthHeader: true,
              _skipAuthRefresh: true,
              withCredentials: true,
            };
            const res = await client.post<ApiSuccessResponse<AuthTokenResponse>>(
              API_ENDPOINTS.AUTH.REFRESH,
              undefined,
              refreshConfig,
            );
            const accessToken = res.data?.data?.accessToken;
            if (!accessToken) {
              throw new NormalizedApiError(401, 'UNAUTHORIZED', 'Authentication required');
            }

            const headerCsrf =
              typeof res.headers?.['x-csrf-token'] === 'string'
                ? res.headers['x-csrf-token']
                : undefined;
            const csrfToken = res.data?.data?.csrfToken ?? headerCsrf;
            return { accessToken, csrfToken };
          });

          const retryHeaders = AxiosHeaders.from(originalConfig.headers);
          retryHeaders.set('Authorization', `Bearer ${freshAccessToken}`);
          originalConfig.headers = retryHeaders;
          return client.request(originalConfig);
        }
      }

      return Promise.reject(normalizeAxiosError(error));
    },
  );

  attachedClients.set(client, { requestId, responseId, ownsCoordinator, coordinator });
}
