import { z } from 'zod';
import type {
  QuotationDetailRecord,
  QuotationDiscountType,
  QuotationGstSupplyType,
  QuotationLineCommandPayload,
  QuotationStatus,
  QuotationTaxRegime,
  QuotationTaxTreatment,
  QuotationTermCategory,
  QuotationTermInputPayload,
  UpdateDraftQuotationPayload,
} from '../types/quotations.types';

export const QUOTATION_STATUSES: readonly QuotationStatus[] = [
  'DRAFT',
  'SUBMITTED_FOR_APPROVAL',
  'APPROVED',
  'REJECTED',
  'ISSUED',
  'SENT',
  'ACCEPTED',
  'EXPIRED',
  'CANCELLED',
  'SUPERSEDED',
] as const;

export const QUOTATION_TAX_REGIMES: readonly QuotationTaxRegime[] = ['GST', 'NONE'] as const;

export const QUOTATION_GST_SUPPLY_TYPES: readonly QuotationGstSupplyType[] = [
  'INTRA_STATE',
  'INTER_STATE',
  'EXPORT_ZERO_RATED',
  'EXEMPT',
] as const;

export const QUOTATION_DISCOUNT_TYPES: readonly QuotationDiscountType[] = [
  'NONE',
  'PERCENTAGE',
  'FIXED_AMOUNT',
] as const;

export const QUOTATION_TAX_TREATMENTS: readonly QuotationTaxTreatment[] = [
  'TAXABLE',
  'EXEMPT',
  'EXPORT_ZERO_RATED',
] as const;

export const QUOTATION_TERM_CATEGORIES: readonly QuotationTermCategory[] = [
  'PAYMENT',
  'DELIVERY',
  'WARRANTY',
  'PACKING',
  'INSPECTION',
  'FREIGHT',
  'VALIDITY',
  'TAX_STATUTORY',
  'GENERAL',
] as const;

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

const HSN_SAC_PATTERN = /^(?:\d{4}|\d{6}|\d{8})$/;

function checkFixedDecimal(
  val: string,
  opts: {
    label: string;
    precision: number;
    scale: number;
    allowZero: boolean;
    maxDecimal?: number;
  },
): string | null {
  const trimmed = val.trim();
  const maxIntDigits = opts.precision - opts.scale;
  const pattern = new RegExp(`^\\d{1,${maxIntDigits}}(\\.\\d{1,${opts.scale}})?$`);
  if (!pattern.test(trimmed)) {
    return `${opts.label} must be a non-negative decimal with up to ${maxIntDigits} integer digits and ${opts.scale} decimal places.`;
  }
  const num = Number(trimmed);
  if (!Number.isFinite(num) || (!opts.allowZero && num <= 0) || num < 0) {
    return `${opts.label} must be ${opts.allowZero ? 'zero or positive' : 'strictly greater than zero'}.`;
  }
  if (opts.maxDecimal !== undefined && num > opts.maxDecimal) {
    return `${opts.label} must not exceed ${opts.maxDecimal}.`;
  }
  return null;
}

function requiredDecimalString(opts: {
  label: string;
  precision: number;
  scale: number;
  allowZero: boolean;
  maxDecimal?: number;
}) {
  return z.string().superRefine((val, ctx) => {
    if (!val.trim()) {
      ctx.addIssue({ code: 'custom', message: `${opts.label} is required.` });
      return;
    }
    const err = checkFixedDecimal(val, opts);
    if (err) ctx.addIssue({ code: 'custom', message: err });
  });
}

function emptyToNull(v: string): string | null {
  const t = v.trim();
  return t.length > 0 ? t : null;
}

export const quotationTermFormSchema = z.object({
  category: z.enum(QUOTATION_TERM_CATEGORIES as [QuotationTermCategory, ...QuotationTermCategory[]]),
  title: z.string().trim().min(1, 'Term title is required.').max(160),
  body: z.string().trim().min(1, 'Term body is required.').max(5000),
});

export type QuotationTermFormValues = z.infer<typeof quotationTermFormSchema>;

