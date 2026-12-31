import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { mrpService } from '../services/mrp.service';
import type { CreateMrpPlanPayload, RecalculateMrpPlanPayload } from '../types/mrp.types';

export function useMrpDashboardQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.mrp.dashboard,
    queryFn: () => mrpService.getDashboard(),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMrpLookupsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.mrp.lookups,
    queryFn: () => mrpService.getLookups(),
    enabled,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMrpPlansQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.mrp.plans(params),
    queryFn: () => mrpService.listPlans(params),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMrpPlanDetailQuery(planId: string, runId?: string) {
  return useQuery({
    queryKey: QUERY_KEYS.mrp.planDetail(planId, runId),
    queryFn: () => mrpService.getPlanDetail(planId, runId),
    enabled: Boolean(planId),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMrpCompareRunsQuery(
  planId: string,
  fromRunId?: string,
  toRunId?: string,
  enabled = false,
) {
  return useQuery({
    queryKey: QUERY_KEYS.mrp.compare(planId, fromRunId, toRunId),
    queryFn: () => mrpService.comparePlanRuns(planId, { fromRunId, toRunId }),
    enabled: enabled && Boolean(planId),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMrpShortagesQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.mrp.shortages(params),
    queryFn: () => mrpService.listShortages(params),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useCreateMrpPlanMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateMrpPlanPayload) => mrpService.createPlan(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.mrp.all });
    },
  });
}

export function useRecalculateMrpPlanMutation(planId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: RecalculateMrpPlanPayload) =>
      mrpService.recalculatePlan(planId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.mrp.all });
    },
  });
}

export function useAcknowledgeMrpShortageMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ shortageId, notes }: { shortageId: string; notes: string }) =>
      mrpService.acknowledgeShortage(shortageId, notes),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.mrp.all });
    },
  });
}
