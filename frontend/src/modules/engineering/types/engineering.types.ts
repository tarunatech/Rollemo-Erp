import type { RfqItemStatus, RfqStatus } from '@/modules/rfqs/types/rfqs.types';

export type DfmReviewStatus =
  | 'DRAFT'
  | 'IN_REVIEW'
  | 'CLARIFICATION_REQUIRED'
  | 'SUBMITTED_FOR_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'SUPERSEDED';

export type DfmFeasibilityOutcome =
  | 'FEASIBLE'
  | 'FEASIBLE_WITH_CONDITIONS'
  | 'NOT_FEASIBLE';

export type DfmRiskLevel = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';

export type DrawingRevisionStatus = 'ACTIVE' | 'SUPERSEDED' | 'VOIDED';

export type DrawingType =
  | 'PART_2D_PDF'
  | 'CAD_3D_STEP'
  | 'CAD_IGES'
  | 'DXF_FLAT'
  | 'GD_AND_T'
  | 'SPECIFICATION'
  | 'REVISION_NOTES'
  | 'OTHER';

export type DfmObservationCategory =
  | 'GEOMETRY'
  | 'TOLERANCE'
  | 'MATERIAL'
  | 'TOOLING'
  | 'PRESS_TONNAGE'
  | 'HEAT_TREATMENT'
  | 'SURFACE_FINISH'
  | 'INSPECTION'
  | 'DOCUMENTATION'
  | 'OTHER';

export type DfmObservationSeverity = 'INFO' | 'MINOR' | 'MAJOR' | 'CRITICAL';

export type DfmObservationResolutionStatus =
  | 'OPEN'
  | 'ADDRESSED'
  | 'WAIVED'
  | 'CLOSED';

export interface EngineeringUserRef {
  id: string;
  email: string;
}

export interface DrawingRevisionRecord {
  id: string;
  rfqItemId: string;
  documentId: string;
  seriesKey: string;
  drawingType: DrawingType;
  revisionCode: string;
  revisionNumber: number;
  status: DrawingRevisionStatus;
  supersededByRevisionId: string | null;
  changeSummary: string | null;
  isCustomerSupplied: boolean;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  document: {
    id: string;
    originalFilename: string;
    mimeType: string;
    fileSizeBytes: number;
    checksumSha256: string;
    isActive: boolean;
  };
}

