import { formatQty4, parseQty4 } from '../inventory/inventory.decimal.js';

const SCALE_PCT = 1000000n; // 100% = 100.0000 * 10000 = 1_000_000

function roundHalfUpDiv(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) return 0n;
  const neg = numerator < 0n;
  const absNum = neg ? -numerator : numerator;
  const q = absNum / denominator;
  const r = absNum % denominator;
  const rounded = r * 2n >= denominator ? q + 1n : q;
  return neg ? -rounded : rounded;
}

export interface LineCommercialInput {
  orderedQty: string;
  unitPrice: string;
  discountPct?: string;
  taxPct?: string;
}

export interface LineCommercialOutput {
  orderedQty4: bigint;
  unitPrice4: bigint;
  discountPct4: bigint;
  taxPct4: bigint;
  lineSubtotal4: bigint;
  lineDiscount4: bigint;
  lineTaxable4: bigint;
  lineTax4: bigint;
  lineTotal4: bigint;
  formatted: {
    orderedQty: string;
    unitPrice: string;
    discountPct: string;
    taxPct: string;
    lineSubtotal: string;
    lineDiscount: string;
    lineTaxable: string;
    lineTax: string;
    lineTotal: string;
  };
}

/**
 * Computes line commercial amounts using exact BigInt arithmetic (scale 1e4)
 * with HALF_UP rounding. Zero floating-point operations.
 */
export function computePoLineCommercials(input: LineCommercialInput): LineCommercialOutput {
  const orderedQty4 = parseQty4(input.orderedQty, 'orderedQty');
  const unitPrice4 = parseQty4(input.unitPrice, 'unitPrice');
  const discountPct4 = parseQty4(input.discountPct ?? '0', 'discountPct');
  const taxPct4 = parseQty4(input.taxPct ?? '0', 'taxPct');

  const lineSubtotal4 = roundHalfUpDiv(orderedQty4 * unitPrice4, 10000n);
  const lineDiscount4 = roundHalfUpDiv(lineSubtotal4 * discountPct4, SCALE_PCT);
  const lineTaxable4 = lineSubtotal4 > lineDiscount4 ? lineSubtotal4 - lineDiscount4 : 0n;
  const lineTax4 = roundHalfUpDiv(lineTaxable4 * taxPct4, SCALE_PCT);
  const lineTotal4 = lineTaxable4 + lineTax4;

  return {
    orderedQty4,
    unitPrice4,
    discountPct4,
    taxPct4,
    lineSubtotal4,
    lineDiscount4,
    lineTaxable4,
    lineTax4,
    lineTotal4,
    formatted: {
      orderedQty: formatQty4(orderedQty4),
      unitPrice: formatQty4(unitPrice4),
      discountPct: formatQty4(discountPct4),
      taxPct: formatQty4(taxPct4),
      lineSubtotal: formatQty4(lineSubtotal4),
      lineDiscount: formatQty4(lineDiscount4),
      lineTaxable: formatQty4(lineTaxable4),
      lineTax: formatQty4(lineTax4),
      lineTotal: formatQty4(lineTotal4),
    },
  };
}

export function computePoTotals(
  lines: LineCommercialOutput[],
  otherChargesInput = '0',
) {
  const subtotal4 = lines.reduce((s, l) => s + l.lineSubtotal4, 0n);
  const discount4 = lines.reduce((s, l) => s + l.lineDiscount4, 0n);
  const taxable4 = lines.reduce((s, l) => s + l.lineTaxable4, 0n);
  const tax4 = lines.reduce((s, l) => s + l.lineTax4, 0n);
  const otherCharges4 = parseQty4(otherChargesInput, 'otherChargesAmount');
  const grandTotal4 = taxable4 + tax4 + otherCharges4;

  return {
    subtotalAmount: formatQty4(subtotal4),
    discountAmount: formatQty4(discount4),
    taxableAmount: formatQty4(taxable4),
    taxAmount: formatQty4(tax4),
    otherChargesAmount: formatQty4(otherCharges4),
    grandTotalAmount: formatQty4(grandTotal4),
  };
}
