import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { describe, it } from 'node:test';
import type { QuotationCostingSourceSnapshot } from '../modules/costing/index.js';
import {
  calculateQuotation,
  computeQuotationCalculationHash,
  validateQuotationCalculationInput,
  type QuotationCalculationInput,
  type QuotationCalculationResult,
  type QuotationLineCalculationInput,
} from '../modules/quotations/index.js';
import { ApiError } from '../utils/ApiError.js';

const ORG_ID = '11111111-1111-4111-8111-111111111001';
const CUSTOMER_ID = '22222222-2222-4222-8222-222222222001';
const RFQ_ID = '33333333-3333-4333-8333-333333333001';
const ITEM_1_ID = '44444444-4444-4444-8444-444444444001';
const ITEM_2_ID = '44444444-4444-4444-8444-444444444002';
const ITEM_3_ID = '44444444-4444-4444-8444-444444444003';
const SHEET_1_ID = '55555555-5555-4555-8555-555555555001';
const SHEET_2_ID = '55555555-5555-4555-8555-555555555002';
const SHEET_3_ID = '55555555-5555-4555-8555-555555555003';
const QB_1_ID = '66666666-6666-4666-8666-666666666001';
const DFM_1_ID = '77777777-7777-4777-8777-777777777001';
const REV_1_ID = '88888888-8888-4888-8888-888888888001';
const USER_ID = '99999999-9999-4999-8999-999999999001';

const ISSUER_GSTIN_GJ = '24AABCR1234E1Z5';
const CUSTOMER_GSTIN_GJ = '24AABCA9999K1Z2';
const CUSTOMER_GSTIN_MH = '27AABCM5678L1Z9';

function makeSnapshot(
  overrides: Partial<QuotationCostingSourceSnapshot> = {},
): QuotationCostingSourceSnapshot {
  const sheetId = overrides.costingSheetId ?? SHEET_1_ID;
  const rfqItemId = overrides.rfqItemId ?? ITEM_1_ID;
  const unitPrice = overrides.unitSellingPrice ?? '100.0000';
  const currency = overrides.currencyCode ?? 'INR';
  const fx = overrides.exchangeRateToInr ?? '1.000000';
  return {
    costingSheetId: sheetId,
    costingNumber: 'CST-2026-000001',
    versionNumber: 1,
    customerId: CUSTOMER_ID,
    rfqId: RFQ_ID,
    rfqNumber: 'RFQ-2026-000001',
    rfqItemId,
    lineNumber: 1,
    customerPartNumber: 'ROL-1001',
    partName: 'Precision Shaft',
    frozenDescription: 'Precision CNC Shaft',
    dfmReviewId: DFM_1_ID,
    dfmNumber: 'DFM-2026-000001',
    drawingRevisionId: REV_1_ID,
    drawingRevisionCode: 'Rev-A',
    isEngineeringValid: true,
    selectedQuantityBreak: {
      id: QB_1_ID,
      tierOrder: 1,
      minQty: '50.000',
      maxQty: '200.000',
      referenceQty: '100.000',
      isPrimaryRfqTier: true,
      sellingPricePerUnit: unitPrice,
      effectiveMarginPct: '25.0000',
      totalTierReferenceValue: '10000.0000',
    },
    referenceQuantity: '100.000',
    unitOfMeasure: 'NOS',
    currencyCode: currency,
    exchangeRateToInr: fx,
    unitSellingPrice: unitPrice,
    totalReferenceSellingValue: '10000.0000',
    effectiveMarginPct: '25.0000',
    oneTimeToolingTotal: '0.0000',
    oneTimeChargesTotal: '0.0000',
    validityDays: 30,
    paymentTerms: '30 Days Net',
    deliveryTerms: 'Ex-Works',
    leadTimeDays: 14,
    assumptions: null,
    approvedBy: USER_ID,
    approvedAt: new Date('2026-01-15T10:00:00.000Z'),
    calculationHash: 'b'.repeat(64),
    formulaVersion: '1.0.0',
    engineVersion: '2F.1.0',
    ...overrides,
  };
}

function makeLine(
  overrides: Partial<QuotationLineCalculationInput> = {},
): QuotationLineCalculationInput {
  const rfqItemId = overrides.rfqItemId ?? ITEM_1_ID;
  const costingSheetId = overrides.costingSheetId ?? SHEET_1_ID;
  const costingQuantityBreakId =
    overrides.costingQuantityBreakId === undefined ? QB_1_ID : overrides.costingQuantityBreakId;
  return {
    lineNumber: 1,
    rfqId: RFQ_ID,
    rfqItemId,
    costingSheetId,
    costingQuantityBreakId,
    quotedQuantity: '100.000',
    unitSellingPrice: '100.0000',
    lineDiscountPct: '0.0000',
    hsnSacCode: '87089900',
    gstRatePct: '18.0000',
    oneTimeToolingAmount: '0.0000',
    oneTimeChargesAmount: '0.0000',
    costingSnapshot:
      overrides.costingSnapshot ??
      makeSnapshot({
        rfqItemId,
        costingSheetId,
        selectedQuantityBreak: costingQuantityBreakId
          ? {
              id: costingQuantityBreakId,
              tierOrder: 1,
              minQty: '50.000',
              maxQty: '200.000',
              referenceQty: '100.000',
              isPrimaryRfqTier: true,
              sellingPricePerUnit: overrides.unitSellingPrice ?? '100.0000',
              effectiveMarginPct: '25.0000',
              totalTierReferenceValue: '10000.0000',
            }
          : null,
      }),
    ...overrides,
  };
}

