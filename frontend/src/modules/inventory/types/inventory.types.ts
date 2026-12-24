export type InventoryItemKind = 'PART' | 'RAW_MATERIAL_SIZE';
export type StockStage =
  | 'RAW_MATERIAL'
  | 'BOUGHT_OUT'
  | 'WIP_COMPONENT'
  | 'FINISHED_GOOD'
  | 'TOOLING_SPARE';

export type ReceiptType =
  | 'OPENING_BALANCE'
  | 'MANUAL_RECEIPT'
  | 'PURCHASE_GRN_REF'
  | 'PRODUCTION_FG_RECEIPT'
  | 'SUBCONTRACT_RETURN_REF';

export type LotQcStatus =
  | 'PENDING_QC'
  | 'PARTIALLY_ACCEPTED'
  | 'ACCEPTED'
  | 'QUARANTINED'
  | 'REJECTED';

export interface InventoryItemConfig {
  id: string;
  organizationId: string;
  itemKind: InventoryItemKind;
  partId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  itemKey: string;
  itemCode: string;
  itemName: string;
  partItemType: string | null;
  baseUom: string;
  allowFractionalQty: boolean;
  isInventoryManaged: boolean;
  requiresQcOnReceipt: boolean;
  reorderPointQty: string | null;
  safetyStockQty: string | null;
  defaultStorageBin: string | null;
  isActive: boolean;
  availableQty: string;
  reservedQty: string;
  quarantinedQty: string;
  physicalOnHandQty: string;
  expiredOnHandQty: string;
  activeLotCount: number;
  belowReorderPoint: boolean;
  totalValuationInr: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface InventoryLot {
  id: string;
  organizationId: string;
  itemConfigId: string;
  itemCode: string;
  itemName: string;
  itemKind: InventoryItemKind;
  receiptId: string | null;
  receiptNumber: string | null;
  lotNumber: string;
  stockStage: StockStage;
  vendorId: string | null;
  vendorName: string | null;
  supplierBatchNumber: string | null;
  heatNumber: string | null;
  millCertificateDocId: string | null;
  latestInspectionId: string | null;
  hasQcHold: boolean;
  hasExpiryHold: boolean;
  isExpiredByDate: boolean;
  qualityStatus: LotQcStatus;
  uom: string;
  unitCostInr: string | null;
  availableValuationInr: string | null;
  onHandValuationInr: string | null;
  receivedQty: string;
  availableQty: string;
  reservedQty: string;
  consumedQty: string;
  quarantinedQty: string;
  rejectedQty: string;
  supplierReturnedQty: string;
  receiptReversedQty: string;
  returnReversedQty: string;
  returnedQty: string;
  adjustedNetQty: string;
  physicalOnHandQty: string;
  storageBinRef: string | null;
  receivedAt: string;
  expiryDate: string | null;
  notes: string | null;
}

export interface InventoryDashboardSummary {
  totalConfiguredItems: number;
  activeConfiguredItems: number;
  availableStockQty: string;
  reservedStockQty: string;
  quarantinedStockQty: string;
  expiredOnHandQty: string;
  lowStockAlertCount: number;
  totalValuationInr: string | null;
  canViewValuation: boolean;
  lowStockItems: InventoryItemConfig[];
  recentReceipts: Array<{
    id: string;
    receiptNumber: string;
    receiptType: ReceiptType;
    status: string;
    vendorName: string | null;
    receivedAt: string;
    lineCount: number;
  }>;
  recentIssues: Array<{
    id: string;
    issueNumber: string;
    issueType: string;
    itemCode: string;
    itemName: string;
    issuedQty: string;
    uom: string;
    totalCostInr: string | null;
    issuedAt: string;
  }>;
  recentAdjustments: Array<{
    id: string;
    adjustmentNumber: string;
    adjustmentType: string;
    status: string;
    lotNumber: string;
    itemCode: string;
    qty: string;
    uom: string;
    reasonCode: string;
    adjustedAt: string;
  }>;
}

export interface InventoryLookups {
  parts: Array<{
    id: string;
    partNumber: string;
    partDescription: string;
    itemType: string;
    uom: string;
  }>;
  rawMaterialSizes: Array<{
    sizeId: string;
    rawMaterialId: string;
    materialGrade: string;
    materialNumber: string | null;
    sizeLabel: string;
  }>;
  vendors: Array<{
    id: string;
    vendorCode: string;
    vendorName: string;
  }>;
  workOrders: Array<{
    id: string;
    workOrderNumber: string;
    partNumberSnapshot: string;
    partNameSnapshot: string;
    plannedQty: string;
    status: string;
  }>;
  salesOrders: Array<{
    id: string;
    salesOrderNumber: string;
    customerNameSnapshot: string;
    status: string;
  }>;
  qualityInspections: Array<{
    id: string;
    inspectionNumber: string;
    checkpointType: string;
    status: string;
    lotNumber: string | null;
    inspectedQty: string;
    acceptedQty: string;
    reworkQty: string;
    rejectedQty: string;
  }>;
  fgEligibilities: Array<{
    id: string;
    workOrderId: string | null;
    qcWorkOrderId: string;
    partId: string;
    workOrderNumber: string;
    eligibleQty: string;
    dispatchedQty: string;
    status: string;
  }>;
  qualityRejections: Array<{
    id: string;
    sourceType: string;
    vendorId: string | null;
    partId: string | null;
    rejectedQty: string;
    uom: string;
    reasonCode: string;
    disposition: string;
  }>;
  documents: Array<{
    id: string;
    originalFilename: string;
    mimeType: string;
  }>;
}

export interface WorkOrderMaterialRequirement {
  componentType: 'PART' | 'RAW_MATERIAL_SIZE';
  componentId: string;
  componentCode: string;
  componentName: string;
  makeBuy: string;
  bomUom: string;
  bomRequiredQty: string;
  requiredQty: string;
  uomConverted: boolean;
  itemConfigId: string | null;
  baseUom: string | null;
  storeAvailableQty: string;
  woReservedOpenQty: string;
  woNetIssuedQty: string;
  remainingToIssueQty: string;
  remainingToReserveQty: string;
  shortfallQty: string;
  isConfiguredInInventory: boolean;
}
