import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import {
  divHalfUp,
  divScaled,
  formatScaled,
  mulScaled,
  parseDecimalScaled,
} from '../costing/costing.calculator.js';
import {
  QUOTATION_CALCULATOR_VERSION,
  QUOTATION_FORMULA_VERSION,
  type CalculatedQuotationComponent,
  type CalculatedQuotationLine,
  type CalculatedTaxRateBreakdown,
  type QuotationCalculationInput,
  type QuotationCalculationResult,
  type QuotationComponentKind,
  type QuotationTaxTreatment,
} from './quotation.types.js';
import { validateQuotationCalculationInput } from './quotation.validation.js';

const INTERNAL_SCALE = 12;
const DISPLAY_SCALE = 4;
const INTERNAL_FACTOR = 10n ** BigInt(INTERNAL_SCALE); // 10^12
const SCALE4_STEP = 10n ** BigInt(INTERNAL_SCALE - DISPLAY_SCALE); // 10^8
const ONE_HUNDRED = 100n * INTERNAL_FACTOR;
const ZERO = 0n;

/**
 * Maximum integer representable by PostgreSQL numeric(18, 4) when stored as scaled 10^-4 units:
 * 99,999,999,999,999.9999 -> 10^18 - 1.
 */
export const MAX_NUMERIC_18_4_SCALED4 = 10n ** 18n - 1n;

const COMPONENT_SORT_ORDER: Readonly<Record<QuotationComponentKind, number>> = {
  RECURRING_LINE: 0,
  ONE_TIME_TOOLING: 1,
  OTHER_ONE_TIME_CHARGE: 2,
};

interface WorkingComponent {
  lineNumber: number;
  rfqItemId: string;
  componentKind: QuotationComponentKind;
  taxTreatment: QuotationTaxTreatment;
  hsnSacCode: string | null;
  gstRatePct: string;
  gstRate12: bigint;
  discountEligible: boolean;
  gross4: bigint;
  lineDiscount4: bigint;
  netBeforeHeader4: bigint;
  allocatedHeaderDiscount4: bigint;
  taxable4: bigint;
  cgstRatePct: string;
  sgstRatePct: string;
  igstRatePct: string;
  cgst4: bigint;
  sgst4: bigint;
  igst4: bigint;
  tax4: bigint;
  total4: bigint;
}

function toScale4Int(valueAt12: bigint): bigint {
  return divHalfUp(valueAt12, SCALE4_STEP);
}

function fromScale4Int(valueAt4: bigint): bigint {
  return valueAt4 * SCALE4_STEP;
}

function assertFitsNumeric18_4(valueAt4: bigint, fieldName: string): void {
  if (valueAt4 > MAX_NUMERIC_18_4_SCALED4 || valueAt4 < -MAX_NUMERIC_18_4_SCALED4) {
    throw ApiError.badRequest(
      `${fieldName} exceeds maximum supported schema precision numeric(18, 4)`,
    );
  }
}

function formatScale4(valueAt4: bigint): string {
  return formatScaled(fromScale4Int(valueAt4), INTERNAL_SCALE, DISPLAY_SCALE);
}

/**
 * Allocates `requestedDiscount4` deterministically across `eligible` components using exact
 * largest-remainder (Hamilton) apportionment in 10^-4 currency units, broken monotonically by
 * `(lineNumber ASC, rfqItemId ASC, componentOrder ASC)`.
 * Guarantees:
 * - sum(allocated) === requestedDiscount4
 * - 0 <= allocated <= component.netBeforeHeader4
 * - Order-invariant regardless of input array order.
 */
