import type { RfqItemStatus } from '@/modules/rfqs/types/rfqs.types';

export type CostingStatus =
  | 'DRAFT'
  | 'SUBMITTED_FOR_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'CANCELLED'
  | 'SUPERSEDED';

export type CostingPricingMethod = 'MARKUP_ON_COST' | 'GROSS_MARGIN_ON_PRICE';
export type CostingRoundingMode = 'HALF_UP';
export type CostingMaterialInputBasis = 'GROSS_AND_NET_WEIGHT' | 'NET_WEIGHT_AND_SCRAP_PCT';

export type CostingProcessCategory =
  | 'DIE_CASTING'
  | 'MACHINING'
  | 'DRILLING'
  | 'GRINDING'
  | 'SURFACE_TREATMENT'
  | 'HEAT_TREATMENT'
  | 'STAMPING'
  | 'EDM'
  | 'WIRE_CUT'
  | 'SUBCONTRACTING'
  | 'OTHER';

export type CostingLabourBasis = 'CYCLE_BASED' | 'DIRECT_HOURS';

export type CostingChargeDomain =
  | 'TOOLING'
  | 'DIE_MOULD'
  | 'FIXTURE'
  | 'JIG'
  | 'DEVELOPMENT_NRE'
  | 'INDIRECT_LABOUR'
  | 'FACTORY_OVERHEAD'
  | 'UTILITIES'
  | 'PACKING'
  | 'INSPECTION_TESTING'
  | 'FREIGHT'
  | 'OTHER';

export type CostingChargeAllocationType =
  | 'ONE_TIME'
  | 'AMORTIZED'
  | 'FIXED_PER_UNIT'
  | 'FIXED_PER_BATCH'
  | 'PERCENT_OF_MFG_COST'
  | 'PERCENT_OF_CONVERSION';

export interface EngineeringSnapshotPayload {
  dfmReviewId: string;
  dfmNumber: string;
  reviewCycleNumber: number;
  feasibilityOutcome: string | null;
  riskLevel: string | null;
  recommendedMaterial: string | null;
  recommendedProcess: string | null;
  recommendedToolingType: string | null;
  surfaceTreatment: string | null;
  machineClass: string | null;
  cavityCount: number | null;
  cycleTimeEstimateSec: string | null;
  subcontractingRequired: boolean;
  conditionsSummary: string | null;
  technicalNotes: string | null;
  noDrawingWaiverReason: string | null;
  targetRevisionId: string | null;
  revisionCode: string | null;
  revisionNumber: number | null;
  drawingType: string | null;
  documentId: string | null;
  capturedAt: string;
}

