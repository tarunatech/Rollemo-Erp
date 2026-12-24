import {
  apiClient,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  ProductionLookups,
  ProductionWorkOrderDetail,
  ProductionWorkOrderListItem,
} from '../types/production.types';

export const productionService = {
  getLookups() {
    return apiGet<ProductionLookups>(API_ENDPOINTS.PRODUCTION.LOOKUPS);
  },

  listWorkOrders(params?: Record<string, unknown>) {
    return apiGetPaginated<ProductionWorkOrderListItem>(
      API_ENDPOINTS.PRODUCTION.WORK_ORDERS,
      { params },
    );
  },

  getWorkOrderDetail(workOrderId: string) {
    return apiGet<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.workOrderDetail(workOrderId),
    );
  },

  createWorkOrder(body: Record<string, unknown>) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.WORK_ORDERS,
      body,
    );
  },

  updateWorkOrder(workOrderId: string, body: Record<string, unknown>) {
    return apiPatch<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.workOrderDetail(workOrderId),
      body,
    );
  },

  releaseWorkOrder(workOrderId: string) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.releaseWorkOrder(workOrderId),
      {},
    );
  },

  holdWorkOrder(workOrderId: string, reason: string) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.holdWorkOrder(workOrderId),
      { reason },
    );
  },

  resumeWorkOrder(workOrderId: string, reason: string) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.resumeWorkOrder(workOrderId),
      { reason },
    );
  },

  cancelWorkOrder(workOrderId: string, reason: string) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.cancelWorkOrder(workOrderId),
      { reason },
    );
  },

  completeWorkOrder(workOrderId: string) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.completeWorkOrder(workOrderId),
      {},
    );
  },

  assignOperationResources(
    workOrderId: string,
    operationId: string,
    body: { machineId?: string | null; employeeId?: string | null },
  ) {
    return apiPatch<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.assignOperation(workOrderId, operationId),
      body,
    );
  },

  startOperation(workOrderId: string, operationId: string, notes?: string | null) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.startOperation(workOrderId, operationId),
      { notes },
    );
  },

  pauseOperation(workOrderId: string, operationId: string, notes?: string | null) {
    return apiPost<ProductionWorkOrderDetail>(
      API_ENDPOINTS.PRODUCTION.pauseOperation(workOrderId, operationId),
      { notes },
    );
  },

  logOperationEntry(
    workOrderId: string,
    operationId: string,
    body: Record<string, unknown>,
  ) {
    return apiPost<{ idempotentReplay: boolean; detail: ProductionWorkOrderDetail }>(
      API_ENDPOINTS.PRODUCTION.logOperationEntry(workOrderId, operationId),
      body,
    );
  },

  submitOperationToQc(
    workOrderId: string,
    operationId: string,
    body: { batchQty?: number | null; notes?: string | null },
  ) {
    return apiPost<{ detail: ProductionWorkOrderDetail }>(
      API_ENDPOINTS.PRODUCTION.submitOperationQc(workOrderId, operationId),
      body,
    );
  },

  async uploadDocument(
    workOrderId: string,
    file: File,
    meta: { operationId?: string | null; documentCategory?: string; notes?: string | null },
  ) {
    const fd = new FormData();
    fd.append('file', file);
    if (meta.operationId) fd.append('operationId', meta.operationId);
    if (meta.documentCategory) fd.append('documentCategory', meta.documentCategory);
    if (meta.notes) fd.append('notes', meta.notes);
    const res = await apiClient.post(API_ENDPOINTS.PRODUCTION.documents(workOrderId), fd, {
      headers: { 'Content-Type': 'multipart/form-data' },
    });
    return res.data;
  },

  async downloadDocumentBlob(
    workOrderId: string,
    documentLinkId: string,
    fallbackFilename: string,
  ) {
    const res = await apiClient.get<Blob>(
      API_ENDPOINTS.PRODUCTION.documentDownload(workOrderId, documentLinkId),
      { responseType: 'blob' },
    );
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = fallbackFilename;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },
};
