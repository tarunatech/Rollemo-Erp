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

export type QcPhaseStatus =
  | 'LOCKED'
  | 'RELEASED_TO_PRODUCTION'
  | 'IN_PROGRESS'
  | 'AWAITING_QC'
  | 'PARTIALLY_RELEASED'
  | 'REWORK_IN_PROGRESS'
  | 'QC_PASSED'
  | 'QC_FAILED';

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

export type QcEquipmentStatus =
  | 'ACTIVE'
  | 'CALIBRATION_DUE'
  | 'OVERDUE'
  | 'OUT_OF_TOLERANCE'
  | 'INACTIVE';

export interface QualityCharacteristicSnapshot {
  sequenceNumber: number;
  characteristicName: string;
  specificationText: string | null;
  dataType: 'NUMERIC' | 'PASS_FAIL';
  criticality: 'CRITICAL' | 'MAJOR' | 'MINOR';
  nominalValue: string | null;
  lowerLimit: string | null;
  upperLimit: string | null;
  uom: string | null;
  requiredSampleCount: number;
  measurementMethod: string | null;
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
    category: string;
    status: QcEquipmentStatus;
    nextDueDate: string | null;
  }>;
}

export interface QualityInspectionPlan {
  id: string;
  planCode: string;
  revisionNumber: number;
  title: string;
  checkpointType: QcCheckpointType;
  isActive: boolean;
  characteristics: QualityCharacteristicSnapshot[];
}

export interface QualityGateRecord {
  id: string;
  gateCode: string;
  revisionNumber: number;
  gateName: string;
  checkpointType: QcCheckpointType;
  inspectionPlanId: string;
  planCode: string;
  planTitle: string;
  planRevision: number;
  blocksNextPhase: boolean;
  requiresCalibrationCheck: boolean;
  requiresCocOnPass: boolean;
  isActive: boolean;
}

export interface EquipmentCalibrationRecord {
  id: string;
  equipmentId: string;
  calibrationDate: string;
  nextDueDate: string;
  calibrationResult: 'PASS' | 'FAIL' | 'LIMITED';
  certificateNumber: string;
  performedByName: string | null;
  agencyName: string | null;
  asFoundDeviation: string | null;
  asLeftDeviation: string | null;
  remarks: string | null;
  createdAt: string;
}

export interface MeasuringEquipmentRecord {
  id: string;
  equipmentCode: string;
  equipmentName: string;
  category: string;
  serialNumber: string | null;
  manufacturer: string | null;
  modelNumber: string | null;
  locationDescription: string | null;
  accuracySpecification: string | null;
  calibrationFrequencyDays: number | null;
  lastCalibrationDate: string | null;
  nextDueDate: string | null;
  calibrationAgency: string | null;
  certificateNumber: string | null;
  status: QcEquipmentStatus;
  statusReason: string | null;
  isActive: boolean;
}

export interface MeasuringEquipmentDetailResponse {
  equipment: MeasuringEquipmentRecord;
  calibrationHistory: EquipmentCalibrationRecord[];
  impactReviews: CalibrationImpactReviewRow[];
}

export interface QcHandoverRow {
  id: string;
  handoverNumber: string;
  workOrderId: string;
  workOrderNumber: string;
  partNumber: string;
  partDescription: string;
  uom: string;
  phaseId: string;
  phaseNumber: number;
  phaseCode: string;
  phaseName: string;
  phaseStatus: QcPhaseStatus;
  isFinalPhase: boolean;
  checkpointType: QcCheckpointType;
  handoverQty: string;
  releasedQty: string;
  reworkQty: string;
  rejectedQty: string;
  status: string;
  handedOverAt: string;
  inspectionId: string | null;
  inspectionNumber: string | null;
  inspectionStatus: QcInspectionStatus | null;
}

export interface QcWorkOrderRow {
  id: string;
  workOrderNumber: string;
  sourceType: string;
  partNumberSnapshot: string;
  partDescriptionSnapshot: string;
  lotNumber: string | null;
  uom: string;
  plannedQty: string;
  releasedGoodQty: string;
  scrapQty: string;
  reworkPendingQty: string;
  status: string;
  createdAt: string;
}

export interface QcWorkOrderDetail {
  workOrder: QcWorkOrderRow;
  phases: Array<{
    id: string;
    phaseNumber: number;
    phaseCode: string;
    phaseName: string;
    checkpointType: QcCheckpointType;
    eligibleInputQty: string;
    completedGoodQty: string;
    operatorRejectedQty: string;
    qcReleasedQty: string;
    qcHeldQty?: string;
    qcReworkQty: string;
    qcScrapQty: string;
    status: QcPhaseStatus;
    isFinalPhase: boolean;
    stages: Array<{
      id: string;
      stageOrder: number;
      stageCode: string;
      stageName: string;
      isFinalStage: boolean;
      status: string;
      inputQty: string;
      outputGoodQty: string;
      operatorScrapQty: string;
    }>;
    handover: {
      id: string;
      handoverNumber: string;
      handoverQty: string;
      status: string;
    } | null;
  }>;
  inspections: Array<{
    id: string;
    inspectionNumber: string;
    phaseId: string | null;
    inspectionType: string;
    status: QcInspectionStatus;
    inspectedQty: string;
    acceptedQty: string;
    reworkQty: string;
    rejectedQty: string;
  }>;
  finishedGoodsEligibility: Array<{
    id: string;
    eligibleQty: string;
    dispatchedQty: string;
    status: string;
    certificateId: string | null;
  }>;
}