function makeInput(
  overrides: Partial<QuotationCalculationInput> = {},
): QuotationCalculationInput {
  return {
    organizationId: ORG_ID,
    customerId: CUSTOMER_ID,
    customerNameSnapshot: 'Acme Automotive Pvt Ltd',
    customerGstinSnapshot: CUSTOMER_GSTIN_GJ,
    customerStateSnapshot: 'Gujarat',
    customerCountrySnapshot: 'India',
    issuerLegalNameSnapshot: 'Rollamo Die & Tool Pvt. Ltd.',
    issuerGstinSnapshot: ISSUER_GSTIN_GJ,
    issuerStateSnapshot: 'Gujarat',
    issuerCountrySnapshot: 'India',
    currencyCode: 'INR',
    exchangeRateToInr: '1.000000',
    supportedCurrencies: ['INR'],
    taxRegime: 'GST',
    gstSupplyType: 'INTRA_STATE',
    placeOfSupplyState: 'Gujarat',
    headerDiscountType: 'NONE',
    headerDiscountValue: '0.0000',
    roundingStep: '0.0100',
    lines: [makeLine()],
    ...overrides,
  };
}

function assertHeaderReconciles(result: QuotationCalculationResult): void {
  const toScaled4 = (s: string) => {
    const neg = s.startsWith('-');
    const unsigned = neg ? s.slice(1) : s;
    const [intPart = '0', fracPart = '0000'] = unsigned.split('.');
    const val = BigInt(`${intPart}${fracPart.padEnd(4, '0')}`);
    return neg ? -val : val;
  };

  const sumLineRecurring = result.lines.reduce(
    (s, l) => s + toScaled4(l.recurringNetAmount),
    0n,
  );
  const sumLineTooling = result.lines.reduce(
    (s, l) => s + toScaled4(l.oneTimeToolingAmount),
    0n,
  );
  const sumLineOther = result.lines.reduce(
    (s, l) => s + toScaled4(l.oneTimeChargesAmount),
    0n,
  );
  const sumLineAllocDisc = result.lines.reduce(
    (s, l) => s + toScaled4(l.allocatedHeaderDiscount),
    0n,
  );
  const sumLineTaxable = result.lines.reduce((s, l) => s + toScaled4(l.taxableAmount), 0n);
  const sumLineCgst = result.lines.reduce((s, l) => s + toScaled4(l.cgstAmount), 0n);
  const sumLineSgst = result.lines.reduce((s, l) => s + toScaled4(l.sgstAmount), 0n);
  const sumLineIgst = result.lines.reduce((s, l) => s + toScaled4(l.igstAmount), 0n);
  const sumLineTax = result.lines.reduce((s, l) => s + toScaled4(l.taxAmount), 0n);
  const sumLineTotal = result.lines.reduce((s, l) => s + toScaled4(l.lineTotal), 0n);

  const sumBucketTaxable = result.taxBreakdowns.reduce(
    (s, b) => s + toScaled4(b.taxableAmount),
    0n,
  );
  const sumBucketTax = result.taxBreakdowns.reduce((s, b) => s + toScaled4(b.taxAmount), 0n);

  assert.equal(sumLineRecurring, toScaled4(result.header.linesSubtotal));
  assert.equal(sumLineTooling, toScaled4(result.header.oneTimeToolingSubtotal));
  assert.equal(sumLineOther, toScaled4(result.header.oneTimeChargesSubtotal));
  assert.equal(sumLineAllocDisc, toScaled4(result.header.discountTotal));
  assert.equal(sumLineTaxable, toScaled4(result.header.taxableSubtotal));
  assert.equal(sumBucketTaxable, toScaled4(result.header.taxableSubtotal));
  assert.equal(
    toScaled4(result.header.linesSubtotal) +
      toScaled4(result.header.oneTimeToolingSubtotal) +
      toScaled4(result.header.oneTimeChargesSubtotal) -
      toScaled4(result.header.discountTotal),
    toScaled4(result.header.taxableSubtotal),
  );
  assert.equal(sumLineCgst, toScaled4(result.header.cgstTotal));
  assert.equal(sumLineSgst, toScaled4(result.header.sgstTotal));
  assert.equal(sumLineIgst, toScaled4(result.header.igstTotal));
  assert.equal(sumLineTax, toScaled4(result.header.taxTotal));
  assert.equal(sumBucketTax, toScaled4(result.header.taxTotal));
  assert.equal(
    toScaled4(result.header.cgstTotal) +
      toScaled4(result.header.sgstTotal) +
      toScaled4(result.header.igstTotal),
    toScaled4(result.header.taxTotal),
  );
  assert.equal(
    sumLineTotal,
    toScaled4(result.header.taxableSubtotal) + toScaled4(result.header.taxTotal),
  );
  assert.equal(
    toScaled4(result.header.taxableSubtotal) +
      toScaled4(result.header.taxTotal) +
      toScaled4(result.header.roundingAdjustment),
    toScaled4(result.header.grandTotal),
  );
}

