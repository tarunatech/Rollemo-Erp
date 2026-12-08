import { useQuery } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { dashboardService } from '../services/dashboard.service';

export function useHealthStatus() {
  return useQuery({
    queryKey: QUERY_KEYS.health,
    queryFn: ({ signal }) => dashboardService.getSystemHealth(signal),
    staleTime: CACHE_POLICIES.REALTIME.staleTime,
    gcTime: CACHE_POLICIES.REALTIME.gcTime,
  });
}
