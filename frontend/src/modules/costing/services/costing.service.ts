import { apiDelete, apiGet, apiPatch, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { RfqCostingSummaryRecord } from '@/modules/rfqs/types/rfqs.types';
import type {
  CostingEngineeringInvalidationRecord,
  CostingSheetDetailRecord,
  CostingSheetListFilters,
  CostingSheetListItem,
  CostingSheetListResponse,
  CreateCostingSheetPayload,
  CreateMaterialItemPayload,
  CreateProcessOpPayload,
  CreateQuantityBreakPayload,
  CreateToolingChargePayload,
  ReviseCostingSheetPayload,
  UpdateCostingSheetPayload,
  UpdateMaterialItemPayload,
  UpdateProcessOpPayload,
  UpdateQuantityBreakPayload,
  UpdateToolingChargePayload,
} from '../types/costing.types';

export const costingService = {
  listCostingSheets(filters: CostingSheetListFilters): Promise<CostingSheetListResponse> {
    const params: Record<string, string | number | boolean> = {};
    if (filters.page !== undefined) params.page = filters.page;
    if (filters.limit !== undefined) params.limit = filters.limit;
    if (filters.search) params.search = filters.search;
    if (filters.rfqId) params.rfqId = filters.rfqId;
    if (filters.rfqItemId) params.rfqItemId = filters.rfqItemId;
    if (filters.customerId) params.customerId = filters.customerId;
    if (filters.status) params.status = filters.status;
    if (filters.assignedToUserId) params.assignedToUserId = filters.assignedToUserId;
    if (filters.onlyValidApproved) params.onlyValidApproved = true;
    if (filters.onlyInvalidated) params.onlyInvalidated = true;
    if (filters.sortBy) params.sortBy = filters.sortBy;
    if (filters.sortOrder) params.sortOrder = filters.sortOrder;

    return apiGet<CostingSheetListResponse>(API_ENDPOINTS.COSTING.SHEETS, { params });
  },

  listRfqItemSheets(rfqItemId: string): Promise<CostingSheetListItem[]> {
    return apiGet<CostingSheetListItem[]>(API_ENDPOINTS.COSTING.rfqItemSheets(rfqItemId));
  },

  getRfqCostingSummary(rfqId: string): Promise<RfqCostingSummaryRecord> {
    return apiGet<RfqCostingSummaryRecord>(API_ENDPOINTS.COSTING.rfqSummary(rfqId));
  },

  getCostingSheet(costingSheetId: string): Promise<CostingSheetDetailRecord> {
    return apiGet<CostingSheetDetailRecord>(API_ENDPOINTS.COSTING.sheetDetail(costingSheetId));
  },

  createCostingSheet(
    rfqItemId: string,
    payload: CreateCostingSheetPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, CreateCostingSheetPayload>(
      API_ENDPOINTS.COSTING.rfqItemSheets(rfqItemId),
      payload,
    );
  },

  reviseCostingSheet(
    costingSheetId: string,
    payload: ReviseCostingSheetPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, ReviseCostingSheetPayload>(
      API_ENDPOINTS.COSTING.reviseSheet(costingSheetId),
      payload,
    );
  },

  updateCostingSheetHeader(
    costingSheetId: string,
    payload: UpdateCostingSheetPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPatch<CostingSheetDetailRecord, UpdateCostingSheetPayload>(
      API_ENDPOINTS.COSTING.sheetDetail(costingSheetId),
      payload,
    );
  },

  assignCostingSheet(
    costingSheetId: string,
    assignedToUserId: string | null,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, { assignedToUserId: string | null }>(
      API_ENDPOINTS.COSTING.assignSheet(costingSheetId),
      { assignedToUserId },
    );
  },

  calculateCostingSheet(costingSheetId: string): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord>(API_ENDPOINTS.COSTING.calculateSheet(costingSheetId));
  },

  submitCostingSheet(
    costingSheetId: string,
    notes?: string | null,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, { notes?: string | null }>(
      API_ENDPOINTS.COSTING.submitSheet(costingSheetId),
      { notes },
    );
  },

  approveCostingSheet(
    costingSheetId: string,
    notes?: string | null,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, { notes?: string | null }>(
      API_ENDPOINTS.COSTING.approveSheet(costingSheetId),
      { notes },
    );
  },

  rejectCostingSheet(
    costingSheetId: string,
    reason: string,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, { reason: string }>(
      API_ENDPOINTS.COSTING.rejectSheet(costingSheetId),
      { reason },
    );
  },

  cancelCostingSheet(
    costingSheetId: string,
    reason: string,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, { reason: string }>(
      API_ENDPOINTS.COSTING.cancelSheet(costingSheetId),
      { reason },
    );
  },

  acknowledgeInvalidation(
    costingSheetId: string,
    invalidationId: string,
  ): Promise<CostingEngineeringInvalidationRecord> {
    return apiPost<CostingEngineeringInvalidationRecord>(
      API_ENDPOINTS.COSTING.acknowledgeInvalidation(costingSheetId, invalidationId),
    );
  },

  addMaterialItem(
    costingSheetId: string,
    payload: CreateMaterialItemPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, CreateMaterialItemPayload>(
      API_ENDPOINTS.COSTING.materials(costingSheetId),
      payload,
    );
  },

  updateMaterialItem(
    costingSheetId: string,
    materialItemId: string,
    payload: UpdateMaterialItemPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPatch<CostingSheetDetailRecord, UpdateMaterialItemPayload>(
      API_ENDPOINTS.COSTING.materialDetail(costingSheetId, materialItemId),
      payload,
    );
  },

  deleteMaterialItem(
    costingSheetId: string,
    materialItemId: string,
  ): Promise<CostingSheetDetailRecord> {
    return apiDelete<CostingSheetDetailRecord>(
      API_ENDPOINTS.COSTING.materialDetail(costingSheetId, materialItemId),
    );
  },

  addProcessOperation(
    costingSheetId: string,
    payload: CreateProcessOpPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, CreateProcessOpPayload>(
      API_ENDPOINTS.COSTING.operations(costingSheetId),
      payload,
    );
  },

  updateProcessOperation(
    costingSheetId: string,
    operationId: string,
    payload: UpdateProcessOpPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPatch<CostingSheetDetailRecord, UpdateProcessOpPayload>(
      API_ENDPOINTS.COSTING.operationDetail(costingSheetId, operationId),
      payload,
    );
  },

  deleteProcessOperation(
    costingSheetId: string,
    operationId: string,
  ): Promise<CostingSheetDetailRecord> {
    return apiDelete<CostingSheetDetailRecord>(
      API_ENDPOINTS.COSTING.operationDetail(costingSheetId, operationId),
    );
  },

  addToolingOrCharge(
    costingSheetId: string,
    payload: CreateToolingChargePayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, CreateToolingChargePayload>(
      API_ENDPOINTS.COSTING.charges(costingSheetId),
      payload,
    );
  },

  updateToolingOrCharge(
    costingSheetId: string,
    chargeId: string,
    payload: UpdateToolingChargePayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPatch<CostingSheetDetailRecord, UpdateToolingChargePayload>(
      API_ENDPOINTS.COSTING.chargeDetail(costingSheetId, chargeId),
      payload,
    );
  },

  deleteToolingOrCharge(
    costingSheetId: string,
    chargeId: string,
  ): Promise<CostingSheetDetailRecord> {
    return apiDelete<CostingSheetDetailRecord>(
      API_ENDPOINTS.COSTING.chargeDetail(costingSheetId, chargeId),
    );
  },

  addQuantityBreak(
    costingSheetId: string,
    payload: CreateQuantityBreakPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPost<CostingSheetDetailRecord, CreateQuantityBreakPayload>(
      API_ENDPOINTS.COSTING.quantityBreaks(costingSheetId),
      payload,
    );
  },

  updateQuantityBreak(
    costingSheetId: string,
    quantityBreakId: string,
    payload: UpdateQuantityBreakPayload,
  ): Promise<CostingSheetDetailRecord> {
    return apiPatch<CostingSheetDetailRecord, UpdateQuantityBreakPayload>(
      API_ENDPOINTS.COSTING.quantityBreakDetail(costingSheetId, quantityBreakId),
      payload,
    );
  },

  deleteQuantityBreak(
    costingSheetId: string,
    quantityBreakId: string,
  ): Promise<CostingSheetDetailRecord> {
    return apiDelete<CostingSheetDetailRecord>(
      API_ENDPOINTS.COSTING.quantityBreakDetail(costingSheetId, quantityBreakId),
    );
  },
};
