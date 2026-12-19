import { apiGet } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  DashboardCockpitResponse,
  DashboardQueryParams,
  HealthStatusResponse,
} from '../types/dashboard.types';

export const dashboardService = {
  getSystemHealth(signal?: AbortSignal): Promise<HealthStatusResponse> {
    return apiGet<HealthStatusResponse>(API_ENDPOINTS.HEALTH, { signal });
  },

  getCockpit(
    params: DashboardQueryParams = {},
    signal?: AbortSignal,
  ): Promise<DashboardCockpitResponse> {
    return apiGet<DashboardCockpitResponse>(API_ENDPOINTS.DASHBOARD.COCKPIT, {
      params,
      signal,
    });
  },
};
