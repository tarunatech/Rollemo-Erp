import { apiGet, apiGetPaginated, apiPatch, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  DeliveryChallanDetailDto,
  DeliveryChallanDto,
  DispatchLookupsDto,
  DispatchSalesOrderContextDto,
} from '../types/dispatch.types';

export const dispatchService = {
  getLookups: () => apiGet<DispatchLookupsDto>(API_ENDPOINTS.DISPATCH.LOOKUPS),

  getSalesOrderForDispatch: (salesOrderId: string) =>
    apiGet<DispatchSalesOrderContextDto>(
      API_ENDPOINTS.DISPATCH.salesOrderContext(salesOrderId),
    ),

  listChallans: (params?: {
    page?: number;
    limit?: number;
    status?: string;
    salesOrderId?: string;
    search?: string;
  }) => apiGetPaginated<DeliveryChallanDto>(API_ENDPOINTS.DISPATCH.CHALLANS, { params }),

  getChallan: (id: string) =>
    apiGet<DeliveryChallanDetailDto>(API_ENDPOINTS.DISPATCH.challanDetail(id)),

  createDraftChallan: (body: unknown) =>
    apiPost<DeliveryChallanDetailDto>(API_ENDPOINTS.DISPATCH.CHALLANS, body),

  updateDraftChallan: (id: string, body: unknown) =>
    apiPatch<DeliveryChallanDetailDto>(API_ENDPOINTS.DISPATCH.challanDetail(id), body),

  finalizeDispatch: (id: string) =>
    apiPost<DeliveryChallanDetailDto>(API_ENDPOINTS.DISPATCH.challanDispatch(id), {}),

  confirmDelivery: (
    id: string,
    body: {
      notes?: string | null;
      lines: Array<{ challanLineId: string; deliveredQtyDelta: string }>;
    },
  ) => apiPost<DeliveryChallanDetailDto>(API_ENDPOINTS.DISPATCH.challanDeliver(id), body),

  cancelChallan: (id: string, reason: string) =>
    apiPost<DeliveryChallanDetailDto>(API_ENDPOINTS.DISPATCH.challanCancel(id), { reason }),
};
