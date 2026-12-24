import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { productionService } from '../services/production.service';

export function useProductionLookupsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.production.lookups,
    queryFn: () => productionService.getLookups(),
    enabled,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useWorkOrdersListQuery(params?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.production.list(params),
    queryFn: () => productionService.listWorkOrders(params),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useWorkOrderDetailQuery(workOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.production.detail(workOrderId),
    queryFn: () => productionService.getWorkOrderDetail(workOrderId),
    enabled: Boolean(workOrderId),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useCreateWorkOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (body: Record<string, unknown>) => productionService.createWorkOrder(body),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.production.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.all });
    },
  });
}

export function useWorkOrderLifecycleMutation(workOrderId: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.production.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
  };

  return {
    release: useMutation({
      mutationFn: () => productionService.releaseWorkOrder(workOrderId),
      onSuccess: invalidate,
    }),
    hold: useMutation({
      mutationFn: (reason: string) => productionService.holdWorkOrder(workOrderId, reason),
      onSuccess: invalidate,
    }),
    resume: useMutation({
      mutationFn: (reason: string) => productionService.resumeWorkOrder(workOrderId, reason),
      onSuccess: invalidate,
    }),
    cancel: useMutation({
      mutationFn: (reason: string) => productionService.cancelWorkOrder(workOrderId, reason),
      onSuccess: invalidate,
    }),
    complete: useMutation({
      mutationFn: () => productionService.completeWorkOrder(workOrderId),
      onSuccess: invalidate,
    }),
    update: useMutation({
      mutationFn: (body: Record<string, unknown>) =>
        productionService.updateWorkOrder(workOrderId, body),
      onSuccess: invalidate,
    }),
  };
}

export function useOperationExecutionMutation(workOrderId: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.production.detail(workOrderId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.production.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.dashboard.all });
  };

  return {
    assign: useMutation({
      mutationFn: (args: {
        operationId: string;
        machineId?: string | null;
        employeeId?: string | null;
      }) =>
        productionService.assignOperationResources(workOrderId, args.operationId, {
          machineId: args.machineId,
          employeeId: args.employeeId,
        }),
      onSuccess: invalidate,
    }),
    start: useMutation({
      mutationFn: (args: { operationId: string; notes?: string | null }) =>
        productionService.startOperation(workOrderId, args.operationId, args.notes),
      onSuccess: invalidate,
    }),
    pause: useMutation({
      mutationFn: (args: { operationId: string; notes?: string | null }) =>
        productionService.pauseOperation(workOrderId, args.operationId, args.notes),
      onSuccess: invalidate,
    }),
    logEntry: useMutation({
      mutationFn: (args: { operationId: string; body: Record<string, unknown> }) =>
        productionService.logOperationEntry(workOrderId, args.operationId, args.body),
      onSuccess: invalidate,
    }),
    submitToQc: useMutation({
      mutationFn: (args: {
        operationId: string;
        batchQty?: number | null;
        notes?: string | null;
      }) =>
        productionService.submitOperationToQc(workOrderId, args.operationId, {
          batchQty: args.batchQty,
          notes: args.notes,
        }),
      onSuccess: invalidate,
    }),
    uploadDoc: useMutation({
      mutationFn: (args: {
        file: File;
        operationId?: string | null;
        documentCategory?: string;
        notes?: string | null;
      }) =>
        productionService.uploadDocument(workOrderId, args.file, {
          operationId: args.operationId,
          documentCategory: args.documentCategory,
          notes: args.notes,
        }),
      onSuccess: invalidate,
    }),
  };
}
