import type { AuthenticatedUser } from '../../types/api.types.js';
import type { QualityCharacteristicSnapshot } from '../../database/schema/quality.schema.js';

export type QcCheckpointType =
  | 'INCOMING_RAW_MATERIAL'
  | 'CASTING_RECEIPT'
  | 'PLATED_PART_RECEIPT'
  | 'FIRST_PIECE'
  | 'IN_PROCESS_PHASE'
  | 'SUBCONTRACT_RETURN'
  | 'POLISHING_COMPLETION'
  | 'FINISHING_COMPLETION'
  | 'FINAL_CMM';

export type QcWorkOrderStatus = 'PLANNED' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';

export type QcPhaseStatus =
  | 'LOCKED'
  | 'RELEASED_TO_PRODUCTION'
  | 'IN_PROGRESS'
  | 'AWAITING_QC'
  | 'PARTIALLY_RELEASED'
  | 'REWORK_IN_PROGRESS'
  | 'QC_PASSED'
  | 'QC_FAILED';

export type QcStageStatus = 'PENDING' | 'IN_PROGRESS' | 'COMPLETED';

export type QcHandoverStatus =
  | 'PENDING_QC'
  | 'IN_INSPECTION'
  | 'PASSED'
  | 'PARTIALLY_ACCEPTED'
  | 'REWORK_REQUIRED'
  | 'FAILED';

export type QcCharacteristicDataType = 'NUMERIC' | 'PASS_FAIL';
export type QcCharacteristicCriticality = 'CRITICAL' | 'MAJOR' | 'MINOR';

export type QcEquipmentCategory =
  | 'BRIDGE_CMM'
  | 'FARO_ARM'
  | 'AIR_GAUGE'
  | 'BORE_GAUGE'
  | 'MICROMETER'
  | 'OTHER';

export type QcEquipmentStatus =
  | 'ACTIVE'
  | 'CALIBRATION_DUE'
  | 'OVERDUE'
  | 'OUT_OF_TOLERANCE'
  | 'INACTIVE';

export type QcCalibrationResult = 'PASS' | 'FAIL' | 'LIMITED';
export type QcCalibrationImpactStatus = 'PENDING_REVIEW' | 'CONTAINED' | 'CLEARED' | 'REINSPECTED';

export type QcInspectionType =
  | 'PHASE_GATE'
  | 'INCOMING_RAW_MATERIAL'
  | 'CASTING_RECEIPT'
  | 'PLATED_PART_RECEIPT'
  | 'FIRST_PIECE'
  | 'SUBCONTRACT_RETURN'
  | 'POLISHING_COMPLETION'
  | 'FINISHING_COMPLETION'
  | 'FINAL_CMM'
  | 'REINSPECTION';

export type QcInspectionStatus =
  | 'PENDING'
  | 'IN_PROGRESS'
  | 'SUBMITTED'
  | 'PASSED'
  | 'FAILED'
  | 'PARTIALLY_ACCEPTED'
  | 'REWORK_REQUIRED'
  | 'REINSPECTION_PENDING'
  | 'CLOSED';

export type QcAutoEvaluationResult = 'INCOMPLETE' | 'PASS' | 'FAIL';
export type QcDispositionDecision = 'PASS' | 'FAIL' | 'PARTIAL_ACCEPT' | 'REWORK' | 'SCRAP';

export type QcReworkStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'COMPLETED_AWAITING_REINSPECTION'
  | 'REINSPECTED'
  | 'CLOSED';

export type QcRejectionSource =
  | 'RAW_MATERIAL'
  | 'CASTING'
  | 'PLATING'
  | 'SUBCONTRACT_RETURN'
  | 'IN_PROCESS'
  | 'FINAL';

export type QcRejectionDisposition = 'SCRAP' | 'RETURN_TO_VENDOR' | 'REWORK_SCRAP';

export type QcNcrSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
export type QcNcrStatus =
  | 'OPEN'
  | 'CONTAINED'
  | 'ROOT_CAUSE_ANALYSIS'
  | 'CAPA_IN_PROGRESS'
  | 'PENDING_VERIFICATION'
  | 'CLOSED';

export type QcFishboneCategory =
  | 'MAN'
  | 'MACHINE'
  | 'METHOD'
  | 'MATERIAL'
  | 'MEASUREMENT'
  | 'ENVIRONMENT';

export type QcCapaType = 'CORRECTIVE' | 'PREVENTIVE';
export type QcCapaStatus =
  | 'OPEN'
  | 'IN_PROGRESS'
  | 'PENDING_VERIFICATION'
  | 'VERIFIED_EFFECTIVE'
  | 'INEFFECTIVE'
  | 'CLOSED';

export type QcCertificateStatus = 'ISSUED' | 'SUPERSEDED' | 'REVOKED';
export type QcHeldResolutionType =
  | 'RELEASE_TO_NEXT_PHASE'
  | 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER'
  | 'SCRAP_HELD_QTY';

export interface QualityActorContext {
  userId: string;
  organizationId?: string | null;
  ipAddress?: string | null;
  userAgent?: string | null;
  authenticatedUser?: AuthenticatedUser;
}

