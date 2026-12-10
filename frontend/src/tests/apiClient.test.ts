import axios, { AxiosError, AxiosHeaders, type AxiosAdapter } from 'axios';
import { describe, expect, it, vi } from 'vitest';
import { appConfig } from '@/app/config/app.config';
import {
  apiClient,
  apiGet,
  apiGetPaginated,
  apiPost,
} from '@/services/api/apiClient';
import { attachInterceptors, NormalizedApiError } from '@/services/api/interceptors';
import { tokenStorage } from '@/services/storage/tokenStorage';

describe('Frontend API client & interceptors', () => {
  it('configures apiClient with env baseURL, timeout, and credentials', () => {
    expect(apiClient.defaults.baseURL).toBe(appConfig.apiBaseUrl);
    expect(apiClient.defaults.withCredentials).toBe(true);
    expect(apiClient.defaults.timeout).toBe(15_000);
  });

  it('unwraps ApiSuccessResponse and PaginatedResult using mocked adapter', async () => {
    const originalAdapter = apiClient.defaults.adapter;

    const mockAdapter: AxiosAdapter = async (config) => {
      if (config.url === '/items') {
        return {
          status: 200,
          statusText: 'OK',
          headers: {},
          config,
          data: {
            success: true,
            data: [{ id: '1', code: 'DIE-001' }],
            meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
          },
        };
      }

      return {
        status: 200,
        statusText: 'OK',
        headers: {},
        config,
        data: {
          success: true,
          data: { ok: true },
        },
      };
    };

    apiClient.defaults.adapter = mockAdapter;
    try {
      const postRes = await apiPost<{ ok: boolean }, { ping: boolean }>('/ping', { ping: true });
      expect(postRes).toEqual({ ok: true });

      const getRes = await apiGet<{ ok: boolean }>('/ping');
      expect(getRes).toEqual({ ok: true });

      const pageRes = await apiGetPaginated<{ id: string; code: string }>('/items');
      expect(pageRes.data).toHaveLength(1);
      expect(pageRes.meta?.total).toBe(1);
    } finally {
      apiClient.defaults.adapter = originalAdapter;
    }
  });

  it('normalizes canceled, network, and API errors via attachInterceptors', async () => {
    const client = axios.create();
    attachInterceptors(client);

    client.defaults.adapter = async () => {
      const err = new AxiosError('canceled', 'ERR_CANCELED');
      throw err;
    };
    await expect(client.get('/test')).rejects.toMatchObject({
      name: 'NormalizedApiError',
      statusCode: 0,
      code: 'REQUEST_CANCELED',
    });

    client.defaults.adapter = async () => {
      throw new AxiosError('Network Error', 'ERR_NETWORK');
    };
    await expect(client.get('/test')).rejects.toMatchObject({
      name: 'NormalizedApiError',
      statusCode: 0,
      code: 'NETWORK_ERROR',
    });

    client.defaults.adapter = async (config) => {
      throw new AxiosError(
        'Request failed',
        'ERR_BAD_REQUEST',
        config,
        undefined,
        {
          status: 422,
          statusText: 'Unprocessable Entity',
          headers: {},
          config: { ...config, headers: new AxiosHeaders() },
          data: {
            success: false,
            error: {
              code: 'VALIDATION_ERROR',
              message: 'Invalid part code',
              details: { partCode: ['Required'] },
            },
          },
        },
      );
    };

    await expect(client.get('/test')).rejects.toEqual(
      new NormalizedApiError(422, 'VALIDATION_ERROR', 'Invalid part code', {
        partCode: ['Required'],
      }),
    );
  });

  it('never writes tokens to localStorage or sessionStorage', () => {
    const localSetSpy = vi.spyOn(Storage.prototype, 'setItem');
    tokenStorage.setToken('ephemeral-memory-token');
    expect(tokenStorage.getToken()).toBe('ephemeral-memory-token');
    expect(localSetSpy).not.toHaveBeenCalled();
    tokenStorage.clearToken();
    expect(tokenStorage.getToken()).toBeNull();
  });
});
