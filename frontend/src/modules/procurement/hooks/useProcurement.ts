import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { procurementService } from '../services/procurement.service';
import type {
  CreateGrnPayload,
  CreatePurchaseOrderPayload,
} from '../types/procurement.types';

export function useProcurementDashboardQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.procurement.dashboard,
    queryFn: () => procurementService.getDashboard(),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useProcurementLookupsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.procurement.lookups,
    queryFn: () => procurementService.getLookups(),
    enabled,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function usePurchaseOrdersListQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.procurement.poList(params),
    queryFn: () => procurementService.listPurchaseOrders(params),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function usePurchaseOrderDetailQuery(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.procurement.poDetail(id),
    queryFn: () => procurementService.getPurchaseOrderDetail(id),
    enabled: Boolean(id),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useGrnsListQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.procurement.grnList(params),
    queryFn: () => procurementService.listGrns(params),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useGrnDetailQuery(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.procurement.grnDetail(id),
    queryFn: () => procurementService.getGrnDetail(id),
    enabled: Boolean(id),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useCreatePurchaseOrderMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreatePurchaseOrderPayload) =>
      procurementService.createPurchaseOrder(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.procurement.all });
    },
  });
}

export function usePurchaseOrderActionMutation(id: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.procurement.all });
  };
  return {
    updateDraft: useMutation({
      mutationFn: (payload: {
        expectedDeliveryDate?: string | null;
        deliveryAddress?: string | null;
        otherChargesAmount?: string;
        notes?: string | null;
        remarks?: string | null;
      }) => procurementService.updateDraftPo(id, payload),
      onSuccess: invalidate,
    }),
    submit: useMutation({
      mutationFn: (notes?: string) => procurementService.submitPo(id, notes),
      onSuccess: invalidate,
    }),
    approve: useMutation({
      mutationFn: (notes?: string) => procurementService.approvePo(id, notes),
      onSuccess: invalidate,
    }),
    reject: useMutation({
      mutationFn: (reason: string) => procurementService.rejectPo(id, reason),
      onSuccess: invalidate,
    }),
    cancel: useMutation({
      mutationFn: (reason: string) => procurementService.cancelPo(id, reason),
      onSuccess: invalidate,
    }),
    close: useMutation({
      mutationFn: (reason: string) => procurementService.closePo(id, reason),
      onSuccess: invalidate,
    }),
  };
}

export function useCreateGrnMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateGrnPayload) => procurementService.createGrn(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.procurement.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.inventory.all });
    },
  });
}

export function useGrnActionMutation(id: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.procurement.all });
  };
  return {
    recordQc: useMutation({
      mutationFn: (payload: {
        lines: Array<{
          grnLineId: string;
          acceptedQty: string;
          rejectedQty: string;
          quarantinedQty?: string;
          qcInspectionId?: string | null;
        }>;
        notes?: string | null;
      }) => procurementService.recordGrnQcResult(id, payload),
      onSuccess: invalidate,
    }),
    reverse: useMutation({
      mutationFn: (reason: string) => procurementService.reverseGrn(id, reason),
      onSuccess: invalidate,
    }),
  };
}
