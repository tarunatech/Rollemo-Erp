import crypto from 'node:crypto';
import { ApiError } from '../../utils/ApiError.js';
import {
  divHalfUp,
  divScaled,
  formatScaled,
  mulScaled,
  parseDecimalScaled,
} from '../costing/costing.calculator.js';
import type {
  CalculatedFinanceLine,
  FinanceCalculationInput,
  FinanceCalculationResult,
  FinanceGstSupplyType,
} from './finance.types.js';

const INTERNAL_SCALE = 12;
const DISPLAY_SCALE = 4;
const INTERNAL_FACTOR = 10n ** BigInt(INTERNAL_SCALE);
const SCALE4_STEP = 10n ** BigInt(INTERNAL_SCALE - DISPLAY_SCALE);
const ONE_HUNDRED = 100n * INTERNAL_FACTOR;
const TWO = 2n * INTERNAL_FACTOR;
const ZERO = 0n;

function toScale4(val12: bigint): bigint {
  return divHalfUp(val12, SCALE4_STEP);
}

function fromScale4(val4: bigint): bigint {
  return val4 * SCALE4_STEP;
}

function fmt4(val4: bigint): string {
  return formatScaled(fromScale4(val4), INTERNAL_SCALE, DISPLAY_SCALE);
}

export function resolveGstSupplyType(input: {
  mode: 'DOMESTIC_GST' | 'EXPORT_COMMERCIAL';
  issuerState: string | null;
  placeOfSupplyState: string | null;
}): FinanceGstSupplyType {
  if (input.mode === 'EXPORT_COMMERCIAL') {
    return 'EXPORT';
  }
  const issuer = input.issuerState?.trim().toLowerCase() ?? '';
  const pos = input.placeOfSupplyState?.trim().toLowerCase() ?? '';
  if (!issuer || !pos) {
    throw ApiError.badRequest(
      'Both organization state and place of supply state are required for domestic GST calculation',
    );
  }
  return issuer === pos ? 'INTRA_STATE' : 'INTER_STATE';
}

