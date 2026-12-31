import { z } from 'zod';
import { parseStrictFixedDecimal } from '../rfqs/rfq.validation.js';

const uuidSchema = z.string().uuid('Must be a valid UUID');
const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

const decimalSchema = (fieldName: string, precision: number, scale: number, allowZero: boolean) =>
  z.unknown().transform((val, ctx) => {
    const res = parseStrictFixedDecimal(val, { fieldName, precision, scale, allowZero });
    if (!res.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: res.message });
      return z.NEVER;
    }
    return res.value;
  });

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

export const createSalesInvoiceBodySchema = z
  .object({
    salesOrderId: uuidSchema,
    invoiceType: z.enum(['DOMESTIC_GST', 'EXPORT_COMMERCIAL']).default('DOMESTIC_GST'),
    exportTaxTreatment: z.enum(['LUT_ZERO_RATED', 'IGST_PAID']).nullable().optional(),
    dispatchChallanId: uuidSchema.nullable().optional(),
    dispatchReference: optionalTrimmed(80),
    invoiceDate: isoDateSchema,
    dueDate: isoDateSchema.nullable().optional(),
    currencyCode: z.string().trim().length(3).optional(),
    exchangeRateToInr: decimalSchema('exchangeRateToInr', 14, 6, false).optional(),
    placeOfSupplyState: optionalTrimmed(100),
    idempotencyKey: optionalTrimmed(120),
    notes: optionalTrimmed(2000),
    lines: z
      .array(
        z
          .object({
            salesOrderItemId: uuidSchema,
            quantity: decimalSchema('quantity', 14, 3, false),
            hsnSacCode: optionalTrimmed(20),
            gstRatePct: decimalSchema('gstRatePct', 7, 4, true).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const updateSalesInvoiceBodySchema = z
  .object({
    invoiceDate: isoDateSchema.optional(),
    dueDate: isoDateSchema.nullable().optional(),
    dispatchReference: optionalTrimmed(80),
    placeOfSupplyState: optionalTrimmed(100),
    exportTaxTreatment: z.enum(['LUT_ZERO_RATED', 'IGST_PAID']).nullable().optional(),
    exchangeRateToInr: decimalSchema('exchangeRateToInr', 14, 6, false).optional(),
    notes: optionalTrimmed(2000),
    lines: z
      .array(
        z
          .object({
            salesOrderItemId: uuidSchema,
            quantity: decimalSchema('quantity', 14, 3, false),
            hsnSacCode: optionalTrimmed(20),
            gstRatePct: decimalSchema('gstRatePct', 7, 4, true).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(100)
      .optional(),
  })
  .strict();

export const cancelInvoiceBodySchema = z
  .object({
    reason: z.string().trim().min(3, 'Cancellation reason is required').max(1000),
  })
  .strict();

export const reversePaymentBodySchema = z
  .object({
    reason: z.string().trim().min(3, 'Reversal reason is required').max(1000),
  })
  .strict();

export const createPurchaseInvoiceBodySchema = z
  .object({
    vendorId: uuidSchema,
    purchaseOrderId: uuidSchema,
    grnId: uuidSchema.nullable().optional(),
    vendorInvoiceNumber: z.string().trim().min(1).max(80),
    vendorInvoiceDate: isoDateSchema,
    dueDate: isoDateSchema.nullable().optional(),
    currencyCode: z.string().trim().length(3).default('INR'),
    exchangeRateToInr: decimalSchema('exchangeRateToInr', 14, 6, false).optional(),
    placeOfSupplyState: optionalTrimmed(100),
    supportingDocumentId: uuidSchema.nullable().optional(),
    idempotencyKey: optionalTrimmed(120),
    notes: optionalTrimmed(2000),
    lines: z
      .array(
        z
          .object({
            purchaseOrderLineId: uuidSchema,
            grnLineId: uuidSchema,
            quantity: decimalSchema('quantity', 14, 4, false),
            unitRate: decimalSchema('unitRate', 16, 4, true),
            discountPct: decimalSchema('discountPct', 7, 4, true).optional(),
            gstRatePct: decimalSchema('gstRatePct', 7, 4, true),
            hsnSacCode: optionalTrimmed(20),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const approvePurchaseInvoiceBodySchema = z
  .object({
    overrideMismatch: z.boolean().optional(),
    notes: optionalTrimmed(1000),
  })
  .strict();

export const updatePurchaseInvoiceBodySchema = z
  .object({
    grnId: uuidSchema.nullable().optional(),
    vendorInvoiceNumber: z.string().trim().min(1).max(80).optional(),
    vendorInvoiceDate: isoDateSchema.optional(),
    dueDate: isoDateSchema.nullable().optional(),
    currencyCode: z.string().trim().length(3).optional(),
    exchangeRateToInr: decimalSchema('exchangeRateToInr', 14, 6, false).optional(),
    placeOfSupplyState: optionalTrimmed(100),
    supportingDocumentId: uuidSchema.nullable().optional(),
    notes: optionalTrimmed(2000),
    lines: z
      .array(
        z
          .object({
            purchaseOrderLineId: uuidSchema,
            grnLineId: uuidSchema,
            quantity: decimalSchema('quantity', 14, 4, false),
            unitRate: decimalSchema('unitRate', 16, 4, true),
            discountPct: decimalSchema('discountPct', 7, 4, true).optional(),
            gstRatePct: decimalSchema('gstRatePct', 7, 4, true),
            hsnSacCode: optionalTrimmed(20),
          })
          .strict(),
      )
      .min(1)
      .max(100)
      .optional(),
  })
  .strict();

export const recordPaymentBodySchema = z
  .object({
    partyId: uuidSchema,
    paymentDate: isoDateSchema,
    currencyCode: z.string().trim().length(3).default('INR'),
    exchangeRateToInr: decimalSchema('exchangeRateToInr', 14, 6, false).optional(),
    totalAmount: decimalSchema('totalAmount', 18, 4, false),
    paymentMethod: z.enum(['RTGS', 'NEFT', 'IMPS', 'UPI', 'CHEQUE', 'WIRE_TRANSFER', 'OTHER']),
    referenceNumber: z.string().trim().min(1, 'Reference / UTR / RTGS number is required').max(120),
    bankAccountLabel: optionalTrimmed(160),
    idempotencyKey: optionalTrimmed(120),
    notes: optionalTrimmed(2000),
    allocations: z
      .array(
        z
          .object({
            invoiceId: uuidSchema,
            allocatedAmount: decimalSchema('allocatedAmount', 18, 4, false),
          })
          .strict(),
      )
      .min(1)
      .max(50),
  })
  .strict();

export const listFinanceQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().trim().optional(),
  search: z.string().trim().optional(),
});
