import type {
  QuotationDiscountType,
  QuotationGstSupplyType,
  QuotationTaxRegime,
  QuotationTaxTreatment,
  QuotationTermCategory,
} from '@/modules/quotations/types/quotations.types';

export type SalesOrderStatus =
  | 'DRAFT'
  | 'PENDING_APPROVAL'
  | 'CONFIRMED'
  | 'ON_HOLD'
  | 'PARTIALLY_COMPLETED'
  | 'COMPLETED'
  | 'CANCELLED';

export type SalesOrderScheduleStatus =
  | 'PENDING'
  | 'COMMITTED'
  | 'PARTIALLY_DISPATCHED'
  | 'DISPATCHED'
  | 'CANCELLED';

export type EditableScheduleStatus = 'PENDING' | 'COMMITTED' | 'CANCELLED';

export type SalesOrderAmendmentStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type SalesOrderDocumentKind =
  | 'CUSTOMER_PO'
  | 'SO_CONFIRMATION_PDF'
  | 'AMENDMENT_DOC'
  | 'COMMERCIAL_ANNEXURE';

export type UploadableSalesOrderDocumentKind =
  | 'CUSTOMER_PO'
  | 'AMENDMENT_DOC'
  | 'COMMERCIAL_ANNEXURE';

export type SalesOrderPreHoldStatus = 'CONFIRMED' | 'PARTIALLY_COMPLETED';

export interface SalesOrderAddressSnapshot {
  address?: string | null;
  addressLine?: string | null;
  city?: string | null;
  state?: string | null;
  country?: string | null;
  postalCode?: string | null;
}