export interface QualityInspectionListItem {
  id: string;
  inspectionNumber: string;
  inspectionType: string;
  checkpointType: QcCheckpointType;
  status: QcInspectionStatus;
  autoEvaluationResult: string;
  workOrderId: string | null;
  workOrderNumber: string | null;
  partNumber: string | null;
  vendorName: string | null;
  phaseNumber: number | null;
  phaseName: string | null;
  lotNumber: string | null;
  inspectedQty: string;
  acceptedQty: string;
  reworkQty: string;
  rejectedQty: string;
  shiftCodeSnapshot: string | null;
  shiftProductionDate: string | null;
  createdAt: string;
}

export interface QualityInspectionDetail {
  inspection: QualityInspectionListItem & {
    characteristicsSnapshotJson: QualityCharacteristicSnapshot[];
    remarks: string | null;
    submittedByUserId?: string | null;
    submittedAt: string | null;
    approvedAt: string | null;
    inspectorUserId: string;
    approvedByUserId: string | null;
    parentInspectionId: string | null;
    reworkOrderId: string | null;
  };
  workOrder: QcWorkOrderRow | null;
  phase: { id: string; phaseNumber: number; phaseCode: string; phaseName: string; isFinalPhase: boolean } | null;
  measurements: Array<{
    id: string;
    characteristicSequence: number;
    characteristicName: string;
    criticality: string;
    dataType: 'NUMERIC' | 'PASS_FAIL';
    sampleIndex: number;
    nominalValue: string | null;
    lowerLimit: string | null;
    upperLimit: string | null;
    uom: string | null;
    measuredNumericValue: string | null;
    measuredPass: boolean | null;
    isWithinTolerance: boolean;
    equipmentId: string | null;
    equipmentCodeSnapshot: string | null;
    calibrationDueDateSnapshot: string | null;
    measuredByUserId?: string | null;
  }>;
  disposition: {
    id: string;
    decision: string;
    acceptedQty: string;
    reworkQty: string;
    rejectedQty: string;
    releasedToNextPhaseId: string | null;
    releasedToFinishedGoods: boolean;
    ncrId: string | null;
    decidedAt: string;
  } | null;
  reworkOrders: Array<{
    id: string;
    reworkNumber: string;
    reworkQty: string;
    status: string;
  }>;
  ncrs: Array<{
    id: string;
    ncrNumber: string;
    title: string;
    status: string;
  }>;
  certificates: Array<{
    id: string;
    certificateNumber: string;
    revisionNumber: number;
    status: string;
    certifiedQty: string;
  }>;
  evaluation: {
    autoEvaluationResult: 'INCOMPLETE' | 'PASS' | 'FAIL';
    missingMandatoryMeasurements: boolean;
    totalRequiredSamples: number;
    totalRecordedSamples: number;
    totalFailedSamples: number;
    hasCriticalFailure: boolean;
    characteristics: Array<{
      sequenceNumber: number;
      characteristicName: string;
      requiredSampleCount: number;
      recordedSampleCount: number;
      failedSampleCount: number;
      missingSamples: boolean;
      passed: boolean;
    }>;
  };
}

export interface QualityNcrRecord {
  id: string;
  ncrNumber: string;
  title: string;
  description: string;
  severity: string;
  status: string;
  checkpointType: QcCheckpointType;
  affectedQty: string;
  containmentAction: string | null;
  fishboneCategory: string | null;
  rootCauseSummary: string | null;
  dispositionNotes: string | null;
  raisedAt: string;
  closedAt: string | null;
}

export interface QualityNcrDetail {
  ncr: QualityNcrRecord;
  fiveWhySteps: Array<{
    id: string;
    whyLevel: number;
    questionPrompt: string;
    answerText: string;
    evidenceNotes: string | null;
  }>;
  capas: QualityCapaRecord[];
}

export interface QualityCapaRecord {
  id: string;
  capaNumber: string;
  ncrId: string;
  ncrNumber?: string;
  ncrTitle?: string;
  capaType: 'CORRECTIVE' | 'PREVENTIVE';
  title: string;
  actionPlan: string;
  targetDate: string;
  status: string;
  implementationNotes: string | null;
  effectivenessResult: string | null;
  verificationNotes: string | null;
}

export interface QualityReworkRecord {
  id: string;
  reworkNumber: string;
  workOrderId: string;
  workOrderNumber: string;
  phaseNumber: number | null;
  phaseName: string | null;
  sourceInspectionId: string;
  sourceInspectionNumber: string;
  reworkQty: string;
  completedReworkQty: string;
  scrapDuringReworkQty: string;
  instructions: string;
  status: string;
  assignedEmployeeId?: string | null;
  assignedEmployeeCode?: string | null;
  assignedEmployeeName?: string | null;
  reinspectionId: string | null;
  reinspectionNumber: string | null;
  reinspectionStatus: string | null;
}

export interface QualityCertificateRecord {
  id: string;
  certificateNumber: string;
  revisionNumber: number;
  workOrderId: string;
  inspectionId: string;
  lotNumber: string | null;
  certifiedQty: string;
  uom: string;
  status: string;
  issuedAt: string;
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

export interface CalibrationImpactReviewRow {
  review: {
    id: string;
    equipmentId: string;
    inspectionId: string;
    status: string;
    impactSummary: string;
    resolutionNotes: string | null;
    createdAt: string;
  };
  equipmentCode: string;
  equipmentName: string;
  inspectionNumber: string;
  inspectionStatus: string;
}
