import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { costingService } from '../services/costing.service';
import type {
  CostingSheetDetailRecord,
  CostingSheetListFilters,
  CreateCostingSheetPayload,
  CreateMaterialItemPayload,
  CreateProcessOpPayload,
  CreateQuantityBreakPayload,
  CreateToolingChargePayload,
  ReviseCostingSheetPayload,
  UpdateCostingSheetPayload,
  UpdateMaterialItemPayload,
  UpdateProcessOpPayload,
  UpdateQuantityBreakPayload,
  UpdateToolingChargePayload,
} from '../types/costing.types';

export function useCostingSheetsListQuery(filters: CostingSheetListFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.costing.list(filters as Record<string, unknown>),
    queryFn: () => costingService.listCostingSheets(filters),
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useRfqItemCostingSheetsQuery(rfqItemId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.costing.rfqItemSheets(rfqItemId),
    queryFn: () => costingService.listRfqItemSheets(rfqItemId),
    enabled: Boolean(rfqItemId),
    staleTime: 0,
  });
}

export function useCostingSheetDetailQuery(costingSheetId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.costing.sheet(costingSheetId),
    queryFn: () => costingService.getCostingSheet(costingSheetId),
    enabled: Boolean(costingSheetId),
    staleTime: 0,
  });
}

function syncUpdatedSheetAndInvalidate(
  qc: ReturnType<typeof useQueryClient>,
  updated: CostingSheetDetailRecord,
) {
  qc.setQueryData(QUERY_KEYS.costing.sheet(updated.id), updated);
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.lists() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqItemSheets(updated.rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqSummary(updated.rfqId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.itemCostingSheets(updated.rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.itemContext(updated.rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.queues() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.costingSummary(updated.rfqId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.detail(updated.rfqId) });
}

export function useCostingSheetMutations(rfqItemId: string, rfqId?: string) {
  const qc = useQueryClient();

  const createSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateCostingSheetPayload) =>
      costingService.createCostingSheet(rfqItemId, payload),
    onSuccess: (created) => {
      syncUpdatedSheetAndInvalidate(qc, created);
      toast.success(`Created costing sheet ${created.costingNumber} (v${created.versionNumber})`);
    },
  });

  const reviseSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      costingSheetId,
      payload,
    }: {
      costingSheetId: string;
      payload: ReviseCostingSheetPayload;
    }) => costingService.reviseCostingSheet(costingSheetId, payload),
    onSuccess: (created) => {
      syncUpdatedSheetAndInvalidate(qc, created);
      toast.success(`Created revision ${created.costingNumber} (v${created.versionNumber})`);
    },
  });

  const updateHeader = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      costingSheetId,
      payload,
    }: {
      costingSheetId: string;
      payload: UpdateCostingSheetPayload;
    }) => costingService.updateCostingSheetHeader(costingSheetId, payload),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(`Saved header parameters for ${updated.costingNumber}`);
    },
  });

  const assignSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      costingSheetId,
      assignedToUserId,
    }: {
      costingSheetId: string;
      assignedToUserId: string | null;
    }) => costingService.assignCostingSheet(costingSheetId, assignedToUserId),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(
        updated.assignedToUser
          ? `Assigned ${updated.costingNumber} to ${updated.assignedToUser.email}`
          : `Cleared assignment on ${updated.costingNumber}`,
      );
    },
  });

  const calculateSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (costingSheetId: string) => costingService.calculateCostingSheet(costingSheetId),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(`Calculated ${updated.costingNumber} (${updated.currencyCode} ${updated.recommendedSellingPricePerUnit ?? '—'}/unit)`);
    },
  });

  const submitSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ costingSheetId, notes }: { costingSheetId: string; notes?: string | null }) =>
      costingService.submitCostingSheet(costingSheetId, notes),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(`Submitted ${updated.costingNumber} for approval`);
    },
  });

  const approveSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ costingSheetId, notes }: { costingSheetId: string; notes?: string | null }) =>
      costingService.approveCostingSheet(costingSheetId, notes),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(`Approved ${updated.costingNumber}`);
    },
  });

  const rejectSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ costingSheetId, reason }: { costingSheetId: string; reason: string }) =>
      costingService.rejectCostingSheet(costingSheetId, reason),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(`Rejected ${updated.costingNumber}`);
    },
  });

  const cancelSheet = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ costingSheetId, reason }: { costingSheetId: string; reason: string }) =>
      costingService.cancelCostingSheet(costingSheetId, reason),
    onSuccess: (updated) => {
      syncUpdatedSheetAndInvalidate(qc, updated);
      toast.success(`Cancelled ${updated.costingNumber}`);
    },
  });

  const acknowledgeInvalidation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      costingSheetId,
      invalidationId,
    }: {
      costingSheetId: string;
      invalidationId: string;
    }) => costingService.acknowledgeInvalidation(costingSheetId, invalidationId),
    onSuccess: (_ack, vars) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.sheet(vars.costingSheetId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqItemSheets(rfqItemId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.lists() });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.itemCostingSheets(rfqItemId) });
      if (rfqId) {
        void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.costingSummary(rfqId) });
      }
      toast.success('Acknowledged engineering invalidation');
    },
  });

  return {
    createSheet,
    reviseSheet,
    updateHeader,
    assignSheet,
    calculateSheet,
    submitSheet,
    approveSheet,
    rejectSheet,
    cancelSheet,
    acknowledgeInvalidation,
  };
}

