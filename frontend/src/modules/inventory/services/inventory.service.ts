import {
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  InventoryDashboardSummary,
  InventoryItemConfig,
  InventoryLookups,
  InventoryLot,
  WorkOrderMaterialRequirement,
} from '../types/inventory.types';

export const inventoryService = {
  getDashboard() {
    return apiGet<InventoryDashboardSummary>(API_ENDPOINTS.INVENTORY.DASHBOARD);
  },

  getLookups() {
    return apiGet<InventoryLookups>(API_ENDPOINTS.INVENTORY.LOOKUPS);
  },

  listItems(params: Record<string, unknown> = {}) {
    return apiGetPaginated<InventoryItemConfig>(API_ENDPOINTS.INVENTORY.ITEMS, { params });
  },

  getItemDetail(id: string) {
    return apiGet<{
      item: InventoryItemConfig;
      conversions: Array<{
        id: string;
        fromUom: string;
        toBaseFactor: string;
        isActive: boolean;
        isUsedInReceipts: boolean;
        createdAt: string;
      }>;
      lots: InventoryLot[];
      recentLedger: Array<Record<string, unknown>>;
      fifoAllocations: Array<Record<string, unknown>>;
    }>(API_ENDPOINTS.INVENTORY.itemDetail(id));
  },

  createItemConfig(body: Record<string, unknown>) {
    return apiPost<InventoryItemConfig>(API_ENDPOINTS.INVENTORY.ITEMS, body);
  },

  updateItemConfig(id: string, body: Record<string, unknown>) {
    return apiPatch<InventoryItemConfig>(API_ENDPOINTS.INVENTORY.itemDetail(id), body);
  },

  createUomConversion(id: string, body: { fromUom: string; toBaseFactor: string }) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.itemUomConversions(id), body);
  },

  toggleUomConversion(id: string, conversionId: string, isActive: boolean) {
    return apiPatch<unknown>(
      API_ENDPOINTS.INVENTORY.toggleUomConversion(id, conversionId),
      { isActive },
    );
  },

  listLots(params: Record<string, unknown> = {}) {
    return apiGetPaginated<InventoryLot>(API_ENDPOINTS.INVENTORY.LOTS, { params });
  },

  getLotDetail(id: string) {
    return apiGet<{
      lot: InventoryLot;
      ledger: Array<Record<string, unknown>>;
      qcApplications: Array<Record<string, unknown>>;
    }>(API_ENDPOINTS.INVENTORY.lotDetail(id));
  },

  applyLotQcDisposition(id: string, body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.lotQcDisposition(id), body);
  },

  quarantineLotExpiry(id: string, reason?: string) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.lotExpiryQuarantine(id), { reason });
  },

  listReceipts(params: Record<string, unknown> = {}) {
    return apiGetPaginated<Record<string, unknown>>(API_ENDPOINTS.INVENTORY.RECEIPTS, { params });
  },

  createReceipt(body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.RECEIPTS, body);
  },

  reverseReceipt(id: string, body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.reverseReceipt(id), body);
  },

  listReservations(params: Record<string, unknown> = {}) {
    return apiGetPaginated<Record<string, unknown>>(API_ENDPOINTS.INVENTORY.RESERVATIONS, { params });
  },

  createReservation(body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.RESERVATIONS, body);
  },

  releaseReservation(id: string, body: Record<string, unknown> = {}) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.releaseReservation(id), body);
  },

  cancelReservation(id: string, reason: string) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.cancelReservation(id), { reason });
  },

  listIssues(params: Record<string, unknown> = {}) {
    return apiGetPaginated<Record<string, unknown>>(API_ENDPOINTS.INVENTORY.ISSUES, { params });
  },

  createIssue(body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.ISSUES, body);
  },

  reverseIssue(id: string, body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.reverseIssue(id), body);
  },

  getTransactionsSummary(params: Record<string, unknown> = {}) {
    return apiGet<{
      shopFloorReturns: Array<Record<string, unknown>>;
      supplierReturns: Array<Record<string, unknown>>;
      adjustments: Array<Record<string, unknown>>;
    }>(API_ENDPOINTS.INVENTORY.TRANSACTIONS_SUMMARY, { params });
  },

  createReturn(body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.RETURNS, body);
  },

  reverseReturn(id: string, body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.reverseReturn(id), body);
  },

  createSupplierReturn(body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.SUPPLIER_RETURNS, body);
  },

  createAdjustment(body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.ADJUSTMENTS, body);
  },

  approveAdjustment(id: string) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.approveAdjustment(id), {});
  },

  reverseAdjustment(id: string, body: Record<string, unknown>) {
    return apiPost<unknown>(API_ENDPOINTS.INVENTORY.reverseAdjustment(id), body);
  },

  listLedger(params: Record<string, unknown> = {}) {
    return apiGetPaginated<Record<string, unknown>>(API_ENDPOINTS.INVENTORY.LEDGER, { params });
  },

  getWorkOrderMaterialRequirements(workOrderId: string) {
    return apiGet<{
      workOrderId: string;
      workOrderNumber: string;
      plannedQty: string;
      bomRevisionId: string | null;
      todayIso: string;
      warnings: string[];
      requirements: WorkOrderMaterialRequirement[];
    }>(API_ENDPOINTS.INVENTORY.workOrderMaterials(workOrderId));
  },
};
