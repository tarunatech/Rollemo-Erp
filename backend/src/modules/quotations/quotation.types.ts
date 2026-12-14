import type { QuotationCostingSourceSnapshot } from '../costing/index.js';
import type { QuotationAddressSnapshot } from '../../database/schema/quotation.schema.js';
import { ApiError } from '../../utils/ApiError.js';

export const QUOTATION_CALCULATOR_VERSION = '2G.2.0';
export const QUOTATION_FORMULA_VERSION = '1.0.0';

export type QuotationStatus =
  | 'DRAFT'
  | 'SUBMITTED_FOR_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'ISSUED'
  | 'SENT'
  | 'ACCEPTED'
  | 'EXPIRED'
  | 'CANCELLED'
  | 'SUPERSEDED';

export type QuotationTaxRegime = 'GST' | 'VAT' | 'NONE';
export type QuotationGstSupplyType =
  | 'INTRA_STATE'
  | 'INTER_STATE'
  | 'EXPORT_ZERO_RATED'
  | 'EXEMPT';
export type QuotationDiscountType = 'NONE' | 'PERCENTAGE' | 'FIXED_AMOUNT';
export type QuotationTaxTreatment = 'TAXABLE' | 'EXEMPT' | 'EXPORT_ZERO_RATED';
export type QuotationComponentKind = 'RECURRING_LINE' | 'ONE_TIME_TOOLING' | 'OTHER_ONE_TIME_CHARGE';

export interface QuotationChargeTaxClassification {
  taxTreatment: QuotationTaxTreatment;
  hsnSacCode: string | null;
  gstRatePct: string;
  /**
   * Commercial policy default: one-time tooling and other NRE/setup charges are NOT eligible
   * for header discounts unless explicitly enabled per charge component.
   */
  discountEligible?: boolean;
}

export interface QuotationLineCalculationInput {
  lineNumber: number;
  rfqId: string;
  rfqItemId: string;
  costingSheetId: string;
  costingQuantityBreakId: string | null;
  quotedQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  /**
   * Line-level HSN/SAC and GST rate for the recurring product component.
   */
  hsnSacCode: string | null;
  gstRatePct: string;
  taxTreatment?: QuotationTaxTreatment;
  /**
   * Separate commercial charge components — never multiplied by recurring quantity and never
   * silently inheriting the product's GST rate or HSN/SAC code.
   */
  oneTimeToolingAmount: string;
  oneTimeToolingDescription?: string | null;
  oneTimeToolingTax?: QuotationChargeTaxClassification | null;
  oneTimeChargesAmount: string;
  oneTimeChargesDescription?: string | null;
  oneTimeChargesTax?: QuotationChargeTaxClassification | null;
  /**
   * Authoritative locked Costing snapshot from Phase 2G.1 contract.
   */
  costingSnapshot: QuotationCostingSourceSnapshot;
}

export interface QuotationCalculationInput {
  organizationId: string;
  customerId: string;
  customerNameSnapshot: string;
  customerGstinSnapshot: string | null;
  customerStateSnapshot: string | null;
  customerCountrySnapshot: string | null;
  billingAddressSnapshot?: QuotationAddressSnapshot | null;
  shippingAddressSnapshot?: QuotationAddressSnapshot | null;
  issuerLegalNameSnapshot: string;
  issuerGstinSnapshot: string | null;
  issuerStateSnapshot: string | null;
  issuerCountrySnapshot: string | null;
  currencyCode: string;
  exchangeRateToInr: string;
  /**
   * Allowed quotation currencies configured at the organization/request boundary.
   * Prevents arbitrary or silent cross-currency mixing.
   */
  supportedCurrencies?: ReadonlyArray<string>;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  placeOfSupplyState: string | null;
  /**
   * Explicit commercial override justification (e.g., SEZ supply classified as INTER_STATE
   * despite matching issuer and customer state codes).
   */
  supplyTypeOverrideReason?: string | null;
  headerDiscountType: QuotationDiscountType;
  headerDiscountValue: string;
  roundingStep: string;
  lines: ReadonlyArray<QuotationLineCalculationInput>;
}