export function allocateHeaderDiscount(
  components: WorkingComponent[],
  requestedDiscount4: bigint,
): void {
  const eligible = components
    .filter((c) => c.discountEligible)
    .sort((a, b) => {
      if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
      const itemCmp = a.rfqItemId.localeCompare(b.rfqItemId);
      if (itemCmp !== 0) return itemCmp;
      return COMPONENT_SORT_ORDER[a.componentKind] - COMPONENT_SORT_ORDER[b.componentKind];
    });

  for (const c of components) {
    c.allocatedHeaderDiscount4 = ZERO;
  }

  const totalEligibleBase4 = eligible.reduce((sum, c) => sum + c.netBeforeHeader4, ZERO);

  if (requestedDiscount4 === ZERO) {
    return;
  }

  if (totalEligibleBase4 === ZERO) {
    throw ApiError.badRequest(
      'Cannot apply non-zero header discount when eligible taxable base is zero',
    );
  }

  if (requestedDiscount4 > totalEligibleBase4) {
    throw ApiError.badRequest(
      'Header discount cannot exceed total eligible pre-taxable base',
    );
  }

  const shares = eligible.map((component) => {
    const product = requestedDiscount4 * component.netBeforeHeader4;
    const baseAlloc = product / totalEligibleBase4;
    const remainder = product % totalEligibleBase4;
    component.allocatedHeaderDiscount4 = baseAlloc;
    return { component, remainder };
  });

  const allocatedSum = shares.reduce(
    (sum, entry) => sum + entry.component.allocatedHeaderDiscount4,
    ZERO,
  );
  let residual = requestedDiscount4 - allocatedSum;

  if (residual > ZERO) {
    const byLargestRemainder = [...shares]
      .filter((entry) => entry.remainder > ZERO)
      .sort((a, b) => {
        if (b.remainder !== a.remainder) {
          return b.remainder > a.remainder ? 1 : -1;
        }
        if (a.component.lineNumber !== b.component.lineNumber) {
          return a.component.lineNumber - b.component.lineNumber;
        }
        const itemCmp = a.component.rfqItemId.localeCompare(b.component.rfqItemId);
        if (itemCmp !== 0) return itemCmp;
        return (
          COMPONENT_SORT_ORDER[a.component.componentKind] -
          COMPONENT_SORT_ORDER[b.component.componentKind]
        );
      });

    for (const entry of byLargestRemainder) {
      if (residual === ZERO) break;
      if (entry.component.allocatedHeaderDiscount4 >= entry.component.netBeforeHeader4) {
        continue;
      }
      entry.component.allocatedHeaderDiscount4 += 1n;
      residual -= 1n;
    }
  }

  if (residual !== ZERO) {
    throw ApiError.conflict('Header discount residual allocation failed invariant check');
  }
}

/**
 * Deterministic SHA-256 fingerprint over calculation-significant quotation inputs, normalized decimal
 * strings, sorted lines, Costing provenance hashes, and formula/calculator versions.
 * Explicitly excludes volatile timestamps, random draft UUIDs, and non-financial notes.
 */
