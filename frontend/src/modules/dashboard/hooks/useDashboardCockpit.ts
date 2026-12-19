import { useQuery } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { dashboardService } from '../services/dashboard.service';
import type { DashboardQueryParams } from '../types/dashboard.types';

export function useDashboardCockpit(params: DashboardQueryParams, enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.dashboard.cockpit(params as Record<string, unknown>),
    queryFn: ({ signal }) => dashboardService.getCockpit(params, signal),
    enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
    gcTime: CACHE_POLICIES.STANDARD.gcTime,
  });
}
