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
  CompleteMaintenanceOrderInput,
  CreateCorrectiveOrderInput,
  CreateMaintenancePlanInput,
  GeneratePmSchedulesResponse,
  ListMaintenanceOrdersQuery,
  ListMaintenancePlansQuery,
  MaintenanceDocumentKind,
  MaintenanceDocumentRecord,
  MaintenanceOrderDetailRecord,
  MaintenanceOrderSummaryRecord,
  MaintenancePlanDetailRecord,
  MaintenancePlanSummaryRecord,
  PostponeMaintenancePlanInput,
  UpdateMaintenanceOrderInput,
  UpdateMaintenancePlanInput,
} from '../types/maintenance.types';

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

function cleanPlanParams(query?: ListMaintenancePlansQuery): Record<string, unknown> | undefined {
  if (!query) return undefined;
  const params: Record<string, unknown> = {};
  if (query.page !== undefined) params.page = query.page;
  if (query.limit !== undefined) params.limit = query.limit;
  if (query.machineId) params.machineId = query.machineId;
  if (query.isActive !== undefined) params.isActive = query.isActive;
  if (query.search?.trim()) params.search = query.search.trim();
  return params;
}

function cleanOrderParams(query?: ListMaintenanceOrdersQuery): Record<string, unknown> | undefined {
  if (!query) return undefined;
  const params: Record<string, unknown> = {};
  if (query.page !== undefined) params.page = query.page;
  if (query.limit !== undefined) params.limit = query.limit;
  if (query.machineId) params.machineId = query.machineId;
  if (query.planId) params.planId = query.planId;
  if (query.maintenanceType) params.maintenanceType = query.maintenanceType;
  if (query.severity) params.severity = query.severity;
  if (query.status) params.status = query.status;
  if (query.blockingHoldActive !== undefined) params.blockingHoldActive = query.blockingHoldActive;
  if (query.assignedEmployeeId) params.assignedEmployeeId = query.assignedEmployeeId;
  if (query.dueDate) params.dueDate = query.dueDate;
  if (query.search?.trim()) params.search = query.search.trim();
  return params;
}

