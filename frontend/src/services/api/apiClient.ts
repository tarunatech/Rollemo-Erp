import axios, { type AxiosRequestConfig } from 'axios';
import { appConfig } from '@/app/config/app.config';
import { crossTabAuthCoordinator } from '@/modules/auth/services/crossTabAuthCoordinator';
import { tokenStorage } from '@/services/storage/tokenStorage';
import { useAuthStore } from '@/store/auth.store';
import type { ApiSuccessResponse, PaginationMeta } from '@/types/api.types';
import { attachInterceptors } from './interceptors';

export const apiClient = axios.create({
  baseURL: appConfig.apiBaseUrl,
  timeout: appConfig.requestTimeoutMs,
  withCredentials: true,
  headers: {
    Accept: 'application/json',
    'Content-Type': 'application/json',
  },
});

crossTabAuthCoordinator.setSessionInvalidatedHandler(() => {
  useAuthStore.getState().resetAuthState();
});

attachInterceptors(apiClient, {
  coordinator: crossTabAuthCoordinator,
  tokenStore: tokenStorage,
});

export interface PaginatedResult<T> {
  data: T[];
  meta?: PaginationMeta;
}

export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.get<ApiSuccessResponse<T>>(url, config);
  return response.data.data;
}

export async function apiGetPaginated<T>(
  url: string,
  config?: AxiosRequestConfig,
): Promise<PaginatedResult<T>> {
  const response = await apiClient.get<ApiSuccessResponse<T[]>>(url, config);
  return {
    data: response.data.data,
    meta: response.data.meta,
  };
}

export async function apiPost<T, B = unknown>(
  url: string,
  body?: B,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.post<ApiSuccessResponse<T>>(url, body, config);
  return response.data.data;
}

export async function apiPut<T, B = unknown>(
  url: string,
  body?: B,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.put<ApiSuccessResponse<T>>(url, body, config);
  return response.data.data;
}

export async function apiPatch<T, B = unknown>(
  url: string,
  body?: B,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.patch<ApiSuccessResponse<T>>(url, body, config);
  return response.data.data;
}

export async function apiDelete<T = void>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.delete<ApiSuccessResponse<T>>(url, config);
  return response.data.data;
}
