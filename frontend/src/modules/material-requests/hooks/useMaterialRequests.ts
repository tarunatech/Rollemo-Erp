import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { materialRequestsService } from '../services/materialRequests.service';
import type {
  CreateFromMrpPayload,
  CreateMaterialRequestPayload,
  FulfillMaterialRequestPayload,
  ReviewMaterialRequestPayload,
} from '../types/materialRequests.types';

export function useMaterialRequestsDashboardQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.materialRequests.dashboard,
    queryFn: () => materialRequestsService.getDashboard(),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMaterialRequestsLookupsQuery(enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.materialRequests.lookups,
    queryFn: () => materialRequestsService.getLookups(),
    enabled,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMaterialRequestsListQuery(params: Record<string, unknown> = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.materialRequests.list(params),
    queryFn: () => materialRequestsService.list(params),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMaterialRequestDetailQuery(id: string) {
  return useQuery({
    queryKey: QUERY_KEYS.materialRequests.detail(id),
    queryFn: () => materialRequestsService.getDetail(id),
    enabled: Boolean(id),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useCreateMaterialRequestMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateMaterialRequestPayload) => materialRequestsService.create(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.materialRequests.all });
    },
  });
}

export function useCreateMaterialRequestFromMrpMutation() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateFromMrpPayload) => materialRequestsService.createFromMrp(payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.materialRequests.all });
    },
  });
}

export function useMaterialRequestActionMutation(id: string) {
  const qc = useQueryClient();
  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.materialRequests.all });
  };

  return {
    updateDraft: useMutation({
      mutationFn: (payload: {
        requestingDepartment?: string;
        requiredByDate?: string;
        purpose?: string;
        remarks?: string | null;
      }) => materialRequestsService.updateDraft(id, payload),
      onSuccess: invalidate,
    }),
    submit: useMutation({
      mutationFn: (notes?: string) => materialRequestsService.submit(id, notes),
      onSuccess: invalidate,
    }),
    review: useMutation({
      mutationFn: (payload: ReviewMaterialRequestPayload) =>
        materialRequestsService.review(id, payload),
      onSuccess: invalidate,
    }),
    cancel: useMutation({
      mutationFn: (reason: string) => materialRequestsService.cancel(id, reason),
      onSuccess: invalidate,
    }),
    fulfill: useMutation({
      mutationFn: (payload: FulfillMaterialRequestPayload) =>
        materialRequestsService.fulfill(id, payload),
      onSuccess: invalidate,
    }),
  };
}
