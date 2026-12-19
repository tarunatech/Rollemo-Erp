import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { routingService } from '../services/routing.service';
import type { RoutingOperationPayload } from '../types/routing.types';

export function useRoutingLookupsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.routing.lookups,
    queryFn: () => routingService.getLookups(),
    enabled,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useRoutingsListQuery(params?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.routing.list(params),
    queryFn: () => routingService.listRoutings(params),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useRoutingDetailQuery(routingId: string, revisionId?: string) {
  return useQuery({
    queryKey: QUERY_KEYS.routing.detail(routingId, revisionId),
    queryFn: () => routingService.getRoutingDetail(routingId, revisionId),
    enabled: Boolean(routingId),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useRoutingCompareQuery(
  routingId: string,
  baseRevisionId?: string,
  targetRevisionId?: string,
) {
  return useQuery({
    queryKey: QUERY_KEYS.routing.compare(
      routingId,
      baseRevisionId ?? '',
      targetRevisionId ?? '',
    ),
    queryFn: () =>
      routingService.compareRevisions(routingId, baseRevisionId!, targetRevisionId!),
    enabled: Boolean(
      routingId && baseRevisionId && targetRevisionId && baseRevisionId !== targetRevisionId,
    ),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useCreateRoutingMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => routingService.createRouting(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
    },
  });
}

export function useUpdateRoutingHeaderMutation(routingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => routingService.updateHeader(routingId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
    },
  });
}

export function useCreateRoutingRevisionMutation(routingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => routingService.createRevision(routingId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
    },
  });
}

export function useRoutingRevisionLifecycleMutation(routingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (params: {
      revisionId: string;
      action: 'submit' | 'reject' | 'approve' | 'activate' | 'deactivate';
      activateImmediately?: boolean;
      notes?: string | null;
    }) => {
      if (params.action === 'submit') {
        return routingService.submitRevision(routingId, params.revisionId);
      }
      if (params.action === 'reject') {
        return routingService.rejectRevision(routingId, params.revisionId);
      }
      if (params.action === 'approve') {
        return routingService.approveRevision(routingId, params.revisionId, {
          activateImmediately: params.activateImmediately ?? true,
          notes: params.notes,
        });
      }
      if (params.action === 'activate') {
        return routingService.activateRevision(routingId, params.revisionId);
      }
      return routingService.deactivateRevision(routingId, params.revisionId);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
    },
  });
}

export function useSaveRoutingOperationMutation(routingId: string, revisionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (params: { operationId?: string; body: RoutingOperationPayload }) =>
      params.operationId
        ? routingService.updateOperation(routingId, revisionId, params.operationId, params.body)
        : routingService.addOperation(routingId, revisionId, params.body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
    },
  });
}

export function useDeleteRoutingOperationMutation(routingId: string, revisionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (operationId: string) =>
      routingService.deleteOperation(routingId, revisionId, operationId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
    },
  });
}

export function useReorderRoutingOperationsMutation(routingId: string, revisionId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (
      items: Array<{
        operationId: string;
        operationSequence: number;
        dependsOnOperationSequence?: number | null;
      }>,
    ) => routingService.reorderOperations(routingId, revisionId, items),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
    },
  });
}

export function useInstantiateProductionFromRoutingMutation(routingId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: {
      routingRevisionId?: string | null;
      bomRevisionId?: string | null;
      lotNumber?: string | null;
      plannedQty: number;
      notes?: string | null;
    }) => routingService.instantiateProductionWorkOrder(routingId, body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.routing.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
    },
  });
}
