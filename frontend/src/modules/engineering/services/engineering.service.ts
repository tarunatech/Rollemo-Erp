import type { AxiosHeaders } from 'axios';
import {
  apiClient,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { ApiSuccessResponse } from '@/types/api.types';
import type {
  CreateDfmObservationPayload,
  DfmItemContextRecord,
  DfmObservationRecord,
  DfmQueueFilters,
  DfmQueueItemSummary,
  DfmReviewDetailRecord,
  DrawingRevisionRecord,
  RegisterExistingDocRevisionPayload,
  ReopenDfmReviewPayload,
  ResolveDfmObservationPayload,
  RfqItemCostingSheetSummary,
  RfqItemDocumentRecord,
  StartDfmReviewPayload,
  UpdateDfmAssessmentPayload,
  UpdateDfmObservationPayload,
  UploadDrawingRevisionPayload,
} from '../types/engineering.types';

type RawDfmReviewRecord = Omit<
  DfmReviewDetailRecord,
  'assignedEngineer' | 'targetRevision' | 'observations'
> &
  Partial<Pick<DfmReviewDetailRecord, 'assignedEngineer' | 'targetRevision' | 'observations'>>;

interface RawDfmItemContextRecord {
  rfq: DfmItemContextRecord['rfq'] & {
    customerId?: string;
    customerCode?: string;
    customerName?: string;
  };
  customer?: {
    id: string;
    customerCode: string;
    name: string;
  };
  item: DfmItemContextRecord['item'];
  revisions?: DrawingRevisionRecord[];
  drawingRevisions?: DrawingRevisionRecord[];
  activeReview?: RawDfmReviewRecord | null;
  reviews?: RawDfmReviewRecord[];
}

function normalizeReviewDetail(
  review: RawDfmReviewRecord,
  revisionsById: Map<string, DrawingRevisionRecord>,
): DfmReviewDetailRecord {
  return {
    ...review,
    assignedEngineer: review.assignedEngineer ?? null,
    targetRevision:
      review.targetRevision ??
      (review.targetRevisionId ? (revisionsById.get(review.targetRevisionId) ?? null) : null),
    observations: Array.isArray(review.observations) ? review.observations : [],
  };
}

function normalizeItemContext(raw: RawDfmItemContextRecord): DfmItemContextRecord {
  const revisions = Array.isArray(raw.revisions)
    ? raw.revisions
    : Array.isArray(raw.drawingRevisions)
      ? raw.drawingRevisions
      : [];
  const revisionsById = new Map(revisions.map((rev) => [rev.id, rev]));

  const normalizedActiveReview = raw.activeReview
    ? normalizeReviewDetail(raw.activeReview, revisionsById)
    : null;

  const reviews = (Array.isArray(raw.reviews) ? raw.reviews : []).map((rev) =>
    normalizedActiveReview && normalizedActiveReview.id === rev.id
      ? {
          ...normalizeReviewDetail(rev, revisionsById),
          ...normalizedActiveReview,
        }
      : normalizeReviewDetail(rev, revisionsById),
  );

  return {
    rfq: {
      ...raw.rfq,
      customerId: raw.rfq.customerId ?? raw.customer?.id ?? '',
      customerCode: raw.rfq.customerCode ?? raw.customer?.customerCode ?? '',
      customerName: raw.rfq.customerName ?? raw.customer?.name ?? '',
    },
    item: raw.item,
    revisions,
    activeReview: normalizedActiveReview,
    reviews,
  };
}

export const engineeringService = {
  listQueue(filters: DfmQueueFilters): Promise<PaginatedResult<DfmQueueItemSummary>> {
    const params: Record<string, string | number> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.rfqId) params.rfqId = filters.rfqId;
    if (filters.rfqStatus) params.rfqStatus = filters.rfqStatus;
    if (filters.itemStatus) params.itemStatus = filters.itemStatus;
    if (filters.reviewStatus) params.reviewStatus = filters.reviewStatus;
    if (filters.riskLevel) params.riskLevel = filters.riskLevel;
    if (filters.unassignedOnly) {
      params.unassignedOnly = 'true';
    } else if (filters.assignedEngineerId) {
      params.assignedEngineerId = filters.assignedEngineerId;
    }
    if (filters.deadlineFrom) params.deadlineFrom = filters.deadlineFrom;
    if (filters.deadlineTo) params.deadlineTo = filters.deadlineTo;
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<DfmQueueItemSummary>(API_ENDPOINTS.ENGINEERING.DFM_QUEUE, { params });
  },

  async getItemContext(rfqItemId: string): Promise<DfmItemContextRecord> {
    const raw = await apiGet<RawDfmItemContextRecord>(
      API_ENDPOINTS.ENGINEERING.itemContext(rfqItemId),
    );
    return normalizeItemContext(raw);
  },

  listDrawingRevisions(rfqItemId: string): Promise<DrawingRevisionRecord[]> {
    return apiGet<DrawingRevisionRecord[]>(
      API_ENDPOINTS.ENGINEERING.itemDrawingRevisions(rfqItemId),
    );
  },

  listRfqItemDocuments(
    rfqItemId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResult<RfqItemDocumentRecord>> {
    return apiGetPaginated<RfqItemDocumentRecord>(API_ENDPOINTS.DOCUMENTS.rfqItems(rfqItemId), {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 25,
      },
    });
  },

  async uploadDrawingRevision(
    rfqItemId: string,
    payload: UploadDrawingRevisionPayload,
  ): Promise<DrawingRevisionRecord> {
    const formData = new FormData();
    formData.append('file', payload.file);
    formData.append('seriesKey', payload.seriesKey.trim());
    formData.append('drawingType', payload.drawingType);
    formData.append('revisionCode', payload.revisionCode.trim());
    if (payload.changeSummary?.trim()) {
      formData.append('changeSummary', payload.changeSummary.trim());
    }
    formData.append('isCustomerSupplied', payload.isCustomerSupplied ? 'true' : 'false');

    const response = await apiClient.post<ApiSuccessResponse<DrawingRevisionRecord>>(
      API_ENDPOINTS.ENGINEERING.itemDrawingRevisionsUpload(rfqItemId),
      formData,
      {
        // Clear default application/json Content-Type so the browser generates the multipart boundary.
        headers: { 'Content-Type': undefined },
        transformRequest: (data: unknown, reqHeaders: AxiosHeaders) => {
          reqHeaders.delete('Content-Type');
          return data;
        },
      },
    );
    return response.data.data;
  },

  registerExistingDocumentAsRevision(
    rfqItemId: string,
    payload: RegisterExistingDocRevisionPayload,
  ): Promise<DrawingRevisionRecord> {
    return apiPost<DrawingRevisionRecord, RegisterExistingDocRevisionPayload>(
      API_ENDPOINTS.ENGINEERING.itemDrawingRevisions(rfqItemId),
      payload,
    );
  },

  async downloadDrawingRevision(
    rfqItemId: string,
    revisionId: string,
    fileName: string,
  ): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.ENGINEERING.drawingRevisionDownload(rfqItemId, revisionId),
      { responseType: 'blob' },
    );
    const url = URL.createObjectURL(response.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  voidDrawingRevision(
    rfqItemId: string,
    revisionId: string,
    reason: string,
  ): Promise<DrawingRevisionRecord> {
    return apiPost<DrawingRevisionRecord, { reason: string }>(
      API_ENDPOINTS.ENGINEERING.voidDrawingRevision(rfqItemId, revisionId),
      { reason },
    );
  },

  startDfmReview(
    rfqItemId: string,
    payload: StartDfmReviewPayload,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, StartDfmReviewPayload>(
      API_ENDPOINTS.ENGINEERING.itemReviews(rfqItemId),
      payload,
    );
  },

  getReview(reviewId: string): Promise<DfmReviewDetailRecord> {
    return apiGet<DfmReviewDetailRecord>(API_ENDPOINTS.ENGINEERING.reviewDetail(reviewId));
  },

  assignReview(
    reviewId: string,
    assignedEngineerId: string | null,
  ): Promise<DfmReviewDetailRecord> {
    return apiPatch<DfmReviewDetailRecord, { assignedEngineerId: string | null }>(
      API_ENDPOINTS.ENGINEERING.reviewAssignee(reviewId),
      { assignedEngineerId },
    );
  },

  updateAssessment(
    reviewId: string,
    payload: UpdateDfmAssessmentPayload,
  ): Promise<DfmReviewDetailRecord> {
    return apiPatch<DfmReviewDetailRecord, UpdateDfmAssessmentPayload>(
      API_ENDPOINTS.ENGINEERING.reviewAssessment(reviewId),
      payload,
    );
  },

  startReviewExecution(
    reviewId: string,
    notes?: string | null,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { notes?: string | null }>(
      API_ENDPOINTS.ENGINEERING.startReview(reviewId),
      { notes },
    );
  },

  requestClarification(
    reviewId: string,
    reason: string,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { reason: string }>(
      API_ENDPOINTS.ENGINEERING.requestClarification(reviewId),
      { reason },
    );
  },

  resumeReview(
    reviewId: string,
    notes?: string | null,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { notes?: string | null }>(
      API_ENDPOINTS.ENGINEERING.resumeReview(reviewId),
      { notes },
    );
  },

  submitReview(
    reviewId: string,
    notes?: string | null,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { notes?: string | null }>(
      API_ENDPOINTS.ENGINEERING.submitReview(reviewId),
      { notes },
    );
  },

  approveReview(
    reviewId: string,
    notes?: string | null,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { notes?: string | null }>(
      API_ENDPOINTS.ENGINEERING.approveReview(reviewId),
      { notes },
    );
  },

  rejectReview(
    reviewId: string,
    reason: string,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { reason: string }>(
      API_ENDPOINTS.ENGINEERING.rejectReview(reviewId),
      { reason },
    );
  },

  cancelReview(
    reviewId: string,
    reason: string,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, { reason: string }>(
      API_ENDPOINTS.ENGINEERING.cancelReview(reviewId),
      { reason },
    );
  },

  reopenReview(
    reviewId: string,
    payload: ReopenDfmReviewPayload,
  ): Promise<DfmReviewDetailRecord> {
    return apiPost<DfmReviewDetailRecord, ReopenDfmReviewPayload>(
      API_ENDPOINTS.ENGINEERING.reopenReview(reviewId),
      payload,
    );
  },

  listObservations(reviewId: string): Promise<DfmObservationRecord[]> {
    return apiGet<DfmObservationRecord[]>(API_ENDPOINTS.ENGINEERING.observations(reviewId));
  },

  createObservation(
    reviewId: string,
    payload: CreateDfmObservationPayload,
  ): Promise<DfmObservationRecord> {
    return apiPost<DfmObservationRecord, CreateDfmObservationPayload>(
      API_ENDPOINTS.ENGINEERING.observations(reviewId),
      payload,
    );
  },

  updateObservation(
    reviewId: string,
    observationId: string,
    payload: UpdateDfmObservationPayload,
  ): Promise<DfmObservationRecord> {
    return apiPatch<DfmObservationRecord, UpdateDfmObservationPayload>(
      API_ENDPOINTS.ENGINEERING.observationDetail(reviewId, observationId),
      payload,
    );
  },

  resolveObservation(
    reviewId: string,
    observationId: string,
    payload: ResolveDfmObservationPayload,
  ): Promise<DfmObservationRecord> {
    return apiPost<DfmObservationRecord, ResolveDfmObservationPayload>(
      API_ENDPOINTS.ENGINEERING.resolveObservation(reviewId, observationId),
      payload,
    );
  },

  listRfqItemCostingSheets(rfqItemId: string): Promise<RfqItemCostingSheetSummary[]> {
    return apiGet<RfqItemCostingSheetSummary[]>(
      API_ENDPOINTS.COSTING.rfqItemSheets(rfqItemId),
    );
  },
};
