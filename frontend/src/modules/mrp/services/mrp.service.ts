import { apiGet, apiGetPaginated, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  CreateMrpPlanPayload,
  MrpDashboardData,
  MrpLookupsData,
  MrpPlan,
  MrpPlanDetailResponse,
  MrpPlanRun,
  MrpRunComparisonResult,
  MrpShortage,
  RecalculateMrpPlanPayload,
} from '../types/mrp.types';

export const mrpService = {
  getDashboard() {
    return apiGet<MrpDashboardData>(API_ENDPOINTS.MRP.DASHBOARD);
  },

  getLookups() {
    return apiGet<MrpLookupsData>(API_ENDPOINTS.MRP.LOOKUPS);
  },

  listPlans(params: Record<string, unknown> = {}) {
    return apiGetPaginated<MrpPlan>(API_ENDPOINTS.MRP.PLANS, { params });
  },

  createPlan(payload: CreateMrpPlanPayload) {
    return apiPost<MrpPlanDetailResponse>(API_ENDPOINTS.MRP.PLANS, payload);
  },

  getPlanDetail(planId: string, runId?: string) {
    return apiGet<MrpPlanDetailResponse>(API_ENDPOINTS.MRP.planDetail(planId, runId));
  },

  listPlanRuns(planId: string) {
    return apiGet<MrpPlanRun[]>(API_ENDPOINTS.MRP.planRuns(planId));
  },

  recalculatePlan(planId: string, payload: RecalculateMrpPlanPayload) {
    return apiPost<MrpPlanDetailResponse>(API_ENDPOINTS.MRP.recalculatePlan(planId), payload);
  },

  comparePlanRuns(planId: string, params?: { fromRunId?: string; toRunId?: string }) {
    return apiGet<MrpRunComparisonResult>(API_ENDPOINTS.MRP.comparePlanRuns(planId, params));
  },

  listShortages(params: Record<string, unknown> = {}) {
    return apiGetPaginated<MrpShortage>(API_ENDPOINTS.MRP.SHORTAGES, { params });
  },

  acknowledgeShortage(shortageId: string, notes: string) {
    return apiPost<MrpShortage>(API_ENDPOINTS.MRP.acknowledgeShortage(shortageId), { notes });
  },
};
