import type {
  MrpRunInputSnapshot,
  MrpRunSummarySnapshot,
  MrpShortageSourceTrace,
  MrpWarningItem,
} from '../../database/schema/mrp.schema.js';

export type MrpPlanStatus = 'COMPLETED' | 'COMPLETED_WITH_WARNINGS' | 'SUPERSEDED' | 'FAILED';
export type MrpDemandSourceType = 'SALES_ORDER' | 'WORK_ORDER';
export type MrpSupplySourceType =
  | 'INVENTORY_AVAILABLE'
  | 'INVENTORY_RESERVED'
  | 'INVENTORY_QUARANTINED'
  | 'INVENTORY_REJECTED'
  | 'INVENTORY_EXPIRED'
  | 'EXPECTED_RECEIPT_MANUAL';
export type MrpShortageStatus =
  | 'OPEN'
  | 'MATERIAL_REQUEST_PENDING'
  | 'ACKNOWLEDGED'
  | 'RESOLVED';

export interface MrpActorContext {
  userId: string;
  organizationId: string | null;
  roleCodes: string[];
  permissions: string[];
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface CreateMrpPlanInput {
  planName: string;
  horizonStartDate?: string | null;
  horizonEndDate?: string | null;
  includeActiveWorkOrders?: boolean;
  includeSafetyStock?: boolean;
  maxBomDepth?: number;
  selectedSalesOrderIds?: string[];
  selectedWorkOrderIds?: string[];
  itemMappings?: Array<{
    salesOrderItemId: string;
    partId: string;
  }>;
  manualIncomingSupplies?: Array<{
    sourceKey: string;
    sourceReference: string;
    itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
    partId?: string | null;
    rawMaterialId?: string | null;
    rawMaterialSizeId?: string | null;
    qty: string;
    uom: string;
    expectedDate: string;
    status: 'CONFIRMED' | 'EXPECTED' | 'DRAFT' | 'CANCELLED' | 'ON_HOLD';
  }>;
  notes?: string | null;
  idempotencyKey?: string | null;
}

export interface RecalculateMrpPlanInput {
  horizonStartDate?: string | null;
  horizonEndDate?: string | null;
  includeActiveWorkOrders?: boolean;
  includeSafetyStock?: boolean;
  maxBomDepth?: number;
  selectedSalesOrderIds?: string[];
  selectedWorkOrderIds?: string[];
  itemMappings?: Array<{
    salesOrderItemId: string;
    partId: string;
  }>;
  manualIncomingSupplies?: CreateMrpPlanInput['manualIncomingSupplies'];
  reason?: string | null;
  idempotencyKey?: string | null;
}

export interface MrpListPlansParams {
  page: number;
  limit: number;
  search?: string;
  status?: MrpPlanStatus;
}

export interface MrpListShortagesParams {
  page: number;
  limit: number;
  search?: string;
  status?: MrpShortageStatus;
  planId?: string;
  onlyLatestRuns?: boolean;
}

export interface MrpEngineDemandInput {
  key: string;
  sourceType: MrpDemandSourceType;
  salesOrderId: string | null;
  salesOrderItemId: string | null;
  workOrderId: string | null;
  partId: string | null;
  bomRevisionId: string | null;
  sourceReference: string;
  partNumber: string;
  partName: string;
  originalQty: string;
  fulfilledOrCompletedQty: string;
  committedWoQty: string;
  netDemandQty: string;
  uom: string;
  requiredByDate: string | null;
  mappingStatus: 'RESOLVED' | 'UNMAPPED_PART' | 'MISSING_ACTIVE_BOM';
}

export interface MrpEngineBomLine {
  bomId: string;
  bomRevisionId: string;
  bomLineId: string;
  componentType: 'PART' | 'RAW_MATERIAL_SIZE';
  componentPartId: string | null;
  componentPartNumber: string | null;
  componentPartDescription: string | null;
  componentPartItemType: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  rawMaterialGrade: string | null;
  rawMaterialSizeLabel: string | null;
  quantityPerParent: string;
  uom: string;
  scrapPct: string;
  makeBuy: 'MAKE' | 'BUY';
}

export interface MrpEngineBomRevision {
  bomId: string;
  bomNumber: string;
  revisionId: string;
  revisionNumber: number;
  parentPartId: string;
  status: string;
  effectiveFrom: string | null;
  lines: MrpEngineBomLine[];
}

export interface MrpEngineInventoryItem {
  itemConfigId: string;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  itemKey: string;
  partId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  baseUom: string;
  safetyStockQty: string | null;
  isActive: boolean;
  uomConversions: Array<{
    fromUom: string;
    toBaseFactor: string;
    isActive: boolean;
  }>;
}

export interface MrpEngineInventoryLot {
  id: string;
  itemConfigId: string;
  itemKey: string;
  lotNumber: string;
  qualityStatus: 'PENDING_QC' | 'PARTIALLY_ACCEPTED' | 'ACCEPTED' | 'QUARANTINED' | 'REJECTED';
  hasQcHold: boolean;
  hasExpiryHold: boolean;
  availableQty: string;
  reservedQty: string;
  quarantinedQty: string;
  rejectedQty: string;
  uom: string;
  expiryDate: string | null;
}

export interface MrpEngineManualSupplyInput {
  sourceKey: string;
  sourceReference: string;
  itemKey: string;
  itemConfigId: string | null;
  qty: string;
  uom: string;
  expectedDate: string;
  status: 'CONFIRMED' | 'EXPECTED' | 'DRAFT' | 'CANCELLED' | 'ON_HOLD';
}

export interface MrpEngineWorkOrderIssuedMap {
  [workOrderIdAndItemKey: string]: string;
}

export interface MrpComputedExplosionLine {
  demandKey: string;
  level: number;
  parentPartId: string;
  componentType: 'PART' | 'RAW_MATERIAL_SIZE';
  componentPartId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  itemKey: string;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
  bomId: string;
  bomRevisionId: string;
  bomLineId: string;
  makeBuy: 'MAKE' | 'BUY';
  qtyPerParent: string;
  scrapPct: string;
  netQty: string;
  scrapQty: string;
  grossQty: string;
  bomUom: string;
  baseUom: string;
  uomConversionFactor: string;
  baseGrossQty: string;
  requiredByDate: string | null;
  pathSnapshot: string;
  isLeafRequirement: boolean;
}

export interface MrpComputedSupplySnapshot {
  itemKey: string;
  itemConfigId: string | null;
  sourceType: MrpSupplySourceType;
  sourceKey: string;
  sourceReference: string;
  qty: string;
  uom: string;
  expectedDate: string | null;
  isEligible: boolean;
  exclusionReason: string | null;
}

export interface MrpComputedRequirement {
  itemConfigId: string | null;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  itemKey: string;
  partId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
  baseUom: string;
  grossRequirementQty: string;
  eligibleAvailableQty: string;
  reservedQty: string;
  quarantinedQty: string;
  rejectedQty: string;
  expiredQty: string;
  eligibleIncomingQty: string;
  safetyStockQty: string;
  netRequirementQty: string;
  shortageQty: string;
  recommendedProcurementQty: string;
  safetyStockShortfallQty: string;
  earliestRequiredDate: string | null;
  earliestExpectedIncomingDate: string | null;
  demandCount: number;
  explosionLineCount: number;
  isInventoryConfigured: boolean;
  sourceTraces: MrpShortageSourceTrace[];
}

export interface MrpRunComputationResult {
  status: MrpPlanStatus;
  summary: MrpRunSummarySnapshot;
  warnings: MrpWarningItem[];
  explosionLines: MrpComputedExplosionLine[];
  supplySnapshots: MrpComputedSupplySnapshot[];
  requirements: MrpComputedRequirement[];
}

export interface MrpRunComparisonItemDiff {
  itemKey: string;
  itemCode: string;
  itemName: string;
  baseUom: string;
  previousGrossQty: string;
  currentGrossQty: string;
  grossDeltaQty: string;
  previousShortageQty: string;
  currentShortageQty: string;
  shortageDeltaQty: string;
  previousRequiredDate: string | null;
  currentRequiredDate: string | null;
  changeType: 'NEW_SHORTAGE' | 'RESOLVED_SHORTAGE' | 'QUANTITY_CHANGED' | 'DATE_CHANGED' | 'UNCHANGED';
}

export interface MrpRunComparisonResult {
  planId: string;
  fromRunId: string;
  fromRunNumber: number;
  toRunId: string;
  toRunNumber: number;
  newShortageCount: number;
  resolvedShortageCount: number;
  changedQuantityCount: number;
  changedDateCount: number;
  items: MrpRunComparisonItemDiff[];
}

export type { MrpRunInputSnapshot, MrpRunSummarySnapshot, MrpShortageSourceTrace, MrpWarningItem };