describe('Phase 2G.2 — Quotation Calculator Arithmetic, Precision & Overflow Safety', () => {
  it('computes a basic single-line intra-state GST quotation matching independent manual totals', () => {
    // 100 * 125.50 = 12550.0000; CGST 9% = 1129.5000, SGST 9% = 1129.5000, tax = 2259.0000, grand = 14809.0000
    const res = calculateQuotation(
      makeInput({
        lines: [
          makeLine({
            quotedQuantity: '100',
            unitSellingPrice: '125.5',
            gstRatePct: '18',
          }),
        ],
      }),
    );

    assert.equal(res.header.linesSubtotal, '12550.0000');
    assert.equal(res.header.discountTotal, '0.0000');
    assert.equal(res.header.taxableSubtotal, '12550.0000');
    assert.equal(res.header.cgstTotal, '1129.5000');
    assert.equal(res.header.sgstTotal, '1129.5000');
    assert.equal(res.header.igstTotal, '0.0000');
    assert.equal(res.header.taxTotal, '2259.0000');
    assert.equal(res.header.roundingAdjustment, '0.0000');
    assert.equal(res.header.grandTotal, '14809.0000');
    assertHeaderReconciles(res);
  });

  it('handles decimal quantities, high-precision unit prices, and HALF_UP rounding boundaries cleanly', () => {
    // Line 1: qty = 12.345, price = 10.1235 -> 12.345 * 10.1235 = 124.9746075 -> HALF_UP to 4 dec = 124.9746
    // Rate 5% (CGST 2.5% + SGST 2.5%): 124.9746 * 0.025 = 3.124365 -> 3.1244 each, total tax = 6.2488
    // Line 2 HALF_UP midpoint check: qty = 1.001, price = 10.0500 -> 10.06005 -> HALF_UP = 10.0601
    // Rate 18% (9% + 9%): 10.0601 * 0.09 = 0.905409 -> 0.9054 each, total tax = 1.8108
    const res = calculateQuotation(
      makeInput({
        roundingStep: '0.0001',
        lines: [
          makeLine({
            lineNumber: 1,
            rfqItemId: ITEM_1_ID,
            costingSheetId: SHEET_1_ID,
            quotedQuantity: '12.345',
            unitSellingPrice: '10.1235',
            gstRatePct: '5.0000',
          }),
          makeLine({
            lineNumber: 2,
            rfqItemId: ITEM_2_ID,
            costingSheetId: SHEET_2_ID,
            costingQuantityBreakId: null,
            quotedQuantity: '1.001',
            unitSellingPrice: '10.0500',
            gstRatePct: '18.0000',
          }),
        ],
      }),
    );

    assert.equal(res.lines[0]!.recurringGrossAmount, '124.9746');
    assert.equal(res.lines[0]!.cgstAmount, '3.1244');
    assert.equal(res.lines[0]!.sgstAmount, '3.1244');
    assert.equal(res.lines[0]!.taxAmount, '6.2488');

    assert.equal(res.lines[1]!.recurringGrossAmount, '10.0601');
    assert.equal(res.lines[1]!.cgstAmount, '0.9054');
    assert.equal(res.lines[1]!.sgstAmount, '0.9054');
    assert.equal(res.lines[1]!.taxAmount, '1.8108');

    assert.equal(res.header.linesSubtotal, '135.0347');
    assert.equal(res.header.taxTotal, '8.0596');
    assert.equal(res.header.grandTotal, '143.0943');
    assertHeaderReconciles(res);
  });

  it('maintains exact scale-4 BigInt precision beyond Number.MAX_SAFE_INTEGER and rejects numeric(18,4) overflow', () => {
    // 100000.000 * 500000000.0001 = 50,000,000,000,010.0000 (14 integer digits; scaled4 = 5e17 > 2^53)
    // Under 18% GST -> taxable = 50000000000010.0000, IGST = 9000000000001.8000, grand = 59000000000011.8000
    const largeRes = calculateQuotation(
      makeInput({
        gstSupplyType: 'INTER_STATE',
        customerGstinSnapshot: CUSTOMER_GSTIN_MH,
        customerStateSnapshot: 'Maharashtra',
        placeOfSupplyState: 'Maharashtra',
        roundingStep: '0.0001',
        lines: [
          makeLine({
            quotedQuantity: '100000.000',
            unitSellingPrice: '500000000.0001',
            gstRatePct: '18.0000',
          }),
        ],
      }),
    );

    assert.equal(largeRes.header.taxableSubtotal, '50000000000010.0000');
    assert.equal(largeRes.header.igstTotal, '9000000000001.8000');
    assert.equal(largeRes.header.grandTotal, '59000000000011.8000');
    assertHeaderReconciles(largeRes);

    // Overflowing numeric(18, 4) (> 99,999,999,999,999.9999) rejects cleanly
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            lines: [
              makeLine({
                quotedQuantity: '1000000.000',
                unitSellingPrice: '500000000.0000',
              }),
            ],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /numeric\(18, 4\)/.test(err.message),
    );
  });

  it('rejects excess decimal precision, numeric JSON inputs, NaN/Infinity strings, zero quantity, and negative prices', () => {
    const invalidCases: Array<[string, () => unknown]> = [
      [
        '4 decimal qty',
        () =>
          validateQuotationCalculationInput(
            makeInput({ lines: [makeLine({ quotedQuantity: '10.1234' })] }),
          ),
      ],
      [
        '5 decimal unit price',
        () =>
          validateQuotationCalculationInput(
            makeInput({ lines: [makeLine({ unitSellingPrice: '10.12345' })] }),
          ),
      ],
      [
        'JS number for quantity',
        () =>
          validateQuotationCalculationInput(
            makeInput({
              lines: [makeLine({ quotedQuantity: 10 as unknown as string })],
            }),
          ),
      ],
      [
        'NaN string',
        () =>
          validateQuotationCalculationInput(
            makeInput({ lines: [makeLine({ unitSellingPrice: 'NaN' })] }),
          ),
      ],
      [
        'Infinity string',
        () =>
          validateQuotationCalculationInput(
            makeInput({ lines: [makeLine({ unitSellingPrice: 'Infinity' })] }),
          ),
      ],
      [
        'zero quantity',
        () =>
          validateQuotationCalculationInput(
            makeInput({ lines: [makeLine({ quotedQuantity: '0.000' })] }),
          ),
      ],
      [
        'negative price',
        () =>
          validateQuotationCalculationInput(
            makeInput({ lines: [makeLine({ unitSellingPrice: '-1.0000' })] }),
          ),
      ],
    ];

    for (const [label, fn] of invalidCases) {
      assert.throws(
        fn,
        (err: unknown) => err instanceof ApiError && err.statusCode === 400,
        `Expected 400 validation failure for ${label}`,
      );
    }
  });
});

