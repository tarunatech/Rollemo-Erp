import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { engineeringService } from '../services/engineering.service';
import type {
  CreateDfmObservationPayload,
  DfmQueueFilters,
  RegisterExistingDocRevisionPayload,
  ReopenDfmReviewPayload,
  ResolveDfmObservationPayload,
  StartDfmReviewPayload,
  UpdateDfmAssessmentPayload,
  UpdateDfmObservationPayload,
  UploadDrawingRevisionPayload,
} from '../types/engineering.types';

export function useEngineeringQueueQuery(filters: DfmQueueFilters, enabled = true) {
  return useQuery({
    queryKey: QUERY_KEYS.engineering.queue(filters as Record<string, unknown>),
    queryFn: () => engineeringService.listQueue(filters),
    enabled,
    placeholderData: keepPreviousData,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useEngineeringItemContextQuery(rfqItemId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.engineering.itemContext(rfqItemId),
    queryFn: () => engineeringService.getItemContext(rfqItemId),
    enabled: Boolean(rfqItemId),
    staleTime: 0,
  });
}

export function useRfqItemDocumentsQuery(
  rfqItemId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: QUERY_KEYS.engineering.itemDocuments(rfqItemId, { page: 1, limit: 25 }),
    queryFn: () => engineeringService.listRfqItemDocuments(rfqItemId, { page: 1, limit: 25 }),
    enabled: Boolean(rfqItemId) && enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useRfqItemCostingSheetsQuery(
  rfqItemId: string,
  enabled: boolean,
) {
  return useQuery({
    queryKey: QUERY_KEYS.engineering.itemCostingSheets(rfqItemId),
    queryFn: () => engineeringService.listRfqItemCostingSheets(rfqItemId),
    enabled: Boolean(rfqItemId) && enabled,
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

function invalidateEngineeringScopes(
  qc: ReturnType<typeof useQueryClient>,
  rfqItemId: string,
  rfqId?: string,
) {
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.itemContext(rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.drawingRevisions(rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.queues() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.engineering.itemCostingSheets(rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.lists() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.sheets() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqItemSheets(rfqItemId) });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.lists() });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.enquiries.all });
  void qc.invalidateQueries({ queryKey: QUERY_KEYS.quotations.lists() });
  if (rfqId) {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.detail(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.dfmQueue(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.rfqs.costingSummary(rfqId) });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.costing.rfqSummary(rfqId) });
  }
}

