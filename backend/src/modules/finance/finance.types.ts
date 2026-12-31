export type SalesInvoiceType = 'DOMESTIC_GST' | 'EXPORT_COMMERCIAL';
export type SalesInvoiceStatus = 'DRAFT' | 'SENT' | 'PARTIALLY_PAID' | 'PAID' | 'CANCELLED';
export type ExportTaxTreatment = 'LUT_ZERO_RATED' | 'IGST_PAID';
export type FinanceGstSupplyType = 'INTRA_STATE' | 'INTER_STATE' | 'EXPORT';

export type PurchaseInvoiceStatus =
  | 'DRAFT'
  | 'SUBMITTED'
  | 'APPROVED'
  | 'PARTIALLY_PAID'
  | 'PAID'
  | 'CANCELLED';

export type PurchaseMatchStatus = 'MATCHED' | 'MISMATCH_BLOCKED' | 'VARIANCE_APPROVED';

export type FinancePaymentMethod =
  | 'RTGS'
  | 'NEFT'
  | 'IMPS'
  | 'UPI'
  | 'CHEQUE'
  | 'WIRE_TRANSFER'
  | 'OTHER';

export interface FinanceCalculationLineInput {
  lineNumber: number;
  description: string;
  hsnSacCode: string | null;
  uom: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  gstRatePct: string;
}

export interface FinanceCalculationInput {
  mode: 'DOMESTIC_GST' | 'EXPORT_COMMERCIAL';
  exportTaxTreatment?: ExportTaxTreatment | null;
  issuerState: string | null;
  placeOfSupplyState: string | null;
  currencyCode: string;
  exchangeRateToInr: string;
  roundingStep?: string;
  lines: ReadonlyArray<FinanceCalculationLineInput>;
}

export interface CalculatedFinanceLine {
  lineNumber: number;
  description: string;
  hsnSacCode: string | null;
  uom: string;
  quantity: string;
  unitPrice: string;
  discountPct: string;
  discountAmount: string;
  taxableAmount: string;
  gstRatePct: string;
  cgstRatePct: string;
  sgstRatePct: string;
  igstRatePct: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  lineTotal: string;
}

export interface FinanceCalculationResult {
  gstSupplyType: FinanceGstSupplyType;
  currencyCode: string;
  exchangeRateToInr: string;
  subtotalAmount: string;
  discountAmount: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  roundingAdjustment: string;
  grandTotal: string;
  grandTotalInr: string;
  calculationHash: string;
  lines: CalculatedFinanceLine[];
}

/**
 * Isolated boundary for future Module 20 (Dispatch & Delivery Challan) integration.
 * Until Module 20 is implemented, eligibility is derived from confirmed Sales Order quantities
 * minus active (non-cancelled) Sales Invoice quantities, and `dispatchModuleImplemented` is false.
 */
export interface DispatchInvoiceEligibility {
  salesOrderItemId: string;
  eligibleQty: string;
  dispatchModuleImplemented: boolean;
  dispatchChallanId: string | null;
  dispatchChallanLineId: string | null;
}

export interface SalesInvoiceDispatchEligibilityAdapter {
  getItemEligibility(params: {
    organizationId: string;
    salesOrderId: string;
    salesOrderItemId: string;
    dispatchChallanId?: string | null;
  }): Promise<DispatchInvoiceEligibility | null>;
}
