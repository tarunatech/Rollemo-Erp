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

export interface ProcurementActorContext {
  userId: string;
  organizationId?: string | null;
  roleCodes: string[];
  permissions: string[];
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface PurchaseOrderLineInput {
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
  expectedDeliveryDate?: string | null;
  remarks?: string | null;
}

export interface CreatePurchaseOrderInput {
  sourceType?: PurchaseOrderSourceType;
  vendorId: string;
  materialRequestId?: string | null;
  orderDate: string;
  expectedDeliveryDate?: string | null;
  deliveryAddress?: string | null;
  otherChargesAmount?: string;
  notes?: string | null;
  remarks?: string | null;
  lines: PurchaseOrderLineInput[];
  idempotencyKey?: string | null;
}

export interface UpdatePurchaseOrderInput {
  expectedDeliveryDate?: string | null;
  deliveryAddress?: string | null;
  otherChargesAmount?: string;
  notes?: string | null;
  remarks?: string | null;
  lines?: PurchaseOrderLineInput[];
}

export interface ListPurchaseOrdersParams {
  page: number;
  limit: number;
  search?: string;
  status?: PurchaseOrderStatus;
  vendorId?: string;
  sourceType?: PurchaseOrderSourceType;
}

export interface CreateGrnLineInput {
  purchaseOrderLineId: string;
  receivedQty: string;
  supplierBatchNumber?: string | null;
  heatNumber?: string | null;
  storageBinRef?: string | null;
  expiryDate?: string | null;
  remarks?: string | null;
}

export interface CreateGrnInput {
  purchaseOrderId: string;
  receivedDate: string;
  challanNumber?: string | null;
  challanDate?: string | null;
  vehicleNumber?: string | null;
  supplierInvoiceNumber?: string | null;
  supplierInvoiceDate?: string | null;
  notes?: string | null;
  lines: CreateGrnLineInput[];
  idempotencyKey?: string | null;
}

export interface RecordGrnQcResultInput {
  lines: Array<{
    grnLineId: string;
    acceptedQty: string;
    rejectedQty: string;
    quarantinedQty?: string;
    qcInspectionId?: string | null;
    remarks?: string | null;
  }>;
  notes?: string | null;
}

export interface ListGrnsParams {
  page: number;
  limit: number;
  search?: string;
  status?: GrnStatus;
  purchaseOrderId?: string;
}