export const quotationHeaderEditorSchema = z
  .object({
    contactId: z.string(),
    currencyCode: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{3}$/, 'Currency code must be a 3-letter ISO code (e.g. INR, USD).'),
    exchangeRateToInr: requiredDecimalString({
      label: 'Exchange rate to INR',
      precision: 14,
      scale: 6,
      allowZero: false,
    }),
    validityDays: z
      .string()
      .trim()
      .refine((v) => /^\d+$/.test(v) && Number(v) >= 1 && Number(v) <= 3650, {
        message: 'Validity days must be between 1 and 3650.',
      }),
    taxRegime: z.enum(['GST', 'NONE']),
    gstSupplyType: z.enum(['', 'INTRA_STATE', 'INTER_STATE', 'EXPORT_ZERO_RATED', 'EXEMPT']),
    placeOfSupplyState: z.string().max(100),
    supplyTypeOverrideReason: z.string().max(500),
    headerDiscountType: z.enum(['NONE', 'PERCENTAGE', 'FIXED_AMOUNT']),
    headerDiscountValue: requiredDecimalString({
      label: 'Header discount value',
      precision: 16,
      scale: 4,
      allowZero: true,
    }),
    roundingStep: requiredDecimalString({
      label: 'Rounding step',
      precision: 10,
      scale: 4,
      allowZero: false,
    }),
    internalNotes: z.string().max(2000),
  })
  .superRefine((vals, ctx) => {
    if (vals.currencyCode.toUpperCase() === 'INR' && vals.exchangeRateToInr.trim() !== '1.000000') {
      ctx.addIssue({
        code: 'custom',
        path: ['exchangeRateToInr'],
        message: 'Exchange rate to INR must equal 1.000000 when currency is INR.',
      });
    }
    if (vals.taxRegime === 'GST' && !vals.gstSupplyType) {
      ctx.addIssue({
        code: 'custom',
        path: ['gstSupplyType'],
        message: 'GST supply type is required when tax regime is GST.',
      });
    }
    if (vals.headerDiscountType === 'NONE' && Number(vals.headerDiscountValue) !== 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['headerDiscountValue'],
        message: 'Header discount value must be 0.0000 when discount type is NONE.',
      });
    }
    if (vals.headerDiscountType === 'PERCENTAGE' && Number(vals.headerDiscountValue) > 100) {
      ctx.addIssue({
        code: 'custom',
        path: ['headerDiscountValue'],
        message: 'Percentage discount cannot exceed 100.',
      });
    }
  });

export type QuotationHeaderEditorValues = z.infer<typeof quotationHeaderEditorSchema>;

