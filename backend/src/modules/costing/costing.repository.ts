import {
  and,
  asc,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { getDb, schema, type DbExecutor } from '../../database/index.js';
import type { EngineeringSnapshotPayload } from '../../database/schema/costing.schema.js';
import { ApiError } from '../../utils/ApiError.js';
import { escapeIlikePattern, type RfqItemRecord, type RfqItemStatus, type RfqRecord } from '../rfqs/rfq.repository.js';
import type { DfmReviewRecord, DrawingRevisionRecord } from '../engineering/engineering.repository.js';
import {
  computeCostingInputHash,
  type CostingChargeAllocationType,
  type CostingChargeDomain,
  type CostingLabourBasis,
  type CostingMaterialInputBasis,
  type CostingPricingMethod,
  type CostingRoundingMode,
} from './costing.calculator.js';
import type { ListCostingSheetsQuery } from './costing.validation.js';

const {
  costingEngineeringInvalidations,
  costingMaterialItems,
  costingProcessOperations,
  costingQuantityBreaks,
  costingSheets,
  costingToolingAndCharges,
  customers,
  dfmReviews,
  engineeringDrawingRevisions,
  rfqItems,
  rfqs,
  users,
} = schema;

export type CostingStatus = (typeof schema.costingStatusEnum.enumValues)[number];
export type CostingProcessCategory = (typeof schema.costingProcessCategoryEnum.enumValues)[number];

export interface CostingSheetRecord {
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
  calculatedAt: Date | null;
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
  submittedAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  approvalNotes: string | null;
  rejectedBy: string | null;
  rejectedAt: Date | null;
  rejectionReason: string | null;
  cancelledBy: string | null;
  cancelledAt: Date | null;
  cancellationReason: string | null;
  supersededAt: Date | null;
  revisionReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export type CostingMaterialItemRecord = typeof costingMaterialItems.$inferSelect;
export type CostingProcessOpRecord = typeof costingProcessOperations.$inferSelect;
export type CostingToolingChargeRecord = typeof costingToolingAndCharges.$inferSelect;
export type CostingQuantityBreakRecord = typeof costingQuantityBreaks.$inferSelect;
export type CostingEngineeringInvalidationRecord =
  typeof costingEngineeringInvalidations.$inferSelect;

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
  calculatedAt: Date | null;
  approvedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface CostingSheetDetailRecord extends CostingSheetRecord {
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

export interface RfqCostingSummaryItemRecord {
  rfqItemId: string;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  description: string | null;
  quantity: string;
  uom: string;
  itemStatus: RfqItemStatus;
  approvedCosting: {
    id: string;
    costingNumber: string;
    versionNumber: number;
    dfmReviewId: string;
    drawingRevisionId: string | null;
    currencyCode: string;
    exchangeRateToInr: string;
    baseQuantity: string;
    unitOfMeasure: string;
    recommendedSellingPricePerUnit: string | null;
    totalBatchSellingValue: string | null;
    effectiveMarginPct: string | null;
    oneTimeToolingTotal: string | null;
    oneTimeChargesTotal: string | null;
    validityDays: number;
    paymentTerms: string | null;
    deliveryTerms: string | null;
    leadTimeDays: number | null;
    approvedBy: string | null;
    approvedAt: Date | null;
    calculationHash: string | null;
    formulaVersion: string | null;
    engineVersion: string | null;
    primaryQuantityBreakId: string | null;
    primaryQuantityBreakRefQty: string | null;
    primaryQuantityBreakSellingPricePerUnit: string | null;
    isEngineeringValid: boolean;
    hasUnacknowledgedInvalidation: boolean;
  } | null;
  activeWorkingCosting: {
    id: string;
    costingNumber: string;
    versionNumber: number;
    status: CostingStatus;
    isEngineeringValid: boolean;
  } | null;
  totalVersionsCount: number;
}

export interface RfqCostingSummaryRecord {
  rfq: {
    id: string;
    rfqNumber: string;
    status: string;
    customerId: string;
    customerName: string;
  };
  totals: {
    activeItemsCount: number;
    dfmApprovedItemsCount: number;
    costedItemsCount: number;
    validApprovedCostingsCount: number;
    staleApprovedCostingsCount: number;
    inFlightWorkingCostingsCount: number;
    readyForQuotation: boolean;
  };
  items: RfqCostingSummaryItemRecord[];
}

export interface QuotationItemCostingSelection {
  rfqItemId: string;
  quantityBreakId?: string;
}

export interface QuotationCostingSourceSnapshot {
  costingSheetId: string;
  costingNumber: string;
  versionNumber: number;
  customerId?: string;
  rfqId: string;
  rfqNumber: string;
  rfqItemId: string;
  lineNumber: number;
  customerPartNumber: string;
  partName?: string;
  frozenDescription?: string | null;
  dfmReviewId: string;
  dfmNumber: string;
  drawingRevisionId: string | null;
  drawingRevisionCode: string | null;
  isEngineeringValid: true;
  selectedQuantityBreak: {
    id: string;
    tierOrder: number;
    minQty: string;
    maxQty: string | null;
    referenceQty: string;
    isPrimaryRfqTier: boolean;
    sellingPricePerUnit: string;
    effectiveMarginPct: string;
    totalTierReferenceValue: string;
  } | null;
  referenceQuantity: string;
  unitOfMeasure: string;
  currencyCode: string;
  exchangeRateToInr: string;
  unitSellingPrice: string;
  totalReferenceSellingValue: string;
  effectiveMarginPct: string;
  oneTimeToolingTotal: string;
  oneTimeChargesTotal: string;
  validityDays: number;
  paymentTerms: string | null;
  deliveryTerms: string | null;
  leadTimeDays: number | null;
  assumptions: string | null;
  approvedBy: string | null;
  approvedAt: Date;
  calculationHash: string;
  formulaVersion: string;
  engineVersion: string;
}

export interface AffectedCostingForInvalidation {
  id: string;
  costingNumber: string;
  status: CostingStatus;
  assignedToUserId: string | null;
  createdBy: string | null;
  approvedBy: string | null;
}

export interface CreateCostingSheetRepoInput {
  costingNumber: string;
  rfqId: string;
  rfqItemId: string;
  dfmReviewId: string;
  drawingRevisionId: string | null;
  supersedesCostingId: string | null;
  versionNumber: number;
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
  assignedToUserId: string | null;
  revisionReason: string | null;
  createdBy: string;
}

export interface UpdateCostingSheetRepoInput {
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
  assignedToUserId?: string | null;
  status?: CostingStatus;
  formulaVersion?: string | null;
  engineVersion?: string | null;
  calculationHash?: string | null;
  calculatedAt?: Date | null;
  calculatedBy?: string | null;
  grossMaterialCostPerUnit?: string | null;
  scrapRecoveryPerUnit?: string | null;
  netMaterialCostPerUnit?: string | null;
  processCostPerUnit?: string | null;
  setupCostPerUnit?: string | null;
  subcontractCostPerUnit?: string | null;
  directLabourCostPerUnit?: string | null;
  amortizedToolingPerUnit?: string | null;
  oneTimeToolingTotal?: string | null;
  oneTimeChargesTotal?: string | null;
  conversionCostPerUnit?: string | null;
  overheadCostPerUnit?: string | null;
  totalMfgCostPerUnit?: string | null;
  contingencyPerUnit?: string | null;
  costWithContingencyPerUnit?: string | null;
  recommendedSellingPricePerUnit?: string | null;
  effectiveMarginPct?: string | null;
  totalBatchSellingValue?: string | null;
  submittedBy?: string | null;
  submittedAt?: Date | null;
  approvedBy?: string | null;
  approvedAt?: Date | null;
  approvalNotes?: string | null;
  rejectedBy?: string | null;
  rejectedAt?: Date | null;
  rejectionReason?: string | null;
  cancelledBy?: string | null;
  cancelledAt?: Date | null;
  cancellationReason?: string | null;
  supersededAt?: Date | null;
  updatedBy: string;
}

export interface CostingRepositoryContract {
  findSheetScopeHint(
    sheetId: string,
    db?: DbExecutor,
  ): Promise<{ id: string; rfqId: string; rfqItemId: string; dfmReviewId: string; drawingRevisionId: string | null } | null>;
  findRfqItemScopeHint(
    rfqItemId: string,
    db?: DbExecutor,
  ): Promise<{ id: string; rfqId: string } | null>;
  findRfqForShare(rfqId: string, tx: DbExecutor): Promise<RfqRecord | null>;
  findRfqItemForUpdate(rfqItemId: string, tx: DbExecutor): Promise<RfqItemRecord | null>;
  findDfmReviewForShare(reviewId: string, tx: DbExecutor): Promise<DfmReviewRecord | null>;
  findLatestApprovedDfmReviewForShare(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<DfmReviewRecord | null>;
  findDrawingRevisionForShare(
    revisionId: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord | null>;
  findUserByIdForShare(
    userId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; email: string; isActive: boolean } | null>;
  findById(id: string, db?: DbExecutor): Promise<CostingSheetRecord | null>;
  findByIdForUpdate(id: string, tx: DbExecutor): Promise<CostingSheetRecord | null>;
  findDetailById(id: string, db?: DbExecutor): Promise<CostingSheetDetailRecord | null>;
  list(
    query: ListCostingSheetsQuery,
    db?: DbExecutor,
  ): Promise<{ items: CostingSheetListItem[]; total: number }>;
  listByRfqItem(rfqItemId: string, db?: DbExecutor): Promise<CostingSheetListItem[]>;
  getRfqCostingSummary(rfqId: string, db?: DbExecutor): Promise<RfqCostingSummaryRecord | null>;
  findMaxVersionForItem(rfqItemId: string, tx: DbExecutor): Promise<number>;
  findActiveWorkingForItemForUpdate(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord | null>;
  findApprovedForItemForUpdate(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord | null>;
  findLatestValidApprovedForItem(
    rfqItemId: string,
    db?: DbExecutor,
  ): Promise<CostingSheetRecord | null>;
  getValidApprovedCostingSnapshotForQuotation(
    rfqItemId: string,
    options?: { quantityBreakId?: string; forShare?: boolean },
    db?: DbExecutor,
  ): Promise<QuotationCostingSourceSnapshot | null>;
  lockAndSnapshotApprovedCostingForItems(
    itemSelections: ReadonlyArray<QuotationItemCostingSelection>,
    tx: DbExecutor,
  ): Promise<QuotationCostingSourceSnapshot[]>;
  createSheet(input: CreateCostingSheetRepoInput, tx: DbExecutor): Promise<CostingSheetRecord>;
  updateSheet(
    id: string,
    patch: UpdateCostingSheetRepoInput,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord>;
  updateRfqItemStatus(rfqItemId: string, status: RfqItemStatus, tx: DbExecutor): Promise<void>;

  listMaterials(sheetId: string, db?: DbExecutor): Promise<CostingMaterialItemRecord[]>;
  findMaterialForUpdate(
    sheetId: string,
    materialId: string,
    tx: DbExecutor,
  ): Promise<CostingMaterialItemRecord | null>;
  createMaterial(
    input: {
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
      recoverableScrapWeightKg: string;
      materialRatePerKg: string;
      scrapRecoveryRatePerKg: string;
      scrapRecoveryPct: string;
      notes: string | null;
    },
    tx: DbExecutor,
  ): Promise<CostingMaterialItemRecord>;
  updateMaterial(
    sheetId: string,
    materialId: string,
    patch: Partial<{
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
    }>,
    tx: DbExecutor,
  ): Promise<CostingMaterialItemRecord>;
  deleteMaterial(sheetId: string, materialId: string, tx: DbExecutor): Promise<void>;

  listProcessOperations(sheetId: string, db?: DbExecutor): Promise<CostingProcessOpRecord[]>;
  findProcessOperationForUpdate(
    sheetId: string,
    opId: string,
    tx: DbExecutor,
  ): Promise<CostingProcessOpRecord | null>;
  createProcessOperation(
    input: {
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
      notes: string | null;
    },
    tx: DbExecutor,
  ): Promise<CostingProcessOpRecord>;
  updateProcessOperation(
    sheetId: string,
    opId: string,
    patch: Partial<{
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
    }>,
    tx: DbExecutor,
  ): Promise<CostingProcessOpRecord>;
  deleteProcessOperation(sheetId: string, opId: string, tx: DbExecutor): Promise<void>;

  listToolingAndCharges(sheetId: string, db?: DbExecutor): Promise<CostingToolingChargeRecord[]>;
  findToolingAndChargeForUpdate(
    sheetId: string,
    chargeId: string,
    tx: DbExecutor,
  ): Promise<CostingToolingChargeRecord | null>;
  createToolingAndCharge(
    input: {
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
      notes: string | null;
    },
    tx: DbExecutor,
  ): Promise<CostingToolingChargeRecord>;
  updateToolingAndCharge(
    sheetId: string,
    chargeId: string,
    patch: Partial<{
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
    }>,
    tx: DbExecutor,
  ): Promise<CostingToolingChargeRecord>;
  deleteToolingAndCharge(sheetId: string, chargeId: string, tx: DbExecutor): Promise<void>;

  listQuantityBreaks(sheetId: string, db?: DbExecutor): Promise<CostingQuantityBreakRecord[]>;
  findQuantityBreakForUpdate(
    sheetId: string,
    tierId: string,
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord | null>;
  createQuantityBreak(
    input: {
      costingSheetId: string;
      tierOrder: number;
      minQty: string;
      maxQty: string | null;
      referenceQty: string;
      isPrimaryRfqTier: boolean;
      pricingMethodOverride: CostingPricingMethod | null;
      targetMarginOrMarkupPctOverride: string | null;
    },
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord>;
  updateQuantityBreak(
    sheetId: string,
    tierId: string,
    patch: Partial<{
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
    }>,
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord>;
  deleteQuantityBreak(sheetId: string, tierId: string, tx: DbExecutor): Promise<void>;

  listInvalidations(
    sheetId: string,
    db?: DbExecutor,
  ): Promise<CostingEngineeringInvalidationRecord[]>;
  findInvalidationForUpdate(
    sheetId: string,
    invalidationId: string,
    tx: DbExecutor,
  ): Promise<CostingEngineeringInvalidationRecord | null>;
  acknowledgeInvalidation(
    invalidationId: string,
    userId: string,
    tx: DbExecutor,
  ): Promise<CostingEngineeringInvalidationRecord>;
  recordEngineeringInvalidationsForDfmReopen(
    params: {
      rfqItemId: string;
      supersededDfmReviewId: string;
      reopenedDfmReviewId: string;
      supersededDrawingRevisionId: string | null;
      newDrawingRevisionId: string | null;
      reason: string;
      actorUserId: string;
    },
    tx: DbExecutor,
  ): Promise<AffectedCostingForInvalidation[]>;
}

interface PgErrorInfo {
  code?: string;
  constraint?: string;
  detail?: string;
}

function getPgErrorInfo(error: unknown): PgErrorInfo {
  const errObj = error as Record<string, unknown> | null | undefined;
  if (!errObj) return {};
  const cause = (errObj.cause as Record<string, unknown> | undefined) ?? errObj;
  return {
    code: typeof cause.code === 'string' ? cause.code : undefined,
    constraint: typeof cause.constraint === 'string' ? cause.constraint : undefined,
    detail: typeof cause.detail === 'string' ? cause.detail : undefined,
  };
}

export function translateCostingDbError(error: unknown): never {
  const pg = getPgErrorInfo(error);
  if (pg.code === '23505') {
    switch (pg.constraint) {
      case 'costing_sheets_active_item_uq':
        throw ApiError.conflict(
          'An active DRAFT or SUBMITTED costing sheet already exists for this RFQ item',
        );
      case 'costing_sheets_approved_item_uq':
        throw ApiError.conflict('Only one APPROVED costing sheet can be active for an RFQ item');
      case 'costing_sheets_number_uq':
        throw ApiError.conflict('Duplicate costing sheet number generated; retry operation');
      case 'costing_sheets_item_version_uq':
        throw ApiError.conflict('Version number conflict for costing sheet; retry operation');
      case 'costing_material_items_sheet_order_uq':
        throw ApiError.conflict('Material item lineOrder already exists on this costing sheet');
      case 'costing_process_ops_sheet_op_uq':
        throw ApiError.conflict('Operation number already exists on this costing sheet');
      case 'costing_tooling_charges_sheet_order_uq':
        throw ApiError.conflict('Tooling/charge lineOrder already exists on this costing sheet');
      case 'costing_qty_breaks_sheet_order_uq':
        throw ApiError.conflict('Quantity tier order already exists on this costing sheet');
      case 'costing_qty_breaks_sheet_min_uq':
        throw ApiError.conflict('A quantity tier with this minQty already exists on this sheet');
      case 'costing_qty_breaks_primary_uq':
        throw ApiError.conflict('At most one quantity break tier may be primary on this sheet');
      default:
        throw ApiError.conflict('Unique constraint violation in costing data');
    }
  }
  if (pg.code === '23503') {
    switch (pg.constraint) {
      case 'costing_sheets_supersedes_item_fk':
        throw ApiError.conflict(
          'Revised costing sheet cannot supersede a costing from a different RFQ item',
        );
      case 'costing_eng_inv_sup_dfm_item_fk':
      case 'costing_eng_inv_reopen_dfm_item_fk':
      case 'costing_eng_inv_sheet_item_fk':
        throw ApiError.conflict('Invalidation reference does not belong to the same RFQ item');
      default:
        throw ApiError.conflict('Referenced RFQ, RFQ item, DFM review, or drawing revision is invalid');
    }
  }
  if (pg.code === '23514') {
    throw ApiError.badRequest(
      pg.constraint
        ? `Costing data failed database integrity rule (${pg.constraint})`
        : 'Costing data failed database check constraint',
    );
  }
  throw error;
}

export class CostingRepository implements CostingRepositoryContract {
  async findSheetScopeHint(
    sheetId: string,
    db: DbExecutor = getDb(),
  ): Promise<{
    id: string;
    rfqId: string;
    rfqItemId: string;
    dfmReviewId: string;
    drawingRevisionId: string | null;
  } | null> {
    const [row] = await db
      .select({
        id: costingSheets.id,
        rfqId: costingSheets.rfqId,
        rfqItemId: costingSheets.rfqItemId,
        dfmReviewId: costingSheets.dfmReviewId,
        drawingRevisionId: costingSheets.drawingRevisionId,
      })
      .from(costingSheets)
      .where(eq(costingSheets.id, sheetId))
      .limit(1);
    return row ?? null;
  }

  async findRfqItemScopeHint(
    rfqItemId: string,
    db: DbExecutor = getDb(),
  ): Promise<{ id: string; rfqId: string } | null> {
    const [row] = await db
      .select({ id: rfqItems.id, rfqId: rfqItems.rfqId })
      .from(rfqItems)
      .where(eq(rfqItems.id, rfqItemId))
      .limit(1);
    return row ?? null;
  }

  async findRfqForShare(rfqId: string, tx: DbExecutor): Promise<RfqRecord | null> {
    const [row] = await tx.select().from(rfqs).where(eq(rfqs.id, rfqId)).limit(1).for('share');
    return row ?? null;
  }

  async findRfqItemForUpdate(rfqItemId: string, tx: DbExecutor): Promise<RfqItemRecord | null> {
    const [row] = await tx
      .select()
      .from(rfqItems)
      .where(eq(rfqItems.id, rfqItemId))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findDfmReviewForShare(reviewId: string, tx: DbExecutor): Promise<DfmReviewRecord | null> {
    const [row] = await tx
      .select()
      .from(dfmReviews)
      .where(eq(dfmReviews.id, reviewId))
      .limit(1)
      .for('share');
    return row ?? null;
  }

  async findLatestApprovedDfmReviewForShare(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<DfmReviewRecord | null> {
    const [row] = await tx
      .select()
      .from(dfmReviews)
      .where(and(eq(dfmReviews.rfqItemId, rfqItemId), eq(dfmReviews.status, 'APPROVED')))
      .orderBy(desc(dfmReviews.reviewCycleNumber))
      .limit(1)
      .for('share');
    return row ?? null;
  }

  async findDrawingRevisionForShare(
    revisionId: string,
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord | null> {
    const [row] = await tx
      .select()
      .from(engineeringDrawingRevisions)
      .where(eq(engineeringDrawingRevisions.id, revisionId))
      .limit(1)
      .for('share');
    return row ?? null;
  }

  async findUserByIdForShare(
    userId: string,
    tx: DbExecutor,
  ): Promise<{ id: string; email: string; isActive: boolean } | null> {
    const [row] = await tx
      .select({ id: users.id, email: users.email, status: users.status })
      .from(users)
      .where(eq(users.id, userId))
      .limit(1)
      .for('share');
    return row ? { id: row.id, email: row.email, isActive: row.status === 'ACTIVE' } : null;
  }

  async findById(id: string, db: DbExecutor = getDb()): Promise<CostingSheetRecord | null> {
    const [row] = await db
      .select()
      .from(costingSheets)
      .where(eq(costingSheets.id, id))
      .limit(1);
    return row ?? null;
  }

  async findByIdForUpdate(id: string, tx: DbExecutor): Promise<CostingSheetRecord | null> {
    const [row] = await tx
      .select()
      .from(costingSheets)
      .where(eq(costingSheets.id, id))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findDetailById(
    id: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingSheetDetailRecord | null> {
    const [joined] = await db
      .select({
        sheet: costingSheets,
        rfqId: rfqs.id,
        rfqNumber: rfqs.rfqNumber,
        rfqStatus: rfqs.status,
        customerId: rfqs.customerId,
        customerName: customers.name,
        itemId: rfqItems.id,
        lineNumber: rfqItems.lineNumber,
        customerPartNumber: rfqItems.customerPartNumber,
        partName: rfqItems.partName,
        itemDescription: rfqItems.description,
        quantity: rfqItems.quantity,
        itemUnitOfMeasure: rfqItems.uom,
        itemStatus: rfqItems.status,
        dfmId: dfmReviews.id,
        dfmNumber: dfmReviews.dfmNumber,
        dfmStatus: dfmReviews.status,
        dfmFeasibility: dfmReviews.feasibilityOutcome,
        dfmCycle: dfmReviews.reviewCycleNumber,
        dfmTargetRevisionId: dfmReviews.targetRevisionId,
        drawingStatus: engineeringDrawingRevisions.status,
        assigneeEmail: users.email,
      })
      .from(costingSheets)
      .innerJoin(rfqs, eq(costingSheets.rfqId, rfqs.id))
      .innerJoin(customers, eq(rfqs.customerId, customers.id))
      .innerJoin(rfqItems, eq(costingSheets.rfqItemId, rfqItems.id))
      .innerJoin(dfmReviews, eq(costingSheets.dfmReviewId, dfmReviews.id))
      .leftJoin(
        engineeringDrawingRevisions,
        eq(costingSheets.drawingRevisionId, engineeringDrawingRevisions.id),
      )
      .leftJoin(users, eq(costingSheets.assignedToUserId, users.id))
      .where(eq(costingSheets.id, id))
      .limit(1);

    if (!joined) {
      return null;
    }

    const [
      materials,
      processOps,
      toolingCharges,
      quantityBreaks,
      invalidations,
    ] = await Promise.all([
      this.listMaterials(id, db),
      this.listProcessOperations(id, db),
      this.listToolingAndCharges(id, db),
      this.listQuantityBreaks(id, db),
      this.listInvalidations(id, db),
    ]);

    const currentHash = computeCostingInputHash({
      dfmReviewId: joined.sheet.dfmReviewId,
      drawingRevisionId: joined.sheet.drawingRevisionId,
      currencyCode: joined.sheet.currencyCode,
      exchangeRateToInr: joined.sheet.exchangeRateToInr,
      baseQuantity: joined.sheet.baseQuantity,
      unitOfMeasure: joined.sheet.unitOfMeasure,
      pricingMethod: joined.sheet.pricingMethod,
      targetMarginOrMarkupPct: joined.sheet.targetMarginOrMarkupPct,
      contingencyPct: joined.sheet.contingencyPct,
      roundingStep: joined.sheet.roundingStep,
      roundingMode: joined.sheet.roundingMode,
      materialItems: materials,
      processOperations: processOps,
      toolingAndCharges: toolingCharges,
      quantityBreaks,
    });

    const isEngineeringValid =
      joined.dfmStatus === 'APPROVED' &&
      joined.dfmFeasibility !== 'NOT_FEASIBLE' &&
      invalidations.length === 0 &&
      joined.dfmTargetRevisionId === joined.sheet.drawingRevisionId &&
      (joined.sheet.drawingRevisionId === null || joined.drawingStatus === 'ACTIVE');
    const hasUnacknowledgedInvalidation = invalidations.some(
      (inv) => inv.acknowledgedAt === null,
    );
    const isCalculationFresh =
      joined.sheet.calculationHash !== null &&
      joined.sheet.calculatedAt !== null &&
      joined.sheet.calculationHash === currentHash;

    return {
      ...joined.sheet,
      rfq: {
        id: joined.rfqId,
        rfqNumber: joined.rfqNumber,
        status: joined.rfqStatus,
        customerId: joined.customerId,
        customerName: joined.customerName,
      },
      rfqItem: {
        id: joined.itemId,
        lineNumber: joined.lineNumber,
        customerPartNumber: joined.customerPartNumber,
        partName: joined.partName,
        description: joined.itemDescription,
        quantity: joined.quantity,
        uom: joined.itemUnitOfMeasure,
        status: joined.itemStatus,
      },
      dfmReview: {
        id: joined.dfmId,
        dfmNumber: joined.dfmNumber,
        status: joined.dfmStatus,
        reviewCycleNumber: joined.dfmCycle,
        targetRevisionId: joined.dfmTargetRevisionId,
      },
      assignedToUser:
        joined.sheet.assignedToUserId && joined.assigneeEmail
          ? { id: joined.sheet.assignedToUserId, email: joined.assigneeEmail }
          : null,
      materialItems: materials,
      processOperations: processOps,
      toolingAndCharges: toolingCharges,
      quantityBreaks,
      engineeringInvalidations: invalidations,
      isEngineeringValid,
      hasUnacknowledgedInvalidation,
      isCalculationFresh,
    };
  }

  async list(
    query: ListCostingSheetsQuery,
    db: DbExecutor = getDb(),
  ): Promise<{ items: CostingSheetListItem[]; total: number }> {
    const conditions: SQL[] = [];
    if (query.rfqId) conditions.push(eq(costingSheets.rfqId, query.rfqId));
    if (query.rfqItemId) conditions.push(eq(costingSheets.rfqItemId, query.rfqItemId));
    if (query.customerId) conditions.push(eq(rfqs.customerId, query.customerId));
    if (query.status) conditions.push(eq(costingSheets.status, query.status));
    if (query.assignedToUserId) {
      conditions.push(eq(costingSheets.assignedToUserId, query.assignedToUserId));
    }
    if (query.onlyValidApproved === true) {
      conditions.push(eq(costingSheets.status, 'APPROVED'));
      conditions.push(eq(dfmReviews.status, 'APPROVED'));
      conditions.push(
        sql`NOT EXISTS (SELECT 1 FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id})`,
      );
    }
    if (query.onlyInvalidated === true) {
      conditions.push(
        sql`EXISTS (SELECT 1 FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id})`,
      );
    }
    if (query.search?.trim()) {
      const pattern = `%${escapeIlikePattern(query.search.trim())}%`;
      conditions.push(
        or(
          ilike(costingSheets.costingNumber, pattern),
          ilike(rfqs.rfqNumber, pattern),
          ilike(rfqItems.customerPartNumber, pattern),
          ilike(rfqItems.partName, pattern),
          ilike(rfqItems.description, pattern),
          ilike(customers.name, pattern),
        )!,
      );
    }

    const whereClause = conditions.length > 0 ? and(...conditions) : undefined;

    const [{ total }] = await db
      .select({ total: sql<number>`count(*)::int` })
      .from(costingSheets)
      .innerJoin(rfqs, eq(costingSheets.rfqId, rfqs.id))
      .innerJoin(customers, eq(rfqs.customerId, customers.id))
      .innerJoin(rfqItems, eq(costingSheets.rfqItemId, rfqItems.id))
      .innerJoin(dfmReviews, eq(costingSheets.dfmReviewId, dfmReviews.id))
      .where(whereClause);

    const sortCol = (() => {
      switch (query.sortBy) {
        case 'costingNumber':
          return costingSheets.costingNumber;
        case 'versionNumber':
          return costingSheets.versionNumber;
        case 'status':
          return costingSheets.status;
        case 'recommendedSellingPricePerUnit':
          return costingSheets.recommendedSellingPricePerUnit;
        case 'costingUpdatedAt':
          return costingSheets.updatedAt;
        case 'costingCreatedAt':
        default:
          return costingSheets.createdAt;
      }
    })();

    const orderExpr = query.sortOrder === 'asc' ? asc(sortCol) : desc(sortCol);
    const offset = (query.page - 1) * query.limit;

    const rows = await db
      .select({
        id: costingSheets.id,
        costingNumber: costingSheets.costingNumber,
        versionNumber: costingSheets.versionNumber,
        status: costingSheets.status,
        rfqId: costingSheets.rfqId,
        rfqNumber: rfqs.rfqNumber,
        rfqStatus: rfqs.status,
        rfqItemId: costingSheets.rfqItemId,
        lineNumber: rfqItems.lineNumber,
        customerPartNumber: rfqItems.customerPartNumber,
        partDescription: rfqItems.partName,
        rfqItemStatus: rfqItems.status,
        customerId: customers.id,
        customerName: customers.name,
        dfmReviewId: costingSheets.dfmReviewId,
        dfmNumber: dfmReviews.dfmNumber,
        dfmStatus: dfmReviews.status,
        dfmFeasibility: dfmReviews.feasibilityOutcome,
        dfmTargetRevisionId: dfmReviews.targetRevisionId,
        drawingRevisionId: costingSheets.drawingRevisionId,
        drawingStatus: engineeringDrawingRevisions.status,
        currencyCode: costingSheets.currencyCode,
        baseQuantity: costingSheets.baseQuantity,
        unitOfMeasure: costingSheets.unitOfMeasure,
        recommendedSellingPricePerUnit: costingSheets.recommendedSellingPricePerUnit,
        totalBatchSellingValue: costingSheets.totalBatchSellingValue,
        effectiveMarginPct: costingSheets.effectiveMarginPct,
        assignedToUserId: costingSheets.assignedToUserId,
        assignedToEmail: users.email,
        calculatedAt: costingSheets.calculatedAt,
        approvedAt: costingSheets.approvedAt,
        createdAt: costingSheets.createdAt,
        updatedAt: costingSheets.updatedAt,
        invalidationCount: sql<number>`(SELECT count(*)::int FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id})`,
        unackCount: sql<number>`(SELECT count(*)::int FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id} AND cei.acknowledged_at IS NULL)`,
      })
      .from(costingSheets)
      .innerJoin(rfqs, eq(costingSheets.rfqId, rfqs.id))
      .innerJoin(customers, eq(rfqs.customerId, customers.id))
      .innerJoin(rfqItems, eq(costingSheets.rfqItemId, rfqItems.id))
      .innerJoin(dfmReviews, eq(costingSheets.dfmReviewId, dfmReviews.id))
      .leftJoin(
        engineeringDrawingRevisions,
        eq(costingSheets.drawingRevisionId, engineeringDrawingRevisions.id),
      )
      .leftJoin(users, eq(costingSheets.assignedToUserId, users.id))
      .where(whereClause)
      .orderBy(orderExpr, desc(costingSheets.createdAt))
      .limit(query.limit)
      .offset(offset);

    return {
      total,
      items: rows.map((r) => ({
        id: r.id,
        costingNumber: r.costingNumber,
        versionNumber: r.versionNumber,
        status: r.status,
        rfqId: r.rfqId,
        rfqNumber: r.rfqNumber,
        rfqStatus: r.rfqStatus,
        rfqItemId: r.rfqItemId,
        lineNumber: r.lineNumber,
        customerPartNumber: r.customerPartNumber,
        partDescription: r.partDescription,
        rfqItemStatus: r.rfqItemStatus,
        customerId: r.customerId,
        customerName: r.customerName,
        dfmReviewId: r.dfmReviewId,
        dfmNumber: r.dfmNumber,
        dfmStatus: r.dfmStatus,
        drawingRevisionId: r.drawingRevisionId,
        currencyCode: r.currencyCode,
        baseQuantity: r.baseQuantity,
        unitOfMeasure: r.unitOfMeasure,
        recommendedSellingPricePerUnit: r.recommendedSellingPricePerUnit,
        totalBatchSellingValue: r.totalBatchSellingValue,
        effectiveMarginPct: r.effectiveMarginPct,
        assignedToUserId: r.assignedToUserId,
        assignedToEmail: r.assignedToEmail,
        isEngineeringValid:
          r.dfmStatus === 'APPROVED' &&
          r.dfmFeasibility !== 'NOT_FEASIBLE' &&
          r.invalidationCount === 0 &&
          r.dfmTargetRevisionId === r.drawingRevisionId &&
          (r.drawingRevisionId === null || r.drawingStatus === 'ACTIVE'),
        invalidationCount: r.invalidationCount,
        hasUnacknowledgedInvalidation: r.unackCount > 0,
        calculatedAt: r.calculatedAt,
        approvedAt: r.approvedAt,
        createdAt: r.createdAt,
        updatedAt: r.updatedAt,
      })),
    };
  }

  async listByRfqItem(
    rfqItemId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingSheetListItem[]> {
    const res = await this.list(
      {
        rfqItemId,
        page: 1,
        limit: 100,
        sortBy: 'versionNumber',
        sortOrder: 'desc',
      },
      db,
    );
    return res.items;
  }

  async getRfqCostingSummary(
    rfqId: string,
    db: DbExecutor = getDb(),
  ): Promise<RfqCostingSummaryRecord | null> {
    const [rfqRow] = await db
      .select({
        id: rfqs.id,
        rfqNumber: rfqs.rfqNumber,
        status: rfqs.status,
        customerId: rfqs.customerId,
        customerName: customers.name,
      })
      .from(rfqs)
      .innerJoin(customers, eq(rfqs.customerId, customers.id))
      .where(eq(rfqs.id, rfqId))
      .limit(1);

    if (!rfqRow) {
      return null;
    }

    const itemRows = await db
      .select()
      .from(rfqItems)
      .where(eq(rfqItems.rfqId, rfqId))
      .orderBy(asc(rfqItems.lineNumber));

    const sheetRows = await db
      .select({
        sheet: costingSheets,
        dfmStatus: dfmReviews.status,
        dfmFeasibility: dfmReviews.feasibilityOutcome,
        dfmTargetRevisionId: dfmReviews.targetRevisionId,
        drawingStatus: engineeringDrawingRevisions.status,
        invalidationCount: sql<number>`(SELECT count(*)::int FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id})`,
        unackCount: sql<number>`(SELECT count(*)::int FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id} AND cei.acknowledged_at IS NULL)`,
      })
      .from(costingSheets)
      .innerJoin(dfmReviews, eq(costingSheets.dfmReviewId, dfmReviews.id))
      .leftJoin(
        engineeringDrawingRevisions,
        eq(costingSheets.drawingRevisionId, engineeringDrawingRevisions.id),
      )
      .where(eq(costingSheets.rfqId, rfqId))
      .orderBy(desc(costingSheets.versionNumber));

    const approvedSheetIds = sheetRows
      .filter((s) => s.sheet.status === 'APPROVED')
      .map((s) => s.sheet.id);
    const primaryBreakBySheetId = new Map<string, CostingQuantityBreakRecord>();
    if (approvedSheetIds.length > 0) {
      const primaryBreaks = await db
        .select()
        .from(costingQuantityBreaks)
        .where(
          and(
            inArray(costingQuantityBreaks.costingSheetId, approvedSheetIds),
            eq(costingQuantityBreaks.isPrimaryRfqTier, true),
          ),
        );
      for (const pb of primaryBreaks) {
        primaryBreakBySheetId.set(pb.costingSheetId, pb);
      }
    }

    const sheetsByItem = new Map<string, typeof sheetRows>();
    for (const s of sheetRows) {
      const list = sheetsByItem.get(s.sheet.rfqItemId) ?? [];
      list.push(s);
      sheetsByItem.set(s.sheet.rfqItemId, list);
    }

    let activeItemsCount = 0;
    let dfmApprovedItemsCount = 0;
    let costedItemsCount = 0;
    let validApprovedCostingsCount = 0;
    let staleApprovedCostingsCount = 0;
    let inFlightWorkingCostingsCount = 0;

    const items: RfqCostingSummaryItemRecord[] = itemRows.map((item) => {
      const list = sheetsByItem.get(item.id) ?? [];
      const approved = list.find((s) => s.sheet.status === 'APPROVED') ?? null;
      const working =
        list.find(
          (s) =>
            s.sheet.status === 'DRAFT' || s.sheet.status === 'SUBMITTED_FOR_APPROVAL',
        ) ?? null;

      const isRowEngValid = (row: (typeof sheetRows)[number]) =>
        row.dfmStatus === 'APPROVED' &&
        row.dfmFeasibility !== 'NOT_FEASIBLE' &&
        row.invalidationCount === 0 &&
        row.dfmTargetRevisionId === row.sheet.drawingRevisionId &&
        (row.sheet.drawingRevisionId === null || row.drawingStatus === 'ACTIVE');

      const approvedValid = approved ? isRowEngValid(approved) : false;
      const workingValid = working ? isRowEngValid(working) : false;
      const approvedPrimaryBreak = approved
        ? primaryBreakBySheetId.get(approved.sheet.id) ?? null
        : null;

      if (item.status !== 'CANCELLED') {
        activeItemsCount += 1;
        if (item.status === 'DFM_APPROVED' || item.status === 'COSTED' || item.status === 'QUOTED') {
          dfmApprovedItemsCount += 1;
        }
        if (item.status === 'COSTED' || item.status === 'QUOTED') {
          costedItemsCount += 1;
        }
        if (approved) {
          if (approvedValid) validApprovedCostingsCount += 1;
          else staleApprovedCostingsCount += 1;
        }
        if (working) {
          inFlightWorkingCostingsCount += 1;
        }
      }

      return {
        rfqItemId: item.id,
        lineNumber: item.lineNumber,
        customerPartNumber: item.customerPartNumber,
        partName: item.partName,
        description: item.description,
        quantity: item.quantity,
        uom: item.uom,
        itemStatus: item.status,
        approvedCosting: approved
          ? {
              id: approved.sheet.id,
              costingNumber: approved.sheet.costingNumber,
              versionNumber: approved.sheet.versionNumber,
              dfmReviewId: approved.sheet.dfmReviewId,
              drawingRevisionId: approved.sheet.drawingRevisionId,
              currencyCode: approved.sheet.currencyCode,
              exchangeRateToInr: approved.sheet.exchangeRateToInr,
              baseQuantity: approved.sheet.baseQuantity,
              unitOfMeasure: approved.sheet.unitOfMeasure,
              recommendedSellingPricePerUnit:
                approved.sheet.recommendedSellingPricePerUnit,
              totalBatchSellingValue: approved.sheet.totalBatchSellingValue,
              effectiveMarginPct: approved.sheet.effectiveMarginPct,
              oneTimeToolingTotal: approved.sheet.oneTimeToolingTotal,
              oneTimeChargesTotal: approved.sheet.oneTimeChargesTotal,
              validityDays: approved.sheet.validityDays,
              paymentTerms: approved.sheet.paymentTerms,
              deliveryTerms: approved.sheet.deliveryTerms,
              leadTimeDays: approved.sheet.leadTimeDays,
              approvedBy: approved.sheet.approvedBy,
              approvedAt: approved.sheet.approvedAt,
              calculationHash: approved.sheet.calculationHash,
              formulaVersion: approved.sheet.formulaVersion,
              engineVersion: approved.sheet.engineVersion,
              primaryQuantityBreakId: approvedPrimaryBreak?.id ?? null,
              primaryQuantityBreakRefQty: approvedPrimaryBreak?.referenceQty ?? null,
              primaryQuantityBreakSellingPricePerUnit:
                approvedPrimaryBreak?.sellingPricePerUnit ?? null,
              isEngineeringValid: approvedValid,
              hasUnacknowledgedInvalidation: approved.unackCount > 0,
            }
          : null,
        activeWorkingCosting: working
          ? {
              id: working.sheet.id,
              costingNumber: working.sheet.costingNumber,
              versionNumber: working.sheet.versionNumber,
              status: working.sheet.status,
              isEngineeringValid: workingValid,
            }
          : null,
        totalVersionsCount: list.length,
      };
    });

    const readyForQuotation =
      activeItemsCount > 0 &&
      costedItemsCount === activeItemsCount &&
      validApprovedCostingsCount === activeItemsCount &&
      staleApprovedCostingsCount === 0;

    return {
      rfq: rfqRow,
      totals: {
        activeItemsCount,
        dfmApprovedItemsCount,
        costedItemsCount,
        validApprovedCostingsCount,
        staleApprovedCostingsCount,
        inFlightWorkingCostingsCount,
        readyForQuotation,
      },
      items,
    };
  }

  async findMaxVersionForItem(rfqItemId: string, tx: DbExecutor): Promise<number> {
    const [row] = await tx
      .select({
        maxVersion: sql<number>`coalesce(max(${costingSheets.versionNumber}), 0)::int`,
      })
      .from(costingSheets)
      .where(eq(costingSheets.rfqItemId, rfqItemId));
    return row?.maxVersion ?? 0;
  }

  async findActiveWorkingForItemForUpdate(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord | null> {
    const [row] = await tx
      .select()
      .from(costingSheets)
      .where(
        and(
          eq(costingSheets.rfqItemId, rfqItemId),
          inArray(costingSheets.status, ['DRAFT', 'SUBMITTED_FOR_APPROVAL']),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findApprovedForItemForUpdate(
    rfqItemId: string,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord | null> {
    const [row] = await tx
      .select()
      .from(costingSheets)
      .where(and(eq(costingSheets.rfqItemId, rfqItemId), eq(costingSheets.status, 'APPROVED')))
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async findLatestValidApprovedForItem(
    rfqItemId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingSheetRecord | null> {
    const [row] = await db
      .select({ sheet: costingSheets })
      .from(costingSheets)
      .innerJoin(rfqs, eq(costingSheets.rfqId, rfqs.id))
      .innerJoin(rfqItems, eq(costingSheets.rfqItemId, rfqItems.id))
      .innerJoin(dfmReviews, eq(costingSheets.dfmReviewId, dfmReviews.id))
      .leftJoin(
        engineeringDrawingRevisions,
        eq(costingSheets.drawingRevisionId, engineeringDrawingRevisions.id),
      )
      .where(
        and(
          eq(costingSheets.rfqItemId, rfqItemId),
          eq(costingSheets.status, 'APPROVED'),
          ne(rfqs.status, 'CLOSED'),
          ne(rfqs.status, 'CANCELLED'),
          ne(rfqItems.status, 'CANCELLED'),
          eq(dfmReviews.status, 'APPROVED'),
          ne(dfmReviews.feasibilityOutcome, 'NOT_FEASIBLE'),
          or(
            isNull(costingSheets.drawingRevisionId),
            and(
              eq(costingSheets.drawingRevisionId, dfmReviews.targetRevisionId),
              eq(engineeringDrawingRevisions.status, 'ACTIVE'),
            ),
          )!,
          isNotNull(costingSheets.calculationHash),
          isNotNull(costingSheets.calculatedAt),
          isNotNull(costingSheets.approvedAt),
          sql`NOT EXISTS (SELECT 1 FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id})`,
        ),
      )
      .orderBy(desc(costingSheets.versionNumber))
      .limit(1);
    return row?.sheet ?? null;
  }

  private assembleQuotationCostingSnapshot(params: {
    sheet: CostingSheetRecord;
    customerId: string;
    rfqNumber: string;
    lineNumber: number;
    customerPartNumber: string;
    partName: string;
    frozenDescription: string | null;
    dfmNumber: string;
    drawingRevisionCode: string | null;
    tiers: CostingQuantityBreakRecord[];
    requestedQuantityBreakId?: string;
  }): QuotationCostingSourceSnapshot {
    const { sheet } = params;
    if (
      !sheet.calculationHash ||
      !sheet.calculatedAt ||
      !sheet.formulaVersion ||
      !sheet.engineVersion ||
      !sheet.approvedAt ||
      !sheet.recommendedSellingPricePerUnit ||
      !sheet.totalBatchSellingValue ||
      !sheet.effectiveMarginPct
    ) {
      throw ApiError.conflict(
        `Costing sheet ${sheet.costingNumber} is missing frozen calculation/approval metadata`,
      );
    }

    let selectedTier: CostingQuantityBreakRecord | null = null;
    if (params.requestedQuantityBreakId) {
      selectedTier =
        params.tiers.find((t) => t.id === params.requestedQuantityBreakId) ?? null;
      if (!selectedTier) {
        throw ApiError.conflict(
          `Quantity break ${params.requestedQuantityBreakId} does not belong to approved costing ${sheet.costingNumber}`,
        );
      }
    } else {
      selectedTier = params.tiers.find((t) => t.isPrimaryRfqTier) ?? null;
    }

    const unitSellingPrice =
      selectedTier?.sellingPricePerUnit ?? sheet.recommendedSellingPricePerUnit;
    const totalReferenceSellingValue =
      selectedTier?.totalTierReferenceValue ?? sheet.totalBatchSellingValue;
    const effectiveMarginPct =
      selectedTier?.effectiveMarginPct ?? sheet.effectiveMarginPct;
    const referenceQuantity = selectedTier?.referenceQty ?? sheet.baseQuantity;

    return {
      costingSheetId: sheet.id,
      costingNumber: sheet.costingNumber,
      versionNumber: sheet.versionNumber,
      customerId: params.customerId,
      rfqId: sheet.rfqId,
      rfqNumber: params.rfqNumber,
      rfqItemId: sheet.rfqItemId,
      lineNumber: params.lineNumber,
      customerPartNumber: params.customerPartNumber,
      partName: params.partName,
      frozenDescription: params.frozenDescription,
      dfmReviewId: sheet.dfmReviewId,
      dfmNumber: params.dfmNumber,
      drawingRevisionId: sheet.drawingRevisionId,
      drawingRevisionCode: params.drawingRevisionCode,
      isEngineeringValid: true,
      selectedQuantityBreak:
        selectedTier &&
        selectedTier.sellingPricePerUnit &&
        selectedTier.effectiveMarginPct &&
        selectedTier.totalTierReferenceValue
          ? {
              id: selectedTier.id,
              tierOrder: selectedTier.tierOrder,
              minQty: selectedTier.minQty,
              maxQty: selectedTier.maxQty,
              referenceQty: selectedTier.referenceQty,
              isPrimaryRfqTier: selectedTier.isPrimaryRfqTier,
              sellingPricePerUnit: selectedTier.sellingPricePerUnit,
              effectiveMarginPct: selectedTier.effectiveMarginPct,
              totalTierReferenceValue: selectedTier.totalTierReferenceValue,
            }
          : null,
      referenceQuantity,
      unitOfMeasure: sheet.unitOfMeasure,
      currencyCode: sheet.currencyCode,
      exchangeRateToInr: sheet.exchangeRateToInr,
      unitSellingPrice,
      totalReferenceSellingValue,
      effectiveMarginPct,
      oneTimeToolingTotal: sheet.oneTimeToolingTotal ?? '0.0000',
      oneTimeChargesTotal: sheet.oneTimeChargesTotal ?? '0.0000',
      validityDays: sheet.validityDays,
      paymentTerms: sheet.paymentTerms,
      deliveryTerms: sheet.deliveryTerms,
      leadTimeDays: sheet.leadTimeDays,
      assumptions: sheet.assumptions,
      approvedBy: sheet.approvedBy,
      approvedAt: sheet.approvedAt,
      calculationHash: sheet.calculationHash,
      formulaVersion: sheet.formulaVersion,
      engineVersion: sheet.engineVersion,
    };
  }

  protected async readRfqItemsWithParentRfqs(
    sortedItemIds: string[],
    tx: DbExecutor,
  ): Promise<
    Array<{
      rfqItem: RfqItemRecord;
      rfqCustomerId: string;
      rfqNumber: string;
      rfqStatus: string;
    }>
  > {
    if (sortedItemIds.length === 0) return [];
    const rows = await tx
      .select({
        rfqItem: rfqItems,
        rfqCustomerId: rfqs.customerId,
        rfqNumber: rfqs.rfqNumber,
        rfqStatus: rfqs.status,
      })
      .from(rfqItems)
      .innerJoin(rfqs, eq(rfqItems.rfqId, rfqs.id))
      .where(inArray(rfqItems.id, sortedItemIds))
      .orderBy(asc(rfqItems.id));
    return rows;
  }

  protected async lockDfmReviewsByItemsForShare(
    sortedItemIds: string[],
    tx: DbExecutor,
  ): Promise<DfmReviewRecord[]> {
    if (sortedItemIds.length === 0) return [];
    return tx
      .select()
      .from(dfmReviews)
      .where(and(inArray(dfmReviews.rfqItemId, sortedItemIds), eq(dfmReviews.status, 'APPROVED')))
      .orderBy(asc(dfmReviews.id))
      .for('share');
  }

  protected async lockDrawingRevisionsByItemsForShare(
    sortedItemIds: string[],
    tx: DbExecutor,
  ): Promise<DrawingRevisionRecord[]> {
    if (sortedItemIds.length === 0) return [];
    return tx
      .select()
      .from(engineeringDrawingRevisions)
      .where(inArray(engineeringDrawingRevisions.rfqItemId, sortedItemIds))
      .orderBy(asc(engineeringDrawingRevisions.id))
      .for('share');
  }

  protected async lockApprovedCostingsByItemsForShare(
    sortedItemIds: string[],
    tx: DbExecutor,
  ): Promise<CostingSheetRecord[]> {
    if (sortedItemIds.length === 0) return [];
    return tx
      .select()
      .from(costingSheets)
      .where(
        and(inArray(costingSheets.rfqItemId, sortedItemIds), eq(costingSheets.status, 'APPROVED')),
      )
      .orderBy(asc(costingSheets.id))
      .for('share');
  }

  protected async lockInvalidationsBySheetsForShare(
    sortedSheetIds: string[],
    tx: DbExecutor,
  ): Promise<CostingEngineeringInvalidationRecord[]> {
    if (sortedSheetIds.length === 0) return [];
    return tx
      .select()
      .from(costingEngineeringInvalidations)
      .where(inArray(costingEngineeringInvalidations.costingSheetId, sortedSheetIds))
      .orderBy(asc(costingEngineeringInvalidations.id))
      .for('share');
  }

  protected async lockQuantityBreaksBySheetsForShare(
    sortedSheetIds: string[],
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord[]> {
    if (sortedSheetIds.length === 0) return [];
    return tx
      .select()
      .from(costingQuantityBreaks)
      .where(inArray(costingQuantityBreaks.costingSheetId, sortedSheetIds))
      .orderBy(asc(costingQuantityBreaks.id))
      .for('share');
  }

  /**
   * Concurrency-safe multi-item Costing-to-Quotation lock & snapshot helper.
   * Caller must lock customer, RFQ, and RFQ item rows first.
   * Locks downstream entities strictly in sorted UUID ascending order:
   * 1. DFM reviews (FOR SHARE) -> 2. Drawing revisions (FOR SHARE)
   * -> 3. Costing sheets (FOR SHARE) -> 4. Engineering invalidations (FOR SHARE)
   * -> 5. Costing quantity breaks (FOR SHARE).
   * Never mutates costing or RFQ state and preserves caller's requested line order.
   */
  async lockAndSnapshotApprovedCostingForItems(
    itemSelections: ReadonlyArray<QuotationItemCostingSelection>,
    tx: DbExecutor,
  ): Promise<QuotationCostingSourceSnapshot[]> {
    if (itemSelections.length === 0) {
      return [];
    }

    const seenItemIds = new Set<string>();
    for (const sel of itemSelections) {
      if (seenItemIds.has(sel.rfqItemId)) {
        throw ApiError.conflict(
          `Duplicate RFQ item selection is not allowed (${sel.rfqItemId})`,
        );
      }
      seenItemIds.add(sel.rfqItemId);
    }

    const sortedItemIds = [...seenItemIds].sort((a, b) => a.localeCompare(b));

    const itemRows = await this.readRfqItemsWithParentRfqs(sortedItemIds, tx);
    const itemById = new Map(itemRows.map((row) => [row.rfqItem.id, row]));

    for (const itemId of sortedItemIds) {
      const ctx = itemById.get(itemId);
      if (!ctx) {
        throw ApiError.conflict(`RFQ item ${itemId} does not exist`);
      }
      if (ctx.rfqStatus === 'CLOSED' || ctx.rfqStatus === 'CANCELLED') {
        throw ApiError.conflict(
          `Cannot quote RFQ ${ctx.rfqNumber} because it is in status ${ctx.rfqStatus}`,
        );
      }
      if (ctx.rfqItem.status === 'CANCELLED') {
        throw ApiError.conflict(
          `Cannot quote RFQ item ${ctx.rfqItem.customerPartNumber} because it is CANCELLED`,
        );
      }
    }

    // 1. DFM reviews FOR SHARE (ordered by id ASC)
    const dfmRows = await this.lockDfmReviewsByItemsForShare(sortedItemIds, tx);
    const latestDfmByItem = new Map<string, DfmReviewRecord>();
    for (const dfm of dfmRows) {
      const cur = latestDfmByItem.get(dfm.rfqItemId);
      if (!cur || dfm.reviewCycleNumber > cur.reviewCycleNumber) {
        latestDfmByItem.set(dfm.rfqItemId, dfm);
      }
    }
    for (const itemId of sortedItemIds) {
      const dfm = latestDfmByItem.get(itemId);
      const ctx = itemById.get(itemId)!;
      if (!dfm || dfm.status !== 'APPROVED') {
        throw ApiError.conflict(
          `RFQ item ${ctx.rfqItem.customerPartNumber} has no currently APPROVED DFM review`,
        );
      }
      if (dfm.feasibilityOutcome === 'NOT_FEASIBLE') {
        throw ApiError.conflict(
          `RFQ item ${ctx.rfqItem.customerPartNumber} DFM review ${dfm.dfmNumber} is NOT_FEASIBLE`,
        );
      }
    }

    // 2. Drawing revisions FOR SHARE (ordered by id ASC)
    const revRows = await this.lockDrawingRevisionsByItemsForShare(sortedItemIds, tx);
    const revById = new Map(revRows.map((r) => [r.id, r]));

    // 3. Costing sheets FOR SHARE (ordered by id ASC)
    const approvedSheets = await this.lockApprovedCostingsByItemsForShare(sortedItemIds, tx);
    const approvedSheetByItem = new Map<string, CostingSheetRecord>();
    for (const sheet of approvedSheets) {
      const existing = approvedSheetByItem.get(sheet.rfqItemId);
      if (!existing || sheet.versionNumber > existing.versionNumber) {
        approvedSheetByItem.set(sheet.rfqItemId, sheet);
      }
    }

    const sortedSheetIds: string[] = [];
    for (const itemId of sortedItemIds) {
      const ctx = itemById.get(itemId)!;
      const dfm = latestDfmByItem.get(itemId)!;
      const sheet = approvedSheetByItem.get(itemId);
      if (!sheet) {
        throw ApiError.conflict(
          `RFQ item ${ctx.rfqItem.customerPartNumber} has no APPROVED costing sheet`,
        );
      }
      if (sheet.dfmReviewId !== dfm.id) {
        throw ApiError.conflict(
          `Costing sheet ${sheet.costingNumber} references stale DFM review and is no longer valid`,
        );
      }
      if (sheet.drawingRevisionId !== dfm.targetRevisionId) {
        throw ApiError.conflict(
          `Costing sheet ${sheet.costingNumber} drawing revision does not match approved DFM target revision`,
        );
      }
      if (sheet.drawingRevisionId) {
        const rev = revById.get(sheet.drawingRevisionId);
        if (!rev || rev.status !== 'ACTIVE') {
          throw ApiError.conflict(
            `Drawing revision bound to costing sheet ${sheet.costingNumber} is not ACTIVE`,
          );
        }
      }
      sortedSheetIds.push(sheet.id);
    }
    sortedSheetIds.sort((a, b) => a.localeCompare(b));

    // Check engineering invalidations (FOR SHARE ordered by id ASC)
    const invalidationRows = await this.lockInvalidationsBySheetsForShare(sortedSheetIds, tx);
    if (invalidationRows.length > 0) {
      const firstInv = invalidationRows[0]!;
      const badSheet = approvedSheets.find((s) => s.id === firstInv.costingSheetId);
      throw ApiError.conflict(
        `Costing sheet ${badSheet?.costingNumber ?? firstInv.costingSheetId} was invalidated by an engineering DFM reopen`,
      );
    }

    // 4. Costing quantity breaks FOR SHARE (ordered by id ASC)
    const breakRows = await this.lockQuantityBreaksBySheetsForShare(sortedSheetIds, tx);
    const breaksBySheetId = new Map<string, CostingQuantityBreakRecord[]>();
    for (const qb of breakRows) {
      const list = breaksBySheetId.get(qb.costingSheetId) ?? [];
      list.push(qb);
      breaksBySheetId.set(qb.costingSheetId, list);
    }

    // Preserve exact caller requested line order
    return itemSelections.map((sel) => {
      const ctx = itemById.get(sel.rfqItemId)!;
      const dfm = latestDfmByItem.get(sel.rfqItemId)!;
      const sheet = approvedSheetByItem.get(sel.rfqItemId)!;
      const rev = sheet.drawingRevisionId ? (revById.get(sheet.drawingRevisionId) ?? null) : null;
      const tiers = breaksBySheetId.get(sheet.id) ?? [];

      return this.assembleQuotationCostingSnapshot({
        sheet,
        customerId: ctx.rfqCustomerId,
        rfqNumber: ctx.rfqNumber,
        lineNumber: ctx.rfqItem.lineNumber,
        customerPartNumber: ctx.rfqItem.customerPartNumber,
        partName: ctx.rfqItem.partName,
        frozenDescription: ctx.rfqItem.description,
        dfmNumber: dfm.dfmNumber,
        drawingRevisionCode: rev?.revisionCode ?? null,
        tiers,
        requestedQuantityBreakId: sel.quantityBreakId,
      });
    });
  }

  /**
   * Authoritative single-snapshot Quotation handoff contract for Phase 2G.
   * Returns null if the item has no currently APPROVED sheet whose DFM review, active drawing
   * revision, and zero-invalidation checks all hold simultaneously.
   */
  async getValidApprovedCostingSnapshotForQuotation(
    rfqItemId: string,
    options: { quantityBreakId?: string; forShare?: boolean } = {},
    db: DbExecutor = getDb(),
  ): Promise<QuotationCostingSourceSnapshot | null> {
    const baseQuery = db
      .select({
        sheet: costingSheets,
        customerId: rfqs.customerId,
        rfqNumber: rfqs.rfqNumber,
        lineNumber: rfqItems.lineNumber,
        customerPartNumber: rfqItems.customerPartNumber,
        partName: rfqItems.partName,
        frozenDescription: rfqItems.description,
        dfmNumber: dfmReviews.dfmNumber,
        drawingRevisionCode: engineeringDrawingRevisions.revisionCode,
      })
      .from(costingSheets)
      .innerJoin(rfqs, eq(costingSheets.rfqId, rfqs.id))
      .innerJoin(rfqItems, eq(costingSheets.rfqItemId, rfqItems.id))
      .innerJoin(dfmReviews, eq(costingSheets.dfmReviewId, dfmReviews.id))
      .leftJoin(
        engineeringDrawingRevisions,
        eq(costingSheets.drawingRevisionId, engineeringDrawingRevisions.id),
      )
      .where(
        and(
          eq(costingSheets.rfqItemId, rfqItemId),
          eq(costingSheets.status, 'APPROVED'),
          ne(rfqs.status, 'CLOSED'),
          ne(rfqs.status, 'CANCELLED'),
          ne(rfqItems.status, 'CANCELLED'),
          eq(dfmReviews.status, 'APPROVED'),
          ne(dfmReviews.feasibilityOutcome, 'NOT_FEASIBLE'),
          or(
            isNull(costingSheets.drawingRevisionId),
            and(
              eq(costingSheets.drawingRevisionId, dfmReviews.targetRevisionId),
              eq(engineeringDrawingRevisions.status, 'ACTIVE'),
            ),
          )!,
          isNotNull(costingSheets.calculationHash),
          isNotNull(costingSheets.calculatedAt),
          isNotNull(costingSheets.approvedAt),
          sql`NOT EXISTS (SELECT 1 FROM costing_engineering_invalidations cei WHERE cei.costing_sheet_id = ${costingSheets.id})`,
        ),
      )
      .orderBy(desc(costingSheets.versionNumber))
      .limit(1);

    const [joined] = options.forShare ? await baseQuery.for('share') : await baseQuery;
    if (
      !joined ||
      !joined.sheet.calculationHash ||
      !joined.sheet.formulaVersion ||
      !joined.sheet.engineVersion ||
      !joined.sheet.approvedAt ||
      !joined.sheet.recommendedSellingPricePerUnit ||
      !joined.sheet.totalBatchSellingValue ||
      !joined.sheet.effectiveMarginPct
    ) {
      return null;
    }

    const tiers = await this.listQuantityBreaks(joined.sheet.id, db);
    return this.assembleQuotationCostingSnapshot({
      sheet: joined.sheet,
      customerId: joined.customerId,
      rfqNumber: joined.rfqNumber,
      lineNumber: joined.lineNumber,
      customerPartNumber: joined.customerPartNumber,
      partName: joined.partName,
      frozenDescription: joined.frozenDescription,
      dfmNumber: joined.dfmNumber,
      drawingRevisionCode: joined.drawingRevisionCode,
      tiers,
      requestedQuantityBreakId: options.quantityBreakId,
    });
  }

  async createSheet(
    input: CreateCostingSheetRepoInput,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord> {
    try {
      const [created] = await tx
        .insert(costingSheets)
        .values({
          costingNumber: input.costingNumber,
          rfqId: input.rfqId,
          rfqItemId: input.rfqItemId,
          dfmReviewId: input.dfmReviewId,
          drawingRevisionId: input.drawingRevisionId,
          supersedesCostingId: input.supersedesCostingId,
          versionNumber: input.versionNumber,
          status: 'DRAFT',
          currencyCode: input.currencyCode,
          exchangeRateToInr: input.exchangeRateToInr,
          baseQuantity: input.baseQuantity,
          unitOfMeasure: input.unitOfMeasure,
          pricingMethod: input.pricingMethod,
          targetMarginOrMarkupPct: input.targetMarginOrMarkupPct,
          contingencyPct: input.contingencyPct,
          roundingStep: input.roundingStep,
          roundingMode: input.roundingMode,
          validityDays: input.validityDays,
          paymentTerms: input.paymentTerms,
          deliveryTerms: input.deliveryTerms,
          leadTimeDays: input.leadTimeDays,
          assumptions: input.assumptions,
          internalNotes: input.internalNotes,
          engineeringSnapshotJson: input.engineeringSnapshotJson,
          assignedToUserId: input.assignedToUserId,
          revisionReason: input.revisionReason,
          createdBy: input.createdBy,
          updatedBy: input.createdBy,
        })
        .returning();
      return created;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async updateSheet(
    id: string,
    patch: UpdateCostingSheetRepoInput,
    tx: DbExecutor,
  ): Promise<CostingSheetRecord> {
    try {
      const [updated] = await tx
        .update(costingSheets)
        .set({
          ...patch,
          updatedAt: new Date(),
        })
        .where(eq(costingSheets.id, id))
        .returning();
      if (!updated) {
        throw ApiError.notFound('Costing sheet not found');
      }
      return updated;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async updateRfqItemStatus(
    rfqItemId: string,
    status: RfqItemStatus,
    tx: DbExecutor,
  ): Promise<void> {
    await tx
      .update(rfqItems)
      .set({ status, updatedAt: new Date() })
      .where(eq(rfqItems.id, rfqItemId));
  }

  async listMaterials(
    sheetId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingMaterialItemRecord[]> {
    return db
      .select()
      .from(costingMaterialItems)
      .where(eq(costingMaterialItems.costingSheetId, sheetId))
      .orderBy(asc(costingMaterialItems.lineOrder));
  }

  async findMaterialForUpdate(
    sheetId: string,
    materialId: string,
    tx: DbExecutor,
  ): Promise<CostingMaterialItemRecord | null> {
    const [row] = await tx
      .select()
      .from(costingMaterialItems)
      .where(
        and(
          eq(costingMaterialItems.id, materialId),
          eq(costingMaterialItems.costingSheetId, sheetId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async createMaterial(
    input: Parameters<CostingRepositoryContract['createMaterial']>[0],
    tx: DbExecutor,
  ): Promise<CostingMaterialItemRecord> {
    try {
      const [created] = await tx
        .insert(costingMaterialItems)
        .values(input)
        .returning();
      return created;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async updateMaterial(
    sheetId: string,
    materialId: string,
    patch: Parameters<CostingRepositoryContract['updateMaterial']>[2],
    tx: DbExecutor,
  ): Promise<CostingMaterialItemRecord> {
    try {
      const [updated] = await tx
        .update(costingMaterialItems)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(costingMaterialItems.id, materialId),
            eq(costingMaterialItems.costingSheetId, sheetId),
          ),
        )
        .returning();
      if (!updated) throw ApiError.notFound('Material item not found');
      return updated;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async deleteMaterial(sheetId: string, materialId: string, tx: DbExecutor): Promise<void> {
    await tx
      .delete(costingMaterialItems)
      .where(
        and(
          eq(costingMaterialItems.id, materialId),
          eq(costingMaterialItems.costingSheetId, sheetId),
        ),
      );
  }

  async listProcessOperations(
    sheetId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingProcessOpRecord[]> {
    return db
      .select()
      .from(costingProcessOperations)
      .where(eq(costingProcessOperations.costingSheetId, sheetId))
      .orderBy(asc(costingProcessOperations.operationNumber));
  }

  async findProcessOperationForUpdate(
    sheetId: string,
    opId: string,
    tx: DbExecutor,
  ): Promise<CostingProcessOpRecord | null> {
    const [row] = await tx
      .select()
      .from(costingProcessOperations)
      .where(
        and(
          eq(costingProcessOperations.id, opId),
          eq(costingProcessOperations.costingSheetId, sheetId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async createProcessOperation(
    input: Parameters<CostingRepositoryContract['createProcessOperation']>[0],
    tx: DbExecutor,
  ): Promise<CostingProcessOpRecord> {
    try {
      const [created] = await tx
        .insert(costingProcessOperations)
        .values(input)
        .returning();
      return created;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async updateProcessOperation(
    sheetId: string,
    opId: string,
    patch: Parameters<CostingRepositoryContract['updateProcessOperation']>[2],
    tx: DbExecutor,
  ): Promise<CostingProcessOpRecord> {
    try {
      const [updated] = await tx
        .update(costingProcessOperations)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(costingProcessOperations.id, opId),
            eq(costingProcessOperations.costingSheetId, sheetId),
          ),
        )
        .returning();
      if (!updated) throw ApiError.notFound('Process operation not found');
      return updated;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async deleteProcessOperation(sheetId: string, opId: string, tx: DbExecutor): Promise<void> {
    await tx
      .delete(costingProcessOperations)
      .where(
        and(
          eq(costingProcessOperations.id, opId),
          eq(costingProcessOperations.costingSheetId, sheetId),
        ),
      );
  }

  async listToolingAndCharges(
    sheetId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingToolingChargeRecord[]> {
    return db
      .select()
      .from(costingToolingAndCharges)
      .where(eq(costingToolingAndCharges.costingSheetId, sheetId))
      .orderBy(asc(costingToolingAndCharges.lineOrder));
  }

  async findToolingAndChargeForUpdate(
    sheetId: string,
    chargeId: string,
    tx: DbExecutor,
  ): Promise<CostingToolingChargeRecord | null> {
    const [row] = await tx
      .select()
      .from(costingToolingAndCharges)
      .where(
        and(
          eq(costingToolingAndCharges.id, chargeId),
          eq(costingToolingAndCharges.costingSheetId, sheetId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async createToolingAndCharge(
    input: Parameters<CostingRepositoryContract['createToolingAndCharge']>[0],
    tx: DbExecutor,
  ): Promise<CostingToolingChargeRecord> {
    try {
      const [created] = await tx
        .insert(costingToolingAndCharges)
        .values(input)
        .returning();
      return created;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async updateToolingAndCharge(
    sheetId: string,
    chargeId: string,
    patch: Parameters<CostingRepositoryContract['updateToolingAndCharge']>[2],
    tx: DbExecutor,
  ): Promise<CostingToolingChargeRecord> {
    try {
      const [updated] = await tx
        .update(costingToolingAndCharges)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(costingToolingAndCharges.id, chargeId),
            eq(costingToolingAndCharges.costingSheetId, sheetId),
          ),
        )
        .returning();
      if (!updated) throw ApiError.notFound('Tooling or charge line not found');
      return updated;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async deleteToolingAndCharge(
    sheetId: string,
    chargeId: string,
    tx: DbExecutor,
  ): Promise<void> {
    await tx
      .delete(costingToolingAndCharges)
      .where(
        and(
          eq(costingToolingAndCharges.id, chargeId),
          eq(costingToolingAndCharges.costingSheetId, sheetId),
        ),
      );
  }

  async listQuantityBreaks(
    sheetId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingQuantityBreakRecord[]> {
    return db
      .select()
      .from(costingQuantityBreaks)
      .where(eq(costingQuantityBreaks.costingSheetId, sheetId))
      .orderBy(asc(costingQuantityBreaks.tierOrder));
  }

  async findQuantityBreakForUpdate(
    sheetId: string,
    tierId: string,
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord | null> {
    const [row] = await tx
      .select()
      .from(costingQuantityBreaks)
      .where(
        and(
          eq(costingQuantityBreaks.id, tierId),
          eq(costingQuantityBreaks.costingSheetId, sheetId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async createQuantityBreak(
    input: Parameters<CostingRepositoryContract['createQuantityBreak']>[0],
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord> {
    try {
      const [created] = await tx
        .insert(costingQuantityBreaks)
        .values(input)
        .returning();
      return created;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async updateQuantityBreak(
    sheetId: string,
    tierId: string,
    patch: Parameters<CostingRepositoryContract['updateQuantityBreak']>[2],
    tx: DbExecutor,
  ): Promise<CostingQuantityBreakRecord> {
    try {
      const [updated] = await tx
        .update(costingQuantityBreaks)
        .set({ ...patch, updatedAt: new Date() })
        .where(
          and(
            eq(costingQuantityBreaks.id, tierId),
            eq(costingQuantityBreaks.costingSheetId, sheetId),
          ),
        )
        .returning();
      if (!updated) throw ApiError.notFound('Quantity break tier not found');
      return updated;
    } catch (error) {
      translateCostingDbError(error);
    }
  }

  async deleteQuantityBreak(
    sheetId: string,
    tierId: string,
    tx: DbExecutor,
  ): Promise<void> {
    await tx
      .delete(costingQuantityBreaks)
      .where(
        and(
          eq(costingQuantityBreaks.id, tierId),
          eq(costingQuantityBreaks.costingSheetId, sheetId),
        ),
      );
  }

  async listInvalidations(
    sheetId: string,
    db: DbExecutor = getDb(),
  ): Promise<CostingEngineeringInvalidationRecord[]> {
    return db
      .select()
      .from(costingEngineeringInvalidations)
      .where(eq(costingEngineeringInvalidations.costingSheetId, sheetId))
      .orderBy(desc(costingEngineeringInvalidations.invalidatedAt));
  }

  async findInvalidationForUpdate(
    sheetId: string,
    invalidationId: string,
    tx: DbExecutor,
  ): Promise<CostingEngineeringInvalidationRecord | null> {
    const [row] = await tx
      .select()
      .from(costingEngineeringInvalidations)
      .where(
        and(
          eq(costingEngineeringInvalidations.id, invalidationId),
          eq(costingEngineeringInvalidations.costingSheetId, sheetId),
        ),
      )
      .limit(1)
      .for('update');
    return row ?? null;
  }

  async acknowledgeInvalidation(
    invalidationId: string,
    userId: string,
    tx: DbExecutor,
  ): Promise<CostingEngineeringInvalidationRecord> {
    const [updated] = await tx
      .update(costingEngineeringInvalidations)
      .set({
        acknowledgedAt: new Date(),
        acknowledgedBy: userId,
      })
      .where(eq(costingEngineeringInvalidations.id, invalidationId))
      .returning();
    if (!updated) throw ApiError.notFound('Engineering invalidation record not found');
    return updated;
  }

  /**
   * Called transactionally from EngineeringService.reopenDfmReview.
   * Canonical lock order preserved: costing_sheets are locked AFTER rfq_items, dfm_reviews,
   * and engineering_drawing_revisions. Preserves historical APPROVED sheets untouched while writing
   * idempotent append-only invalidation records for DRAFT, SUBMITTED_FOR_APPROVAL, and APPROVED sheets.
   */
  async recordEngineeringInvalidationsForDfmReopen(
    params: {
      rfqItemId: string;
      supersededDfmReviewId: string;
      reopenedDfmReviewId: string;
      supersededDrawingRevisionId: string | null;
      newDrawingRevisionId: string | null;
      reason: string;
      actorUserId: string;
    },
    tx: DbExecutor,
  ): Promise<AffectedCostingForInvalidation[]> {
    const affected = await tx
      .select({
        id: costingSheets.id,
        costingNumber: costingSheets.costingNumber,
        status: costingSheets.status,
        assignedToUserId: costingSheets.assignedToUserId,
        createdBy: costingSheets.createdBy,
        approvedBy: costingSheets.approvedBy,
      })
      .from(costingSheets)
      .where(
        and(
          eq(costingSheets.rfqItemId, params.rfqItemId),
          eq(costingSheets.dfmReviewId, params.supersededDfmReviewId),
          inArray(costingSheets.status, [
            'DRAFT',
            'SUBMITTED_FOR_APPROVAL',
            'APPROVED',
          ]),
        ),
      )
      .orderBy(asc(costingSheets.versionNumber))
      .for('update');

    if (affected.length === 0) {
      return [];
    }

    await tx
      .insert(costingEngineeringInvalidations)
      .values(
        affected.map((sheet) => ({
          costingSheetId: sheet.id,
          rfqItemId: params.rfqItemId,
          supersededDfmReviewId: params.supersededDfmReviewId,
          reopenedDfmReviewId: params.reopenedDfmReviewId,
          supersededDrawingRevisionId: params.supersededDrawingRevisionId,
          newDrawingRevisionId: params.newDrawingRevisionId,
          costingStatusAtInvalidation: sheet.status,
          reason: params.reason,
          invalidatedBy: params.actorUserId,
        })),
      )
      .onConflictDoNothing({
        target: [
          costingEngineeringInvalidations.costingSheetId,
          costingEngineeringInvalidations.reopenedDfmReviewId,
        ],
      });

    return affected;
  }
}

export const costingRepository = new CostingRepository();