export function useCostingLineMutations(costingSheetId: string) {
  const qc = useQueryClient();

  const onUpdated = (updated: CostingSheetDetailRecord) => {
    syncUpdatedSheetAndInvalidate(qc, updated);
  };

  const addMaterial = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateMaterialItemPayload) =>
      costingService.addMaterialItem(costingSheetId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Material item added');
    },
  });

  const updateMaterial = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      materialItemId,
      payload,
    }: {
      materialItemId: string;
      payload: UpdateMaterialItemPayload;
    }) => costingService.updateMaterialItem(costingSheetId, materialItemId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Material item updated');
    },
  });

  const deleteMaterial = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (materialItemId: string) =>
      costingService.deleteMaterialItem(costingSheetId, materialItemId),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Material item removed');
    },
  });

  const addProcessOp = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateProcessOpPayload) =>
      costingService.addProcessOperation(costingSheetId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Process operation added');
    },
  });

  const updateProcessOp = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      operationId,
      payload,
    }: {
      operationId: string;
      payload: UpdateProcessOpPayload;
    }) => costingService.updateProcessOperation(costingSheetId, operationId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Process operation updated');
    },
  });

  const deleteProcessOp = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (operationId: string) =>
      costingService.deleteProcessOperation(costingSheetId, operationId),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Process operation removed');
    },
  });

  const addCharge = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateToolingChargePayload) =>
      costingService.addToolingOrCharge(costingSheetId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Tooling / charge line added');
    },
  });

  const updateCharge = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      chargeId,
      payload,
    }: {
      chargeId: string;
      payload: UpdateToolingChargePayload;
    }) => costingService.updateToolingOrCharge(costingSheetId, chargeId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Tooling / charge line updated');
    },
  });

  const deleteCharge = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (chargeId: string) =>
      costingService.deleteToolingOrCharge(costingSheetId, chargeId),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Tooling / charge line removed');
    },
  });

  const addQuantityBreak = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateQuantityBreakPayload) =>
      costingService.addQuantityBreak(costingSheetId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Quantity break added');
    },
  });

  const updateQuantityBreak = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      quantityBreakId,
      payload,
    }: {
      quantityBreakId: string;
      payload: UpdateQuantityBreakPayload;
    }) => costingService.updateQuantityBreak(costingSheetId, quantityBreakId, payload),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Quantity break updated');
    },
  });

  const deleteQuantityBreak = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (quantityBreakId: string) =>
      costingService.deleteQuantityBreak(costingSheetId, quantityBreakId),
    onSuccess: (updated) => {
      onUpdated(updated);
      toast.success('Quantity break removed');
    },
  });

  return {
    addMaterial,
    updateMaterial,
    deleteMaterial,
    addProcessOp,
    updateProcessOp,
    deleteProcessOp,
    addCharge,
    updateCharge,
    deleteCharge,
    addQuantityBreak,
    updateQuantityBreak,
    deleteQuantityBreak,
  };
}