export interface DfmObservationRecord {
  id: string;
  dfmReviewId: string;
  rfqItemId: string;
  drawingRevisionId: string | null;
  category: DfmObservationCategory;
  severity: DfmObservationSeverity;
  title: string;
  description: string;
  requiresCustomerClarification: boolean;
  resolutionStatus: DfmObservationResolutionStatus;
  resolutionNotes: string | null;
  resolvedAt: string | null;
  resolvedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DfmReviewRecord {
  id: string;
  dfmNumber: string;
  rfqId: string;
  rfqItemId: string;
  reviewCycleNumber: number;
  targetRevisionId: string | null;
  noDrawingWaiverReason: string | null;
  supersedesReviewId: string | null;
  status: DfmReviewStatus;
  assignedEngineerId: string | null;
  feasibilityOutcome: DfmFeasibilityOutcome | null;
  recommendedMaterial: string | null;
  materialHardness: string | null;
  materialThicknessMm: string | null;
  materialWidthMm: string | null;
  surfaceTreatment: string | null;
  recommendedProcess: string | null;
  recommendedToolingType: string | null;
  estimatedPressTonnage: string | null;
  machineClass: string | null;
  machineCapacityNotes: string | null;
  bedSizeRequirementMm: string | null;
  shutHeightMm: string | null;
  edmRequired: boolean;
  wireCutRequired: boolean;
  vmcRequired: boolean;
  otherCapabilityNotes: string | null;
  cavityCount: number | null;
  surfaceFinish: string | null;
  toleranceClass: string | null;
  cycleTimeEstimateSec: string | null;
  subcontractingRequired: boolean;
  riskLevel: DfmRiskLevel | null;
  engineeringSummary: string | null;
  conditionsSummary: string | null;
  clarificationReason: string | null;
  rejectionReason: string | null;
  cancellationReason: string | null;
  technicalNotes: string | null;
  supplementalAttributes: Record<string, unknown> | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  submittedAt: string | null;
  submittedBy: string | null;
  approvedAt: string | null;
  approvedBy: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DfmReviewDetailRecord extends DfmReviewRecord {
  assignedEngineer: EngineeringUserRef | null;
  targetRevision: DrawingRevisionRecord | null;
  observations: DfmObservationRecord[];
  rfq: {
    id: string;
    rfqNumber: string;
    status: RfqStatus;
    customerId: string;
    customerName: string;
  };
  item: {
    id: string;
    lineNumber: number;
    customerPartNumber: string;
    partName: string;
    status: RfqItemStatus;
    quantity: string;
    uom: string;
    materialSpec: string | null;
    toolingType: string | null;
  };
}

export interface DfmQueueItemSummary {
  rfqItemId: string;
  rfqId: string;
  rfqNumber: string;
  rfqStatus: RfqStatus;
  rfqDate: string;
  submissionDeadline: string | null;
  customer: {
    id: string;
    customerCode: string;
    name: string;
  };
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  materialSpec: string | null;
  quantity: string;
  uom: string;
  toolingType: string | null;
  itemStatus: RfqItemStatus;
  activeRevisionCount: number;
  activeReview: {
    id: string;
    dfmNumber: string;
    reviewCycleNumber: number;
    status: DfmReviewStatus;
    riskLevel: DfmRiskLevel | null;
    feasibilityOutcome: DfmFeasibilityOutcome | null;
    assignedEngineer: EngineeringUserRef | null;
    createdAt: string;
  } | null;
  latestApprovedReview: {
    id: string;
    dfmNumber: string;
    reviewCycleNumber: number;
    approvedAt: string | null;
  } | null;
}

export interface DfmItemContextRecord {
  rfq: {
    id: string;
    rfqNumber: string;
    status: RfqStatus;
    rfqDate: string;
    submissionDeadline: string | null;
    customerId: string;
    customerCode: string;
    customerName: string;
  };
  item: {
    id: string;
    rfqId: string;
    lineNumber: number;
    customerPartNumber: string;
    partName: string;
    description: string | null;
    materialSpec: string | null;
    quantity: string;
    uom: string;
    targetPrice: string | null;
    toolingType: string | null;
    technicalNotes: string | null;
    status: RfqItemStatus;
  };
  revisions: DrawingRevisionRecord[];
  activeReview: DfmReviewDetailRecord | null;
  reviews: DfmReviewDetailRecord[];
}

export type DfmQueueSortBy =
  | 'rfqDate'
  | 'submissionDeadline'
  | 'dfmCreatedAt'
  | 'rfqNumber'
  | 'lineNumber'
  | 'reviewStatus'
  | 'riskLevel';

export interface DfmQueueFilters {
  page?: number;
  limit?: number;
  search?: string;
  rfqId?: string;
  rfqStatus?: RfqStatus | '';
  itemStatus?: RfqItemStatus | '';
  reviewStatus?: DfmReviewStatus | '';
  assignedEngineerId?: string;
  unassignedOnly?: boolean;
  riskLevel?: DfmRiskLevel | '';
  deadlineFrom?: string;
  deadlineTo?: string;
  sortBy?: DfmQueueSortBy;
  sortOrder?: 'asc' | 'desc';
}

export interface StartDfmReviewPayload {
  assignedEngineerId?: string | null;
  targetRevisionId?: string | null;
  noDrawingWaiverReason?: string | null;
}

export interface UpdateDfmAssessmentPayload {
  targetRevisionId?: string | null;
  noDrawingWaiverReason?: string | null;
  feasibilityOutcome?: DfmFeasibilityOutcome | null;
  recommendedMaterial?: string | null;
  materialHardness?: string | null;
  materialThicknessMm?: string | null;
  materialWidthMm?: string | null;
  surfaceTreatment?: string | null;
  recommendedProcess?: string | null;
  recommendedToolingType?: string | null;
  estimatedPressTonnage?: string | null;
  machineClass?: string | null;
  machineCapacityNotes?: string | null;
  bedSizeRequirementMm?: string | null;
  shutHeightMm?: string | null;
  edmRequired?: boolean;
  wireCutRequired?: boolean;
  vmcRequired?: boolean;
  otherCapabilityNotes?: string | null;
  cavityCount?: number | null;
  surfaceFinish?: string | null;
  toleranceClass?: string | null;
  cycleTimeEstimateSec?: string | null;
  subcontractingRequired?: boolean;
  riskLevel?: DfmRiskLevel | null;
  engineeringSummary?: string | null;
  conditionsSummary?: string | null;
  technicalNotes?: string | null;
  supplementalAttributes?: Record<string, unknown> | null;
}

export interface ReopenDfmReviewPayload {
  targetRevisionId: string;
  reason: string;
  assignedEngineerId?: string | null;
}

export interface UploadDrawingRevisionPayload {
  file: File;
  seriesKey: string;
  drawingType: DrawingType;
  revisionCode: string;
  changeSummary?: string;
  isCustomerSupplied: boolean;
}

export interface RegisterExistingDocRevisionPayload {
  documentId: string;
  seriesKey: string;
  drawingType: DrawingType;
  revisionCode: string;
  changeSummary?: string;
  isCustomerSupplied: boolean;
}

export interface CreateDfmObservationPayload {
  drawingRevisionId?: string | null;
  category: DfmObservationCategory;
  severity: DfmObservationSeverity;
  title: string;
  description: string;
  requiresCustomerClarification: boolean;
}

export interface UpdateDfmObservationPayload {
  drawingRevisionId?: string | null;
  category?: DfmObservationCategory;
  severity?: DfmObservationSeverity;
  title?: string;
  description?: string;
  requiresCustomerClarification?: boolean;
}

export interface ResolveDfmObservationPayload {
  resolutionStatus: 'ADDRESSED' | 'WAIVED' | 'CLOSED';
  resolutionNotes?: string | null;
}

export interface RfqItemDocumentRecord {
  id: string;
  originalFilename: string;
  mimeType: string;
  fileSizeBytes: number;
  createdAt: string;
  isActive: boolean;
}

export interface RfqItemCostingSheetSummary {
  id: string;
  costingNumber: string;
  versionNumber: number;
  status: string;
  dfmReviewId: string;
  dfmNumber: string;
  dfmStatus: string;
  drawingRevisionId: string | null;
  currencyCode: string;
  baseQuantity: string;
  unitOfMeasure: string;
  recommendedSellingPricePerUnit: string | null;
  totalBatchSellingValue: string | null;
  effectiveMarginPct: string | null;
  assignedToUserId: string | null;
  assignedToEmail: string | null;
  isEngineeringValid: boolean;
  invalidationCount: number;
  hasUnacknowledgedInvalidation: boolean;
  calculatedAt: string | null;
}
