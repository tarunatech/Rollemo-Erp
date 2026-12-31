import { apiGet, apiGetPaginated, apiPatch, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  CreateFromMrpPayload,
  CreateMaterialRequestPayload,
  FulfillMaterialRequestPayload,
  MaterialRequest,
  MaterialRequestDashboardData,
  MaterialRequestDetailResponse,
  MaterialRequestLookupsData,
  ReviewMaterialRequestPayload,
} from '../types/materialRequests.types';

export const materialRequestsService = {
  getDashboard() {
    return apiGet<MaterialRequestDashboardData>(API_ENDPOINTS.MATERIAL_REQUESTS.DASHBOARD);
  },

  getLookups() {
    return apiGet<MaterialRequestLookupsData>(API_ENDPOINTS.MATERIAL_REQUESTS.LOOKUPS);
  },

  list(params: Record<string, unknown> = {}) {
    return apiGetPaginated<MaterialRequest>(API_ENDPOINTS.MATERIAL_REQUESTS.LIST, { params });
  },

  getDetail(id: string) {
    return apiGet<MaterialRequestDetailResponse>(API_ENDPOINTS.MATERIAL_REQUESTS.detail(id));
  },

  create(payload: CreateMaterialRequestPayload) {
    return apiPost<MaterialRequestDetailResponse>(API_ENDPOINTS.MATERIAL_REQUESTS.LIST, payload);
  },

  createFromMrp(payload: CreateFromMrpPayload) {
    return apiPost<MaterialRequestDetailResponse>(API_ENDPOINTS.MATERIAL_REQUESTS.FROM_MRP, payload);
  },

  updateDraft(
    id: string,
    payload: {
      requestingDepartment?: string;
      requiredByDate?: string;
      purpose?: string;
      remarks?: string | null;
    },
  ) {
    return apiPatch<MaterialRequestDetailResponse>(
      API_ENDPOINTS.MATERIAL_REQUESTS.detail(id),
      payload,
    );
  },

  submit(id: string, notes?: string) {
    return apiPost<MaterialRequestDetailResponse>(API_ENDPOINTS.MATERIAL_REQUESTS.submit(id), {
      notes,
    });
  },

  review(id: string, payload: ReviewMaterialRequestPayload) {
    return apiPost<MaterialRequestDetailResponse>(
      API_ENDPOINTS.MATERIAL_REQUESTS.review(id),
      payload,
    );
  },

  cancel(id: string, reason: string) {
    return apiPost<MaterialRequestDetailResponse>(API_ENDPOINTS.MATERIAL_REQUESTS.cancel(id), {
      reason,
    });
  },

  fulfill(id: string, payload: FulfillMaterialRequestPayload) {
    return apiPost<MaterialRequestDetailResponse>(
      API_ENDPOINTS.MATERIAL_REQUESTS.fulfill(id),
      payload,
    );
  },
};
