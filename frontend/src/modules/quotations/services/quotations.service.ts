import { apiClient, apiGet, apiGetPaginated, apiPatch, apiPost, type PaginatedResult } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  CreateQuotationPayload,
  QuotationDetailRecord,
  QuotationDocumentRecord,
  QuotationListFilters,
  QuotationListItemRecord,
  QuotationRevisionSummaryRecord,
  QuotationStatusHistoryRecord,
  ReviseQuotationPayload,
  UpdateDraftQuotationPayload,
} from '../types/quotations.types';

function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const quotationsService = {
  listQuotations(filters: QuotationListFilters): Promise<PaginatedResult<QuotationListItemRecord>> {
    const params: Record<string, string | number> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.customerId) params.customerId = filters.customerId;
    if (filters.primaryRfqId) params.primaryRfqId = filters.primaryRfqId;
    if (filters.rfqItemId) params.rfqItemId = filters.rfqItemId;
    if (filters.status) params.status = filters.status;
    if (filters.quotationNumber) params.quotationNumber = filters.quotationNumber;
    if (filters.currencyCode) params.currencyCode = filters.currencyCode;
    if (filters.createdFrom) params.createdFrom = filters.createdFrom;
    if (filters.createdTo) params.createdTo = filters.createdTo;
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGetPaginated<QuotationListItemRecord>(API_ENDPOINTS.QUOTATIONS.LIST, { params });
  },

  getQuotation(quotationId: string): Promise<QuotationDetailRecord> {
    return apiGet<QuotationDetailRecord>(API_ENDPOINTS.QUOTATIONS.detail(quotationId));
  },

  createQuotation(payload: CreateQuotationPayload): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, CreateQuotationPayload>(
      API_ENDPOINTS.QUOTATIONS.LIST,
      payload,
    );
  },

  updateDraft(
    quotationId: string,
    payload: UpdateDraftQuotationPayload,
  ): Promise<QuotationDetailRecord> {
    return apiPatch<QuotationDetailRecord, UpdateDraftQuotationPayload>(
      API_ENDPOINTS.QUOTATIONS.detail(quotationId),
      payload,
    );
  },

  listRevisions(quotationId: string): Promise<QuotationRevisionSummaryRecord[]> {
    return apiGet<QuotationRevisionSummaryRecord[]>(
      API_ENDPOINTS.QUOTATIONS.revisions(quotationId),
    );
  },

  reviseQuotation(
    quotationId: string,
    payload: ReviseQuotationPayload,
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, ReviseQuotationPayload>(
      API_ENDPOINTS.QUOTATIONS.revise(quotationId),
      payload,
    );
  },

  listHistory(quotationId: string): Promise<QuotationStatusHistoryRecord[]> {
    return apiGet<QuotationStatusHistoryRecord[]>(API_ENDPOINTS.QUOTATIONS.history(quotationId));
  },

  submitQuotation(quotationId: string, remarks?: string | null): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.submit(quotationId),
      { remarks },
    );
  },

  approveQuotation(
    quotationId: string,
    approvalNotes?: string | null,
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { approvalNotes?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.approve(quotationId),
      { approvalNotes },
    );
  },

  rejectQuotation(
    quotationId: string,
    payload: { reason: string; remarks?: string | null },
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { reason: string; remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.reject(quotationId),
      payload,
    );
  },

  returnToDraft(
    quotationId: string,
    payload: { reason: string; remarks?: string | null },
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { reason: string; remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.returnToDraft(quotationId),
      payload,
    );
  },

  issueQuotation(
    quotationId: string,
    payload: { issueDate?: string; remarks?: string | null } = {},
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { issueDate?: string; remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.issue(quotationId),
      payload,
    );
  },

  recordSent(
    quotationId: string,
    payload: { recipientEmail: string; remarks?: string | null },
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { recipientEmail: string; remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.send(quotationId),
      payload,
    );
  },

  acceptQuotation(
    quotationId: string,
    payload: {
      customerPoReference: string;
      customerAcceptanceDate: string;
      acceptanceRemarks?: string | null;
    },
  ): Promise<QuotationDetailRecord> {
    return apiPost<
      QuotationDetailRecord,
      {
        customerPoReference: string;
        customerAcceptanceDate: string;
        acceptanceRemarks?: string | null;
      }
    >(API_ENDPOINTS.QUOTATIONS.accept(quotationId), payload);
  },

  expireQuotation(
    quotationId: string,
    payload: { asOfDate?: string; reason?: string | null } = {},
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { asOfDate?: string; reason?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.expire(quotationId),
      payload,
    );
  },

  cancelQuotation(
    quotationId: string,
    payload: { reason: string; remarks?: string | null },
  ): Promise<QuotationDetailRecord> {
    return apiPost<QuotationDetailRecord, { reason: string; remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.cancel(quotationId),
      payload,
    );
  },

  listDocuments(quotationId: string): Promise<QuotationDocumentRecord[]> {
    return apiGet<QuotationDocumentRecord[]>(API_ENDPOINTS.QUOTATIONS.documents(quotationId));
  },

  generateAnnexure(
    quotationId: string,
    remarks?: string | null,
  ): Promise<QuotationDocumentRecord> {
    return apiPost<QuotationDocumentRecord, { remarks?: string | null }>(
      API_ENDPOINTS.QUOTATIONS.generateAnnexure(quotationId),
      { remarks },
    );
  },

  async previewPdf(quotationId: string, fallbackFilename: string): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.QUOTATIONS.pdfPreview(quotationId),
      { responseType: 'blob' },
    );
    triggerBlobDownload(response.data, fallbackFilename);
  },

  async downloadDocument(
    quotationId: string,
    documentId: string,
    fileName: string,
  ): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.QUOTATIONS.documentDownload(quotationId, documentId),
      { responseType: 'blob' },
    );
    triggerBlobDownload(response.data, fileName);
  },
};
