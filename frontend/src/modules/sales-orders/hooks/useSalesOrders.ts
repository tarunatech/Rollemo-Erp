import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { salesOrdersService } from '../services/salesOrders.service';
import type {
  CreateSalesOrderPayload,
  RequestAmendmentPayload,
  SalesOrderDetailRecord,
  SalesOrderListFilters,
  UpdateDraftSalesOrderPayload,
  UploadableSalesOrderDocumentKind,
  UpsertItemDeliverySchedulesPayload,
} from '../types/salesOrders.types';

export function useSalesOrdersListQuery(filters: SalesOrderListFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.salesOrders.list(filters as Record<string, unknown>),
    queryFn: () => salesOrdersService.listSalesOrders(filters),
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useSalesOrderDetailQuery(salesOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.salesOrders.detail(salesOrderId),
    queryFn: () => salesOrdersService.getSalesOrder(salesOrderId),
    enabled: Boolean(salesOrderId),
    staleTime: 0,
  });
}

export function useSalesOrdersByQuotationQuery(quotationId: string, enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.salesOrders.byQuotation(quotationId),
    queryFn: () =>
      salesOrdersService.listSalesOrders({
        quotationId,
        page: 1,
        limit: 100,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      }),
    enabled: Boolean(quotationId) && enabled,
    staleTime: 0,
  });
}

export function useSalesOrdersByCustomerQuery(customerId: string, enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.salesOrders.byCustomer(customerId),
    queryFn: () =>
      salesOrdersService.listSalesOrders({
        customerId,
        page: 1,
        limit: 50,
        sortBy: 'createdAt',
        sortOrder: 'desc',
      }),
    enabled: Boolean(customerId) && enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

function invalidateSalesOrderScopes(
  qc: ReturnType<typeof useQueryClient>,
  salesOrderId: string,
  opts?: { customerId?: string; quotationId?: string; detail?: SalesOrderDetailRecord },
) {
  if (opts?.detail) {
    qc.setQueryData(QUERY_KEYS.salesOrders.detail(salesOrderId), opts.detail);
  } else {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.detail(salesOrderId) });
  }
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.lists() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.items(salesOrderId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.amendments(salesOrderId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.revisions(salesOrderId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.history(salesOrderId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.documents(salesOrderId) });

  const customerId = opts?.detail?.header.customerId ?? opts?.customerId;
  const quotationId = opts?.detail?.header.quotationId ?? opts?.quotationId;

  if (quotationId) {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.byQuotation(quotationId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.detail(quotationId) });
  }
  if (customerId) {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.salesOrders.byCustomer(customerId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.relatedCommercial(customerId) });
  }
}

export function useSalesOrderMutations(salesOrderId = '') {
  const qc = useQueryClient();

  const createSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateSalesOrderPayload) => salesOrdersService.createSalesOrder(payload),
    onSuccess: (created) => {
      invalidateSalesOrderScopes(qc, created.header.id, { detail: created });
      toast.success(`Created sales order ${created.header.displayNumber}`);
    },
  });

  const updateDraft = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, payload }: { id?: string; payload: UpdateDraftSalesOrderPayload }) =>
      salesOrdersService.updateDraft(id ?? salesOrderId, payload),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Updated draft ${updated.header.displayNumber}`);
    },
  });

  const upsertDeliverySchedules = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      itemId,
      payload,
    }: {
      itemId: string;
      payload: UpsertItemDeliverySchedulesPayload;
    }) => salesOrdersService.upsertItemDeliverySchedules(salesOrderId, itemId, payload),
    onSuccess: () => {
      invalidateSalesOrderScopes(qc, salesOrderId);
      toast.success('Saved item delivery schedules');
    },
  });

  const submitSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (remarks?: string | null) =>
      salesOrdersService.submitSalesOrder(salesOrderId, { remarks }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Submitted ${updated.header.displayNumber} for approval`);
    },
  });

  const approveSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (approvalNotes?: string | null) =>
      salesOrdersService.approveSalesOrder(salesOrderId, { approvalNotes }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Approved ${updated.header.displayNumber}`);
    },
  });

  const rejectSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (reason: string) => salesOrdersService.rejectSalesOrder(salesOrderId, { reason }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Returned ${updated.header.displayNumber} to draft`);
    },
  });

  const confirmSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { remarks?: string | null; committedDeliveryDate?: string | null }) =>
      salesOrdersService.confirmSalesOrder(salesOrderId, payload),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(
        `Confirmed ${updated.header.displayNumber} and generated official confirmation PDF`,
      );
    },
  });

  const holdSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (reason: string) => salesOrdersService.holdSalesOrder(salesOrderId, { reason }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Placed ${updated.header.displayNumber} on hold`);
    },
  });

  const resumeSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (remarks?: string | null) =>
      salesOrdersService.resumeSalesOrder(salesOrderId, { remarks }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Resumed ${updated.header.displayNumber}`);
    },
  });

  const cancelSalesOrder = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (reason: string) => salesOrdersService.cancelSalesOrder(salesOrderId, { reason }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(`Cancelled ${updated.header.displayNumber}`);
    },
  });

  const requestAmendment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: RequestAmendmentPayload) =>
      salesOrdersService.requestAmendment(salesOrderId, payload),
    onSuccess: () => {
      invalidateSalesOrderScopes(qc, salesOrderId);
      toast.success('Submitted sales order amendment request');
    },
  });

  const approveAmendment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ amendmentId, reviewNotes }: { amendmentId: string; reviewNotes?: string | null }) =>
      salesOrdersService.approveAmendment(salesOrderId, amendmentId, { reviewNotes }),
    onSuccess: (updated) => {
      invalidateSalesOrderScopes(qc, updated.header.id, { detail: updated });
      toast.success(
        `Approved amendment — updated to ${updated.header.displayNumber}`,
      );
    },
  });

  const rejectAmendment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ amendmentId, reviewNotes }: { amendmentId: string; reviewNotes: string }) =>
      salesOrdersService.rejectAmendment(salesOrderId, amendmentId, { reviewNotes }),
    onSuccess: () => {
      invalidateSalesOrderScopes(qc, salesOrderId);
      toast.success('Rejected sales order amendment request');
    },
  });

  const uploadDocument = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: {
      file: File;
      documentKind: UploadableSalesOrderDocumentKind;
      remarks?: string | null;
    }) => salesOrdersService.uploadDocument(salesOrderId, payload),
    onSuccess: (doc) => {
      invalidateSalesOrderScopes(qc, salesOrderId);
      toast.success(`Uploaded ${doc.fileName ?? 'document'}`);
    },
  });

  const deleteDocument = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (documentId: string) => salesOrdersService.deleteDocument(salesOrderId, documentId),
    onSuccess: () => {
      invalidateSalesOrderScopes(qc, salesOrderId);
      toast.success('Removed sales order document');
    },
  });

  return {
    createSalesOrder,
    updateDraft,
    upsertDeliverySchedules,
    submitSalesOrder,
    approveSalesOrder,
    rejectSalesOrder,
    confirmSalesOrder,
    holdSalesOrder,
    resumeSalesOrder,
    cancelSalesOrder,
    requestAmendment,
    approveAmendment,
    rejectAmendment,
    uploadDocument,
    deleteDocument,
  };
}
