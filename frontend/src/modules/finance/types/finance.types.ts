export type SalesInvoiceType = 'DOMESTIC_GST' | 'EXPORT_COMMERCIAL';
export type SalesInvoiceStatus = 'DRAFT' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
export type PurchaseInvoiceStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'CANCELLED';

export interface FinanceDashboardDto {
  openReceivableInvoices: number;
  totalReceivablesInr: string;
  openPayableInvoices: number;
  totalPayablesInr: string;
  dispatchIntegrationStatus: string;
  customerPortalIntegrationStatus: string;
}

export interface SalesInvoiceDto {
  id: string;
  invoiceNumber: string;
  invoiceType: SalesInvoiceType;
  exportTaxTreatment: 'LUT_ZERO_RATED' | 'IGST_PAID' | null;
  status: SalesInvoiceStatus;
  customerId: string;
  salesOrderId: string;
  dispatchReference: string | null;
  invoiceDate: string;
  dueDate: string | null;
  currencyCode: string;
  exchangeRateToInr: string;
  placeOfSupplyState: string | null;
  gstSupplyType: 'INTRA_STATE' | 'INTER_STATE' | 'EXPORT';
  customerNameSnapshot: string;
  customerGstinSnapshot: string | null;
  subtotalAmount: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  grandTotal: string;
  paidAmount: string;
  outstandingAmount: string;
  createdAt: string;
}

export interface SalesInvoiceLineDto {
  id: string;
  lineNumber: number;
  salesOrderItemId: string;
  itemDescription: string;
  hsnSacCode: string | null;
  uom: string;
  quantity: string;
  unitPrice: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  lineTotal: string;
}

export interface PurchaseInvoiceDto {
  id: string;
  internalInvoiceNumber: string;
  vendorInvoiceNumber: string;
  vendorInvoiceDate: string;
  dueDate: string | null;
  status: PurchaseInvoiceStatus;
  matchStatus: 'MATCHED' | 'MISMATCH_BLOCKED' | 'VARIANCE_APPROVED';
  mismatchNotes: string | null;
  vendorId: string;
  purchaseOrderId: string;
  grnId: string | null;
  vendorCodeSnapshot: string;
  vendorNameSnapshot: string;
  vendorGstinSnapshot: string | null;
  currencyCode: string;
  exchangeRateToInr: string;
  gstSupplyType: 'INTRA_STATE' | 'INTER_STATE' | 'EXPORT';
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  grandTotal: string;
  paidAmount: string;
  outstandingAmount: string;
  createdAt: string;
}

export interface PurchaseInvoiceLineDto {
  id: string;
  lineNumber: number;
  itemDescription: string;
  hsnSacCode: string | null;
  uom: string;
  quantity: string;
  unitRate: string;
  taxableAmount: string;
  taxAmount: string;
  lineTotal: string;
  poRateSnapshot: string;
  grnAcceptedQtySnapshot: string;
  hasRateMismatch: boolean;
  hasQtyMismatch: boolean;
  hasTaxMismatch: boolean;
}

export interface FinancePaymentDto {
  id: string;
  paymentNumber: string;
  paymentDate: string;
  currencyCode: string;
  totalAmount: string;
  allocatedAmount: string;
  paymentMethod: string;
  referenceNumber: string;
  status: 'ACTIVE' | 'REVERSED';
  reversedAt?: string | null;
  reversalReason?: string | null;
  customerId?: string;
  customerName?: string;
  vendorId?: string;
  vendorName?: string;
}

export interface EligibleSalesOrderLinesDto {
  salesOrder: {
    id: string;
    salesOrderNumber: string;
    customerId: string;
    customerName: string;
    currencyCode: string;
    exchangeRateToInr: string;
    placeOfSupplyState: string | null;
    status: string;
  };
  items: Array<{
    id: string;
    lineNumber: number;
    customerPartNumber: string;
    partName: string;
    hsnSacCode: string | null;
    uom: string;
    orderedQuantity: string;
    alreadyInvoicedQuantity: string;
    remainingQuantity: string;
    unitSellingPrice: string;
    lineDiscountPct: string;
    gstRatePct: string;
  }>;
}

export interface EligiblePurchaseOrderLinesDto {
  purchaseOrder: {
    id: string;
    poNumber: string;
    vendorId: string;
    vendorName: string;
    currencyCode: string;
    status: string;
  };
  grns: Array<{
    id: string;
    grnNumber: string;
    status: string;
    receivedDate: string;
  }>;
  lines: Array<{
    grnId: string;
    grnNumber: string;
    grnStatus: string;
    grnLineId: string;
    purchaseOrderLineId: string;
    itemCode: string;
    itemName: string;
    uom: string;
    poRate: string;
    poTaxPct: string;
    acceptedQty: string;
    alreadyInvoicedQty: string;
    eligibleQty: string;
  }>;
}

export interface FinanceLookupsDto {
  salesOrders: Array<{
    id: string;
    salesOrderNumber: string;
    customerId: string;
    customerName: string;
    currencyCode: string;
    placeOfSupplyState: string | null;
    status: string;
    grandTotal: string;
  }>;
  purchaseOrders: Array<{
    id: string;
    poNumber: string;
    vendorId: string;
    vendorName: string;
    currencyCode: string;
    status: string;
    grandTotal: string;
  }>;
  grns: Array<{
    id: string;
    grnNumber: string;
    purchaseOrderId: string;
    vendorId: string;
    status: string;
    qcOverallStatus: string;
    receivedDate: string;
  }>;
  customers: Array<{
    id: string;
    customerCode: string;
    legalName: string;
    gstin: string | null;
    state: string | null;
  }>;
  vendors: Array<{
    id: string;
    vendorCode: string;
    displayName: string;
    gstin: string | null;
  }>;
}
