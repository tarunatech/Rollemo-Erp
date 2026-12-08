import axios, { type AxiosRequestConfig } from 'axios';
import { appConfig } from '@/app/config/app.config';
import type { ApiSuccessResponse } from '@/types/api.types';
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

attachInterceptors(apiClient);

export async function apiGet<T>(url: string, config?: AxiosRequestConfig): Promise<T> {
  const response = await apiClient.get<ApiSuccessResponse<T>>(url, config);
  return response.data.data;
}

export async function apiPost<T, B = unknown>(
  url: string,
  body?: B,
  config?: AxiosRequestConfig,
): Promise<T> {
  const response = await apiClient.post<ApiSuccessResponse<T>>(url, body, config);
  return response.data.data;
}
