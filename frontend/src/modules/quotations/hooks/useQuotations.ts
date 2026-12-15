import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { quotationsService } from '../services/quotations.service';
import type {
  CreateQuotationPayload,
  QuotationDetailRecord,
  QuotationListFilters,
  ReviseQuotationPayload,
  UpdateDraftQuotationPayload,
} from '../types/quotations.types';

export function useQuotationsListQuery(filters: QuotationListFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.quotations.list(filters as Record<string, unknown>),
    queryFn: () => quotationsService.listQuotations(filters),
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useQuotationDetailQuery(quotationId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quotations.detail(quotationId),
    queryFn: () => quotationsService.getQuotation(quotationId),
    enabled: Boolean(quotationId),
    staleTime: 0,
  });
}

function invalidateQuotationScopes(
  qc: ReturnType<typeof useQueryClient>,
  detail: QuotationDetailRecord,
) {
  qc.setQueryData(QUERY_KEYS.quotations.detail(detail.header.id), detail);
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.lists() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.revisions(detail.header.id) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.history(detail.header.id) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.documents(detail.header.id) });
  void qc.invalidateQueries({
    queryKey: QUERY_KEYS.customers.relatedCommercial(detail.header.customerId),
  });
  if (detail.header.primaryRfqId) {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.quotations(detail.header.primaryRfqId) });
    void qc.invalidateQueries({
      queryKey: QUERY_KEYS.rfqs.costingSummary(detail.header.primaryRfqId),
    });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.detail(detail.header.primaryRfqId) });
  }
  for (const item of detail.items) {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.sheet(item.costingSheetId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqItemSheets(item.rfqItemId) });
  }
}

export function useQuotationMutations(quotationId?: string) {
  const qc = useQueryClient();

  const createQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateQuotationPayload) => quotationsService.createQuotation(payload),
    onSuccess: (created) => {
      invalidateQuotationScopes(qc, created);
      toast.success(`Created quotation ${created.header.displayNumber}`);
    },
  });

  const updateDraft = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, payload }: { id?: string; payload: UpdateDraftQuotationPayload }) =>
      quotationsService.updateDraft(id ?? quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Updated draft ${updated.header.displayNumber}`);
    },
  });

  const reviseQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, payload }: { id?: string; payload: ReviseQuotationPayload }) =>
      quotationsService.reviseQuotation(id ?? quotationId ?? '', payload),
    onSuccess: (revised) => {
      invalidateQuotationScopes(qc, revised);
      if (quotationId && quotationId !== revised.header.id) {
        void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.detail(quotationId) });
      }
      toast.success(`Created revision ${revised.header.displayNumber}`);
    },
  });

  const submitQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (remarks?: string | null) =>
      quotationsService.submitQuotation(quotationId ?? '', remarks),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Submitted ${updated.header.displayNumber} for approval`);
    },
  });

  const approveQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (approvalNotes?: string | null) =>
      quotationsService.approveQuotation(quotationId ?? '', approvalNotes),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Approved ${updated.header.displayNumber}`);
    },
  });

  const rejectQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { reason: string; remarks?: string | null }) =>
      quotationsService.rejectQuotation(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Rejected ${updated.header.displayNumber}`);
    },
  });

  const returnToDraft = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { reason: string; remarks?: string | null }) =>
      quotationsService.returnToDraft(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Returned ${updated.header.displayNumber} to DRAFT`);
    },
  });

  const issueQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { issueDate?: string; remarks?: string | null }) =>
      quotationsService.issueQuotation(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Issued ${updated.header.displayNumber} and generated official PDF`);
    },
  });

  const recordSent = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { recipientEmail: string; remarks?: string | null }) =>
      quotationsService.recordSent(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Recorded delivery for ${updated.header.displayNumber}`);
    },
  });

  const acceptQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: {
      customerPoReference: string;
      customerAcceptanceDate: string;
      acceptanceRemarks?: string | null;
    }) => quotationsService.acceptQuotation(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Recorded customer acceptance for ${updated.header.displayNumber}`);
    },
  });

  const expireQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { asOfDate?: string; reason?: string | null }) =>
      quotationsService.expireQuotation(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Marked ${updated.header.displayNumber} as EXPIRED`);
    },
  });

  const cancelQuotation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { reason: string; remarks?: string | null }) =>
      quotationsService.cancelQuotation(quotationId ?? '', payload),
    onSuccess: (updated) => {
      invalidateQuotationScopes(qc, updated);
      toast.success(`Cancelled ${updated.header.displayNumber}`);
    },
  });

  const generateAnnexure = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (remarks?: string | null) =>
      quotationsService.generateAnnexure(quotationId ?? '', remarks),
    onSuccess: (doc) => {
      if (quotationId) {
        void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.detail(quotationId) });
        void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.documents(quotationId) });
      }
      toast.success(`Generated commercial annexure ${doc.fileName ?? ''}`.trim());
    },
  });

  return {
    createQuotation,
    updateDraft,
    reviseQuotation,
    submitQuotation,
    approveQuotation,
    rejectQuotation,
    returnToDraft,
    issueQuotation,
    recordSent,
    acceptQuotation,
    expireQuotation,
    cancelQuotation,
    generateAnnexure,
  };
}