export interface CalculatedQuotationComponent {
  lineNumber: number;
  rfqItemId: string;
  componentKind: QuotationComponentKind;
  taxTreatment: QuotationTaxTreatment;
  hsnSacCode: string | null;
  gstRatePct: string;
  discountEligible: boolean;
  grossAmount: string;
  lineDiscountAmount: string;
  netBeforeHeaderDiscount: string;
  allocatedHeaderDiscount: string;
  taxableAmount: string;
  cgstRatePct: string;
  sgstRatePct: string;
  igstRatePct: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  totalAmount: string;
}

export interface CalculatedQuotationLine {
  lineNumber: number;
  rfqId: string;
  rfqItemId: string;
  costingSheetId: string;
  costingQuantityBreakId: string | null;
  quotedQuantity: string;
  unitSellingPrice: string;
  lineDiscountPct: string;
  recurringGrossAmount: string;
  recurringDiscountAmount: string;
  recurringNetAmount: string;
  oneTimeToolingAmount: string;
  oneTimeChargesAmount: string;
  allocatedHeaderDiscount: string;
  hsnSacCode: string | null;
  gstRatePct: string;
  taxTreatment: QuotationTaxTreatment;
  oneTimeToolingTax: QuotationChargeTaxClassification | null;
  oneTimeChargesTax: QuotationChargeTaxClassification | null;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  lineTotal: string;
  components: CalculatedQuotationComponent[];
}

export interface CalculatedTaxRateBreakdown {
  taxTreatment: QuotationTaxTreatment;
  gstRatePct: string;
  taxableAmount: string;
  cgstAmount: string;
  sgstAmount: string;
  igstAmount: string;
  taxAmount: string;
  totalAmount: string;
}

export interface QuotationCalculationResult {
  formulaVersion: string;
  calculatorVersion: string;
  calculationHash: string;
  currencyCode: string;
  exchangeRateToInr: string;
  taxRegime: QuotationTaxRegime;
  gstSupplyType: QuotationGstSupplyType | null;
  eligibleHeaderDiscountBase: string;
  headerDiscountType: QuotationDiscountType;
  headerDiscountValue: string;
  roundingStep: string;
  preRoundingGrandTotal: string;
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
  /**
   * Non-authoritative INR equivalent totals computed strictly for reporting visibility.
   * Document amounts on quotation_headers / quotation_items remain in transaction currencyCode.
   */
  reportingInrTotals: {
    taxableSubtotalInr: string;
    taxTotalInr: string;
    grandTotalInr: string;
  };
  taxBreakdowns: CalculatedTaxRateBreakdown[];
  lines: CalculatedQuotationLine[];
}

/**
 * Authoritative internal commercial quotation lifecycle state machine.
 * Revising into a new revision (toStatus = SUPERSEDED) is handled exclusively by `reviseQuotation`.
 */
export const QUOTATION_LIFECYCLE_TRANSITIONS: Readonly<
  Record<QuotationStatus, readonly QuotationStatus[]>
> = {
  DRAFT: ['SUBMITTED_FOR_APPROVAL', 'CANCELLED'],
  SUBMITTED_FOR_APPROVAL: ['APPROVED', 'REJECTED', 'DRAFT', 'CANCELLED'],
  APPROVED: ['ISSUED', 'DRAFT', 'CANCELLED'],
  REJECTED: ['DRAFT', 'CANCELLED'],
  ISSUED: ['SENT', 'ACCEPTED', 'EXPIRED', 'CANCELLED'],
  SENT: ['ACCEPTED', 'EXPIRED', 'CANCELLED'],
  ACCEPTED: [],
  EXPIRED: [],
  CANCELLED: [],
  SUPERSEDED: [],
};

export const QUOTATION_REVISABLE_STATUSES: readonly QuotationStatus[] = [
  'ISSUED',
  'SENT',
  'EXPIRED',
  'REJECTED',
];

/**
 * Frozen identity, snapshot, tax, currency, and calculated financial columns that MUST NOT
 * be modified during lifecycle status transitions.
 */
