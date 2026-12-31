import { apiGet, apiGetPaginated, apiPatch, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  CreateGrnPayload,
  CreatePurchaseOrderPayload,
  GoodsReceiptNote,
  GrnDetailResponse,
  ProcurementDashboardData,
  ProcurementLookupsData,
  PurchaseOrder,
  PurchaseOrderDetailResponse,
} from '../types/procurement.types';

export const procurementService = {
  getDashboard: () => apiGet<ProcurementDashboardData>(API_ENDPOINTS.PROCUREMENT.DASHBOARD),
  getLookups: () => apiGet<ProcurementLookupsData>(API_ENDPOINTS.PROCUREMENT.LOOKUPS),
  listPurchaseOrders: (params: Record<string, unknown> = {}) =>
    apiGetPaginated<PurchaseOrder>(API_ENDPOINTS.PROCUREMENT.PO_LIST, { params }),
  getPurchaseOrderDetail: (id: string) =>
    apiGet<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poDetail(id)),
  createPurchaseOrder: (payload: CreatePurchaseOrderPayload) =>
    apiPost<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.PO_LIST, payload),
  updateDraftPo: (
    id: string,
    payload: {
      expectedDeliveryDate?: string | null;
      deliveryAddress?: string | null;
      otherChargesAmount?: string;
      notes?: string | null;
      remarks?: string | null;
    },
  ) => apiPatch<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poDetail(id), payload),
  submitPo: (id: string, notes?: string) =>
    apiPost<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poSubmit(id), { notes }),
  approvePo: (id: string, notes?: string) =>
    apiPost<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poApprove(id), { notes }),
  rejectPo: (id: string, reason: string) =>
    apiPost<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poReject(id), { reason }),
  cancelPo: (id: string, reason: string) =>
    apiPost<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poCancel(id), { reason }),
  closePo: (id: string, reason: string) =>
    apiPost<PurchaseOrderDetailResponse>(API_ENDPOINTS.PROCUREMENT.poClose(id), { reason }),
  listGrns: (params: Record<string, unknown> = {}) =>
    apiGetPaginated<GoodsReceiptNote>(API_ENDPOINTS.PROCUREMENT.GRN_LIST, { params }),
  getGrnDetail: (id: string) =>
    apiGet<GrnDetailResponse>(API_ENDPOINTS.PROCUREMENT.grnDetail(id)),
  createGrn: (payload: CreateGrnPayload) =>
    apiPost<GrnDetailResponse>(API_ENDPOINTS.PROCUREMENT.GRN_LIST, payload),
  recordGrnQcResult: (
    id: string,
    payload: {
      lines: Array<{
        grnLineId: string;
        acceptedQty: string;
        rejectedQty: string;
        quarantinedQty?: string;
        qcInspectionId?: string | null;
      }>;
      notes?: string | null;
    },
  ) => apiPost<GrnDetailResponse>(API_ENDPOINTS.PROCUREMENT.grnQcResult(id), payload),
  reverseGrn: (id: string, reason: string) =>
    apiPost<GrnDetailResponse>(API_ENDPOINTS.PROCUREMENT.grnReverse(id), { reason }),
};