export interface CostingMaterialItemRecord {
  id: string;
  costingSheetId: string;
  lineOrder: number;
  materialName: string;
  materialGrade: string;
  materialSpec: string | null;
  materialForm: string;
  inputBasis: CostingMaterialInputBasis;
  netWeightKg: string;
  grossInputWeightKg: string | null;
  scrapAllowancePct: string | null;
  effectiveGrossWeightKg: string | null;
  recoverableScrapWeightKg: string;
  materialRatePerKg: string;
  scrapRecoveryRatePerKg: string;
  scrapRecoveryPct: string;
  grossMaterialCost: string | null;
  scrapCredit: string | null;
  netMaterialCost: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CostingProcessOpRecord {
  id: string;
  costingSheetId: string;
  operationNumber: number;
  operationName: string;
  processCategory: CostingProcessCategory;
  machineClass: string | null;
  isSubcontracted: boolean;
  subcontractVendorHint: string | null;
  subcontractUnitRate: string | null;
  cycleTimeSec: string;
  cavitiesPerCycle: number;
  machineRatePerHr: string;
  setupTimeMins: string;
  setupLabourRatePerHr: string;
  batchCapacity: string | null;
  yieldLossPct: string;
  labourBasis: CostingLabourBasis;
  operatorCount: string;
  directLabourHoursPerUnit: string;
  labourRatePerHr: string;
  processCostPerUnit: string | null;
  setupCostPerUnit: string | null;
  subcontractCostPerUnit: string | null;
  directLabourCostPerUnit: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CostingToolingChargeRecord {
  id: string;
  costingSheetId: string;
  lineOrder: number;
  chargeDomain: CostingChargeDomain;
  description: string;
  allocationType: CostingChargeAllocationType;
  amount: string;
  percentageValue: string | null;
  amortizationQuantity: string | null;
  expectedToolLifeQty: string | null;
  batchSize: string | null;
  amortizedOrUnitAmount: string | null;
  oneTimeAmount: string | null;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CostingQuantityBreakRecord {
  id: string;
  costingSheetId: string;
  tierOrder: number;
  minQty: string;
  maxQty: string | null;
  referenceQty: string;
  isPrimaryRfqTier: boolean;
  pricingMethodOverride: CostingPricingMethod | null;
  targetMarginOrMarkupPctOverride: string | null;
  netMaterialCostPerUnit: string | null;
  conversionCostPerUnit: string | null;
  setupCostPerUnit: string | null;
  overheadCostPerUnit: string | null;
  totalMfgCostPerUnit: string | null;
  costWithContingencyPerUnit: string | null;
  sellingPricePerUnit: string | null;
  effectiveMarginPct: string | null;
  totalTierReferenceValue: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CostingEngineeringInvalidationRecord {
  id: string;
  costingSheetId: string;
  rfqItemId: string;
  supersededDfmReviewId: string;
  reopenedDfmReviewId: string;
  supersededDrawingRevisionId: string | null;
  newDrawingRevisionId: string | null;
  costingStatusAtInvalidation: CostingStatus;
  reason: string;
  invalidatedBy: string | null;
  invalidatedAt: string;
  acknowledgedAt: string | null;
  acknowledgedBy: string | null;
}

export interface CostingSheetListItem {
  id: string;
  costingNumber: string;
  versionNumber: number;
  status: CostingStatus;
  rfqId: string;
  rfqNumber: string;
  rfqStatus: string;
  rfqItemId: string;
  lineNumber: number;
  customerPartNumber: string;
  partDescription: string;
  rfqItemStatus: RfqItemStatus;
  customerId: string;
  customerName: string;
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
  approvedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CostingSheetListResponse {
  items: CostingSheetListItem[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    totalPages: number;
  };
}

export interface CostingSheetDetailRecord {
  id: string;
  costingNumber: string;
  rfqId: string;
  rfqItemId: string;
  dfmReviewId: string;
  drawingRevisionId: string | null;
  supersedesCostingId: string | null;
  versionNumber: number;
  status: CostingStatus;
  currencyCode: string;
  exchangeRateToInr: string;
  baseQuantity: string;
  unitOfMeasure: string;
  pricingMethod: CostingPricingMethod;
  targetMarginOrMarkupPct: string;
  contingencyPct: string;
  roundingStep: string;
  roundingMode: CostingRoundingMode;
  validityDays: number;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  leadTimeDays: number | null;
  assumptions: string | null;
  internalNotes: string | null;
  engineeringSnapshotJson: EngineeringSnapshotPayload;
  formulaVersion: string | null;
  engineVersion: string | null;
  calculationHash: string | null;
  calculatedAt: string | null;
  calculatedBy: string | null;
  grossMaterialCostPerUnit: string | null;
  scrapRecoveryPerUnit: string | null;
  netMaterialCostPerUnit: string | null;
  processCostPerUnit: string | null;
  setupCostPerUnit: string | null;
  subcontractCostPerUnit: string | null;
  directLabourCostPerUnit: string | null;
  amortizedToolingPerUnit: string | null;
  oneTimeToolingTotal: string | null;
  oneTimeChargesTotal: string | null;
  conversionCostPerUnit: string | null;
  overheadCostPerUnit: string | null;
  totalMfgCostPerUnit: string | null;
  contingencyPerUnit: string | null;
  costWithContingencyPerUnit: string | null;
  recommendedSellingPricePerUnit: string | null;
  effectiveMarginPct: string | null;
  totalBatchSellingValue: string | null;
  assignedToUserId: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalNotes: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  supersededAt: string | null;
  revisionReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  rfq: {
    id: string;
    rfqNumber: string;
    status: string;
    customerId: string;
    customerName: string;
  };
  rfqItem: {
    id: string;
    lineNumber: number;
    customerPartNumber: string;
    partName: string;
    description: string | null;
    quantity: string;
    uom: string;
    status: RfqItemStatus;
  };
  dfmReview: {
    id: string;
    dfmNumber: string;
    status: string;
    reviewCycleNumber: number;
    targetRevisionId: string | null;
  };
  assignedToUser: { id: string; email: string } | null;
  materialItems: CostingMaterialItemRecord[];
  processOperations: CostingProcessOpRecord[];
  toolingAndCharges: CostingToolingChargeRecord[];
  quantityBreaks: CostingQuantityBreakRecord[];
  engineeringInvalidations: CostingEngineeringInvalidationRecord[];
  isEngineeringValid: boolean;
  hasUnacknowledgedInvalidation: boolean;
  isCalculationFresh: boolean;
}

export type CostingSheetSortBy =
  | 'costingCreatedAt'
  | 'costingUpdatedAt'
  | 'costingNumber'
  | 'versionNumber'
  | 'status'
  | 'recommendedSellingPricePerUnit';

export interface CostingSheetListFilters {
  page?: number;
  limit?: number;
  search?: string;
  rfqId?: string;
  rfqItemId?: string;
  customerId?: string;
  status?: CostingStatus | '';
  assignedToUserId?: string;
  onlyValidApproved?: boolean;
  onlyInvalidated?: boolean;
  sortBy?: CostingSheetSortBy;
  sortOrder?: 'asc' | 'desc';
}

export interface CreateCostingSheetPayload {
  dfmReviewId?: string;
  currencyCode: string;
  exchangeRateToInr: string;
  baseQuantity?: string;
  unitOfMeasure?: string;
  pricingMethod: CostingPricingMethod;
  targetMarginOrMarkupPct: string;
  contingencyPct: string;
  roundingStep: string;
  roundingMode: CostingRoundingMode;
  validityDays: number;
  paymentTerms?: string | null;
  deliveryTerms?: string | null;
  leadTimeDays?: number | null;
  assumptions?: string | null;
  internalNotes?: string | null;
  assignedToUserId?: string | null;
}

export interface UpdateCostingSheetPayload {
  currencyCode?: string;
  exchangeRateToInr?: string;
  baseQuantity?: string;
  unitOfMeasure?: string;
  pricingMethod?: CostingPricingMethod;
  targetMarginOrMarkupPct?: string;
  contingencyPct?: string;
  roundingStep?: string;
  roundingMode?: CostingRoundingMode;
  validityDays?: number;
  paymentTerms?: string | null;
  deliveryTerms?: string | null;
  leadTimeDays?: number | null;
  assumptions?: string | null;
  internalNotes?: string | null;
}

export interface ReviseCostingSheetPayload {
  reason: string;
  dfmReviewId?: string;
  copyChildren: boolean;
  assignedToUserId?: string | null;
}

export interface CreateMaterialItemPayload {
  lineOrder?: number;
  materialName: string;
  materialGrade: string;
  materialSpec?: string | null;
  materialForm: string;
  inputBasis: CostingMaterialInputBasis;
  netWeightKg: string;
  grossInputWeightKg?: string | null;
  scrapAllowancePct?: string | null;
  recoverableScrapWeightKg: string;
  materialRatePerKg: string;
  scrapRecoveryRatePerKg: string;
  scrapRecoveryPct: string;
  notes?: string | null;
}

export type UpdateMaterialItemPayload = Partial<CreateMaterialItemPayload>;

export interface CreateProcessOpPayload {
  operationNumber?: number;
  operationName: string;
  processCategory: CostingProcessCategory;
  machineClass?: string | null;
  isSubcontracted: boolean;
  subcontractVendorHint?: string | null;
  subcontractUnitRate?: string | null;
  cycleTimeSec: string;
  cavitiesPerCycle: number;
  machineRatePerHr: string;
  setupTimeMins: string;
  setupLabourRatePerHr: string;
  batchCapacity?: string | null;
  yieldLossPct: string;
  labourBasis: CostingLabourBasis;
  operatorCount: string;
  directLabourHoursPerUnit: string;
  labourRatePerHr: string;
  notes?: string | null;
}

export type UpdateProcessOpPayload = Partial<CreateProcessOpPayload>;

export interface CreateToolingChargePayload {
  lineOrder?: number;
  chargeDomain: CostingChargeDomain;
  description: string;
  allocationType: CostingChargeAllocationType;
  amount: string;
  percentageValue?: string | null;
  amortizationQuantity?: string | null;
  expectedToolLifeQty?: string | null;
  batchSize?: string | null;
  notes?: string | null;
}

export type UpdateToolingChargePayload = Partial<CreateToolingChargePayload>;

export interface CreateQuantityBreakPayload {
  tierOrder?: number;
  minQty: string;
  maxQty?: string | null;
  referenceQty: string;
  isPrimaryRfqTier: boolean;
  pricingMethodOverride?: CostingPricingMethod | null;
  targetMarginOrMarkupPctOverride?: string | null;
}

export type UpdateQuantityBreakPayload = Partial<CreateQuantityBreakPayload>;