describe('Phase 2G.2 — Line & Header Discount Allocation', () => {
  it('applies percentage line discounts before proportionally allocating fixed header discounts across multiple GST slabs', () => {
    // Line 1: qty 10 * price 100 = 1000, 10% line discount -> net 900.0000 (GST 18%)
    // Line 2: qty 5 * price 200 = 1000, 0% line discount -> net 1000.0000 (GST 12%)
    // Eligible base = 1900.0000. Fixed header discount = 190.0000 (exact 10% ratio!)
    // Alloc L1 = 90.0000 -> taxable 810.0000; CGST 9% = 72.9000, SGST 9% = 72.9000 -> total 955.8000
    // Alloc L2 = 100.0000 -> taxable 900.0000; CGST 6% = 54.0000, SGST 6% = 54.0000 -> total 1008.0000
    // Header: linesSubtotal 1900.0000, discountTotal 190.0000, taxableSubtotal 1710.0000, taxTotal 253.8000, grandTotal 1963.8000
    const res = calculateQuotation(
      makeInput({
        headerDiscountType: 'FIXED_AMOUNT',
        headerDiscountValue: '190.0000',
        lines: [
          makeLine({
            lineNumber: 1,
            rfqItemId: ITEM_1_ID,
            costingSheetId: SHEET_1_ID,
            quotedQuantity: '10.000',
            unitSellingPrice: '100.0000',
            lineDiscountPct: '10.0000',
            gstRatePct: '18.0000',
          }),
          makeLine({
            lineNumber: 2,
            rfqItemId: ITEM_2_ID,
            costingSheetId: SHEET_2_ID,
            costingQuantityBreakId: null,
            quotedQuantity: '5.000',
            unitSellingPrice: '200.0000',
            lineDiscountPct: '0.0000',
            gstRatePct: '12.0000',
          }),
        ],
      }),
    );

    assert.equal(res.lines[0]!.recurringDiscountAmount, '100.0000');
    assert.equal(res.lines[0]!.allocatedHeaderDiscount, '90.0000');
    assert.equal(res.lines[0]!.taxableAmount, '810.0000');
    assert.equal(res.lines[0]!.taxAmount, '145.8000');

    assert.equal(res.lines[1]!.allocatedHeaderDiscount, '100.0000');
    assert.equal(res.lines[1]!.taxableAmount, '900.0000');
    assert.equal(res.lines[1]!.taxAmount, '108.0000');

    assert.equal(res.taxBreakdowns.length, 2);
    assert.equal(res.header.linesSubtotal, '1900.0000');
    assert.equal(res.header.discountTotal, '190.0000');
    assert.equal(res.header.taxableSubtotal, '1710.0000');
    assert.equal(res.header.taxTotal, '253.8000');
    assert.equal(res.header.grandTotal, '1963.8000');
    assertHeaderReconciles(res);
  });

  it('handles percentage header discounts and deterministic largest-remainder residual allocation independent of line order', () => {
    // 3 equal lines of 100.0000 -> total 300.0000. Fixed discount 0.0100 (= 100 sub-units at 10^-4).
    // Equal split: 100 / 3 = 33 rem 1 -> L1 gets 0.0034, L2 gets 0.0033, L3 gets 0.0033 -> exact sum 0.0100.
    const l1 = makeLine({
      lineNumber: 1,
      rfqItemId: ITEM_1_ID,
      costingSheetId: SHEET_1_ID,
      quotedQuantity: '1.000',
      unitSellingPrice: '100.0000',
      gstRatePct: '18.0000',
    });
    const l2 = makeLine({
      lineNumber: 2,
      rfqItemId: ITEM_2_ID,
      costingSheetId: SHEET_2_ID,
      costingQuantityBreakId: null,
      quotedQuantity: '1.000',
      unitSellingPrice: '100.0000',
      gstRatePct: '18.0000',
    });
    const l3 = makeLine({
      lineNumber: 3,
      rfqItemId: ITEM_3_ID,
      costingSheetId: SHEET_3_ID,
      costingQuantityBreakId: null,
      quotedQuantity: '1.000',
      unitSellingPrice: '100.0000',
      gstRatePct: '18.0000',
    });

    const ordered = calculateQuotation(
      makeInput({
        headerDiscountType: 'FIXED_AMOUNT',
        headerDiscountValue: '0.0100',
        roundingStep: '0.0001',
        lines: [l1, l2, l3],
      }),
    );
    const reversed = calculateQuotation(
      makeInput({
        headerDiscountType: 'FIXED_AMOUNT',
        headerDiscountValue: '0.0100',
        roundingStep: '0.0001',
        lines: [l3, l1, l2],
      }),
    );

    assert.equal(ordered.lines[0]!.allocatedHeaderDiscount, '0.0034');
    assert.equal(ordered.lines[1]!.allocatedHeaderDiscount, '0.0033');
    assert.equal(ordered.lines[2]!.allocatedHeaderDiscount, '0.0033');
    assert.equal(ordered.header.discountTotal, '0.0100');
    assert.deepEqual(ordered, reversed);
    assertHeaderReconciles(ordered);

    // Percentage header discount: 12.5% of 300.0000 = 37.5000 (12.5000 per line)
    const pctRes = calculateQuotation(
      makeInput({
        headerDiscountType: 'PERCENTAGE',
        headerDiscountValue: '12.5000',
        lines: [l1, l2, l3],
      }),
    );
    assert.equal(pctRes.header.discountTotal, '37.5000');
    assert.equal(pctRes.header.taxableSubtotal, '262.5000');
    assertHeaderReconciles(pctRes);
  });

  it('handles zero eligible taxable base and rejects discounts exceeding eligible value', () => {
    const zeroBaseLine = makeLine({ unitSellingPrice: '0.0000' });

    // Percentage discount on zero base -> 0.0000
    const pctOnZero = calculateQuotation(
      makeInput({
        headerDiscountType: 'PERCENTAGE',
        headerDiscountValue: '15.0000',
        lines: [zeroBaseLine],
      }),
    );
    assert.equal(pctOnZero.header.discountTotal, '0.0000');
    assert.equal(pctOnZero.header.grandTotal, '0.0000');
    assertHeaderReconciles(pctOnZero);

    // Positive fixed discount on zero base -> rejected
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            headerDiscountType: 'FIXED_AMOUNT',
            headerDiscountValue: '1.0000',
            lines: [zeroBaseLine],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /zero/i.test(err.message),
    );

    // Fixed discount exceeding eligible base -> rejected (no negative taxable amounts)
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            headerDiscountType: 'FIXED_AMOUNT',
            headerDiscountValue: '10000.0001',
            lines: [makeLine({ quotedQuantity: '100.000', unitSellingPrice: '100.0000' })],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /exceed/i.test(err.message),
    );

    // Non-zero value with NONE discount type -> rejected
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            headerDiscountType: 'NONE',
            headerDiscountValue: '5.0000',
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400,
    );
  });
});