export interface CharacteristicEvaluationInput {
  sequenceNumber: number;
  characteristicName: string;
  dataType: QcCharacteristicDataType;
  criticality: QcCharacteristicCriticality;
  lowerLimit: string | null;
  upperLimit: string | null;
  requiredSampleCount: number;
}

export interface MeasurementSampleInput {
  characteristicSequence: number;
  sampleIndex: number;
  measuredNumericValue: number | null;
  measuredPass: boolean | null;
}

export interface EvaluatedCharacteristicResult {
  sequenceNumber: number;
  characteristicName: string;
  criticality: QcCharacteristicCriticality;
  requiredSampleCount: number;
  recordedSampleCount: number;
  failedSampleCount: number;
  missingSamples: boolean;
  passed: boolean;
}

export interface EvaluatedInspectionSummary {
  autoEvaluationResult: QcAutoEvaluationResult;
  missingMandatoryMeasurements: boolean;
  totalRequiredSamples: number;
  totalRecordedSamples: number;
  totalFailedSamples: number;
  hasCriticalFailure: boolean;
  characteristics: EvaluatedCharacteristicResult[];
}

export type QualityOwnershipMode = 'TRANSITIONAL_BRIDGE' | 'MODULE_11_AUTHORITATIVE';

export interface WorkOrderStagePlanInput {
  stageOrder: number;
  stageCode: string;
  stageName: string;
  isFinalStage: boolean;
  machineId?: string | null;
}

export interface WorkOrderPhasePlanInput {
  phaseNumber: number;
  phaseCode: string;
  phaseName: string;
  machineId?: string | null;
  qualityGateId?: string | null;
  checkpointType: QcCheckpointType;
  isQcRequired?: boolean;
  isFinalPhase: boolean;
  authoritativeRoutingOperationId?: string | null;
  authoritativeWoOperationId?: string | null;
  stages: WorkOrderStagePlanInput[];
}

/**
 * Compatibility adapter contract defining future ownership transfer to:
 * - Module 8 (Manufacturing Routing Plans): owns authoritative operation sequences & work centers.
 * - Module 11 (Work Orders & Shop Floor): owns authoritative order header, plannedQty & execution lifecycle.
 * Module 18 retains authoritative ownership of inspection plans, measurements, dispositions, NCR/CAPA, COC & release gates.
 */
export interface Module8Module11IntegrationContract {
  ownershipMode: QualityOwnershipMode;
  authoritativeWorkOrderId: string | null;
  authoritativeRoutingId: string | null;
  mapOperationRefToQualityPhase(params: {
    organizationId: string;
    workOrderId?: string | null;
    authoritativeWoOperationId?: string | null;
    authoritativeRoutingOperationId?: string | null;
  }): Promise<{
    phaseId: string;
    workOrderId: string;
    ownershipMode: QualityOwnershipMode;
    qcReleasedQty: string;
    qcHeldQty: string;
    status: QcPhaseStatus;
  } | null>;
}

export interface PhasePlanSnapshot {
  planId: string | null;
  planCode: string | null;
  revisionNumber: number | null;
  gateCode: string | null;
  gateRevision: number | null;
  requiresCalibrationCheck: boolean;
  requiresCocOnPass: boolean;
  characteristics: QualityCharacteristicSnapshot[];
}

export interface QualityDashboardOverview {
  generatedAt: string;
  kpis: {
    pendingHandoversCount: number;
    openInspectionsCount: number;
    passedInspectionsCount: number;
    failedOrPartialInspectionsCount: number;
    firstPassYieldPct: number | null;
    totalInspectedQty: number;
    totalAcceptedQty: number;
    totalReworkQty: number;
    totalRejectedQty: number;
    scrapRatePct: number | null;
    reworkRatePct: number | null;
    openNcrsCount: number;
    overdueCapasCount: number;
    calibrationDueOrOverdueCount: number;
    outOfToleranceEquipmentCount: number;
    pendingImpactReviewsCount: number;
    issuedCertificatesCount: number;
  };
  checkpointBreakdown: Array<{
    checkpointType: string;
    totalCount: number;
    passedCount: number;
    failedCount: number;
  }>;
  recentInspections: Array<{
    id: string;
    inspectionNumber: string;
    checkpointType: QcCheckpointType;
    status: QcInspectionStatus;
    workOrderNumber: string | null;
    inspectedQty: string;
    acceptedQty: string;
    reworkQty: string;
    rejectedQty: string;
    createdAt: string;
  }>;
  calibrationAlerts: Array<{
    id: string;
    equipmentCode: string;
    equipmentName: string;
    category: QcEquipmentCategory;
    status: QcEquipmentStatus;
    nextDueDate: string | null;
  }>;
}

export interface VendorQualityScorecardRow {
  vendorId: string;
  vendorCode: string;
  vendorName: string;
  totalInspections: number;
  passedInspections: number;
  failedOrPartialInspections: number;
  totalInspectedQty: string;
  totalRejectedQty: string;
  rejectionRatePct: number | null;
  openNcrsCount: number;
  totalNcrsCount: number;
  lastRejectionAt: string | null;
}
