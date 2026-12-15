import type { AxiosHeaders } from 'axios';
import {
  apiClient,
  apiDelete,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { ApiSuccessResponse } from '@/types/api.types';
import type {
  ConvertEnquiryToRfqPayload,
  CreateRfqItemPayload,
  CreateRfqPayload,
  DfmQueueItemSummary,
  RfqActivityListFilters,
  RfqActivityRecord,
  RfqCostingSummaryRecord,
  RfqDetailRecord,
  RfqDocumentRecord,
  RfqItemRecord,
  RfqListFilters,
  RfqListItemRecord,
  RfqQuotationSummary,
  RfqStatus,
  UpdateRfqItemPayload,
  UpdateRfqPayload,
} from '../types/rfqs.types';

export const rfqsService = {
  listRfqs(filters: RfqListFilters): Promise<PaginatedResult<RfqListItemRecord>> {
    const params: Record<string, string | number> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.customerId) params.customerId = filters.customerId;
    if (filters.enquiryId) params.enquiryId = filters.enquiryId;
    if (filters.status) params.status = filters.status;
    if (filters.unassignedOnly) {
      params.unassignedOnly = 'true';
    } else if (filters.assignedToUserId) {
      params.assignedToUserId = filters.assignedToUserId;
    }
    if (filters.rfqDateFrom) params.rfqDateFrom = filters.rfqDateFrom;
    if (filters.rfqDateTo) params.rfqDateTo = filters.rfqDateTo;
    if (filters.deadlineFrom) params.deadlineFrom = filters.deadlineFrom;
    if (filters.deadlineTo) params.deadlineTo = filters.deadlineTo;
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<RfqListItemRecord>(API_ENDPOINTS.RFQS.LIST, { params });
  },

  getRfq(rfqId: string): Promise<RfqDetailRecord> {
    return apiGet<RfqDetailRecord>(API_ENDPOINTS.RFQS.detail(rfqId));
  },

  createRfq(payload: CreateRfqPayload): Promise<RfqDetailRecord> {
    return apiPost<RfqDetailRecord, CreateRfqPayload>(API_ENDPOINTS.RFQS.LIST, payload);
  },

  convertEnquiryToRfq(
    enquiryId: string,
    payload: ConvertEnquiryToRfqPayload = {},
  ): Promise<RfqDetailRecord> {
    return apiPost<RfqDetailRecord, ConvertEnquiryToRfqPayload>(
      API_ENDPOINTS.ENQUIRIES.convertToRfq(enquiryId),
      payload,
    );
  },

  updateRfq(rfqId: string, payload: UpdateRfqPayload): Promise<RfqDetailRecord> {
    return apiPatch<RfqDetailRecord, UpdateRfqPayload>(
      API_ENDPOINTS.RFQS.detail(rfqId),
      payload,
    );
  },

  assignRfq(rfqId: string, assignedToUserId: string | null): Promise<RfqDetailRecord> {
    return apiPatch<RfqDetailRecord, { assignedToUserId: string | null }>(
      API_ENDPOINTS.RFQS.assign(rfqId),
      { assignedToUserId },
    );
  },

  transitionStatus(
    rfqId: string,
    payload: { status: RfqStatus; reason?: string | null },
  ): Promise<RfqDetailRecord> {
    return apiPatch<RfqDetailRecord, { status: RfqStatus; reason?: string | null }>(
      API_ENDPOINTS.RFQS.status(rfqId),
      payload,
    );
  },

  listItems(rfqId: string): Promise<RfqItemRecord[]> {
    return apiGet<RfqItemRecord[]>(API_ENDPOINTS.RFQS.items(rfqId));
  },

  createItem(rfqId: string, payload: CreateRfqItemPayload): Promise<RfqItemRecord> {
    return apiPost<RfqItemRecord, CreateRfqItemPayload>(API_ENDPOINTS.RFQS.items(rfqId), payload);
  },

  updateItem(rfqId: string, itemId: string, payload: UpdateRfqItemPayload): Promise<RfqItemRecord> {
    return apiPatch<RfqItemRecord, UpdateRfqItemPayload>(
      API_ENDPOINTS.RFQS.itemDetail(rfqId, itemId),
      payload,
    );
  },

  cancelItem(rfqId: string, itemId: string, reason: string): Promise<RfqItemRecord> {
    return apiPost<RfqItemRecord, { reason: string }>(
      API_ENDPOINTS.RFQS.cancelItem(rfqId, itemId),
      { reason },
    );
  },

  listActivities(
    rfqId: string,
    filters: RfqActivityListFilters = {},
  ): Promise<PaginatedResult<RfqActivityRecord>> {
    const params: Record<string, string | number> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.activityType) params.activityType = filters.activityType;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<RfqActivityRecord>(API_ENDPOINTS.RFQS.activities(rfqId), { params });
  },

  listDocuments(
    rfqId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResult<RfqDocumentRecord>> {
    return apiGetPaginated<RfqDocumentRecord>(API_ENDPOINTS.DOCUMENTS.rfqs(rfqId), {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 25,
      },
    });
  },

  async uploadDocument(rfqId: string, file: File): Promise<RfqDocumentRecord> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<ApiSuccessResponse<RfqDocumentRecord>>(
      API_ENDPOINTS.DOCUMENTS.rfqs(rfqId),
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

  async downloadDocument(rfqId: string, documentId: string, fileName: string): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.DOCUMENTS.rfqDownload(rfqId, documentId),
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

  deleteDocument(rfqId: string, documentId: string): Promise<RfqDocumentRecord> {
    return apiDelete<RfqDocumentRecord>(API_ENDPOINTS.DOCUMENTS.rfqDetail(rfqId, documentId));
  },

  listDfmQueueByRfq(rfqId: string): Promise<PaginatedResult<DfmQueueItemSummary>> {
    return apiGetPaginated<DfmQueueItemSummary>(API_ENDPOINTS.ENGINEERING.DFM_QUEUE, {
      params: { rfqId, page: 1, limit: 100 },
    });
  },

  getCostingSummary(rfqId: string): Promise<RfqCostingSummaryRecord> {
    return apiGet<RfqCostingSummaryRecord>(API_ENDPOINTS.COSTING.rfqSummary(rfqId));
  },

  listLinkedQuotations(rfqId: string): Promise<PaginatedResult<RfqQuotationSummary>> {
    return apiGetPaginated<RfqQuotationSummary>(API_ENDPOINTS.QUOTATIONS.LIST, {
      params: { primaryRfqId: rfqId, page: 1, limit: 20 },
    });
  },
};
