import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { enquiriesService } from '@/modules/enquiries/services/enquiries.service';
import { rfqsService } from '../services/rfqs.service';
import type {
  ConvertEnquiryToRfqPayload,
  CreateRfqItemPayload,
  CreateRfqPayload,
  RfqActivityListFilters,
  RfqListFilters,
  RfqStatus,
  UpdateRfqItemPayload,
  UpdateRfqPayload,
} from '../types/rfqs.types';

export function useRfqsListQuery(filters: RfqListFilters) {
  return useQuery({
    queryKey: QUERY_KEYS.rfqs.list(filters as Record<string, unknown>),
    queryFn: () => rfqsService.listRfqs(filters),
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useRfqDetailQuery(rfqId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.rfqs.detail(rfqId),
    queryFn: () => rfqsService.getRfq(rfqId),
    enabled: Boolean(rfqId),
    staleTime: 0,
  });
}

export function useRfqActivitiesQuery(
  rfqId: string,
  filters: RfqActivityListFilters = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.rfqs.activities(rfqId, filters as Record<string, unknown>),
    queryFn: () => rfqsService.listActivities(rfqId, filters),
    enabled: Boolean(rfqId),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useRfqConvertibleEnquiryOptionsQuery(customerId: string, enabled: boolean) {
  return useQuery({
    queryKey: QUERY_KEYS.enquiries.list({
      scope: 'rfq-source-selector',
      customerId: customerId || undefined,
      limit: 50,
    }),
    queryFn: () =>
      enquiriesService.listEnquiries({
        page: 1,
        limit: 50,
        customerId: customerId || undefined,
        sortBy: 'receivedAt',
        sortOrder: 'desc',
      }),
    enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useCreateRfqMutation() {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateRfqPayload) => rfqsService.createRfq(payload),
    onSuccess: (created) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.relatedCommercial(created.customerId) });
      toast.success(`RFQ ${created.rfqNumber} created successfully`);
    },
  });
}

export function useConvertEnquiryToRfqFromCreateMutation() {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      enquiryId,
      payload,
    }: {
      enquiryId: string;
      payload: ConvertEnquiryToRfqPayload;
    }) => rfqsService.convertEnquiryToRfq(enquiryId, payload),
    onSuccess: (created, variables) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.detail(variables.enquiryId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.linkedRfqs(variables.enquiryId) });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.customers.relatedCommercial(created.customerId) });
      toast.success(`Converted enquiry into RFQ ${created.rfqNumber}`);
    },
  });
}

export function useUpdateRfqMutation(rfqId: string) {
  const qc = useQueryClient();
  return useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: UpdateRfqPayload) => rfqsService.updateRfq(rfqId, payload),
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.all });
      void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.detail(rfqId) });
      void qc.invalidateQueries({ queryKey: ['rfqs', 'activities', rfqId] });
      void qc.invalidateQueries({
        queryKey: QUERY_KEYS.customers.relatedCommercial(updated.customerId),
      });
      toast.success(`RFQ ${updated.rfqNumber} updated successfully`);
    },
  });
}

export function useRfqLifecycleMutations(rfqId: string) {
  const qc = useQueryClient();
  const invalidateRfq = (customerId?: string) => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.detail(rfqId) });
    void qc.invalidateQueries({ queryKey: ['rfqs', 'activities', rfqId] });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.dfmQueue(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.costingSummary(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.queues() });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.lists() });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqSummary(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.lists() });
    if (customerId) {
      void qc.invalidateQueries({
        queryKey: QUERY_KEYS.customers.relatedCommercial(customerId),
      });
    } else {
      void qc.invalidateQueries({ queryKey: ['customers', 'related-commercial'] });
    }
  };

  const assignRfq = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (assignedToUserId: string | null) => rfqsService.assignRfq(rfqId, assignedToUserId),
    onSuccess: (updated) => {
      invalidateRfq();
      toast.success(
        updated.assignedTo
          ? `Assigned ${updated.rfqNumber} to ${updated.assignedTo.email}`
          : `Unassigned ${updated.rfqNumber}`,
      );
    },
  });

  const transitionStatus = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: { status: RfqStatus; reason?: string | null }) =>
      rfqsService.transitionStatus(rfqId, payload),
    onSuccess: (updated) => {
      invalidateRfq(updated.customerId);
      toast.success(`RFQ ${updated.rfqNumber} moved to ${updated.status}`);
    },
  });

  return { assignRfq, transitionStatus };
}

