import type { AxiosError, AxiosInstance, InternalAxiosRequestConfig } from 'axios';
import { tokenStorage } from '@/services/storage/tokenStorage';
import type { ApiErrorResponse } from '@/types/api.types';

export class NormalizedApiError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'NormalizedApiError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function attachInterceptors(client: AxiosInstance): void {
  client.interceptors.request.use(
    (config: InternalAxiosRequestConfig) => {
      const token = tokenStorage.getToken();
      if (token) {
        config.headers.Authorization = `Bearer ${token}`;
      }
      return config;
    },
    (error: unknown) => Promise.reject(error),
  );

  client.interceptors.response.use(
    (response) => response,
    (error: AxiosError<ApiErrorResponse>) => {
      if (error.code === 'ERR_CANCELED') {
        return Promise.reject(new NormalizedApiError(0, 'REQUEST_CANCELED', 'Request was canceled'));
      }

      if (!error.response) {
        return Promise.reject(
          new NormalizedApiError(
            0,
            'NETWORK_ERROR',
            'Unable to reach the Rollamo ERP server. Check your connection.',
          ),
        );
      }

      const status = error.response.status;
      const apiError = error.response.data?.error;

      if (status === 401) {
        tokenStorage.clearToken();
      }

      return Promise.reject(
        new NormalizedApiError(
          status,
          apiError?.code ?? 'API_ERROR',
          apiError?.message ?? error.message ?? 'Request failed',
          apiError?.details,
        ),
      );
    },
  );
}
