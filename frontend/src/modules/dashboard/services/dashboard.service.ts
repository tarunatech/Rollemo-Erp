import { apiGet } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { HealthStatusResponse } from '../types/dashboard.types';

export const dashboardService = {
  getSystemHealth(signal?: AbortSignal): Promise<HealthStatusResponse> {
    return apiGet<HealthStatusResponse>(API_ENDPOINTS.HEALTH, { signal });
  },
};