export function useRfqItemMutations(rfqId: string) {
  const qc = useQueryClient();
  const invalidateItems = () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.detail(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.items(rfqId) });
    void qc.invalidateQueries({ queryKey: ['rfqs', 'activities', rfqId] });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.dfmQueue(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.costingSummary(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.queues() });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.lists() });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqSummary(rfqId) });
  };

  const createItem = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateRfqItemPayload) => rfqsService.createItem(rfqId, payload),
    onSuccess: (created) => {
      invalidateItems();
      toast.success(`Added RFQ line ${created.lineNumber}: ${created.customerPartNumber}`);
    },
  });

  const updateItem = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ itemId, payload }: { itemId: string; payload: UpdateRfqItemPayload }) =>
      rfqsService.updateItem(rfqId, itemId, payload),
    onSuccess: (updated) => {
      invalidateItems();
      toast.success(`Updated RFQ line ${updated.lineNumber}`);
    },
  });

  const cancelItem = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ itemId, reason }: { itemId: string; reason: string }) =>
      rfqsService.cancelItem(rfqId, itemId, reason),
    onSuccess: (updated) => {
      invalidateItems();
      toast.success(`Cancelled RFQ line ${updated.lineNumber}`);
    },
  });

  return { createItem, updateItem, cancelItem };
}

export function useRfqDocumentsQuery(
  rfqId: string,
  options: { page?: number; limit?: number; enabled?: boolean } = {},
) {
  const page = options.page ?? 1;
  const limit = options.limit ?? 10;
  return useQuery({
    queryKey: QUERY_KEYS.rfqs.documents(rfqId, { page, limit }),
    queryFn: () => rfqsService.listDocuments(rfqId, { page, limit }),
    enabled: Boolean(rfqId) && (options.enabled ?? true),
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useRfqDocumentMutations(rfqId: string) {
  const qc = useQueryClient();
  const invalidateDocs = () => qc.invalidateQueries({ queryKey: ['rfqs', 'documents', rfqId] });

  const uploadDocument = useMutation({
    mutationFn: (file: File) => rfqsService.uploadDocument(rfqId, file),
    onSuccess: () => {
      void invalidateDocs();
      toast.success('RFQ document uploaded');
    },
  });

  const deleteDocument = useMutation({
    mutationFn: (documentId: string) => rfqsService.deleteDocument(rfqId, documentId),
    onSuccess: () => {
      void invalidateDocs();
      toast.success('RFQ document removed');
    },
  });

  return { uploadDocument, deleteDocument };
}

export function useRfqDownstreamVisibilityQueries(
  rfqId: string,
  permissions: {
    canReadDfm: boolean;
    canReadCosting: boolean;
    canReadQuotations: boolean;
  },
) {
  const dfmQueueQuery = useQuery({
    queryKey: QUERY_KEYS.rfqs.dfmQueue(rfqId),
    queryFn: () => rfqsService.listDfmQueueByRfq(rfqId),
    enabled: Boolean(rfqId) && permissions.canReadDfm,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });

  const costingSummaryQuery = useQuery({
    queryKey: QUERY_KEYS.rfqs.costingSummary(rfqId),
    queryFn: () => rfqsService.getCostingSummary(rfqId),
    enabled: Boolean(rfqId) && permissions.canReadCosting,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });

  const quotationsQuery = useQuery({
    queryKey: QUERY_KEYS.rfqs.quotations(rfqId),
    queryFn: () => rfqsService.listLinkedQuotations(rfqId),
    enabled: Boolean(rfqId) && permissions.canReadQuotations,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });

  return { dfmQueueQuery, costingSummaryQuery, quotationsQuery };
}