export interface SalesOrderHeaderRecord {
  id: string;
  organizationId: string;
  customerId: string;
  contactId: string | null;
  quotationId: string;
  primaryRfqId: string | null;
  salesOrderNumber: string;
  currentRevisionNumber: number;
  displayNumber: string;
  status: SalesOrderStatus;
  preHoldStatus: SalesOrderPreHoldStatus | null;
  customerPoNumber: string | null;
  customerPoDate: string | null;
  customerReference: string | null;
  customerInstructions: string | null;
  commercialReference: string | null;
  orderDate: string;
  requestedDeliveryDate: string | null;
  committedDeliveryDate: string | null;
  quotationNumberSnapshot: string;
  quotationRevisionSnapshot: number;
  quotationDisplayNumberSnapshot: string;
  quotationCalculationHashSnapshot: string;
  customerNameSnapshot: string;
  customerGstinSnapshot: string | null;
  customerStateSnapshot: string | null;
  customerCountrySnapshot: string | null;
  billingAddressSnapshot: SalesOrderAddressSnapshot | null;
  shippingAddressSnapshot: SalesOrderAddressSnapshot | null;
  contactNameSnapshot: string | null;
  contactEmailSnapshot: string | null;
  contactPhoneSnapshot: string | null;
  issuerLegalNameSnapshot: string;
  issuerGstinSnapshot: string | null;
  issuerStateSnapshot: string | null;
  issuerCountrySnapshot: string | null;
  issuerAddressSnapshot: SalesOrderAddressSnapshot | null;
  currencyCode: string;
  exchangeRateToInr: string;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  placeOfSupplyState: string | null;
  headerDiscountType: QuotationDiscountType;
  headerDiscountValue: string;
  roundingStep: string;
  paymentTermsSnapshot: string | null;
  deliveryTermsSnapshot: string | null;
  linesSubtotal: string;
  oneTimeToolingSubtotal: string;
  oneTimeChargesSubtotal: string;
  discountTotal: string;
  taxableSubtotal: string;
  cgstTotal: string;
  sgstTotal: string;
  igstTotal: string;
  taxTotal: string;
  roundingAdjustment: string;
  grandTotal: string;
  calculationHash: string;
  createdBy: string | null;
  updatedBy: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  approvedBy: string | null;
  approvedAt: string | null;
  approvalNotes: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  confirmedBy: string | null;
  confirmedAt: string | null;
  holdBy: string | null;
  holdAt: string | null;
  holdReason: string | null;
  cancelledBy: string | null;
  cancelledAt: string | null;
  cancellationReason: string | null;
  completedAt: string | null;
  internalNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderItemChargeRecord {
  id: string;
  salesOrderId: string;
  salesOrderItemId: string;
  quotationItemChargeId: string;
  chargeOrder: number;
  chargeCategory: 'TOOLING' | 'OTHER';
  description: string;
  amount: string;
  hsnSacCode: string | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  discountEligible: boolean;
  allocatedHeaderDiscount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  chargeTotal: string;
  createdAt: string;
}

export interface SalesOrderDeliveryScheduleRecord {
  id: string;
  salesOrderId: string;
  salesOrderItemId: string;
  scheduleNumber: number;
  scheduledQuantity: string;
  dispatchedQuantity: string;
  requestedDeliveryDate: string;
  committedDeliveryDate: string | null;
  deliveryLocationName: string | null;
  deliveryLocationSnapshot: SalesOrderAddressSnapshot | null;
  status: SalesOrderScheduleStatus;
  remarks: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderItemRecord {
  id: string;
  salesOrderId: string;
  quotationId: string;
  quotationItemId: string;
  rfqId: string;
  rfqItemId: string;
  costingSheetId: string;
  costingQuantityBreakId: string | null;
  dfmReviewId: string;
  drawingRevisionId: string | null;
  lineNumber: number;
  customerPartNumber: string;
  partName: string;
  frozenDescription: string | null;
  drawingReference: string | null;
  drawingRevisionCode: string | null;
  uom: string;
  dfmNumber: string;
  sourceCostingNumber: string;
  sourceCostingVersion: number;
  sourceQuotationQty: string;
  orderedQuantity: string;
  fulfilledQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  oneTimeToolingAmount: string;
  oneTimeChargesAmount: string;
  allocatedHeaderDiscount: string;
  hsnSacCode: string | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  lineTotal: string;
  deliveryCommitmentDate: string | null;
  deliveryCommitmentRef: string | null;
  commercialNotes: string | null;
  createdAt: string;
  updatedAt: string;
  charges: SalesOrderItemChargeRecord[];
  deliverySchedules: SalesOrderDeliveryScheduleRecord[];
}

export interface SalesOrderTermRecord {
  id: string;
  salesOrderId: string;
  clauseOrder: number;
  category: QuotationTermCategory;
  title: string;
  body: string;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderAmendmentProposedChanges {
  customerPoNumber?: string;
  customerPoDate?: string;
  customerReference?: string | null;
  customerInstructions?: string | null;
  commercialReference?: string | null;
  requestedDeliveryDate?: string | null;
  committedDeliveryDate?: string | null;
  items?: Array<{
    salesOrderItemId: string;
    orderedQuantity: string;
    deliveryCommitmentDate?: string | null;
    deliveryCommitmentRef?: string | null;
    commercialNotes?: string | null;
  }>;
  deliverySchedules?: Array<{
    salesOrderItemId: string;
    scheduleId?: string | null;
    scheduleNumber: number;
    scheduledQuantity: string;
    requestedDeliveryDate: string;
    committedDeliveryDate?: string | null;
    deliveryLocationName?: string | null;
    deliveryLocationSnapshot?: SalesOrderAddressSnapshot | null;
    status?: EditableScheduleStatus;
    remarks?: string | null;
  }>;
}

export interface SalesOrderAmendmentRecord {
  id: string;
  salesOrderId: string;
  fromRevisionNumber: number;
  toRevisionNumber: number;
  status: SalesOrderAmendmentStatus;
  amendmentReason: string;
  proposedChangesJson: SalesOrderAmendmentProposedChanges;
  previousGrandTotal: string;
  proposedGrandTotal: string;
  previousCalculationHash: string;
  proposedCalculationHash: string;
  requestedBy: string | null;
  requestedAt: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  reviewNotes: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SalesOrderRevisionRecord {
  id: string;
  salesOrderId: string;
  revisionNumber: number;
  amendmentId: string | null;
  reason: string;
  requestedBy: string | null;
  approvedBy: string | null;
  calculationHash: string;
  grandTotal: string;
  headerSnapshotJson: Record<string, unknown>;
  itemsSnapshotJson: Array<Record<string, unknown>>;
  schedulesSnapshotJson: Array<Record<string, unknown>>;
  termsSnapshotJson: Array<Record<string, unknown>>;
  createdAt: string;
}

export interface SalesOrderStatusHistoryRecord {
  id: string;
  salesOrderId: string;
  fromStatus: SalesOrderStatus | null;
  toStatus: SalesOrderStatus;
  actorUserId: string | null;
  reason: string | null;
  remarks: string | null;
  calculationHash: string | null;
  metadataJson: Record<string, unknown> | null;
  createdAt: string;
}

export interface SalesOrderDocumentRecord {
  id: string;
  salesOrderId: string;
  documentId: string;
  documentKind: SalesOrderDocumentKind;
  revisionNumber: number;
  uploadedAt: string;
  uploadedBy: string | null;
  isOfficialConfirmation: boolean;
  remarks: string | null;
  createdAt: string;
  fileName: string | null;
  mimeType: string | null;
  fileSizeBytes: number | null;
  sha256Checksum: string | null;
  isActive: boolean;
}

export interface SalesOrderDetailRecord {
  header: SalesOrderHeaderRecord;
  items: SalesOrderItemRecord[];
  deliverySchedules: SalesOrderDeliveryScheduleRecord[];
  terms: SalesOrderTermRecord[];
  amendments: SalesOrderAmendmentRecord[];
  revisions: SalesOrderRevisionRecord[];
  statusHistory: SalesOrderStatusHistoryRecord[];
  documents: SalesOrderDocumentRecord[];
}

export interface SalesOrderListItemRecord {
  id: string;
  organizationId: string;
  customerId: string;
  quotationId: string;
  salesOrderNumber: string;
  currentRevisionNumber: number;
  displayNumber: string;
  status: SalesOrderStatus;
  customerPoNumber: string | null;
  customerPoDate: string | null;
  customerNameSnapshot: string;
  quotationDisplayNumberSnapshot: string;
  currencyCode: string;
  grandTotal: string;
  orderDate: string;
  requestedDeliveryDate: string | null;
  committedDeliveryDate: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SalesOrderSortBy =
  | 'createdAt'
  | 'updatedAt'
  | 'orderDate'
  | 'salesOrderNumber'
  | 'status'
  | 'grandTotal';

export interface SalesOrderListFilters {
  page?: number;
  limit?: number;
  search?: string;
  customerId?: string;
  quotationId?: string;
  status?: SalesOrderStatus;
  orderDateFrom?: string;
  orderDateTo?: string;
  sortBy?: SalesOrderSortBy;
  sortOrder?: 'asc' | 'desc';
}

export interface DeliveryScheduleCommandPayload {
  scheduleNumber?: number;
  scheduledQuantity: string;
  requestedDeliveryDate: string;
  committedDeliveryDate?: string | null;
  deliveryLocationName?: string | null;
  deliveryLocationSnapshot?: SalesOrderAddressSnapshot | null;
  remarks?: string | null;
}

export interface CreateSalesOrderItemPayload {
  quotationItemId: string;
  orderedQuantity?: string;
  includeOneTimeCharges?: boolean;
  deliveryCommitmentDate?: string | null;
  deliveryCommitmentRef?: string | null;
  commercialNotes?: string | null;
  deliverySchedules?: DeliveryScheduleCommandPayload[];
}

export interface CreateSalesOrderPayload {
  customerId: string;
  quotationId: string;
  expectedQuotationRevision?: number;
  expectedQuotationCalculationHash?: string;
  contactId?: string | null;
  orderDate?: string;
  requestedDeliveryDate?: string | null;
  committedDeliveryDate?: string | null;
  customerPoNumber?: string;
  customerPoDate?: string | null;
  customerReference?: string | null;
  customerInstructions?: string | null;
  commercialReference?: string | null;
  internalNotes?: string | null;
  shippingAddressSnapshot?: SalesOrderAddressSnapshot | null;
  items?: CreateSalesOrderItemPayload[];
}

export interface UpdateDraftSalesOrderItemPayload {
  salesOrderItemId: string;
  orderedQuantity?: string;
  deliveryCommitmentDate?: string | null;
  deliveryCommitmentRef?: string | null;
  commercialNotes?: string | null;
}

export interface UpdateDraftSalesOrderPayload {
  contactId?: string | null;
  orderDate?: string;
  requestedDeliveryDate?: string | null;
  committedDeliveryDate?: string | null;
  customerPoNumber?: string | null;
  customerPoDate?: string | null;
  customerReference?: string | null;
  customerInstructions?: string | null;
  commercialReference?: string | null;
  internalNotes?: string | null;
  shippingAddressSnapshot?: SalesOrderAddressSnapshot | null;
  items?: UpdateDraftSalesOrderItemPayload[];
}

export interface UpsertItemDeliveryScheduleRowPayload {
  scheduleId?: string;
  scheduleNumber: number;
  scheduledQuantity: string;
  requestedDeliveryDate: string;
  committedDeliveryDate?: string | null;
  deliveryLocationName?: string | null;
  deliveryLocationSnapshot?: SalesOrderAddressSnapshot | null;
  status?: EditableScheduleStatus;
  remarks?: string | null;
}

export interface UpsertItemDeliverySchedulesPayload {
  schedules: UpsertItemDeliveryScheduleRowPayload[];
}

export interface RequestAmendmentPayload {
  amendmentReason: string;
  customerPoNumber?: string;
  customerPoDate?: string;
  customerReference?: string | null;
  customerInstructions?: string | null;
  commercialReference?: string | null;
  requestedDeliveryDate?: string | null;
  committedDeliveryDate?: string | null;
  items?: Array<{
    salesOrderItemId: string;
    orderedQuantity: string;
    deliveryCommitmentDate?: string | null;
    deliveryCommitmentRef?: string | null;
    commercialNotes?: string | null;
  }>;
  deliverySchedules?: Array<{
    salesOrderItemId: string;
    scheduleId?: string | null;
    scheduleNumber: number;
    scheduledQuantity: string;
    requestedDeliveryDate: string;
    committedDeliveryDate?: string | null;
    deliveryLocationName?: string | null;
    deliveryLocationSnapshot?: SalesOrderAddressSnapshot | null;
    status?: EditableScheduleStatus;
    remarks?: string | null;
  }>;
}
