import type { AxiosHeaders } from 'axios';
import {
  apiClient,
  apiDelete,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  apiPut,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { ApiSuccessResponse } from '@/types/api.types';
import type {
  CreateSalesOrderPayload,
  RequestAmendmentPayload,
  SalesOrderAmendmentRecord,
  SalesOrderDeliveryScheduleRecord,
  SalesOrderDetailRecord,
  SalesOrderDocumentRecord,
  SalesOrderItemRecord,
  SalesOrderListFilters,
  SalesOrderListItemRecord,
  SalesOrderRevisionRecord,
  SalesOrderStatusHistoryRecord,
  UpdateDraftSalesOrderPayload,
  UploadableSalesOrderDocumentKind,
  UpsertItemDeliverySchedulesPayload,
} from '../types/salesOrders.types';

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export const salesOrdersService = {
  listSalesOrders(
    filters: SalesOrderListFilters = {},
  ): Promise<PaginatedResult<SalesOrderListItemRecord>> {
    return apiGetPaginated<SalesOrderListItemRecord>(API_ENDPOINTS.SALES_ORDERS.list, {
      params: {
        page: filters.page ?? 1,
        limit: filters.limit ?? 25,
        search: filters.search?.trim() || undefined,
        customerId: filters.customerId || undefined,
        quotationId: filters.quotationId || undefined,
        status: filters.status || undefined,
        orderDateFrom: filters.orderDateFrom || undefined,
        orderDateTo: filters.orderDateTo || undefined,
        sortBy: filters.sortBy || undefined,
        sortOrder: filters.sortOrder || undefined,
      },
    });
  },

  getSalesOrder(salesOrderId: string): Promise<SalesOrderDetailRecord> {
    return apiGet<SalesOrderDetailRecord>(API_ENDPOINTS.SALES_ORDERS.detail(salesOrderId));
  },

  createSalesOrder(payload: CreateSalesOrderPayload): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, CreateSalesOrderPayload>(
      API_ENDPOINTS.SALES_ORDERS.create,
      payload,
    );
  },

  updateDraft(
    salesOrderId: string,
    payload: UpdateDraftSalesOrderPayload,
  ): Promise<SalesOrderDetailRecord> {
    return apiPatch<SalesOrderDetailRecord, UpdateDraftSalesOrderPayload>(
      API_ENDPOINTS.SALES_ORDERS.updateDraft(salesOrderId),
      payload,
    );
  },

  listItems(salesOrderId: string): Promise<SalesOrderItemRecord[]> {
    return apiGet<SalesOrderItemRecord[]>(API_ENDPOINTS.SALES_ORDERS.items(salesOrderId));
  },

  listItemDeliverySchedules(
    salesOrderId: string,
    salesOrderItemId: string,
  ): Promise<SalesOrderDeliveryScheduleRecord[]> {
    return apiGet<SalesOrderDeliveryScheduleRecord[]>(
      API_ENDPOINTS.SALES_ORDERS.itemDeliverySchedules(salesOrderId, salesOrderItemId),
    );
  },

  upsertItemDeliverySchedules(
    salesOrderId: string,
    salesOrderItemId: string,
    payload: UpsertItemDeliverySchedulesPayload,
  ): Promise<SalesOrderDeliveryScheduleRecord[]> {
    return apiPut<SalesOrderDeliveryScheduleRecord[], UpsertItemDeliverySchedulesPayload>(
      API_ENDPOINTS.SALES_ORDERS.itemDeliverySchedules(salesOrderId, salesOrderItemId),
      payload,
    );
  },

  submitSalesOrder(
    salesOrderId: string,
    payload: { remarks?: string | null } = {},
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { remarks?: string | null }>(
      API_ENDPOINTS.SALES_ORDERS.submit(salesOrderId),
      payload,
    );
  },

  approveSalesOrder(
    salesOrderId: string,
    payload: { approvalNotes?: string | null } = {},
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { approvalNotes?: string | null }>(
      API_ENDPOINTS.SALES_ORDERS.approve(salesOrderId),
      payload,
    );
  },

  rejectSalesOrder(
    salesOrderId: string,
    payload: { reason: string },
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { reason: string }>(
      API_ENDPOINTS.SALES_ORDERS.reject(salesOrderId),
      payload,
    );
  },

  confirmSalesOrder(
    salesOrderId: string,
    payload: { remarks?: string | null; committedDeliveryDate?: string | null } = {},
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<
      SalesOrderDetailRecord,
      { remarks?: string | null; committedDeliveryDate?: string | null }
    >(API_ENDPOINTS.SALES_ORDERS.confirm(salesOrderId), payload);
  },

  holdSalesOrder(
    salesOrderId: string,
    payload: { reason: string },
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { reason: string }>(
      API_ENDPOINTS.SALES_ORDERS.hold(salesOrderId),
      payload,
    );
  },

  resumeSalesOrder(
    salesOrderId: string,
    payload: { remarks?: string | null } = {},
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { remarks?: string | null }>(
      API_ENDPOINTS.SALES_ORDERS.resume(salesOrderId),
      payload,
    );
  },

  cancelSalesOrder(
    salesOrderId: string,
    payload: { reason: string },
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { reason: string }>(
      API_ENDPOINTS.SALES_ORDERS.cancel(salesOrderId),
      payload,
    );
  },

  listAmendments(salesOrderId: string): Promise<SalesOrderAmendmentRecord[]> {
    return apiGet<SalesOrderAmendmentRecord[]>(API_ENDPOINTS.SALES_ORDERS.amendments(salesOrderId));
  },

  requestAmendment(
    salesOrderId: string,
    payload: RequestAmendmentPayload,
  ): Promise<SalesOrderAmendmentRecord> {
    return apiPost<SalesOrderAmendmentRecord, RequestAmendmentPayload>(
      API_ENDPOINTS.SALES_ORDERS.amendments(salesOrderId),
      payload,
    );
  },

  approveAmendment(
    salesOrderId: string,
    amendmentId: string,
    payload: { reviewNotes?: string | null } = {},
  ): Promise<SalesOrderDetailRecord> {
    return apiPost<SalesOrderDetailRecord, { reviewNotes?: string | null }>(
      API_ENDPOINTS.SALES_ORDERS.approveAmendment(salesOrderId, amendmentId),
      payload,
    );
  },

  rejectAmendment(
    salesOrderId: string,
    amendmentId: string,
    payload: { reviewNotes: string },
  ): Promise<SalesOrderAmendmentRecord> {
    return apiPost<SalesOrderAmendmentRecord, { reviewNotes: string }>(
      API_ENDPOINTS.SALES_ORDERS.rejectAmendment(salesOrderId, amendmentId),
      payload,
    );
  },

  listRevisions(salesOrderId: string): Promise<SalesOrderRevisionRecord[]> {
    return apiGet<SalesOrderRevisionRecord[]>(API_ENDPOINTS.SALES_ORDERS.revisions(salesOrderId));
  },

  listStatusHistory(salesOrderId: string): Promise<SalesOrderStatusHistoryRecord[]> {
    return apiGet<SalesOrderStatusHistoryRecord[]>(
      API_ENDPOINTS.SALES_ORDERS.history(salesOrderId),
    );
  },

  async fetchPdfPreviewBlob(salesOrderId: string): Promise<Blob> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.SALES_ORDERS.pdfPreview(salesOrderId),
      { responseType: 'blob' },
    );
    return response.data;
  },

  async downloadPdfPreview(salesOrderId: string, fallbackFilename: string): Promise<void> {
    const blob = await this.fetchPdfPreviewBlob(salesOrderId);
    triggerBlobDownload(blob, fallbackFilename);
  },

  listDocuments(salesOrderId: string): Promise<SalesOrderDocumentRecord[]> {
    return apiGet<SalesOrderDocumentRecord[]>(API_ENDPOINTS.SALES_ORDERS.documents(salesOrderId));
  },

  async uploadDocument(
    salesOrderId: string,
    payload: {
      file: File;
      documentKind: UploadableSalesOrderDocumentKind;
      remarks?: string | null;
    },
  ): Promise<SalesOrderDocumentRecord> {
    const formData = new FormData();
    formData.append('file', payload.file);
    const response = await apiClient.post<ApiSuccessResponse<SalesOrderDocumentRecord>>(
      API_ENDPOINTS.SALES_ORDERS.documents(salesOrderId),
      formData,
      {
        params: {
          documentKind: payload.documentKind,
          remarks: payload.remarks?.trim() || undefined,
        },
        headers: { 'Content-Type': undefined },
        transformRequest: (data: unknown, reqHeaders: AxiosHeaders) => {
          reqHeaders.delete('Content-Type');
          return data;
        },
      },
    );
    return response.data.data;
  },

  getDocumentMetadata(
    salesOrderId: string,
    documentId: string,
  ): Promise<SalesOrderDocumentRecord> {
    return apiGet<SalesOrderDocumentRecord>(
      API_ENDPOINTS.SALES_ORDERS.documentMetadata(salesOrderId, documentId),
    );
  },

  async downloadDocument(
    salesOrderId: string,
    documentId: string,
    fileName: string,
  ): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.SALES_ORDERS.documentDownload(salesOrderId, documentId),
      { responseType: 'blob' },
    );
    triggerBlobDownload(response.data, fileName);
  },

  deleteDocument(salesOrderId: string, documentId: string): Promise<void> {
    return apiDelete<void>(API_ENDPOINTS.SALES_ORDERS.documentMetadata(salesOrderId, documentId));
  },
};
