import type {
  QuotationDiscountType,
  QuotationGstSupplyType,
  QuotationTaxRegime,
  QuotationTaxTreatment,
} from '../quotations/quotation.types.js';

export const SALES_ORDER_CALCULATOR_VERSION = '2P.1.0';
export const SALES_ORDER_FORMULA_VERSION = '1.0.0';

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

export type SalesOrderAmendmentStatus = 'PENDING_APPROVAL' | 'APPROVED' | 'REJECTED';

export type SalesOrderDocumentKind =
  | 'CUSTOMER_PO'
  | 'SO_CONFIRMATION_PDF'
  | 'AMENDMENT_DOC'
  | 'COMMERCIAL_ANNEXURE';

export type SalesOrderPreHoldStatus = 'CONFIRMED' | 'PARTIALLY_COMPLETED';

export const SALES_ORDER_LIFECYCLE_TRANSITIONS: Readonly<
  Record<SalesOrderStatus, readonly SalesOrderStatus[]>
> = {
  DRAFT: ['PENDING_APPROVAL', 'CANCELLED'],
  PENDING_APPROVAL: ['CONFIRMED', 'DRAFT', 'CANCELLED'],
  CONFIRMED: ['ON_HOLD', 'PARTIALLY_COMPLETED', 'COMPLETED', 'CANCELLED'],
  ON_HOLD: ['CONFIRMED', 'PARTIALLY_COMPLETED', 'CANCELLED'],
  PARTIALLY_COMPLETED: ['ON_HOLD', 'COMPLETED', 'CANCELLED'],
  COMPLETED: [],
  CANCELLED: [],
};

export const TERMINAL_SALES_ORDER_STATUSES: ReadonlySet<SalesOrderStatus> = new Set([
  'COMPLETED',
  'CANCELLED',
]);

export const AMENDABLE_SALES_ORDER_STATUSES: ReadonlySet<SalesOrderStatus> = new Set([
  'CONFIRMED',
  'ON_HOLD',
  'PARTIALLY_COMPLETED',
]);

export interface SalesOrderCalculationChargeInput {
  quotationItemChargeId: string;
  chargeOrder: number;
  chargeCategory: 'TOOLING' | 'OTHER';
  description: string;
  amount: string;
  hsnSacCode: string | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  discountEligible: boolean;
}

export interface SalesOrderCalculationLineInput {
  lineNumber: number;
  quotationItemId: string;
  rfqId: string;
  rfqItemId: string;
  orderedQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  hsnSacCode: string | null;
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  charges: ReadonlyArray<SalesOrderCalculationChargeInput>;
}

export interface SalesOrderCalculationInput {
  organizationId: string;
  customerId: string;
  quotationId: string;
  currencyCode: string;
  exchangeRateToInr: string;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  placeOfSupplyState: string | null;
  headerDiscountType: QuotationDiscountType;
  headerDiscountValue: string;
  roundingStep: string;
  lines: ReadonlyArray<SalesOrderCalculationLineInput>;
}

export interface CalculatedSalesOrderCharge {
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
}

export interface CalculatedSalesOrderLine {
  lineNumber: number;
  quotationItemId: string;
  orderedQuantity: string;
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
  charges: CalculatedSalesOrderCharge[];
}

export interface SalesOrderCalculationResult {
  formulaVersion: string;
  calculatorVersion: string;
  calculationHash: string;
  header: {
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
  };
  lines: CalculatedSalesOrderLine[];
}

/**
 * Reserved integration contract for future Dispatch / Delivery Challan / Fulfillment phases.
 * Transitions to PARTIALLY_COMPLETED and COMPLETED are gated in PostgreSQL triggers by
 * transaction-local `SET LOCAL rollamo.so_fulfillment_ctx = 'FULFILLMENT_UPDATE'`.
 */
export interface SalesOrderFulfillmentProgressContract {
  organizationId: string;
  salesOrderId: string;
  dispatchReference: string;
  eventAt: Date;
  mode: 'DISPATCH' | 'DELIVERY' | 'DISPATCH_REVERSAL';
  itemUpdates: ReadonlyArray<{
    salesOrderItemId: string;
    scheduleId?: string | null;
    quantityDelta: string;
  }>;
}