export const QUOTATION_FROZEN_HEADER_FIELDS = new Set<string>([
  'id',
  'organizationId',
  'customerId',
  'contactId',
  'primaryRfqId',
  'quotationNumber',
  'revisionNumber',
  'displayNumber',
  'supersedesQuotationId',
  'customerNameSnapshot',
  'customerGstinSnapshot',
  'customerStateSnapshot',
  'customerCountrySnapshot',
  'billingAddressSnapshot',
  'shippingAddressSnapshot',
  'contactNameSnapshot',
  'contactEmailSnapshot',
  'contactPhoneSnapshot',
  'issuerLegalNameSnapshot',
  'issuerGstinSnapshot',
  'issuerStateSnapshot',
  'issuerCountrySnapshot',
  'issuerAddressSnapshot',
  'currencyCode',
  'exchangeRateToInr',
  'validityDays',
  'taxRegime',
  'gstSupplyType',
  'placeOfSupplyState',
  'headerDiscountType',
  'headerDiscountValue',
  'roundingStep',
  'linesSubtotal',
  'oneTimeToolingSubtotal',
  'oneTimeChargesSubtotal',
  'discountTotal',
  'taxableSubtotal',
  'cgstTotal',
  'sgstTotal',
  'igstTotal',
  'taxTotal',
  'roundingAdjustment',
  'grandTotal',
  'calculationHash',
  'calculatedAt',
  'calculatedBy',
  'createdBy',
  'createdAt',
  'revisionReason',
]);

const DRAFT_FORBIDDEN_HEADER_FIELDS = new Set<string>([
  'id',
  'organizationId',
  'customerId',
  'quotationNumber',
  'revisionNumber',
  'displayNumber',
  'supersedesQuotationId',
  'status',
  'submittedBy',
  'submittedAt',
  'approvedBy',
  'approvedAt',
  'approvalNotes',
  'rejectedBy',
  'rejectedAt',
  'rejectionReason',
  'issuedBy',
  'issuedAt',
  'issueDate',
  'validUntil',
  'sentBy',
  'sentAt',
  'sentRecipientEmail',
  'sentRemarks',
  'acceptedBy',
  'acceptedAt',
  'customerPoReference',
  'customerAcceptanceDate',
  'acceptanceRemarks',
  'cancelledBy',
  'cancelledAt',
  'cancellationReason',
  'expiredAt',
  'supersededBy',
  'supersededAt',
  'createdBy',
  'createdAt',
]);

export function assertDraftHeaderPatchSafe(patch: Record<string, unknown>): void {
  for (const key of Object.keys(patch)) {
    if (patch[key] !== undefined && DRAFT_FORBIDDEN_HEADER_FIELDS.has(key)) {
      throw ApiError.conflict(
        `Draft update cannot directly alter immutable or lifecycle-protected column "${key}"`,
      );
    }
  }
}

export function assertValidQuotationTransitionPatch(
  expectedFromStatuses: ReadonlyArray<QuotationStatus>,
  patch: Record<string, unknown> & { status: QuotationStatus },
): void {
  if (expectedFromStatuses.length === 0) {
    throw ApiError.conflict('expectedFromStatuses must not be empty');
  }
  for (const fromStatus of expectedFromStatuses) {
    const allowedNormal = QUOTATION_LIFECYCLE_TRANSITIONS[fromStatus].includes(patch.status);
    const allowedRevision =
      patch.status === 'SUPERSEDED' && QUOTATION_REVISABLE_STATUSES.includes(fromStatus);
    if (!allowedNormal && !allowedRevision) {
      throw ApiError.conflict(
        `Quotation transition from ${fromStatus} to ${patch.status} is prohibited`,
      );
    }
  }
  for (const key of Object.keys(patch)) {
    if (patch[key] !== undefined && QUOTATION_FROZEN_HEADER_FIELDS.has(key)) {
      throw ApiError.conflict(
        `Lifecycle transition cannot modify frozen commercial snapshot column "${key}"`,
      );
    }
  }
}