export const quotationLineEditorSchema = z
  .object({
    rfqItemId: z.string().uuid(),
    costingQuantityBreakId: z.string(),
    quotedQuantity: requiredDecimalString({
      label: 'Quoted quantity',
      precision: 14,
      scale: 3,
      allowZero: false,
    }),
    unitSellingPrice: requiredDecimalString({
      label: 'Unit selling price',
      precision: 16,
      scale: 4,
      allowZero: true,
    }),
    lineDiscountPct: requiredDecimalString({
      label: 'Line discount %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    hsnSacCode: z.string().trim().max(16),
    gstRatePct: requiredDecimalString({
      label: 'Line GST %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    oneTimeToolingAmount: requiredDecimalString({
      label: 'One-time tooling amount',
      precision: 16,
      scale: 4,
      allowZero: true,
    }),
    oneTimeToolingDescription: z.string().max(240),
    oneTimeToolingTaxTreatment: z.enum(['TAXABLE', 'EXEMPT', 'EXPORT_ZERO_RATED']),
    oneTimeToolingHsnSac: z.string().trim().max(16),
    oneTimeToolingGstRatePct: requiredDecimalString({
      label: 'Tooling GST %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    oneTimeChargesAmount: requiredDecimalString({
      label: 'One-time other charges',
      precision: 16,
      scale: 4,
      allowZero: true,
    }),
    oneTimeChargesDescription: z.string().max(240),
    oneTimeChargesTaxTreatment: z.enum(['TAXABLE', 'EXEMPT', 'EXPORT_ZERO_RATED']),
    oneTimeChargesHsnSac: z.string().trim().max(16),
    oneTimeChargesGstRatePct: requiredDecimalString({
      label: 'Other charges GST %',
      precision: 7,
      scale: 4,
      allowZero: true,
      maxDecimal: 100,
    }),
    drawingReference: z.string().max(160),
    commercialNotes: z.string().max(2000),
  })
  .superRefine((vals, ctx) => {
    if (vals.hsnSacCode && !HSN_SAC_PATTERN.test(vals.hsnSacCode)) {
      ctx.addIssue({
        code: 'custom',
        path: ['hsnSacCode'],
        message: 'HSN/SAC code must be 4, 6, or 8 digits.',
      });
    }
    if (vals.oneTimeToolingHsnSac && !HSN_SAC_PATTERN.test(vals.oneTimeToolingHsnSac)) {
      ctx.addIssue({
        code: 'custom',
        path: ['oneTimeToolingHsnSac'],
        message: 'Tooling HSN/SAC code must be 4, 6, or 8 digits.',
      });
    }
    if (vals.oneTimeChargesHsnSac && !HSN_SAC_PATTERN.test(vals.oneTimeChargesHsnSac)) {
      ctx.addIssue({
        code: 'custom',
        path: ['oneTimeChargesHsnSac'],
        message: 'Charges HSN/SAC code must be 4, 6, or 8 digits.',
      });
    }
  });

export type QuotationLineEditorValues = z.infer<typeof quotationLineEditorSchema>;

export function mapHeaderToEditorValues(detail: QuotationDetailRecord): QuotationHeaderEditorValues {
  const h = detail.header;
  return {
    contactId: h.contactId ?? '',
    currencyCode: h.currencyCode,
    exchangeRateToInr: h.exchangeRateToInr,
    validityDays: String(h.validityDays),
    taxRegime: h.taxRegime,
    gstSupplyType: h.gstSupplyType ?? '',
    placeOfSupplyState: h.placeOfSupplyState ?? '',
    supplyTypeOverrideReason: '',
    headerDiscountType: h.headerDiscountType,
    headerDiscountValue: h.headerDiscountValue,
    roundingStep: h.roundingStep,
    internalNotes: h.internalNotes ?? '',
  };
}

export function mapHeaderEditorToPayload(
  values: QuotationHeaderEditorValues,
): UpdateDraftQuotationPayload {
  return {
    contactId: emptyToNull(values.contactId),
    currencyCode: values.currencyCode.trim().toUpperCase(),
    exchangeRateToInr: values.exchangeRateToInr.trim(),
    validityDays: Number(values.validityDays.trim()),
    taxRegime: values.taxRegime,
    gstSupplyType: values.taxRegime === 'GST' ? (values.gstSupplyType || 'INTRA_STATE') : null,
    placeOfSupplyState: emptyToNull(values.placeOfSupplyState),
    supplyTypeOverrideReason: emptyToNull(values.supplyTypeOverrideReason),
    headerDiscountType: values.headerDiscountType,
    headerDiscountValue:
      values.headerDiscountType === 'NONE' ? '0.0000' : values.headerDiscountValue.trim(),
    roundingStep: values.roundingStep.trim(),
    internalNotes: emptyToNull(values.internalNotes),
  };
}

export function mapDetailLineToPayload(
  line: QuotationDetailRecord['items'][number],
): QuotationLineCommandPayload {
  const toolingCharge = line.charges.find((c) => c.chargeCategory === 'TOOLING') ?? null;
  const otherCharge = line.charges.find((c) => c.chargeCategory === 'OTHER') ?? null;
  return {
    lineNumber: line.lineNumber,
    rfqItemId: line.rfqItemId,
    costingQuantityBreakId: line.costingQuantityBreakId,
    quotedQuantity: line.quotedQuantity,
    unitSellingPrice: line.unitSellingPrice,
    lineDiscountPct: line.lineDiscountPct,
    hsnSacCode: line.hsnSacCode,
    gstRatePct: line.gstRatePct,
    oneTimeToolingAmount: toolingCharge?.amount ?? line.oneTimeToolingAmount,
    oneTimeToolingDescription: toolingCharge?.description ?? null,
    oneTimeToolingTax: toolingCharge
      ? {
          taxTreatment: toolingCharge.taxTreatment,
          hsnSacCode: toolingCharge.hsnSacCode,
          gstRatePct: toolingCharge.gstRatePct,
          discountEligible: toolingCharge.discountEligible,
        }
      : null,
    oneTimeChargesAmount: otherCharge?.amount ?? line.oneTimeChargesAmount,
    oneTimeChargesDescription: otherCharge?.description ?? null,
    oneTimeChargesTax: otherCharge
      ? {
          taxTreatment: otherCharge.taxTreatment,
          hsnSacCode: otherCharge.hsnSacCode,
          gstRatePct: otherCharge.gstRatePct,
          discountEligible: otherCharge.discountEligible,
        }
      : null,
    drawingReference: line.drawingReference,
    commercialNotes: line.commercialNotes,
  };
}

export function buildAllDetailLinePayloads(
  detail: QuotationDetailRecord,
): QuotationLineCommandPayload[] {
  return detail.items.map(mapDetailLineToPayload);
}

export function mapTermsToPayloads(
  terms: QuotationDetailRecord['terms'],
): QuotationTermInputPayload[] {
  return terms.map((t, idx) => ({
    clauseOrder: t.clauseOrder ?? idx + 1,
    category: t.category,
    title: t.title,
    body: t.body,
  }));
}
