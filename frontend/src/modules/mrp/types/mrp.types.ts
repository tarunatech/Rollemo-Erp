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

export interface MrpWarningItem {
  code: string;
  severity: 'WARNING' | 'INFO';
  message: string;
  sourceReference?: string | null;
  partId?: string | null;
  itemKey?: string | null;
}

export interface MrpRunSummarySnapshot {
  demandLineCount: number;
  salesOrderDemandCount: number;
  workOrderDemandCount: number;
  explosionLineCount: number;
  requirementItemCount: number;
  shortageItemCount: number;
  warningCount: number;
  totalGrossQtySum: string;
  totalShortageQtySum: string;
  unmappedDemandCount: number;
  missingBomCount: number;
  procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED';
  materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED';
}

export interface MrpPlanRun {
  id: string;
  planId: string;
  runNumber: number;
  previousRunId: string | null;
  asOfDate: string;
  timezone: string;
  status: MrpPlanStatus;
  summaryJson: MrpRunSummarySnapshot;
  warningsJson: MrpWarningItem[];
  recalculationReason: string | null;
  executedBy: string | null;
  executedAt: string;
}

export interface MrpPlan {
  id: string;
  planNumber: string;
  planName: string;
  status: MrpPlanStatus;
  currentRunNumber: number;
  latestRunId: string | null;
  horizonStartDate: string | null;
  horizonEndDate: string | null;
  includeActiveWorkOrders: boolean;
  includeSafetyStock: boolean;
  maxBomDepth: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  latestRun?: MrpPlanRun | null;
}

export interface MrpPlanDemand {
  id: string;
  sourceType: MrpDemandSourceType;
  salesOrderId: string | null;
  salesOrderItemId: string | null;
  workOrderId: string | null;
  partId: string | null;
  sourceReference: string;
  partNumberSnapshot: string;
  partNameSnapshot: string;
  originalQty: string;
  fulfilledOrCompletedQty: string;
  committedWoQty: string;
  netDemandQty: string;
  uom: string;
  requiredByDate: string | null;
  mappingStatus: string;
}

export interface MrpBomExplosionLine {
  id: string;
  level: number;
  componentType: 'PART' | 'RAW_MATERIAL_SIZE';
  itemKey: string;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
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

export interface MrpSupplySnapshot {
  id: string;
  itemKey: string;
  sourceType: MrpSupplySourceType;
  sourceKey: string;
  sourceReference: string;
  qty: string;
  uom: string;
  expectedDate: string | null;
  isEligible: boolean;
  exclusionReason: string | null;
}

export interface MrpRequirement {
  id: string;
  itemConfigId: string | null;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  itemKey: string;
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
}

export interface MrpShortageSourceTrace {
  sourceType: MrpDemandSourceType;
  sourceReference: string;
  parentPartNumber: string;
  requiredByDate: string | null;
  contributionQty: string;
}

export interface MrpShortage {
  id: string;
  planId: string;
  planRunId: string;
  requirementId: string;
  itemKey: string;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
  baseUom: string;
  requiredQty: string;
  eligibleAvailableQty: string;
  allocatedQty: string;
  expectedIncomingQty: string;
  shortageQty: string;
  requiredByDate: string | null;
  sourceSummaryJson: MrpShortageSourceTrace[];
  status: MrpShortageStatus;
  materialRequestIntegrationStatus: string;
  materialRequestRef: string | null;
  acknowledgedBy: string | null;
  acknowledgedAt: string | null;
  acknowledgementNotes: string | null;
  planNumber?: string;
  planName?: string;
}

export interface MrpDashboardData {
  todayIso: string;
  activePlansCount: number;
  totalRequirementsCount: number;
  totalShortageItems: number;
  upcomingRequiredCount: number;
  latestRunStatus: MrpPlanStatus | null;
  recentPlans: MrpPlan[];
  upcomingShortages: MrpShortage[];
  integrationStatus: {
    salesOrders: string;
    itemMaster: string;
    bom: string;
    workOrders: string;
    inventory: string;
    materialRequests: string;
    purchaseOrders: string;
  };
}

export interface MrpLookupsData {
  eligibleSalesOrders: Array<{
    id: string;
    salesOrderNumber: string;
    customerNameSnapshot: string;
    status: string;
    requestedDeliveryDate: string | null;
    committedDeliveryDate: string | null;
  }>;
  activeWorkOrders: Array<{
    id: string;
    workOrderNumber: string;
    partId: string;
    partNumberSnapshot: string;
    partNameSnapshot: string;
    plannedQty: string;
    completedGoodQty: string;
    status: string;
    plannedDueDate: string | null;
  }>;
  parts: Array<{
    id: string;
    partNumber: string;
    partDescription: string;
    uom: string;
  }>;
  rawMaterialSizes: Array<{
    sizeId: string;
    rawMaterialId: string;
    materialGrade: string;
    sizeLabel: string;
  }>;
}

export interface MrpPlanDetailResponse {
  plan: MrpPlan;
  runs: MrpPlanRun[];
  run: MrpPlanRun;
  demands: MrpPlanDemand[];
  explosionLines: MrpBomExplosionLine[];
  supplySnapshots: MrpSupplySnapshot[];
  requirements: MrpRequirement[];
  shortages: MrpShortage[];
  idempotentHit?: boolean;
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

export interface CreateMrpPlanPayload {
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

export interface RecalculateMrpPlanPayload {
  horizonStartDate?: string | null;
  horizonEndDate?: string | null;
  includeActiveWorkOrders?: boolean;
  includeSafetyStock?: boolean;
  maxBomDepth?: number;
  reason?: string | null;
  idempotencyKey?: string | null;
}
