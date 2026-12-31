import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { dispatchService } from '../services/dispatch.service';

export function useDispatchLookups() {
  return useQuery({
    queryKey: QUERY_KEYS.dispatch.lookups(),
    queryFn: () => dispatchService.getLookups(),
  });
}

export function useDispatchSalesOrderContext(salesOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.dispatch.salesOrderContext(salesOrderId),
    queryFn: () => dispatchService.getSalesOrderForDispatch(salesOrderId),
    enabled: Boolean(salesOrderId),
  });
}

export function useDeliveryChallans(params?: {
  page?: number;
  limit?: number;
  status?: string;
  salesOrderId?: string;
  search?: string;
}) {
  return useQuery({
    queryKey: QUERY_KEYS.dispatch.challans(params),
    queryFn: () => dispatchService.listChallans(params),
  });
}

export function useDeliveryChallanDetail(id: string | null) {
  return useQuery({
    queryKey: QUERY_KEYS.dispatch.challanDetail(id ?? ''),
    queryFn: () => dispatchService.getChallan(id ?? ''),
    enabled: Boolean(id),
  });
}

export function useDispatchMutations() {
  const qc = useQueryClient();

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.dispatch.root });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.finance.root });
  };

  return {
    createDraftChallan: useMutation({
      mutationFn: (body: unknown) => dispatchService.createDraftChallan(body),
      onSuccess: invalidate,
    }),
    updateDraftChallan: useMutation({
      mutationFn: ({ id, body }: { id: string; body: unknown }) =>
        dispatchService.updateDraftChallan(id, body),
      onSuccess: invalidate,
    }),
    finalizeDispatch: useMutation({
      mutationFn: (id: string) => dispatchService.finalizeDispatch(id),
      onSuccess: invalidate,
    }),
    confirmDelivery: useMutation({
      mutationFn: ({
        id,
        body,
      }: {
        id: string;
        body: {
          notes?: string | null;
          lines: Array<{ challanLineId: string; deliveredQtyDelta: string }>;
        };
      }) => dispatchService.confirmDelivery(id, body),
      onSuccess: invalidate,
    }),
    cancelChallan: useMutation({
      mutationFn: ({ id, reason }: { id: string; reason: string }) =>
        dispatchService.cancelChallan(id, reason),
      onSuccess: invalidate,
    }),
  };
}