export function computeQuotationCalculationHash(input: QuotationCalculationInput): string {
  const sortedLines = [...input.lines].sort((a, b) => {
    if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
    return a.rfqItemId.localeCompare(b.rfqItemId);
  });

  const payload = {
    formulaVersion: QUOTATION_FORMULA_VERSION,
    calculatorVersion: QUOTATION_CALCULATOR_VERSION,
    organizationId: input.organizationId,
    customerId: input.customerId,
    customerGstinSnapshot: input.customerGstinSnapshot,
    customerStateSnapshot: input.customerStateSnapshot?.toLowerCase() ?? null,
    customerCountrySnapshot: input.customerCountrySnapshot?.toLowerCase() ?? null,
    issuerGstinSnapshot: input.issuerGstinSnapshot,
    issuerStateSnapshot: input.issuerStateSnapshot?.toLowerCase() ?? null,
    issuerCountrySnapshot: input.issuerCountrySnapshot?.toLowerCase() ?? null,
    currencyCode: input.currencyCode,
    exchangeRateToInr: input.exchangeRateToInr,
    taxRegime: input.taxRegime,
    gstSupplyType: input.gstSupplyType,
    placeOfSupplyState: input.placeOfSupplyState?.toLowerCase() ?? null,
    supplyTypeOverrideReason: input.supplyTypeOverrideReason ?? null,
    headerDiscountType: input.headerDiscountType,
    headerDiscountValue: input.headerDiscountValue,
    roundingStep: input.roundingStep,
    lines: sortedLines.map((line) => ({
      lineNumber: line.lineNumber,
      rfqId: line.rfqId,
      rfqItemId: line.rfqItemId,
      costingSheetId: line.costingSheetId,
      costingQuantityBreakId: line.costingQuantityBreakId,
      sourceCalculationHash: line.costingSnapshot.calculationHash,
      quotedQuantity: line.quotedQuantity,
      unitSellingPrice: line.unitSellingPrice,
      lineDiscountPct: line.lineDiscountPct,
      taxTreatment: line.taxTreatment ?? 'TAXABLE',
      hsnSacCode: line.hsnSacCode,
      gstRatePct: line.gstRatePct,
      oneTimeToolingAmount: line.oneTimeToolingAmount,
      oneTimeToolingTax: line.oneTimeToolingTax
        ? {
            taxTreatment: line.oneTimeToolingTax.taxTreatment,
            hsnSacCode: line.oneTimeToolingTax.hsnSacCode,
            gstRatePct: line.oneTimeToolingTax.gstRatePct,
            discountEligible: line.oneTimeToolingTax.discountEligible === true,
          }
        : null,
      oneTimeChargesAmount: line.oneTimeChargesAmount,
      oneTimeChargesTax: line.oneTimeChargesTax
        ? {
            taxTreatment: line.oneTimeChargesTax.taxTreatment,
            hsnSacCode: line.oneTimeChargesTax.hsnSacCode,
            gstRatePct: line.oneTimeChargesTax.gstRatePct,
            discountEligible: line.oneTimeChargesTax.discountEligible === true,
          }
        : null,
    })),
  };

  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * Pure, deterministic commercial quotation calculation engine.
 *
 * Commercial & Precision Specification:
 * - Intermediate math uses Costing's 12-decimal scaled BigInt arithmetic (`INTERNAL_SCALE = 12`).
 * - Stored/output monetary values quantize with commercial `HALF_UP` at `DISPLAY_SCALE = 4`
 *   matching schema `numeric(18, 4)` and `numeric(16, 4)` columns so every component, tax bucket,
 *   line row, and header total reconciles with zero rounding drift.
 * - One-time tooling & other one-time charges are separate commercial components: never multiplied
 *   by recurring quantity, never reduced by recurring `lineDiscountPct`, and require explicit tax
 *   classification (`taxTreatment`, `hsnSacCode`, `gstRatePct`) rather than inheriting product rate.
 *   One-time charges are excluded from header discount allocation by default unless
 *   `discountEligible: true` is specified on the charge classification.
 * - Tax calculation computes `cgst = sgst = round4(taxable * (rate / 2) / 100)` and
 *   `tax = cgst + sgst` for `INTRA_STATE`, `igst = round4(taxable * rate / 100)` for `INTER_STATE`,
 *   and `0.0000` for `EXPORT_ZERO_RATED`, `EXEMPT`, or header `taxRegime === 'NONE'`.
 * - Rounding adjustment (`roundingStep` HALF_UP) is applied solely after all taxable amounts and
 *   taxes are summed, reconciling `grandTotal === taxableSubtotal + taxTotal + roundingAdjustment`.
 * - Does not access any database or mutate any caller input or Costing snapshot object.
 */
export function calculateQuotation(rawInput: QuotationCalculationInput): QuotationCalculationResult {
  const input = validateQuotationCalculationInput(rawInput);

  const sortedLines = [...input.lines].sort((a, b) => {
    if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
    return a.rfqItemId.localeCompare(b.rfqItemId);
  });

  const allComponents: WorkingComponent[] = [];
  const componentsByLineNumber = new Map<number, WorkingComponent[]>();

  let linesSubtotal4 = ZERO;
  let oneTimeToolingSubtotal4 = ZERO;
  let oneTimeChargesSubtotal4 = ZERO;

  for (const line of sortedLines) {
    const qty12 = parseDecimalScaled(line.quotedQuantity, INTERNAL_SCALE, 'quotedQuantity');
    const unitPrice12 = parseDecimalScaled(
      line.unitSellingPrice,
      INTERNAL_SCALE,
      'unitSellingPrice',
    );
    const lineDiscPct12 = parseDecimalScaled(
      line.lineDiscountPct,
      INTERNAL_SCALE,
      'lineDiscountPct',
    );
    const lineGstRate12 = parseDecimalScaled(line.gstRatePct, INTERNAL_SCALE, 'gstRatePct');

    const recurringGross4 = toScale4Int(mulScaled(qty12, unitPrice12));
    assertFitsNumeric18_4(
      recurringGross4,
      `lines[${line.lineNumber}].recurringGrossAmount`,
    );

    const recurringDiscount4 = toScale4Int(
      mulScaled(fromScale4Int(recurringGross4), divScaled(lineDiscPct12, ONE_HUNDRED)),
    );
    const recurringNet4 = recurringGross4 - recurringDiscount4;

    linesSubtotal4 += recurringNet4;
    assertFitsNumeric18_4(linesSubtotal4, 'header.linesSubtotal');

    const lineComponents: WorkingComponent[] = [];

    const recurringComponent: WorkingComponent = {
      lineNumber: line.lineNumber,
      rfqItemId: line.rfqItemId,
      componentKind: 'RECURRING_LINE',
      taxTreatment: line.taxTreatment ?? 'TAXABLE',
      hsnSacCode: line.hsnSacCode,
      gstRatePct: line.gstRatePct,
      gstRate12: lineGstRate12,
      discountEligible: true,
      gross4: recurringGross4,
      lineDiscount4: recurringDiscount4,
      netBeforeHeader4: recurringNet4,
      allocatedHeaderDiscount4: ZERO,
      taxable4: ZERO,
      cgstRatePct: '0.0000',
      sgstRatePct: '0.0000',
      igstRatePct: '0.0000',
      cgst4: ZERO,
      sgst4: ZERO,
      igst4: ZERO,
      tax4: ZERO,
      total4: ZERO,
    };
    lineComponents.push(recurringComponent);
    allComponents.push(recurringComponent);

    const tooling12 = parseDecimalScaled(
      line.oneTimeToolingAmount,
      INTERNAL_SCALE,
      'oneTimeToolingAmount',
    );
    const tooling4 = toScale4Int(tooling12);
    oneTimeToolingSubtotal4 += tooling4;
    assertFitsNumeric18_4(oneTimeToolingSubtotal4, 'header.oneTimeToolingSubtotal');

    if (tooling4 > ZERO || line.oneTimeToolingTax) {
      const toolingTax = line.oneTimeToolingTax!;
      const toolingComponent: WorkingComponent = {
        lineNumber: line.lineNumber,
        rfqItemId: line.rfqItemId,
        componentKind: 'ONE_TIME_TOOLING',
        taxTreatment: toolingTax.taxTreatment,
        hsnSacCode: toolingTax.hsnSacCode,
        gstRatePct: toolingTax.gstRatePct,
        gstRate12: parseDecimalScaled(
          toolingTax.gstRatePct,
          INTERNAL_SCALE,
          'oneTimeToolingTax.gstRatePct',
        ),
        discountEligible: toolingTax.discountEligible === true,
        gross4: tooling4,
        lineDiscount4: ZERO,
        netBeforeHeader4: tooling4,
        allocatedHeaderDiscount4: ZERO,
        taxable4: ZERO,
        cgstRatePct: '0.0000',
        sgstRatePct: '0.0000',
        igstRatePct: '0.0000',
        cgst4: ZERO,
        sgst4: ZERO,
        igst4: ZERO,
        tax4: ZERO,
        total4: ZERO,
      };
      lineComponents.push(toolingComponent);
      allComponents.push(toolingComponent);
    }

    const other12 = parseDecimalScaled(
      line.oneTimeChargesAmount,
      INTERNAL_SCALE,
      'oneTimeChargesAmount',
    );
    const other4 = toScale4Int(other12);
    oneTimeChargesSubtotal4 += other4;
    assertFitsNumeric18_4(oneTimeChargesSubtotal4, 'header.oneTimeChargesSubtotal');

    if (other4 > ZERO || line.oneTimeChargesTax) {
      const otherTax = line.oneTimeChargesTax!;
      const otherComponent: WorkingComponent = {
        lineNumber: line.lineNumber,
        rfqItemId: line.rfqItemId,
        componentKind: 'OTHER_ONE_TIME_CHARGE',
        taxTreatment: otherTax.taxTreatment,
        hsnSacCode: otherTax.hsnSacCode,
        gstRatePct: otherTax.gstRatePct,
        gstRate12: parseDecimalScaled(
          otherTax.gstRatePct,
          INTERNAL_SCALE,
          'oneTimeChargesTax.gstRatePct',
        ),
        discountEligible: otherTax.discountEligible === true,
        gross4: other4,
        lineDiscount4: ZERO,
        netBeforeHeader4: other4,
        allocatedHeaderDiscount4: ZERO,
        taxable4: ZERO,
        cgstRatePct: '0.0000',
        sgstRatePct: '0.0000',
        igstRatePct: '0.0000',
        cgst4: ZERO,
        sgst4: ZERO,
        igst4: ZERO,
        tax4: ZERO,
        total4: ZERO,
      };
      lineComponents.push(otherComponent);
      allComponents.push(otherComponent);
    }

    componentsByLineNumber.set(line.lineNumber, lineComponents);
  }

  // Header discount allocation
  const totalEligibleBase4 = allComponents
    .filter((c) => c.discountEligible)
    .reduce((sum, c) => sum + c.netBeforeHeader4, ZERO);

  let requestedHeaderDiscount4 = ZERO;
  if (input.headerDiscountType === 'PERCENTAGE') {
    const pct12 = parseDecimalScaled(
      input.headerDiscountValue,
      INTERNAL_SCALE,
      'headerDiscountValue',
    );
    requestedHeaderDiscount4 = toScale4Int(
      mulScaled(fromScale4Int(totalEligibleBase4), divScaled(pct12, ONE_HUNDRED)),
    );
  } else if (input.headerDiscountType === 'FIXED_AMOUNT') {
    requestedHeaderDiscount4 = toScale4Int(
      parseDecimalScaled(input.headerDiscountValue, INTERNAL_SCALE, 'headerDiscountValue'),
    );
  }

  allocateHeaderDiscount(allComponents, requestedHeaderDiscount4);

  // Per-component tax evaluation & tax-rate bucket aggregation
  const taxBucketMap = new Map<
    string,
    {
      taxTreatment: QuotationTaxTreatment;
      gstRatePct: string;
      gstRate12: bigint;
      taxable4: bigint;
      cgst4: bigint;
      sgst4: bigint;
      igst4: bigint;
      tax4: bigint;
      total4: bigint;
    }
  >();

  let taxableSubtotal4 = ZERO;
  let cgstTotal4 = ZERO;
  let sgstTotal4 = ZERO;
  let igstTotal4 = ZERO;
  let taxTotal4 = ZERO;

  for (const c of allComponents) {
    c.taxable4 = c.netBeforeHeader4 - c.allocatedHeaderDiscount4;
    if (c.taxable4 < ZERO) {
      throw ApiError.conflict('Allocated header discount produced negative taxable amount');
    }

    const effectiveTaxableSupply =
      input.taxRegime === 'GST' &&
      (input.gstSupplyType === 'INTRA_STATE' || input.gstSupplyType === 'INTER_STATE') &&
      c.taxTreatment === 'TAXABLE';

    if (!effectiveTaxableSupply) {
      c.cgst4 = ZERO;
      c.sgst4 = ZERO;
      c.igst4 = ZERO;
      c.tax4 = ZERO;
    } else if (input.gstSupplyType === 'INTRA_STATE') {
      const halfRate12 = divHalfUp(c.gstRate12, 2n);
      c.cgstRatePct = formatScaled(halfRate12, INTERNAL_SCALE, DISPLAY_SCALE);
      c.sgstRatePct = c.cgstRatePct;
      c.igstRatePct = '0.0000';
      c.cgst4 = toScale4Int(
        mulScaled(fromScale4Int(c.taxable4), divScaled(halfRate12, ONE_HUNDRED)),
      );
      c.sgst4 = c.cgst4;
      c.igst4 = ZERO;
      c.tax4 = c.cgst4 + c.sgst4;
    } else {
      c.cgstRatePct = '0.0000';
      c.sgstRatePct = '0.0000';
      c.igstRatePct = c.gstRatePct;
      c.cgst4 = ZERO;
      c.sgst4 = ZERO;
      c.igst4 = toScale4Int(
        mulScaled(fromScale4Int(c.taxable4), divScaled(c.gstRate12, ONE_HUNDRED)),
      );
      c.tax4 = c.igst4;
    }

    c.total4 = c.taxable4 + c.tax4;
    assertFitsNumeric18_4(c.taxable4, 'component.taxableAmount');
    assertFitsNumeric18_4(c.tax4, 'component.taxAmount');
    assertFitsNumeric18_4(c.total4, 'component.totalAmount');

    taxableSubtotal4 += c.taxable4;
    cgstTotal4 += c.cgst4;
    sgstTotal4 += c.sgst4;
    igstTotal4 += c.igst4;
    taxTotal4 += c.tax4;

    const bucketKey = `${c.taxTreatment}:${c.gstRatePct}`;
    const existingBucket = taxBucketMap.get(bucketKey);
    if (existingBucket) {
      existingBucket.taxable4 += c.taxable4;
      existingBucket.cgst4 += c.cgst4;
      existingBucket.sgst4 += c.sgst4;
      existingBucket.igst4 += c.igst4;
      existingBucket.tax4 += c.tax4;
      existingBucket.total4 += c.total4;
    } else {
      taxBucketMap.set(bucketKey, {
        taxTreatment: c.taxTreatment,
        gstRatePct: c.gstRatePct,
        gstRate12: c.gstRate12,
        taxable4: c.taxable4,
        cgst4: c.cgst4,
        sgst4: c.sgst4,
        igst4: c.igst4,
        tax4: c.tax4,
        total4: c.total4,
      });
    }
  }

  assertFitsNumeric18_4(taxableSubtotal4, 'header.taxableSubtotal');
  assertFitsNumeric18_4(cgstTotal4, 'header.cgstTotal');
  assertFitsNumeric18_4(sgstTotal4, 'header.sgstTotal');
  assertFitsNumeric18_4(igstTotal4, 'header.igstTotal');
  assertFitsNumeric18_4(taxTotal4, 'header.taxTotal');

  const preRoundingGrandTotal4 = taxableSubtotal4 + taxTotal4;
  assertFitsNumeric18_4(preRoundingGrandTotal4, 'preRoundingGrandTotal');

  const roundingStep12 = parseDecimalScaled(
    input.roundingStep,
    INTERNAL_SCALE,
    'roundingStep',
  );
  const rounded12 =
    divHalfUp(fromScale4Int(preRoundingGrandTotal4), roundingStep12) * roundingStep12;
  const grandTotal4 = toScale4Int(rounded12);
  assertFitsNumeric18_4(grandTotal4, 'header.grandTotal');

  const roundingAdjustment4 = grandTotal4 - preRoundingGrandTotal4;

  // Non-authoritative INR reporting equivalent
  const fx12 = parseDecimalScaled(
    input.exchangeRateToInr,
    INTERNAL_SCALE,
    'exchangeRateToInr',
  );
  const taxableSubtotalInr4 = toScale4Int(mulScaled(fromScale4Int(taxableSubtotal4), fx12));
  const taxTotalInr4 = toScale4Int(mulScaled(fromScale4Int(taxTotal4), fx12));
  const grandTotalInr4 = toScale4Int(mulScaled(fromScale4Int(grandTotal4), fx12));
  assertFitsNumeric18_4(taxableSubtotalInr4, 'reportingInrTotals.taxableSubtotalInr');
  assertFitsNumeric18_4(taxTotalInr4, 'reportingInrTotals.taxTotalInr');
  assertFitsNumeric18_4(grandTotalInr4, 'reportingInrTotals.grandTotalInr');

  const calculatedLines: CalculatedQuotationLine[] = sortedLines.map((line) => {
    const comps = componentsByLineNumber.get(line.lineNumber)!;
    const recurring = comps.find((c) => c.componentKind === 'RECURRING_LINE')!;
    const tooling = comps.find((c) => c.componentKind === 'ONE_TIME_TOOLING') ?? null;
    const other = comps.find((c) => c.componentKind === 'OTHER_ONE_TIME_CHARGE') ?? null;

    const lineAllocatedDiscount4 = comps.reduce(
      (sum, c) => sum + c.allocatedHeaderDiscount4,
      ZERO,
    );
    const lineTaxable4 = comps.reduce((sum, c) => sum + c.taxable4, ZERO);
    const lineCgst4 = comps.reduce((sum, c) => sum + c.cgst4, ZERO);
    const lineSgst4 = comps.reduce((sum, c) => sum + c.sgst4, ZERO);
    const lineIgst4 = comps.reduce((sum, c) => sum + c.igst4, ZERO);
    const lineTax4 = comps.reduce((sum, c) => sum + c.tax4, ZERO);
    const lineTotal4 = lineTaxable4 + lineTax4;

    assertFitsNumeric18_4(lineTaxable4, `lines[${line.lineNumber}].taxableAmount`);
    assertFitsNumeric18_4(lineTax4, `lines[${line.lineNumber}].taxAmount`);
    assertFitsNumeric18_4(lineTotal4, `lines[${line.lineNumber}].lineTotal`);

    const formattedComponents: CalculatedQuotationComponent[] = comps.map((c) => ({
      lineNumber: c.lineNumber,
      rfqItemId: c.rfqItemId,
      componentKind: c.componentKind,
      taxTreatment: c.taxTreatment,
      hsnSacCode: c.hsnSacCode,
      gstRatePct: c.gstRatePct,
      discountEligible: c.discountEligible,
      grossAmount: formatScale4(c.gross4),
      lineDiscountAmount: formatScale4(c.lineDiscount4),
      netBeforeHeaderDiscount: formatScale4(c.netBeforeHeader4),
      allocatedHeaderDiscount: formatScale4(c.allocatedHeaderDiscount4),
      taxableAmount: formatScale4(c.taxable4),
      cgstRatePct: c.cgstRatePct,
      sgstRatePct: c.sgstRatePct,
      igstRatePct: c.igstRatePct,
      cgstAmount: formatScale4(c.cgst4),
      sgstAmount: formatScale4(c.sgst4),
      igstAmount: formatScale4(c.igst4),
      taxAmount: formatScale4(c.tax4),
      totalAmount: formatScale4(c.total4),
    }));

    return {
      lineNumber: line.lineNumber,
      rfqId: line.rfqId,
      rfqItemId: line.rfqItemId,
      costingSheetId: line.costingSheetId,
      costingQuantityBreakId: line.costingQuantityBreakId,
      quotedQuantity: line.quotedQuantity,
      unitSellingPrice: line.unitSellingPrice,
      lineDiscountPct: line.lineDiscountPct,
      recurringGrossAmount: formatScale4(recurring.gross4),
      recurringDiscountAmount: formatScale4(recurring.lineDiscount4),
      recurringNetAmount: formatScale4(recurring.netBeforeHeader4),
      oneTimeToolingAmount: formatScale4(tooling?.gross4 ?? ZERO),
      oneTimeChargesAmount: formatScale4(other?.gross4 ?? ZERO),
      allocatedHeaderDiscount: formatScale4(lineAllocatedDiscount4),
      hsnSacCode: line.hsnSacCode,
      gstRatePct: line.gstRatePct,
      taxTreatment: recurring.taxTreatment,
      oneTimeToolingTax: line.oneTimeToolingTax ?? null,
      oneTimeChargesTax: line.oneTimeChargesTax ?? null,
      taxableAmount: formatScale4(lineTaxable4),
      cgstAmount: formatScale4(lineCgst4),
      sgstAmount: formatScale4(lineSgst4),
      igstAmount: formatScale4(lineIgst4),
      taxAmount: formatScale4(lineTax4),
      lineTotal: formatScale4(lineTotal4),
      components: formattedComponents,
    };
  });

  const taxBreakdowns: CalculatedTaxRateBreakdown[] = [...taxBucketMap.values()]
    .sort((a, b) => {
      const treatCmp = a.taxTreatment.localeCompare(b.taxTreatment);
      if (treatCmp !== 0) return treatCmp;
      if (a.gstRate12 === b.gstRate12) return 0;
      return a.gstRate12 < b.gstRate12 ? -1 : 1;
    })
    .map((bucket) => ({
      taxTreatment: bucket.taxTreatment,
      gstRatePct: bucket.gstRatePct,
      taxableAmount: formatScale4(bucket.taxable4),
      cgstAmount: formatScale4(bucket.cgst4),
      sgstAmount: formatScale4(bucket.sgst4),
      igstAmount: formatScale4(bucket.igst4),
      taxAmount: formatScale4(bucket.tax4),
      totalAmount: formatScale4(bucket.total4),
    }));

  return {
    formulaVersion: QUOTATION_FORMULA_VERSION,
    calculatorVersion: QUOTATION_CALCULATOR_VERSION,
    calculationHash: computeQuotationCalculationHash(input),
    currencyCode: input.currencyCode,
    exchangeRateToInr: input.exchangeRateToInr,
    taxRegime: input.taxRegime,
    gstSupplyType: input.gstSupplyType,
    eligibleHeaderDiscountBase: formatScale4(totalEligibleBase4),
    headerDiscountType: input.headerDiscountType,
    headerDiscountValue: input.headerDiscountValue,
    roundingStep: input.roundingStep,
    preRoundingGrandTotal: formatScale4(preRoundingGrandTotal4),
    header: {
      linesSubtotal: formatScale4(linesSubtotal4),
      oneTimeToolingSubtotal: formatScale4(oneTimeToolingSubtotal4),
      oneTimeChargesSubtotal: formatScale4(oneTimeChargesSubtotal4),
      discountTotal: formatScale4(requestedHeaderDiscount4),
      taxableSubtotal: formatScale4(taxableSubtotal4),
      cgstTotal: formatScale4(cgstTotal4),
      sgstTotal: formatScale4(sgstTotal4),
      igstTotal: formatScale4(igstTotal4),
      taxTotal: formatScale4(taxTotal4),
      roundingAdjustment: formatScale4(roundingAdjustment4),
      grandTotal: formatScale4(grandTotal4),
    },
    reportingInrTotals: {
      taxableSubtotalInr: formatScale4(taxableSubtotalInr4),
      taxTotalInr: formatScale4(taxTotalInr4),
      grandTotalInr: formatScale4(grandTotalInr4),
    },
    taxBreakdowns,
    lines: calculatedLines,
  };
}