describe('Phase 2G.2 — GST Classification, Supply Regimes & Tax Validation', () => {
  it('computes INTER_STATE IGST with zero CGST/SGST and INTRA_STATE CGST/SGST with zero IGST', () => {
    const inter = calculateQuotation(
      makeInput({
        gstSupplyType: 'INTER_STATE',
        customerGstinSnapshot: CUSTOMER_GSTIN_MH,
        customerStateSnapshot: 'Maharashtra',
        placeOfSupplyState: 'Maharashtra',
        lines: [makeLine({ quotedQuantity: '10.000', unitSellingPrice: '500.0000', gstRatePct: '18.0000' })],
      }),
    );
    assert.equal(inter.header.cgstTotal, '0.0000');
    assert.equal(inter.header.sgstTotal, '0.0000');
    assert.equal(inter.header.igstTotal, '900.0000');
    assert.equal(inter.header.taxTotal, '900.0000');
    assert.equal(inter.header.grandTotal, '5900.0000');
    assertHeaderReconciles(inter);

    const intra = calculateQuotation(
      makeInput({
        gstSupplyType: 'INTRA_STATE',
        lines: [makeLine({ quotedQuantity: '10.000', unitSellingPrice: '500.0000', gstRatePct: '18.0000' })],
      }),
    );
    assert.equal(intra.header.cgstTotal, '450.0000');
    assert.equal(intra.header.sgstTotal, '450.0000');
    assert.equal(intra.header.igstTotal, '0.0000');
    assert.equal(intra.header.taxTotal, '900.0000');
    assert.equal(intra.header.grandTotal, '5900.0000');
    assertHeaderReconciles(intra);
  });

  it('handles EXPORT_ZERO_RATED, EXEMPT, NONE regimes cleanly and rejects unconfigured VAT', () => {
    const exportQuote = calculateQuotation(
      makeInput({
        gstSupplyType: 'EXPORT_ZERO_RATED',
        customerGstinSnapshot: null,
        customerStateSnapshot: 'Bavaria',
        customerCountrySnapshot: 'Germany',
        placeOfSupplyState: null,
        lines: [makeLine({ gstRatePct: '0.0000', hsnSacCode: '87089900' })],
      }),
    );
    assert.equal(exportQuote.header.taxTotal, '0.0000');
    assert.equal(exportQuote.header.grandTotal, '10000.0000');
    assertHeaderReconciles(exportQuote);

    // Export within India allowed ONLY with explicit commercial override (SEZ supply)
    const sezQuote = calculateQuotation(
      makeInput({
        gstSupplyType: 'EXPORT_ZERO_RATED',
        customerCountrySnapshot: 'India',
        supplyTypeOverrideReason: 'Supply to SEZ developer unit under LUT',
        lines: [makeLine({ gstRatePct: '0.0000' })],
      }),
    );
    assert.equal(sezQuote.header.taxTotal, '0.0000');

    const exemptQuote = calculateQuotation(
      makeInput({
        gstSupplyType: 'EXEMPT',
        lines: [makeLine({ gstRatePct: '0.0000', hsnSacCode: null })],
      }),
    );
    assert.equal(exemptQuote.header.taxTotal, '0.0000');
    assertHeaderReconciles(exemptQuote);

    const noneQuote = calculateQuotation(
      makeInput({
        taxRegime: 'NONE',
        gstSupplyType: null,
        lines: [makeLine({ gstRatePct: '0.0000', hsnSacCode: null })],
      }),
    );
    assert.equal(noneQuote.header.taxTotal, '0.0000');
    assertHeaderReconciles(noneQuote);

    // VAT safely rejected until org VAT schema/config exists
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            taxRegime: 'VAT',
            gstSupplyType: null,
            lines: [makeLine({ gstRatePct: '0.0000' })],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /VAT/i.test(err.message),
    );
  });

  it('rejects contradictory issuer/place-of-supply states and invalid GSTIN state codes', () => {
    // INTRA_STATE with different states
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            gstSupplyType: 'INTRA_STATE',
            placeOfSupplyState: 'Maharashtra',
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /INTRA_STATE/.test(err.message),
    );

    // INTER_STATE with identical state and no override
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            gstSupplyType: 'INTER_STATE',
            customerGstinSnapshot: CUSTOMER_GSTIN_GJ,
            customerStateSnapshot: 'Gujarat',
            placeOfSupplyState: 'Gujarat',
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /INTER_STATE/.test(err.message),
    );

    // Invalid GSTIN state code '98'
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            issuerGstinSnapshot: '98AABCR1234E1Z5',
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /state code/i.test(err.message),
    );

    // Contradictory issuer GSTIN '24' (Gujarat) vs declared state 'Karnataka'
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            issuerGstinSnapshot: ISSUER_GSTIN_GJ,
            issuerStateSnapshot: 'Karnataka',
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /contradicts/i.test(err.message),
    );
  });
});

