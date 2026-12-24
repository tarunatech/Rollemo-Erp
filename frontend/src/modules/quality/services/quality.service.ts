import { apiClient, apiGet, apiGetPaginated, apiPost } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type {
  CalibrationImpactReviewRow,
  MeasuringEquipmentDetailResponse,
  MeasuringEquipmentRecord,
  QcHandoverRow,
  QcWorkOrderDetail,
  QcWorkOrderRow,
  QualityCapaRecord,
  QualityCertificateRecord,
  QualityDashboardOverview,
  QualityGateRecord,
  QualityInspectionDetail,
  QualityInspectionListItem,
  QualityInspectionPlan,
  QualityNcrDetail,
  QualityNcrRecord,
  QualityReworkRecord,
  VendorQualityScorecardRow,
} from '../types/quality.types';

export const qualityService = {
  getDashboard() {
    return apiGet<QualityDashboardOverview>(API_ENDPOINTS.QUALITY.DASHBOARD);
  },

  listPlans(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityInspectionPlan>(API_ENDPOINTS.QUALITY.PLANS, { params });
  },

  createPlan(body: Record<string, unknown>) {
    return apiPost<QualityInspectionPlan>(API_ENDPOINTS.QUALITY.PLANS, body);
  },

  listGates(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityGateRecord>(API_ENDPOINTS.QUALITY.GATES, { params });
  },

  createGate(body: Record<string, unknown>) {
    return apiPost<QualityGateRecord>(API_ENDPOINTS.QUALITY.GATES, body);
  },

  listEquipment(params?: Record<string, unknown>) {
    return apiGetPaginated<MeasuringEquipmentRecord>(API_ENDPOINTS.QUALITY.EQUIPMENT, { params });
  },

  createEquipment(body: Record<string, unknown>) {
    return apiPost<MeasuringEquipmentRecord>(API_ENDPOINTS.QUALITY.EQUIPMENT, body);
  },

  getEquipmentDetail(equipmentId: string) {
    return apiGet<MeasuringEquipmentDetailResponse>(API_ENDPOINTS.QUALITY.equipmentDetail(equipmentId));
  },

  recordCalibration(equipmentId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.equipmentCalibrations(equipmentId), body);
  },

  flagEquipmentStatus(equipmentId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.equipmentFlagStatus(equipmentId), body);
  },

  listImpactReviews() {
    return apiGet<CalibrationImpactReviewRow[]>(API_ENDPOINTS.QUALITY.IMPACT_REVIEWS);
  },

  resolveImpactReview(impactReviewId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.resolveImpactReview(impactReviewId), body);
  },

  listWorkOrders(params?: Record<string, unknown>) {
    return apiGetPaginated<QcWorkOrderRow>(API_ENDPOINTS.QUALITY.WORK_ORDERS, { params });
  },

  getWorkOrderDetail(workOrderId: string) {
    return apiGet<QcWorkOrderDetail>(API_ENDPOINTS.QUALITY.workOrderDetail(workOrderId));
  },

  createWorkOrder(body: Record<string, unknown>) {
    return apiPost<{ workOrder: QcWorkOrderRow }>(API_ENDPOINTS.QUALITY.WORK_ORDERS, body);
  },

  startStage(workOrderId: string, phaseId: string, stageId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.startStage(workOrderId, phaseId, stageId), body);
  },

  completeStage(workOrderId: string, phaseId: string, stageId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.completeStage(workOrderId, phaseId, stageId), body);
  },

  resolveHeldQty(workOrderId: string, phaseId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.resolveHeldQty(workOrderId, phaseId), body);
  },

  listHandovers(params?: Record<string, unknown>) {
    return apiGetPaginated<QcHandoverRow>(API_ENDPOINTS.QUALITY.HANDOVERS, { params });
  },

  listInspections(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityInspectionListItem>(API_ENDPOINTS.QUALITY.INSPECTIONS, { params });
  },

  getInspectionDetail(inspectionId: string) {
    return apiGet<QualityInspectionDetail>(API_ENDPOINTS.QUALITY.inspectionDetail(inspectionId));
  },

  createInspection(body: Record<string, unknown>) {
    return apiPost<QualityInspectionListItem>(API_ENDPOINTS.QUALITY.INSPECTIONS, body);
  },

  recordMeasurements(inspectionId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.inspectionMeasurements(inspectionId), body);
  },

  submitInspection(inspectionId: string, body: { remarks?: string | null }) {
    return apiPost(API_ENDPOINTS.QUALITY.inspectionSubmit(inspectionId), body);
  },

  approveDisposition(inspectionId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.inspectionDisposition(inspectionId), body);
  },

  listReworkOrders(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityReworkRecord>(API_ENDPOINTS.QUALITY.REWORK_ORDERS, { params });
  },

  startRework(reworkOrderId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.startRework(reworkOrderId), body);
  },

  completeRework(reworkOrderId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.completeRework(reworkOrderId), body);
  },

  listNcrs(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityNcrRecord>(API_ENDPOINTS.QUALITY.NCRS, { params });
  },

  getNcrDetail(ncrId: string) {
    return apiGet<QualityNcrDetail>(API_ENDPOINTS.QUALITY.ncrDetail(ncrId));
  },

  createNcr(body: Record<string, unknown>) {
    return apiPost<QualityNcrRecord>(API_ENDPOINTS.QUALITY.NCRS, body);
  },

  recordContainment(ncrId: string, containmentAction: string) {
    return apiPost(API_ENDPOINTS.QUALITY.ncrContainment(ncrId), { containmentAction });
  },

  upsertFiveWhy(ncrId: string, steps: Array<Record<string, unknown>>) {
    return apiPost(API_ENDPOINTS.QUALITY.ncrFiveWhy(ncrId), { steps });
  },

  updateRootCause(ncrId: string, body: Record<string, unknown>) {
    return apiPost(API_ENDPOINTS.QUALITY.ncrRootCause(ncrId), body);
  },

  closeNcr(ncrId: string, dispositionNotes?: string) {
    return apiPost(API_ENDPOINTS.QUALITY.ncrClose(ncrId), { dispositionNotes });
  },

  listCapas(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityCapaRecord>(API_ENDPOINTS.QUALITY.CAPAS, { params });
  },

  createCapa(body: Record<string, unknown>) {
    return apiPost<QualityCapaRecord>(API_ENDPOINTS.QUALITY.CAPAS, body);
  },

  completeCapa(capaId: string, implementationNotes: string) {
    return apiPost(API_ENDPOINTS.QUALITY.completeCapa(capaId), { implementationNotes });
  },

  verifyCapa(capaId: string, body: { effectivenessResult: 'EFFECTIVE' | 'INEFFECTIVE'; verificationNotes: string }) {
    return apiPost(API_ENDPOINTS.QUALITY.verifyCapa(capaId), body);
  },

  listCertificates(params?: Record<string, unknown>) {
    return apiGetPaginated<QualityCertificateRecord>(API_ENDPOINTS.QUALITY.CERTIFICATES, { params });
  },

  issueCertificate(body: { inspectionId: string; remarks?: string | null }) {
    return apiPost<QualityCertificateRecord>(API_ENDPOINTS.QUALITY.CERTIFICATES, body);
  },

  async downloadCertificatePdf(certificateId: string, fileNameHint: string) {
    const res = await apiClient.get<Blob>(API_ENDPOINTS.QUALITY.certificatePdf(certificateId), {
      responseType: 'blob',
    });
    const url = URL.createObjectURL(res.data);
    const link = document.createElement('a');
    link.href = url;
    link.download = `${fileNameHint}.pdf`;
    document.body.appendChild(link);
    link.click();
    link.remove();
    URL.revokeObjectURL(url);
  },

  getVendorScorecards(vendorId?: string) {
    return apiGet<VendorQualityScorecardRow[]>(API_ENDPOINTS.QUALITY.VENDOR_SCORECARDS, {
      params: vendorId ? { vendorId } : undefined,
    });
  },

  listFinishedGoodsEligibility(workOrderId?: string) {
    return apiGet<Array<Record<string, unknown>>>(API_ENDPOINTS.QUALITY.FINISHED_GOODS_ELIGIBILITY, {
      params: workOrderId ? { workOrderId } : undefined,
    });
  },

  authorizeDispatch(body: { workOrderId: string; dispatchQty: number }) {
    return apiPost<{ workOrderId: string; authorizedDispatchQty: number; updatedRecordCount: number }>(
      API_ENDPOINTS.QUALITY.DISPATCH_AUTHORIZE,
      body,
    );
  },
};
