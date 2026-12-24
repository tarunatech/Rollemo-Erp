import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { qualityService } from '../services/quality.service';

export function useQualityDashboardQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.quality.dashboard,
    queryFn: () => qualityService.getDashboard(),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityHandoversQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.handovers.list(filters),
    queryFn: () => qualityService.listHandovers(filters),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityWorkOrdersQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.workOrders.list(filters),
    queryFn: () => qualityService.listWorkOrders(filters),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityWorkOrderDetailQuery(workOrderId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.workOrders.detail(workOrderId),
    queryFn: () => qualityService.getWorkOrderDetail(workOrderId),
    enabled: Boolean(workOrderId),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityInspectionsQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.inspections.list(filters),
    queryFn: () => qualityService.listInspections(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityInspectionDetailQuery(inspectionId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.inspections.detail(inspectionId),
    queryFn: () => qualityService.getInspectionDetail(inspectionId),
    enabled: Boolean(inspectionId),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityPlansQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.plans.list(filters),
    queryFn: () => qualityService.listPlans(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityGatesQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.gates.list(filters),
    queryFn: () => qualityService.listGates(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityEquipmentQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.equipment.list(filters),
    queryFn: () => qualityService.listEquipment(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityEquipmentDetailQuery(equipmentId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.equipment.detail(equipmentId),
    queryFn: () => qualityService.getEquipmentDetail(equipmentId),
    enabled: Boolean(equipmentId),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityFinishedGoodsEligibilityQuery(workOrderId?: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.finishedGoodsEligibility(workOrderId),
    queryFn: () => qualityService.listFinishedGoodsEligibility(workOrderId),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityImpactReviewsQuery() {
  return useQuery({
    queryKey: QUERY_KEYS.quality.equipment.impactReviews,
    queryFn: () => qualityService.listImpactReviews(),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityReworkOrdersQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.reworkOrders.list(filters),
    queryFn: () => qualityService.listReworkOrders(filters),
    ...CACHE_POLICIES.REALTIME,
  });
}

export function useQualityNcrsQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.ncrs.list(filters),
    queryFn: () => qualityService.listNcrs(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityNcrDetailQuery(ncrId: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.ncrs.detail(ncrId),
    queryFn: () => qualityService.getNcrDetail(ncrId),
    enabled: Boolean(ncrId),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityCapasQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.capas.list(filters),
    queryFn: () => qualityService.listCapas(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityCertificatesQuery(filters?: Record<string, unknown>) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.certificates.list(filters),
    queryFn: () => qualityService.listCertificates(filters),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useVendorQualityScorecardsQuery(vendorId?: string) {
  return useQuery({
    queryKey: QUERY_KEYS.quality.vendorScorecards(vendorId),
    queryFn: () => qualityService.getVendorScorecards(vendorId),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useQualityInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.handovers.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.workOrders.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.inspections.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.plans.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.gates.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.equipment.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.reworkOrders.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.ncrs.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.capas.all });
    void qc.invalidateQueries({ queryKey: QUERY_KEYS.quality.certificates.all });
  };
}

export function useQualityMutations() {
  const invalidateAll = useQualityInvalidate();

  return {
    createPlan: useMutation({
      mutationFn: (body: Record<string, unknown>) => qualityService.createPlan(body),
      onSuccess: invalidateAll,
    }),
    createGate: useMutation({
      mutationFn: (body: Record<string, unknown>) => qualityService.createGate(body),
      onSuccess: invalidateAll,
    }),
    createWorkOrder: useMutation({
      mutationFn: (body: Record<string, unknown>) => qualityService.createWorkOrder(body),
      onSuccess: invalidateAll,
    }),
    startStage: useMutation({
      mutationFn: (p: { workOrderId: string; phaseId: string; stageId: string; notes?: string }) =>
        qualityService.startStage(p.workOrderId, p.phaseId, p.stageId, { notes: p.notes ?? null }),
      onSuccess: invalidateAll,
    }),
    completeStage: useMutation({
      mutationFn: (p: {
        workOrderId: string;
        phaseId: string;
        stageId: string;
        outputGoodQty: number;
        operatorScrapQty: number;
        notes?: string | null;
      }) =>
        qualityService.completeStage(p.workOrderId, p.phaseId, p.stageId, {
          outputGoodQty: p.outputGoodQty,
          operatorScrapQty: p.operatorScrapQty,
          notes: p.notes ?? null,
        }),
      onSuccess: invalidateAll,
    }),
    resolveHeldQty: useMutation({
      mutationFn: (p: {
        workOrderId: string;
        phaseId: string;
        resolutionType: 'RELEASE_TO_NEXT_PHASE' | 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER' | 'SCRAP_HELD_QTY';
        resolvedQty: number;
        reason: string;
      }) =>
        qualityService.resolveHeldQty(p.workOrderId, p.phaseId, {
          resolutionType: p.resolutionType,
          resolvedQty: p.resolvedQty,
          reason: p.reason,
        }),
      onSuccess: invalidateAll,
    }),
    recordMeasurements: useMutation({
      mutationFn: (p: { inspectionId: string; samples: Array<Record<string, unknown>> }) =>
        qualityService.recordMeasurements(p.inspectionId, { samples: p.samples }),
      onSuccess: invalidateAll,
    }),
    submitInspection: useMutation({
      mutationFn: (p: { inspectionId: string; remarks?: string }) =>
        qualityService.submitInspection(p.inspectionId, { remarks: p.remarks ?? null }),
      onSuccess: invalidateAll,
    }),
    approveDisposition: useMutation({
      mutationFn: (p: { inspectionId: string; body: Record<string, unknown> }) =>
        qualityService.approveDisposition(p.inspectionId, p.body),
      onSuccess: invalidateAll,
    }),
    startRework: useMutation({
      mutationFn: (p: { reworkOrderId: string; assignedEmployeeId?: string | null }) =>
        qualityService.startRework(p.reworkOrderId, {
          assignedEmployeeId: p.assignedEmployeeId ?? null,
        }),
      onSuccess: invalidateAll,
    }),
    completeRework: useMutation({
      mutationFn: (p: {
        reworkOrderId: string;
        completedReworkQty: number;
        scrapDuringReworkQty: number;
        notes?: string;
      }) =>
        qualityService.completeRework(p.reworkOrderId, {
          completedReworkQty: p.completedReworkQty,
          scrapDuringReworkQty: p.scrapDuringReworkQty,
          notes: p.notes ?? null,
        }),
      onSuccess: invalidateAll,
    }),
    createEquipment: useMutation({
      mutationFn: (body: Record<string, unknown>) => qualityService.createEquipment(body),
      onSuccess: invalidateAll,
    }),
    recordCalibration: useMutation({
      mutationFn: (p: { equipmentId: string; body: Record<string, unknown> }) =>
        qualityService.recordCalibration(p.equipmentId, p.body),
      onSuccess: invalidateAll,
    }),
    flagEquipmentStatus: useMutation({
      mutationFn: (p: { equipmentId: string; body: Record<string, unknown> }) =>
        qualityService.flagEquipmentStatus(p.equipmentId, p.body),
      onSuccess: invalidateAll,
    }),
    resolveImpactReview: useMutation({
      mutationFn: (p: { impactReviewId: string; body: Record<string, unknown> }) =>
        qualityService.resolveImpactReview(p.impactReviewId, p.body),
      onSuccess: invalidateAll,
    }),
    createNcr: useMutation({
      mutationFn: (body: Record<string, unknown>) => qualityService.createNcr(body),
      onSuccess: invalidateAll,
    }),
    recordContainment: useMutation({
      mutationFn: (p: { ncrId: string; containmentAction: string }) =>
        qualityService.recordContainment(p.ncrId, p.containmentAction),
      onSuccess: invalidateAll,
    }),
    upsertFiveWhy: useMutation({
      mutationFn: (p: { ncrId: string; steps: Array<Record<string, unknown>> }) =>
        qualityService.upsertFiveWhy(p.ncrId, p.steps),
      onSuccess: invalidateAll,
    }),
    updateRootCause: useMutation({
      mutationFn: (p: { ncrId: string; body: Record<string, unknown> }) =>
        qualityService.updateRootCause(p.ncrId, p.body),
      onSuccess: invalidateAll,
    }),
    createCapa: useMutation({
      mutationFn: (body: Record<string, unknown>) => qualityService.createCapa(body),
      onSuccess: invalidateAll,
    }),
    completeCapa: useMutation({
      mutationFn: (p: { capaId: string; implementationNotes: string }) =>
        qualityService.completeCapa(p.capaId, p.implementationNotes),
      onSuccess: invalidateAll,
    }),
    verifyCapa: useMutation({
      mutationFn: (p: {
        capaId: string;
        effectivenessResult: 'EFFECTIVE' | 'INEFFECTIVE';
        verificationNotes: string;
      }) =>
        qualityService.verifyCapa(p.capaId, {
          effectivenessResult: p.effectivenessResult,
          verificationNotes: p.verificationNotes,
        }),
      onSuccess: invalidateAll,
    }),
    closeNcr: useMutation({
      mutationFn: (p: { ncrId: string; dispositionNotes?: string }) =>
        qualityService.closeNcr(p.ncrId, p.dispositionNotes),
      onSuccess: invalidateAll,
    }),
    issueCertificate: useMutation({
      mutationFn: (body: { inspectionId: string; remarks?: string }) =>
        qualityService.issueCertificate(body),
      onSuccess: invalidateAll,
    }),
    authorizeDispatch: useMutation({
      mutationFn: (body: { workOrderId: string; dispatchQty: number }) =>
        qualityService.authorizeDispatch(body),
      onSuccess: invalidateAll,
    }),
  };
}