export function useDrawingRevisionMutations(rfqItemId: string, rfqId?: string) {
  const qc = useQueryClient();

  const uploadRevision = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: UploadDrawingRevisionPayload) =>
      engineeringService.uploadDrawingRevision(rfqItemId, payload),
    onSuccess: (created) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      void qc.invalidateQueries({
        queryKey: QUERY_KEYS.engineering.itemDocuments(rfqItemId, { page: 1, limit: 25 }),
      });
      toast.success(
        `Drawing revision ${created.seriesKey} ${created.revisionCode} (#${created.revisionNumber}) uploaded`,
      );
    },
  });

  const registerExistingDoc = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: RegisterExistingDocRevisionPayload) =>
      engineeringService.registerExistingDocumentAsRevision(rfqItemId, payload),
    onSuccess: (created) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(
        `Registered revision ${created.seriesKey} ${created.revisionCode} (#${created.revisionNumber})`,
      );
    },
  });

  const voidRevision = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ revisionId, reason }: { revisionId: string; reason: string }) =>
      engineeringService.voidDrawingRevision(rfqItemId, revisionId, reason),
    onSuccess: (voided) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Voided drawing revision ${voided.seriesKey} ${voided.revisionCode}`);
    },
  });

  return { uploadRevision, registerExistingDoc, voidRevision };
}

export function useDfmLifecycleMutations(rfqItemId: string, rfqId?: string) {
  const qc = useQueryClient();

  const startDfmReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: StartDfmReviewPayload) =>
      engineeringService.startDfmReview(rfqItemId, payload),
    onSuccess: (created) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`DFM review ${created.dfmNumber} started`);
    },
  });

  const assignReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      reviewId,
      assignedEngineerId,
    }: {
      reviewId: string;
      assignedEngineerId: string | null;
    }) => engineeringService.assignReview(reviewId, assignedEngineerId),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(
        updated.assignedEngineer
          ? `Assigned ${updated.dfmNumber} to ${updated.assignedEngineer.email}`
          : `Cleared assignment on ${updated.dfmNumber}`,
      );
    },
  });

  const updateAssessment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      reviewId,
      payload,
    }: {
      reviewId: string;
      payload: UpdateDfmAssessmentPayload;
    }) => engineeringService.updateAssessment(reviewId, payload),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Saved technical assessment for ${updated.dfmNumber}`);
    },
  });

  const startExecution = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, notes }: { reviewId: string; notes?: string | null }) =>
      engineeringService.startReviewExecution(reviewId, notes),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`${updated.dfmNumber} moved to In Review`);
    },
  });

  const requestClarification = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, reason }: { reviewId: string; reason: string }) =>
      engineeringService.requestClarification(reviewId, reason),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Clarification requested for ${updated.dfmNumber}`);
    },
  });

  const resumeReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, notes }: { reviewId: string; notes?: string | null }) =>
      engineeringService.resumeReview(reviewId, notes),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Resumed ${updated.dfmNumber}`);
    },
  });

  const submitReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, notes }: { reviewId: string; notes?: string | null }) =>
      engineeringService.submitReview(reviewId, notes),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Submitted ${updated.dfmNumber} for engineering approval`);
    },
  });

  const approveReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, notes }: { reviewId: string; notes?: string | null }) =>
      engineeringService.approveReview(reviewId, notes),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Approved ${updated.dfmNumber}`);
    },
  });

  const rejectReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, reason }: { reviewId: string; reason: string }) =>
      engineeringService.rejectReview(reviewId, reason),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Rejected ${updated.dfmNumber}`);
    },
  });

  const cancelReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ reviewId, reason }: { reviewId: string; reason: string }) =>
      engineeringService.cancelReview(reviewId, reason),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Cancelled ${updated.dfmNumber}`);
    },
  });

  const reopenReview = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      reviewId,
      payload,
    }: {
      reviewId: string;
      payload: ReopenDfmReviewPayload;
    }) => engineeringService.reopenReview(reviewId, payload),
    onSuccess: (created) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Reopened engineering cycle as ${created.dfmNumber}`);
    },
  });

  return {
    startDfmReview,
    assignReview,
    updateAssessment,
    startExecution,
    requestClarification,
    resumeReview,
    submitReview,
    approveReview,
    rejectReview,
    cancelReview,
    reopenReview,
  };
}

export function useDfmObservationMutations(rfqItemId: string, rfqId?: string) {
  const qc = useQueryClient();

  const createObservation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      reviewId,
      payload,
    }: {
      reviewId: string;
      payload: CreateDfmObservationPayload;
    }) => engineeringService.createObservation(reviewId, payload),
    onSuccess: (created) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Added observation "${created.title}"`);
    },
  });

  const updateObservation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      reviewId,
      observationId,
      payload,
    }: {
      reviewId: string;
      observationId: string;
      payload: UpdateDfmObservationPayload;
    }) => engineeringService.updateObservation(reviewId, observationId, payload),
    onSuccess: () => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success('Updated DFM observation');
    },
  });

  const resolveObservation = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      reviewId,
      observationId,
      payload,
    }: {
      reviewId: string;
      observationId: string;
      payload: ResolveDfmObservationPayload;
    }) => engineeringService.resolveObservation(reviewId, observationId, payload),
    onSuccess: (updated) => {
      invalidateEngineeringScopes(qc, rfqItemId, rfqId);
      toast.success(`Marked observation as ${updated.resolutionStatus}`);
    },
  });

  return { createObservation, updateObservation, resolveObservation };
}
