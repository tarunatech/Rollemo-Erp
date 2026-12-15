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
  allocateHeaderDiscount,
  MAX_NUMERIC_18_4_SCALED4,
} from '../quotations/quotation.calculator.js';
import type {
  QuotationComponentKind,
  QuotationTaxTreatment,
} from '../quotations/quotation.types.js';
import type {
  CalculatedSalesOrderCharge,
  CalculatedSalesOrderLine,
  SalesOrderCalculationInput,
  SalesOrderCalculationResult,
} from './salesOrder.types.js';
import {
  SALES_ORDER_CALCULATOR_VERSION,
  SALES_ORDER_FORMULA_VERSION,
} from './salesOrder.types.js';

const INTERNAL_SCALE = 12;
const DISPLAY_SCALE = 4;
const INTERNAL_FACTOR = 10n ** BigInt(INTERNAL_SCALE);
const SCALE4_STEP = 10n ** BigInt(INTERNAL_SCALE - DISPLAY_SCALE);
const ONE_HUNDRED = 100n * INTERNAL_FACTOR;
const TWO = 2n * INTERNAL_FACTOR;
const ZERO = 0n;

interface WorkingOrderComponent {
  lineNumber: number;
  rfqItemId: string;
  quotationItemId: string;
  quotationItemChargeId: string | null;
  chargeOrder: number;
  chargeCategory: 'TOOLING' | 'OTHER' | null;
  description: string | null;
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

function formatScale4(valueAt4: bigint): string {
  return formatScaled(fromScale4Int(valueAt4), INTERNAL_SCALE, DISPLAY_SCALE);
}

function assertFitsNumeric18_4(valueAt4: bigint, fieldName: string): void {
  if (valueAt4 > MAX_NUMERIC_18_4_SCALED4 || valueAt4 < -MAX_NUMERIC_18_4_SCALED4) {
    throw ApiError.badRequest(
      `${fieldName} exceeds maximum supported precision numeric(18, 4)`,
    );
  }
}

export function computeSalesOrderCalculationHash(input: SalesOrderCalculationInput): string {
  const sortedLines = [...input.lines].sort((a, b) => {
    if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
    return a.quotationItemId.localeCompare(b.quotationItemId);
  });

  const payload = {
    formulaVersion: SALES_ORDER_FORMULA_VERSION,
    calculatorVersion: SALES_ORDER_CALCULATOR_VERSION,
    organizationId: input.organizationId,
    customerId: input.customerId,
    quotationId: input.quotationId,
    currencyCode: input.currencyCode,
    exchangeRateToInr: input.exchangeRateToInr,
    taxRegime: input.taxRegime,
    gstSupplyType: input.gstSupplyType,
    placeOfSupplyState: input.placeOfSupplyState?.toLowerCase() ?? null,
    headerDiscountType: input.headerDiscountType,
    headerDiscountValue: input.headerDiscountValue,
    roundingStep: input.roundingStep,
    lines: sortedLines.map((l) => ({
      lineNumber: l.lineNumber,
      quotationItemId: l.quotationItemId,
      orderedQuantity: l.orderedQuantity,
      unitSellingPrice: l.unitSellingPrice,
      lineDiscountPct: l.lineDiscountPct,
      taxTreatment: l.taxTreatment,
      hsnSacCode: l.hsnSacCode,
      gstRatePct: l.gstRatePct,
      charges: [...l.charges]
        .sort((c1, c2) => c1.chargeOrder - c2.chargeOrder)
        .map((c) => ({
          quotationItemChargeId: c.quotationItemChargeId,
          chargeOrder: c.chargeOrder,
          chargeCategory: c.chargeCategory,
          amount: c.amount,
          taxTreatment: c.taxTreatment,
          hsnSacCode: c.hsnSacCode,
          gstRatePct: c.gstRatePct,
          discountEligible: c.discountEligible,
        })),
    })),
  };

  return crypto.createHash('sha256').update(JSON.stringify(payload)).digest('hex');
}

/**
 * Pure deterministic Sales Order financial calculator anchored to frozen accepted Quotation prices,
 * tax treatments, GST rates, header discount rules, and HALF_UP rounding.
 */
export function calculateSalesOrderTotals(
  input: SalesOrderCalculationInput,
): SalesOrderCalculationResult {
  if (input.lines.length === 0) {
    throw ApiError.badRequest('Sales order must contain at least one item');
  }

  const sortedLines = [...input.lines].sort((a, b) => {
    if (a.lineNumber !== b.lineNumber) return a.lineNumber - b.lineNumber;
    return a.quotationItemId.localeCompare(b.quotationItemId);
  });

  const allComponents: WorkingOrderComponent[] = [];
  const lineComponentsMap = new Map<number, WorkingOrderComponent[]>();

  let linesSubtotal4 = ZERO;
  let oneTimeToolingSubtotal4 = ZERO;
  let oneTimeChargesSubtotal4 = ZERO;

  for (const line of sortedLines) {
    const qty12 = parseDecimalScaled(line.orderedQuantity, INTERNAL_SCALE, 'orderedQuantity');
    if (qty12 <= ZERO) {
      throw ApiError.badRequest(
        `lines[${line.lineNumber}].orderedQuantity must be greater than zero`,
      );
    }
    const unitPrice12 = parseDecimalScaled(
      line.unitSellingPrice,
      INTERNAL_SCALE,
      'unitSellingPrice',
    );
    const discPct12 = parseDecimalScaled(line.lineDiscountPct, INTERNAL_SCALE, 'lineDiscountPct');
    const gstRate12 = parseDecimalScaled(line.gstRatePct, INTERNAL_SCALE, 'gstRatePct');

    const recurringGross4 = toScale4Int(mulScaled(qty12, unitPrice12));
    assertFitsNumeric18_4(recurringGross4, `lines[${line.lineNumber}].recurringGross`);
    const recurringDiscount4 = toScale4Int(
      mulScaled(fromScale4Int(recurringGross4), divScaled(discPct12, ONE_HUNDRED)),
    );
    const recurringNet4 = recurringGross4 - recurringDiscount4;

    linesSubtotal4 += recurringNet4;
    assertFitsNumeric18_4(linesSubtotal4, 'header.linesSubtotal');

    const comps: WorkingOrderComponent[] = [];
    const recurringComp: WorkingOrderComponent = {
      lineNumber: line.lineNumber,
      rfqItemId: line.rfqItemId,
      quotationItemId: line.quotationItemId,
      quotationItemChargeId: null,
      chargeOrder: 0,
      chargeCategory: null,
      description: null,
      componentKind: 'RECURRING_LINE',
      taxTreatment: line.taxTreatment,
      hsnSacCode: line.hsnSacCode,
      gstRatePct: line.gstRatePct,
      gstRate12,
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
    comps.push(recurringComp);
    allComponents.push(recurringComp);

    const sortedCharges = [...line.charges].sort((a, b) => a.chargeOrder - b.chargeOrder);
    for (const charge of sortedCharges) {
      const amount12 = parseDecimalScaled(charge.amount, INTERNAL_SCALE, 'charge.amount');
      const amount4 = toScale4Int(amount12);
      assertFitsNumeric18_4(amount4, `lines[${line.lineNumber}].charge[${charge.chargeOrder}]`);
      const chargeGst12 = parseDecimalScaled(charge.gstRatePct, INTERNAL_SCALE, 'charge.gstRatePct');

      if (charge.chargeCategory === 'TOOLING') {
        oneTimeToolingSubtotal4 += amount4;
        assertFitsNumeric18_4(oneTimeToolingSubtotal4, 'header.oneTimeToolingSubtotal');
      } else {
        oneTimeChargesSubtotal4 += amount4;
        assertFitsNumeric18_4(oneTimeChargesSubtotal4, 'header.oneTimeChargesSubtotal');
      }

      const chargeComp: WorkingOrderComponent = {
        lineNumber: line.lineNumber,
        rfqItemId: line.rfqItemId,
        quotationItemId: line.quotationItemId,
        quotationItemChargeId: charge.quotationItemChargeId,
        chargeOrder: charge.chargeOrder,
        chargeCategory: charge.chargeCategory,
        description: charge.description,
        componentKind:
          charge.chargeCategory === 'TOOLING' ? 'ONE_TIME_TOOLING' : 'OTHER_ONE_TIME_CHARGE',
        taxTreatment: charge.taxTreatment,
        hsnSacCode: charge.hsnSacCode,
        gstRatePct: charge.gstRatePct,
        gstRate12: chargeGst12,
        discountEligible: charge.discountEligible,
        gross4: amount4,
        lineDiscount4: ZERO,
        netBeforeHeader4: amount4,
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
      comps.push(chargeComp);
      allComponents.push(chargeComp);
    }

    lineComponentsMap.set(line.lineNumber, comps);
  }

  const totalEligibleBase4 = allComponents
    .filter((c) => c.discountEligible)
    .reduce((sum, c) => sum + c.netBeforeHeader4, ZERO);

  const headerDiscVal12 = parseDecimalScaled(
    input.headerDiscountValue,
    INTERNAL_SCALE,
    'headerDiscountValue',
  );

  let requestedHeaderDiscount4 = ZERO;
  if (input.headerDiscountType === 'PERCENTAGE') {
    requestedHeaderDiscount4 = toScale4Int(
      mulScaled(fromScale4Int(totalEligibleBase4), divScaled(headerDiscVal12, ONE_HUNDRED)),
    );
  } else if (input.headerDiscountType === 'FIXED_AMOUNT') {
    requestedHeaderDiscount4 = toScale4Int(headerDiscVal12);
    if (requestedHeaderDiscount4 > totalEligibleBase4) {
      throw ApiError.badRequest(
        'Header fixed discount exceeds total eligible sales order pre-tax base',
      );
    }
  }

  allocateHeaderDiscount(allComponents, requestedHeaderDiscount4);

  let taxableSubtotal4 = ZERO;
  let cgstTotal4 = ZERO;
  let sgstTotal4 = ZERO;
  let igstTotal4 = ZERO;
  let taxTotal4 = ZERO;

  for (const c of allComponents) {
    c.taxable4 = c.netBeforeHeader4 - c.allocatedHeaderDiscount4;
    const isZeroRatedHeader =
      input.taxRegime === 'NONE' ||
      input.gstSupplyType === 'EXEMPT' ||
      input.gstSupplyType === 'EXPORT_ZERO_RATED';
    const isTaxableComp = !isZeroRatedHeader && c.taxTreatment === 'TAXABLE' && c.gstRate12 > ZERO;

    if (isTaxableComp && input.gstSupplyType === 'INTRA_STATE') {
      const halfRate12 = divHalfUp(c.gstRate12 * INTERNAL_FACTOR, TWO);
      c.cgstRatePct = formatScaled(halfRate12, INTERNAL_SCALE, DISPLAY_SCALE);
      c.sgstRatePct = c.cgstRatePct;
      c.igstRatePct = '0.0000';

      c.cgst4 = toScale4Int(mulScaled(fromScale4Int(c.taxable4), divScaled(halfRate12, ONE_HUNDRED)));
      c.sgst4 = c.cgst4;
      c.igst4 = ZERO;
      c.tax4 = c.cgst4 + c.sgst4;
    } else if (isTaxableComp) {
      c.cgstRatePct = '0.0000';
      c.sgstRatePct = '0.0000';
      c.igstRatePct = c.gstRatePct;

      c.cgst4 = ZERO;
      c.sgst4 = ZERO;
      c.igst4 = toScale4Int(
        mulScaled(fromScale4Int(c.taxable4), divScaled(c.gstRate12, ONE_HUNDRED)),
      );
      c.tax4 = c.igst4;
    } else {
      c.cgstRatePct = '0.0000';
      c.sgstRatePct = '0.0000';
      c.igstRatePct = '0.0000';
      c.cgst4 = ZERO;
      c.sgst4 = ZERO;
      c.igst4 = ZERO;
      c.tax4 = ZERO;
    }

    c.total4 = c.taxable4 + c.tax4;
    taxableSubtotal4 += c.taxable4;
    cgstTotal4 += c.cgst4;
    sgstTotal4 += c.sgst4;
    igstTotal4 += c.igst4;
    taxTotal4 += c.tax4;
  }

  assertFitsNumeric18_4(taxableSubtotal4, 'header.taxableSubtotal');
  assertFitsNumeric18_4(cgstTotal4, 'header.cgstTotal');
  assertFitsNumeric18_4(sgstTotal4, 'header.sgstTotal');
  assertFitsNumeric18_4(igstTotal4, 'header.igstTotal');
  assertFitsNumeric18_4(taxTotal4, 'header.taxTotal');

  const preRoundingGrandTotal4 = taxableSubtotal4 + taxTotal4;
  assertFitsNumeric18_4(preRoundingGrandTotal4, 'header.preRoundingGrandTotal');

  const roundingStep12 = parseDecimalScaled(input.roundingStep, INTERNAL_SCALE, 'roundingStep');
  const rounded12 =
    divHalfUp(fromScale4Int(preRoundingGrandTotal4), roundingStep12) * roundingStep12;
  const grandTotal4 = toScale4Int(rounded12);
  assertFitsNumeric18_4(grandTotal4, 'header.grandTotal');

  const roundingAdjustment4 = grandTotal4 - preRoundingGrandTotal4;

  const calculatedLines: CalculatedSalesOrderLine[] = sortedLines.map((line) => {
    const comps = lineComponentsMap.get(line.lineNumber)!;
    const recurring = comps.find((c) => c.componentKind === 'RECURRING_LINE')!;
    const chargeComps = comps.filter((c) => c.quotationItemChargeId !== null);

    const oneTimeTooling4 = chargeComps
      .filter((c) => c.chargeCategory === 'TOOLING')
      .reduce((sum, c) => sum + c.gross4, ZERO);
    const oneTimeOther4 = chargeComps
      .filter((c) => c.chargeCategory === 'OTHER')
      .reduce((sum, c) => sum + c.gross4, ZERO);

    const allocatedDisc4 = comps.reduce((sum, c) => sum + c.allocatedHeaderDiscount4, ZERO);
    const taxable4 = comps.reduce((sum, c) => sum + c.taxable4, ZERO);
    const cgst4 = comps.reduce((sum, c) => sum + c.cgst4, ZERO);
    const sgst4 = comps.reduce((sum, c) => sum + c.sgst4, ZERO);
    const igst4 = comps.reduce((sum, c) => sum + c.igst4, ZERO);
    const tax4 = comps.reduce((sum, c) => sum + c.tax4, ZERO);
    const lineTotal4 = taxable4 + tax4;

    const formattedCharges: CalculatedSalesOrderCharge[] = chargeComps.map((c) => ({
      quotationItemChargeId: c.quotationItemChargeId!,
      chargeOrder: c.chargeOrder,
      chargeCategory: c.chargeCategory!,
      description: c.description!,
      amount: formatScale4(c.gross4),
      hsnSacCode: c.hsnSacCode,
      taxTreatment: c.taxTreatment,
      gstRatePct: c.gstRatePct,
      discountEligible: c.discountEligible,
      allocatedHeaderDiscount: formatScale4(c.allocatedHeaderDiscount4),
      taxableAmount: formatScale4(c.taxable4),
      cgstAmount: formatScale4(c.cgst4),
      sgstAmount: formatScale4(c.sgst4),
      igstAmount: formatScale4(c.igst4),
      taxAmount: formatScale4(c.tax4),
      chargeTotal: formatScale4(c.total4),
    }));

    return {
      lineNumber: line.lineNumber,
      quotationItemId: line.quotationItemId,
      orderedQuantity: line.orderedQuantity,
      unitSellingPrice: line.unitSellingPrice,
      lineDiscountPct: line.lineDiscountPct,
      oneTimeToolingAmount: formatScale4(oneTimeTooling4),
      oneTimeChargesAmount: formatScale4(oneTimeOther4),
      allocatedHeaderDiscount: formatScale4(allocatedDisc4),
      hsnSacCode: line.hsnSacCode,
      taxTreatment: line.taxTreatment,
      gstRatePct: line.gstRatePct,
      taxableAmount: formatScale4(taxable4),
      cgstAmount: formatScale4(cgst4),
      sgstAmount: formatScale4(sgst4),
      igstAmount: formatScale4(igst4),
      taxAmount: formatScale4(tax4),
      lineTotal: formatScale4(lineTotal4),
      charges: formattedCharges,
    };
  });

  return {
    formulaVersion: SALES_ORDER_FORMULA_VERSION,
    calculatorVersion: SALES_ORDER_CALCULATOR_VERSION,
    calculationHash: computeSalesOrderCalculationHash(input),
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
    lines: calculatedLines,
  };
}