describe('Phase 2G.2 — One-Time Tooling & Other Commercial Charges', () => {
  it('calculates tooling and other one-time charges separately using independent HSN/SAC and tax rates without quantity multiplication', () => {
    // Recurring: 500 * 100.0000 = 50000.0000 @ 18% GST = 9000.0000 (4500 CGST + 4500 SGST)
    // Tooling: 25000.0000 (NOT * 500) @ 12% GST (HSN 82073000) = 3000.0000 (1500 CGST + 1500 SGST)
    // Other charge (NRE Testing SAC 998349): 5000.0000 @ 5% GST = 250.0000 (125 CGST + 125 SGST)
    // Exempt recovery fee: line 2 tooling 2000.0000 EXEMPT (0%) + product 100 * 50 = 5000 @ 18%
    const res = calculateQuotation(
      makeInput({
        headerDiscountType: 'FIXED_AMOUNT',
        headerDiscountValue: '5500.0000', // 10% of recurring eligible base (50000 + 5000 = 55000); one-time charges excluded by default!
        lines: [
          makeLine({
            lineNumber: 1,
            rfqItemId: ITEM_1_ID,
            costingSheetId: SHEET_1_ID,
            quotedQuantity: '500.000',
            unitSellingPrice: '100.0000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '25000.0000',
            oneTimeToolingTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '82073000',
              gstRatePct: '12.0000',
            },
            oneTimeChargesAmount: '5000.0000',
            oneTimeChargesTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '998349',
              gstRatePct: '5.0000',
            },
          }),
          makeLine({
            lineNumber: 2,
            rfqItemId: ITEM_2_ID,
            costingSheetId: SHEET_2_ID,
            costingQuantityBreakId: null,
            quotedQuantity: '100.000',
            unitSellingPrice: '50.0000',
            hsnSacCode: '87089900',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '2000.0000',
            oneTimeToolingTax: {
              taxTreatment: 'EXEMPT',
              hsnSacCode: null,
              gstRatePct: '0.0000',
            },
            oneTimeChargesAmount: '0.0000',
          }),
        ],
      }),
    );

    assert.equal(res.eligibleHeaderDiscountBase, '55000.0000');
    assert.equal(res.header.linesSubtotal, '55000.0000');
    assert.equal(res.header.oneTimeToolingSubtotal, '27000.0000');
    assert.equal(res.header.oneTimeChargesSubtotal, '5000.0000');
    assert.equal(res.header.discountTotal, '5500.0000');
    assert.equal(res.header.taxableSubtotal, '81500.0000');

    // Recurring L1 taxable 45000 @ 18% = 8100; Tooling L1 25000 @ 12% = 3000; Freight L1 5000 @ 5% = 250
    // Recurring L2 taxable 4500 @ 18% = 810; Tooling L2 2000 @ EXEMPT = 0
    // Total tax = 8100 + 3000 + 250 + 810 = 12160.0000
    assert.equal(res.header.taxTotal, '12160.0000');
    assert.equal(res.header.cgstTotal, '6080.0000');
    assert.equal(res.header.sgstTotal, '6080.0000');
    assert.equal(res.header.grandTotal, '93660.0000');
    assertHeaderReconciles(res);
  });

  it('rejects positive one-time charges lacking explicit tax classification and supports opt-in charge discount eligibility', () => {
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            lines: [
              makeLine({
                oneTimeToolingAmount: '1000.0000',
                oneTimeToolingTax: undefined,
              }),
            ],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /explicit tax classification/i.test(err.message),
    );

    // Explicit opt-in discountEligible: true on tooling includes tooling in header discount base
    const res = calculateQuotation(
      makeInput({
        headerDiscountType: 'PERCENTAGE',
        headerDiscountValue: '10.0000',
        lines: [
          makeLine({
            quotedQuantity: '10.000',
            unitSellingPrice: '100.0000',
            gstRatePct: '18.0000',
            oneTimeToolingAmount: '1000.0000',
            oneTimeToolingTax: {
              taxTreatment: 'TAXABLE',
              hsnSacCode: '82073000',
              gstRatePct: '12.0000',
              discountEligible: true,
            },
          }),
        ],
      }),
    );
    assert.equal(res.eligibleHeaderDiscountBase, '2000.0000');
    assert.equal(res.header.discountTotal, '200.0000');
    assert.equal(res.header.taxableSubtotal, '1800.0000');
    assertHeaderReconciles(res);
  });
});