export const maintenanceService = {
  // ── Preventive Maintenance Plans ───────────────────────────────────────────
  listPlans(query?: ListMaintenancePlansQuery): Promise<PaginatedResult<MaintenancePlanSummaryRecord>> {
    return apiGetPaginated<MaintenancePlanSummaryRecord>(API_ENDPOINTS.MACHINES.MAINTENANCE_PLANS, {
      params: cleanPlanParams(query),
    });
  },

  getPlanDetail(planId: string): Promise<MaintenancePlanDetailRecord> {
    return apiGet<MaintenancePlanDetailRecord>(API_ENDPOINTS.MACHINES.maintenancePlanDetail(planId));
  },

  createPlan(payload: CreateMaintenancePlanInput): Promise<MaintenancePlanDetailRecord> {
    return apiPost<MaintenancePlanDetailRecord, CreateMaintenancePlanInput>(
      API_ENDPOINTS.MACHINES.MAINTENANCE_PLANS,
      payload,
    );
  },

  updatePlan(planId: string, payload: UpdateMaintenancePlanInput): Promise<MaintenancePlanDetailRecord> {
    return apiPatch<MaintenancePlanDetailRecord, UpdateMaintenancePlanInput>(
      API_ENDPOINTS.MACHINES.maintenancePlanDetail(planId),
      payload,
    );
  },

  deactivatePlan(planId: string, payload: { reason: string }): Promise<MaintenancePlanDetailRecord> {
    return apiPost<MaintenancePlanDetailRecord, { reason: string }>(
      API_ENDPOINTS.MACHINES.maintenancePlanDeactivate(planId),
      payload,
    );
  },

  postponePlan(
    planId: string,
    payload: PostponeMaintenancePlanInput,
  ): Promise<MaintenancePlanDetailRecord> {
    return apiPost<MaintenancePlanDetailRecord, PostponeMaintenancePlanInput>(
      API_ENDPOINTS.MACHINES.maintenancePlanPostpone(planId),
      payload,
    );
  },

  generateSchedules(
    payload: { asOfDate?: string; planId?: string; regenerateCancelled?: boolean } = {},
  ): Promise<GeneratePmSchedulesResponse> {
    return apiPost<
      GeneratePmSchedulesResponse,
      { asOfDate?: string; planId?: string; regenerateCancelled?: boolean }
    >(API_ENDPOINTS.MACHINES.GENERATE_PM_SCHEDULES, payload);
  },

  // ── Maintenance Orders & Lifecycle ─────────────────────────────────────────
  listOrders(
    query?: ListMaintenanceOrdersQuery,
  ): Promise<PaginatedResult<MaintenanceOrderSummaryRecord>> {
    return apiGetPaginated<MaintenanceOrderSummaryRecord>(
      API_ENDPOINTS.MACHINES.MAINTENANCE_ORDERS,
      {
        params: cleanOrderParams(query),
      },
    );
  },

  getOrderDetail(orderId: string): Promise<MaintenanceOrderDetailRecord> {
    return apiGet<MaintenanceOrderDetailRecord>(API_ENDPOINTS.MACHINES.maintenanceOrderDetail(orderId));
  },

  createCorrectiveOrder(payload: CreateCorrectiveOrderInput): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, CreateCorrectiveOrderInput>(
      API_ENDPOINTS.MACHINES.MAINTENANCE_ORDERS,
      payload,
    );
  },

  updateOrder(
    orderId: string,
    payload: UpdateMaintenanceOrderInput,
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPatch<MaintenanceOrderDetailRecord, UpdateMaintenanceOrderInput>(
      API_ENDPOINTS.MACHINES.maintenanceOrderDetail(orderId),
      payload,
    );
  },

  assignOrder(
    orderId: string,
    payload: { assignedEmployeeId: string },
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, { assignedEmployeeId: string }>(
      API_ENDPOINTS.MACHINES.maintenanceOrderAssign(orderId),
      payload,
    );
  },

  startOrder(
    orderId: string,
    payload: { downtimeStartedAt?: string; notes?: string | null } = {},
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<
      MaintenanceOrderDetailRecord,
      { downtimeStartedAt?: string; notes?: string | null }
    >(API_ENDPOINTS.MACHINES.maintenanceOrderStart(orderId), payload);
  },

  completeOrder(
    orderId: string,
    payload: CompleteMaintenanceOrderInput = {},
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, CompleteMaintenanceOrderInput>(
      API_ENDPOINTS.MACHINES.maintenanceOrderComplete(orderId),
      payload,
    );
  },

  verifyOrder(
    orderId: string,
    payload: { verificationNotes?: string | null } = {},
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, { verificationNotes?: string | null }>(
      API_ENDPOINTS.MACHINES.maintenanceOrderVerify(orderId),
      payload,
    );
  },

  releaseOrder(
    orderId: string,
    payload: { releaseNotes: string },
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, { releaseNotes: string }>(
      API_ENDPOINTS.MACHINES.maintenanceOrderRelease(orderId),
      payload,
    );
  },

  closeOrder(
    orderId: string,
    payload: { closureNotes?: string | null } = {},
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, { closureNotes?: string | null }>(
      API_ENDPOINTS.MACHINES.maintenanceOrderClose(orderId),
      payload,
    );
  },

  cancelOrder(
    orderId: string,
    payload: { reason: string },
  ): Promise<MaintenanceOrderDetailRecord> {
    return apiPost<MaintenanceOrderDetailRecord, { reason: string }>(
      API_ENDPOINTS.MACHINES.maintenanceOrderCancel(orderId),
      payload,
    );
  },

  // ── Private Document Vault Evidence ────────────────────────────────────────
  listOrderDocuments(orderId: string): Promise<MaintenanceDocumentRecord[]> {
    return apiGet<MaintenanceDocumentRecord[]>(
      API_ENDPOINTS.MACHINES.maintenanceOrderDocuments(orderId),
    );
  },

  async uploadOrderDocument(
    orderId: string,
    payload: {
      file: File;
      documentKind: MaintenanceDocumentKind;
      remarks?: string | null;
    },
  ): Promise<MaintenanceDocumentRecord> {
    const formData = new FormData();
    formData.append('file', payload.file);
    const response = await apiClient.post<ApiSuccessResponse<MaintenanceDocumentRecord>>(
      API_ENDPOINTS.MACHINES.maintenanceOrderDocuments(orderId),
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

  async downloadOrderDocument(
    orderId: string,
    documentId: string,
    fileName: string,
  ): Promise<void> {
    const response = await apiClient.get<Blob>(
      API_ENDPOINTS.MACHINES.maintenanceOrderDocumentDownload(orderId, documentId),
      { responseType: 'blob' },
    );
    triggerBlobDownload(response.data, fileName);
  },
};
