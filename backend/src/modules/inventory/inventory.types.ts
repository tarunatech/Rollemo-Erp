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

export type ReceiptStatus = 'POSTED' | 'PARTIALLY_REVERSED' | 'REVERSED';

export type LotQcStatus =
  | 'PENDING_QC'
  | 'PARTIALLY_ACCEPTED'
  | 'ACCEPTED'
  | 'QUARANTINED'
  | 'REJECTED';

export type QcAppAction =
  | 'INITIAL_INSPECTION_DISPOSITION'
  | 'REINSPECTION_HOLD'
  | 'REINSPECTION_RELEASE'
  | 'FG_ELIGIBILITY_RECEIPT';

export type ReservationSourceType =
  | 'WORK_ORDER'
  | 'SALES_ORDER'
  | 'MATERIAL_REQUEST'
  | 'MANUAL';

export type ReservationStatus =
  | 'ACTIVE'
  | 'PARTIALLY_CONSUMED'
  | 'CONSUMED'
  | 'RELEASED'
  | 'CANCELLED';

export type IssueType = 'FIFO_GENERAL' | 'RESERVATION_CONSUMPTION' | 'WORK_ORDER_ISSUE';
export type IssueStatus = 'POSTED' | 'PARTIALLY_REVERSED' | 'REVERSED';
export type ReturnStatus = 'POSTED' | 'PARTIALLY_REVERSED' | 'REVERSED';
export type AdjustmentType = 'INCREASE' | 'DECREASE' | 'SCRAP_WRITE_OFF';
export type AdjustmentStatus = 'POSTED' | 'REVERSED';

export type StockBucket =
  | 'AVAILABLE'
  | 'RESERVED'
  | 'QUARANTINED'
  | 'CONSUMED'
  | 'REJECTED'
  | 'SUPPLIER_RETURNED'
  | 'RECEIPT_REVERSED'
  | 'RETURN_REVERSED';

export type LedgerMovementType =
  | 'OPENING_RECEIPT'
  | 'MANUAL_RECEIPT'
  | 'PURCHASE_GRN_RECEIPT'
  | 'FG_RECEIPT'
  | 'SUBCONTRACT_RETURN_RECEIPT'
  | 'RECEIPT_REVERSAL'
  | 'QC_PARTIAL_ACCEPT'
  | 'QC_ACCEPT_RELEASE'
  | 'QC_QUARANTINE_HOLD'
  | 'QC_REJECT_SCRAP'
  | 'SUPPLIER_RETURN'
  | 'RESERVE'
  | 'RESERVATION_RELEASE'
  | 'RESERVATION_RELEASE_QUARANTINED'
  | 'FIFO_ISSUE'
  | 'WORK_ORDER_ISSUE'
  | 'RESERVATION_CONSUMPTION'
  | 'ISSUE_REVERSAL'
  | 'SHOP_FLOOR_RETURN'
  | 'SHOP_FLOOR_RETURN_REVERSAL'
  | 'ADJUSTMENT_IN'
  | 'ADJUSTMENT_OUT'
  | 'SCRAP_WRITE_OFF'
  | 'ADJUSTMENT_REVERSAL';

export interface LotQuantitySnapshot {
  lotNumber: string;
  qualityStatus: LotQcStatus;
  uom: string;
  unitCostInr: string | null;
  availableQty: string;
  reservedQty: string;
  quarantinedQty: string;
  consumedQty: string;
  rejectedQty: string;
  supplierReturnedQty: string;
  receiptReversedQty: string;
  returnReversedQty: string;
  receivedQty: string;
  returnedQty: string;
  adjustedNetQty: string;
  onHandQty: string;
}

export interface InventoryActorContext {
  userId: string;
  organizationId?: string | null;
  roleCodes: string[];
  permissions: string[];
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ItemConfigListItem {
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

export interface UomConversionView {
  id: string;
  itemConfigId: string;
  fromUom: string;
  toBaseFactor: string;
  isActive: boolean;
  isUsedInReceipts: boolean;
  createdAt: string;
}

export interface LotView {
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
  lowStockItems: ItemConfigListItem[];
  recentReceipts: Array<{
    id: string;
    receiptNumber: string;
    receiptType: ReceiptType;
    status: ReceiptStatus;
    vendorName: string | null;
    receivedAt: string;
    lineCount: number;
  }>;
  recentIssues: Array<{
    id: string;
    issueNumber: string;
    issueType: IssueType;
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
    adjustmentType: AdjustmentType;
    status: AdjustmentStatus;
    lotNumber: string;
    itemCode: string;
    qty: string;
    uom: string;
    reasonCode: string;
    adjustedAt: string;
  }>;
}