describe('Phase 2G.2 — Currency, Rounding Step & Deterministic Hash', () => {
  it('supports foreign currency without implicit INR conversion while reporting INR equivalents separately and rejecting unsupported currencies or bad FX', () => {
    const usdRes = calculateQuotation(
      makeInput({
        currencyCode: 'USD',
        exchangeRateToInr: '83.500000',
        supportedCurrencies: ['INR', 'USD'],
        taxRegime: 'GST',
        gstSupplyType: 'EXPORT_ZERO_RATED',
        customerGstinSnapshot: null,
        customerStateSnapshot: 'Michigan',
        customerCountrySnapshot: 'United States',
        placeOfSupplyState: null,
        lines: [
          makeLine({
            quotedQuantity: '200.000',
            unitSellingPrice: '15.0000',
            gstRatePct: '0.0000',
            costingSnapshot: makeSnapshot({
              currencyCode: 'USD',
              exchangeRateToInr: '83.500000',
            }),
          }),
        ],
      }),
    );

    assert.equal(usdRes.currencyCode, 'USD');
    assert.equal(usdRes.header.grandTotal, '3000.0000');
    assert.equal(usdRes.reportingInrTotals.grandTotalInr, '250500.0000');
    assertHeaderReconciles(usdRes);

    // Unsupported currency JPY
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            currencyCode: 'JPY',
            supportedCurrencies: ['INR', 'USD'],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /supported currencies/i.test(err.message),
    );

    // INR with non-1 FX rejected
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            currencyCode: 'INR',
            exchangeRateToInr: '2.000000',
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /1\.000000/.test(err.message),
    );

    // Costing currency mismatch rejected
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            currencyCode: 'USD',
            exchangeRateToInr: '83.500000',
            supportedCurrencies: ['INR', 'USD'],
            lines: [makeLine({ costingSnapshot: makeSnapshot({ currencyCode: 'INR' }) })],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /cross-currency/i.test(err.message),
    );
  });

  it('computes roundingAdjustment cleanly at grandTotal finalization (positive and negative)', () => {
    // 1.000 * 100.3000 + 18% GST = 118.3540; with roundingStep = 1.0000 -> rounds DOWN to 118.0000 (adj -0.3540)
    const downRes = calculateQuotation(
      makeInput({
        roundingStep: '1.0000',
        lines: [makeLine({ quotedQuantity: '1.000', unitSellingPrice: '100.3000', gstRatePct: '18.0000' })],
      }),
    );
    assert.equal(downRes.preRoundingGrandTotal, '118.3540');
    assert.equal(downRes.header.roundingAdjustment, '-0.3540');
    assert.equal(downRes.header.grandTotal, '118.0000');
    assertHeaderReconciles(downRes);

    // 1.000 * 100.5000 + 18% GST = 118.5900; with roundingStep = 1.0000 -> rounds UP to 119.0000 (adj +0.4100)
    const upRes = calculateQuotation(
      makeInput({
        roundingStep: '1.0000',
        lines: [makeLine({ quotedQuantity: '1.000', unitSellingPrice: '100.5000', gstRatePct: '18.0000' })],
      }),
    );
    assert.equal(upRes.preRoundingGrandTotal, '118.5900');
    assert.equal(upRes.header.roundingAdjustment, '0.4100');
    assert.equal(upRes.header.grandTotal, '119.0000');
    assertHeaderReconciles(upRes);
  });

  it('produces deterministic canonical hashes, never mutates inputs, and performs zero DB access', async () => {
    const baseInput = makeInput({
      lines: [
        makeLine({ lineNumber: 1, rfqItemId: ITEM_1_ID, costingSheetId: SHEET_1_ID }),
        makeLine({
          lineNumber: 2,
          rfqItemId: ITEM_2_ID,
          costingSheetId: SHEET_2_ID,
          costingQuantityBreakId: null,
          unitSellingPrice: '200.0000',
        }),
      ],
    });
    const inputFreezeSnapshot = structuredClone(baseInput);

    const resA = calculateQuotation(baseInput);
    assert.deepEqual(baseInput, inputFreezeSnapshot, 'Input and costing snapshots must not be mutated');

    // Equivalent input with unnormalized trailing decimals and reversed line array order
    const equivalentInput = makeInput({
      roundingStep: '0.01',
      exchangeRateToInr: '1',
      lines: [
        makeLine({
          lineNumber: 2,
          rfqItemId: ITEM_2_ID,
          costingSheetId: SHEET_2_ID,
          costingQuantityBreakId: null,
          quotedQuantity: '100',
          unitSellingPrice: '200',
          lineDiscountPct: '0',
          gstRatePct: '18',
        }),
        makeLine({
          lineNumber: 1,
          rfqItemId: ITEM_1_ID,
          costingSheetId: SHEET_1_ID,
          quotedQuantity: '100.0',
          unitSellingPrice: '100',
        }),
      ],
    });
    const resB = calculateQuotation(equivalentInput);

    assert.equal(resA.calculationHash, resB.calculationHash);
    assert.deepEqual(resA, resB);

    // Changing any material field produces a different hash
    const modified = makeInput({
      lines: [
        makeLine({ lineNumber: 1, rfqItemId: ITEM_1_ID, costingSheetId: SHEET_1_ID, quotedQuantity: '101.000' }),
        makeLine({
          lineNumber: 2,
          rfqItemId: ITEM_2_ID,
          costingSheetId: SHEET_2_ID,
          costingQuantityBreakId: null,
          unitSellingPrice: '200.0000',
        }),
      ],
    });
    const normalizedMod = validateQuotationCalculationInput(modified);
    assert.notEqual(computeQuotationCalculationHash(normalizedMod), resA.calculationHash);

    // Verify pure module boundary (no database imports in quotation calculator or validation)
    const calcSource = await fs.readFile(
      path.resolve('src/modules/quotations/quotation.calculator.ts'),
      'utf8',
    );
    const valSource = await fs.readFile(
      path.resolve('src/modules/quotations/quotation.validation.ts'),
      'utf8',
    );
    assert.equal(/getDb|withTransaction|drizzle-orm/.test(calcSource), false);
    assert.equal(/getDb|withTransaction|drizzle-orm/.test(valSource), false);
  });

  it('rejects duplicate lines, invalid HSN/SAC codes, and invalid or mismatched costing provenance', () => {
    // Duplicate lineNumber
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            lines: [
              makeLine({ lineNumber: 1, rfqItemId: ITEM_1_ID, costingSheetId: SHEET_1_ID }),
              makeLine({ lineNumber: 1, rfqItemId: ITEM_2_ID, costingSheetId: SHEET_2_ID, costingQuantityBreakId: null }),
            ],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /Duplicate.*lineNumber/i.test(err.message),
    );

    // Invalid HSN/SAC
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            lines: [makeLine({ hsnSacCode: '123' })],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /HSN\/SAC/i.test(err.message),
    );

    // Engineering-invalid costing snapshot
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            lines: [
              makeLine({
                costingSnapshot: {
                  ...makeSnapshot(),
                  isEngineeringValid: false as unknown as true,
                },
              }),
            ],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /engineering-valid/i.test(err.message),
    );

    // Customer mismatch across costing snapshot vs header
    assert.throws(
      () =>
        calculateQuotation(
          makeInput({
            lines: [
              makeLine({
                costingSnapshot: makeSnapshot({ customerId: '99999999-1111-4111-8111-111111111111' }),
              }),
            ],
          }),
        ),
      (err: unknown) => err instanceof ApiError && err.statusCode === 400 && /customerId/i.test(err.message),
    );
  });
});
