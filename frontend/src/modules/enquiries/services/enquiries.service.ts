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
  AssignEnquiryPayload,
  CloseEnquiryPayload,
  CommercialActivityRecord,
  ConvertEnquiryToRfqPayload,
  CreateEnquiryPayload,
  EnquiryActivityListFilters,
  EnquiryDetailRecord,
  EnquiryDocumentRecord,
  EnquiryListFilters,
  LinkedRfqSummary,
  UpdateEnquiryPayload,
  UpdateEnquiryStatusPayload,
} from '../types/enquiries.types';

export const enquiriesService = {
  listEnquiries(filters: EnquiryListFilters): Promise<PaginatedResult<EnquiryDetailRecord>> {
    const params: Record<string, string | number> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.status) params.status = filters.status;
    if (filters.priority) params.priority = filters.priority;
    if (filters.source) params.source = filters.source;
    if (filters.customerId) params.customerId = filters.customerId;
    if (filters.unassignedOnly) {
      params.unassignedOnly = 'true';
    } else if (filters.assignedToUserId) {
      params.assignedToUserId = filters.assignedToUserId;
    }
    if (filters.receivedFrom) params.receivedFrom = filters.receivedFrom;
    if (filters.receivedTo) params.receivedTo = filters.receivedTo;
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<EnquiryDetailRecord>(API_ENDPOINTS.ENQUIRIES.LIST, { params });
  },

  getEnquiry(enquiryId: string): Promise<EnquiryDetailRecord> {
    return apiGet<EnquiryDetailRecord>(API_ENDPOINTS.ENQUIRIES.detail(enquiryId));
  },

  createEnquiry(payload: CreateEnquiryPayload): Promise<EnquiryDetailRecord> {
    return apiPost<EnquiryDetailRecord, CreateEnquiryPayload>(API_ENDPOINTS.ENQUIRIES.LIST, payload);
  },

  updateEnquiry(enquiryId: string, payload: UpdateEnquiryPayload): Promise<EnquiryDetailRecord> {
    return apiPatch<EnquiryDetailRecord, UpdateEnquiryPayload>(
      API_ENDPOINTS.ENQUIRIES.detail(enquiryId),
      payload,
    );
  },

  assignEnquiry(enquiryId: string, payload: AssignEnquiryPayload): Promise<EnquiryDetailRecord> {
    return apiPatch<EnquiryDetailRecord, AssignEnquiryPayload>(
      API_ENDPOINTS.ENQUIRIES.assign(enquiryId),
      payload,
    );
  },

  transitionStatus(
    enquiryId: string,
    payload: UpdateEnquiryStatusPayload,
  ): Promise<EnquiryDetailRecord> {
    return apiPatch<EnquiryDetailRecord, UpdateEnquiryStatusPayload>(
      API_ENDPOINTS.ENQUIRIES.status(enquiryId),
      payload,
    );
  },

  closeEnquiry(enquiryId: string, payload: CloseEnquiryPayload): Promise<EnquiryDetailRecord> {
    return apiPost<EnquiryDetailRecord, CloseEnquiryPayload>(
      API_ENDPOINTS.ENQUIRIES.close(enquiryId),
      payload,
    );
  },

  convertToRfq(
    enquiryId: string,
    payload: ConvertEnquiryToRfqPayload = {},
  ): Promise<LinkedRfqSummary> {
    return apiPost<LinkedRfqSummary, ConvertEnquiryToRfqPayload>(
      API_ENDPOINTS.ENQUIRIES.convertToRfq(enquiryId),
      payload,
    );
  },

  listLinkedRfqs(enquiryId: string): Promise<PaginatedResult<LinkedRfqSummary>> {
    return apiGetPaginated<LinkedRfqSummary>(API_ENDPOINTS.RFQS.LIST, {
      params: { enquiryId, page: 1, limit: 10 },
    });
  },

  listActivities(
    enquiryId: string,
    filters: EnquiryActivityListFilters = {},
  ): Promise<PaginatedResult<CommercialActivityRecord>> {
    const params: Record<string, string | number> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.activityType) params.activityType = filters.activityType;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<CommercialActivityRecord>(
      API_ENDPOINTS.ENQUIRIES.activities(enquiryId),
      { params },
    );
  },

  listDocuments(
    enquiryId: string,
    params: { page?: number; limit?: number } = {},
  ): Promise<PaginatedResult<EnquiryDocumentRecord>> {
    return apiGetPaginated<EnquiryDocumentRecord>(API_ENDPOINTS.DOCUMENTS.enquiries(enquiryId), {
      params: {
        page: params.page ?? 1,
        limit: params.limit ?? 25,
      },
    });
  },

  async uploadDocument(enquiryId: string, file: File): Promise<EnquiryDocumentRecord> {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<ApiSuccessResponse<EnquiryDocumentRecord>>(
      API_ENDPOINTS.DOCUMENTS.enquiries(enquiryId),
      formData,
      {
        // Clear the default application/json Content-Type so the browser generates the multipart boundary.
        headers: { 'Content-Type': undefined },
        transformRequest: (data: unknown, reqHeaders: AxiosHeaders) => {
          reqHeaders.delete('Content-Type');
          return data;
        },
      },
    );
    return response.data.data;
  },

  async downloadDocument(enquiryId: string, documentId: string, fileName: string): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.DOCUMENTS.enquiryDownload(enquiryId, documentId),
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

  deleteDocument(enquiryId: string, documentId: string): Promise<EnquiryDocumentRecord> {
    return apiDelete<EnquiryDocumentRecord>(
      API_ENDPOINTS.DOCUMENTS.enquiryDetail(enquiryId, documentId),
    );
  },
};