export function calculateFinanceInvoiceTotals(
  input: FinanceCalculationInput,
): FinanceCalculationResult {
  if (input.lines.length === 0) {
    throw ApiError.badRequest('At least one invoice line is required');
  }

  const currencyCode = input.currencyCode.trim().toUpperCase();
  if (input.mode === 'EXPORT_COMMERCIAL' && currencyCode !== 'USD' && currencyCode !== 'INR') {
    throw ApiError.badRequest('Export commercial invoices support USD or INR currency');
  }

  const fx12 = parseDecimalScaled(input.exchangeRateToInr, INTERNAL_SCALE, 'exchangeRateToInr');
  if (fx12 <= ZERO) {
    throw ApiError.badRequest('exchangeRateToInr must be greater than zero');
  }

  const roundingStepStr = input.roundingStep ?? '0.0100';
  const roundingStep12 = parseDecimalScaled(roundingStepStr, INTERNAL_SCALE, 'roundingStep');
  if (roundingStep12 <= ZERO) {
    throw ApiError.badRequest('roundingStep must be greater than zero');
  }

  const gstSupplyType = resolveGstSupplyType({
    mode: input.mode,
    issuerState: input.issuerState,
    placeOfSupplyState: input.placeOfSupplyState,
  });

  if (input.mode === 'EXPORT_COMMERCIAL' && !input.exportTaxTreatment) {
    throw ApiError.badRequest(
      'exportTaxTreatment (LUT_ZERO_RATED or IGST_PAID) is required for export commercial invoices',
    );
  }

  let subtotal4 = ZERO;
  let discountTotal4 = ZERO;
  let taxableTotal4 = ZERO;
  let cgstTotal4 = ZERO;
  let sgstTotal4 = ZERO;
  let igstTotal4 = ZERO;
  let taxTotal4 = ZERO;

  const calculatedLines: CalculatedFinanceLine[] = input.lines.map((line) => {
    const qty12 = parseDecimalScaled(line.quantity, INTERNAL_SCALE, 'quantity');
    const price12 = parseDecimalScaled(line.unitPrice, INTERNAL_SCALE, 'unitPrice');
    const discPct12 = parseDecimalScaled(line.discountPct, INTERNAL_SCALE, 'discountPct');
    const gstRate12 = parseDecimalScaled(line.gstRatePct, INTERNAL_SCALE, 'gstRatePct');

    if (qty12 <= ZERO) {
      throw ApiError.badRequest(`Line #${line.lineNumber} quantity must be greater than zero`);
    }
    if (price12 < ZERO) {
      throw ApiError.badRequest(`Line #${line.lineNumber} unitPrice cannot be negative`);
    }
    if (discPct12 < ZERO || discPct12 > ONE_HUNDRED) {
      throw ApiError.badRequest(`Line #${line.lineNumber} discountPct must be between 0 and 100`);
    }
    if (gstRate12 < ZERO || gstRate12 > ONE_HUNDRED) {
      throw ApiError.badRequest(`Line #${line.lineNumber} gstRatePct must be between 0 and 100`);
    }

    const gross4 = toScale4(mulScaled(qty12, price12));
    const disc4 = toScale4(
      divScaled(mulScaled(fromScale4(gross4), discPct12), ONE_HUNDRED),
    );
    const taxable4 = gross4 - disc4;

    let cgstRate12 = ZERO;
    let sgstRate12 = ZERO;
    let igstRate12 = ZERO;

    if (gstSupplyType === 'INTRA_STATE') {
      cgstRate12 = divScaled(gstRate12, TWO);
      sgstRate12 = gstRate12 - cgstRate12;
    } else if (gstSupplyType === 'INTER_STATE') {
      igstRate12 = gstRate12;
    } else if (
      gstSupplyType === 'EXPORT' &&
      input.exportTaxTreatment === 'IGST_PAID'
    ) {
      igstRate12 = gstRate12;
    }

    const cgst4 =
      cgstRate12 > ZERO
        ? toScale4(
            divScaled(mulScaled(fromScale4(taxable4), cgstRate12), ONE_HUNDRED),
          )
        : ZERO;
    const sgst4 =
      sgstRate12 > ZERO
        ? toScale4(
            divScaled(mulScaled(fromScale4(taxable4), sgstRate12), ONE_HUNDRED),
          )
        : ZERO;
    const igst4 =
      igstRate12 > ZERO
        ? toScale4(
            divScaled(mulScaled(fromScale4(taxable4), igstRate12), ONE_HUNDRED),
          )
        : ZERO;

    const lineTax4 = cgst4 + sgst4 + igst4;
    const lineTotal4 = taxable4 + lineTax4;

    subtotal4 += gross4;
    discountTotal4 += disc4;
    taxableTotal4 += taxable4;
    cgstTotal4 += cgst4;
    sgstTotal4 += sgst4;
    igstTotal4 += igst4;
    taxTotal4 += lineTax4;

    return {
      lineNumber: line.lineNumber,
      description: line.description,
      hsnSacCode: line.hsnSacCode,
      uom: line.uom,
      quantity: formatScaled(qty12, INTERNAL_SCALE, 3),
      unitPrice: formatScaled(price12, INTERNAL_SCALE, DISPLAY_SCALE),
      discountPct: formatScaled(discPct12, INTERNAL_SCALE, DISPLAY_SCALE),
      discountAmount: fmt4(disc4),
      taxableAmount: fmt4(taxable4),
      gstRatePct: formatScaled(gstRate12, INTERNAL_SCALE, DISPLAY_SCALE),
      cgstRatePct: formatScaled(cgstRate12, INTERNAL_SCALE, DISPLAY_SCALE),
      sgstRatePct: formatScaled(sgstRate12, INTERNAL_SCALE, DISPLAY_SCALE),
      igstRatePct: formatScaled(igstRate12, INTERNAL_SCALE, DISPLAY_SCALE),
      cgstAmount: fmt4(cgst4),
      sgstAmount: fmt4(sgst4),
      igstAmount: fmt4(igst4),
      taxAmount: fmt4(lineTax4),
      lineTotal: fmt4(lineTotal4),
    };
  });

  const unroundedGrand12 = fromScale4(taxableTotal4 + taxTotal4);
  const roundedSteps = divHalfUp(unroundedGrand12, roundingStep12);
  const roundedGrand4 = toScale4(roundedSteps * roundingStep12);
  const roundingAdj4 = roundedGrand4 - (taxableTotal4 + taxTotal4);
  const grandTotalInr4 = toScale4(mulScaled(fromScale4(roundedGrand4), fx12));

  const hashPayload = JSON.stringify({
    mode: input.mode,
    exportTaxTreatment: input.exportTaxTreatment ?? null,
    gstSupplyType,
    currencyCode,
    exchangeRateToInr: formatScaled(fx12, INTERNAL_SCALE, 6),
    lines: calculatedLines,
    grandTotal: fmt4(roundedGrand4),
  });
  const calculationHash = crypto.createHash('sha256').update(hashPayload).digest('hex');

  return {
    gstSupplyType,
    currencyCode,
    exchangeRateToInr: formatScaled(fx12, INTERNAL_SCALE, 6),
    subtotalAmount: fmt4(subtotal4),
    discountAmount: fmt4(discountTotal4),
    taxableAmount: fmt4(taxableTotal4),
    cgstAmount: fmt4(cgstTotal4),
    sgstAmount: fmt4(sgstTotal4),
    igstAmount: fmt4(igstTotal4),
    taxAmount: fmt4(taxTotal4),
    roundingAdjustment: fmt4(roundingAdj4),
    grandTotal: fmt4(roundedGrand4),
    grandTotalInr: fmt4(grandTotalInr4),
    calculationHash,
    lines: calculatedLines,
  };
}
