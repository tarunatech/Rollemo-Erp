export type PurchaseOrderSourceType = 'MANUAL' | 'MATERIAL_REQUEST';

export type PurchaseOrderStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'REJECTED'
  | 'PARTIALLY_RECEIVED'
  | 'FULLY_RECEIVED'
  | 'CLOSED'
  | 'CANCELLED';

export type PurchaseOrderLineStatus =
  | 'OPEN'
  | 'PARTIALLY_RECEIVED'
  | 'FULLY_RECEIVED'
  | 'CANCELLED';

export type GrnStatus =
  | 'QC_PENDING'
  | 'PARTIALLY_ACCEPTED'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'REVERSED';

export type GrnQcStatus = 'PENDING_QC' | 'PARTIALLY_ACCEPTED' | 'ACCEPTED' | 'REJECTED';

export interface PurchaseOrder {
  id: string;
  poNumber: string;
  sourceType: PurchaseOrderSourceType;
  status: PurchaseOrderStatus;
  revisionNumber: number;
  vendorId: string;
  vendorCodeSnapshot: string;
  vendorNameSnapshot: string;
  vendorGstinSnapshot: string | null;
  paymentTermsSnapshot: string | null;
  creditPeriodDaysSnapshot: number;
  currencyCode: string;
  materialRequestId: string | null;
  orderDate: string;
  expectedDeliveryDate: string | null;
  deliveryAddress: string | null;
  subtotalAmount: string;
  discountAmount: string;
  taxableAmount: string;
  taxAmount: string;
  otherChargesAmount: string;
  grandTotalAmount: string;
  notes: string | null;
  remarks: string | null;
  submittedAt: string | null;
  approvedAt: string | null;
  approvalNotes: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  closedAt: string | null;
  closureReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface PurchaseOrderLine {
  id: string;
  lineNumber: number;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  itemConfigId: string | null;
  partId: string | null;
  rawMaterialId: string | null;
  rawMaterialSizeId: string | null;
  itemKey: string;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
  uom: string;
  materialRequestId: string | null;
  materialRequestLineId: string | null;
  orderedQty: string;
  receivedQty: string;
  cancelledQty: string;
  unitPrice: string;
  discountPct: string;
  taxPct: string;
  lineSubtotal: string;
  lineDiscount: string;
  lineTaxable: string;
  lineTax: string;
  lineTotal: string;
  requiresIncomingQc: boolean;
  expectedDeliveryDate: string | null;
  lineStatus: PurchaseOrderLineStatus;
  remarks: string | null;
}

export interface PurchaseOrderHistoryItem {
  id: string;
  action: string;
  fromStatus: PurchaseOrderStatus | null;
  toStatus: PurchaseOrderStatus;
  actorUserId: string;
  notes: string | null;
  createdAt: string;
}

export interface GoodsReceiptNote {
  id: string;
  grnNumber: string;
  purchaseOrderId: string;
  vendorId: string;
  vendorCodeSnapshot: string;
  vendorNameSnapshot: string;
  status: GrnStatus;
  qcOverallStatus: GrnQcStatus;
  receivedDate: string;
  challanNumber: string | null;
  challanDate: string | null;
  vehicleNumber: string | null;
  supplierInvoiceNumber: string | null;
  supplierInvoiceDate: string | null;
  inventoryReceiptId: string | null;
  notes: string | null;
  reversedAt: string | null;
  reversalReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface GoodsReceiptNoteLine {
  id: string;
  lineNumber: number;
  purchaseOrderLineId: string;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  itemKey: string;
  itemCodeSnapshot: string;
  itemNameSnapshot: string;
  uom: string;
  receivedQty: string;
  acceptedQty: string;
  rejectedQty: string;
  quarantinedQty: string;
  unitCostSnapshot: string;
  supplierBatchNumber: string | null;
  heatNumber: string | null;
  storageBinRef: string | null;
  expiryDate: string | null;
  qcStatus: GrnQcStatus;
  qcInspectionId: string | null;
  inventoryReceiptLineId: string | null;
  inventoryLotId: string | null;
  remarks: string | null;
}

export interface ProcurementDashboardData {
  totalPurchaseOrders: number;
  draftPoCount: number;
  submittedPoCount: number;
  approvedPoCount: number;
  partiallyReceivedPoCount: number;
  fullyReceivedPoCount: number;
  totalGrns: number;
  qcPendingGrnCount: number;
  acceptedGrnCount: number;
  recentPurchaseOrders: PurchaseOrder[];
  recentGrns: GoodsReceiptNote[];
  avlIntegrationStatus: string;
}

export interface ProcurementLookupsData {
  vendors: Array<{
    id: string;
    vendorCode: string;
    displayName: string;
    gstin: string | null;
    paymentTerms: string | null;
    creditPeriodDays: number;
    defaultCurrency: string;
  }>;
  parts: Array<{
    id: string;
    partNumber: string;
    partDescription: string;
    uom: string;
    itemConfigId: string | null;
  }>;
  rawMaterialSizes: Array<{
    rawMaterialSizeId: string;
    rawMaterialId: string;
    materialGrade: string;
    sizeLabel: string;
    uom: string;
    itemConfigId: string | null;
  }>;
  approvedMaterialRequests: Array<{
    id: string;
    requestNumber: string;
    status: string;
    requestingDepartment: string;
    requiredByDate: string;
    lines: Array<{
      id: string;
      lineNumber: number;
      itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
      partId: string | null;
      rawMaterialId: string | null;
      rawMaterialSizeId: string | null;
      itemCodeSnapshot: string;
      itemNameSnapshot: string;
      uom: string;
      approvedQty: string;
    }>;
  }>;
  qcIntegrationStatus: string;
  avlIntegrationStatus: string;
}

export interface PurchaseOrderDetailResponse {
  purchaseOrder: PurchaseOrder;
  lines: PurchaseOrderLine[];
  history: PurchaseOrderHistoryItem[];
  grns: GoodsReceiptNote[];
}

export interface GrnDetailResponse {
  grn: GoodsReceiptNote;
  lines: GoodsReceiptNoteLine[];
  purchaseOrder: {
    id: string;
    poNumber: string;
    status: PurchaseOrderStatus;
    vendorNameSnapshot: string;
  } | null;
}

export interface CreatePurchaseOrderPayload {
  sourceType?: PurchaseOrderSourceType;
  vendorId: string;
  materialRequestId?: string | null;
  orderDate: string;
  expectedDeliveryDate?: string | null;
  deliveryAddress?: string | null;
  otherChargesAmount?: string;
  notes?: string | null;
  remarks?: string | null;
  lines: Array<{
    itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
    partId?: string | null;
    rawMaterialId?: string | null;
    rawMaterialSizeId?: string | null;
    materialRequestId?: string | null;
    materialRequestLineId?: string | null;
    orderedQty: string;
    uom: string;
    unitPrice: string;
    discountPct?: string;
    taxPct?: string;
    requiresIncomingQc?: boolean;
  }>;
}

export interface CreateGrnPayload {
  purchaseOrderId: string;
  receivedDate: string;
  challanNumber?: string | null;
  vehicleNumber?: string | null;
  supplierInvoiceNumber?: string | null;
  notes?: string | null;
  lines: Array<{
    purchaseOrderLineId: string;
    receivedQty: string;
    supplierBatchNumber?: string | null;
    heatNumber?: string | null;
    storageBinRef?: string | null;
  }>;
}
