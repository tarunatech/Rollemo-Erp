import { z } from 'zod';
import { parseStrictFixedDecimal } from '../rfqs/rfq.validation.js';

const uuidSchema = z.string().uuid('Must be a valid UUID');
const isoDateSchema = z
  .string()
  .trim()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must be YYYY-MM-DD');

const qtySchema = (fieldName: string) =>
  z.unknown().transform((val, ctx) => {
    const res = parseStrictFixedDecimal(val, { fieldName, precision: 14, scale: 3, allowZero: false });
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

const challanLineInputSchema = z
  .object({
    salesOrderItemId: uuidSchema,
    salesOrderScheduleId: uuidSchema.nullable().optional(),
    itemConfigId: uuidSchema,
    requestedLotId: uuidSchema.nullable().optional(),
    qcEligibilityId: uuidSchema.nullable().optional(),
    quantity: qtySchema('quantity'),
  })
  .strict();

export const createChallanBodySchema = z
  .object({
    salesOrderId: uuidSchema,
    challanDate: isoDateSchema,
    vehicleNumber: optionalTrimmed(60),
    transporterName: optionalTrimmed(160),
    lrNumber: optionalTrimmed(100),
    notes: optionalTrimmed(2000),
    idempotencyKey: optionalTrimmed(120),
    lines: z.array(challanLineInputSchema).min(1).max(100),
  })
  .strict();

export const updateDraftChallanBodySchema = z
  .object({
    challanDate: isoDateSchema.optional(),
    vehicleNumber: optionalTrimmed(60),
    transporterName: optionalTrimmed(160),
    lrNumber: optionalTrimmed(100),
    notes: optionalTrimmed(2000),
    lines: z.array(challanLineInputSchema).min(1).max(100).optional(),
  })
  .strict();

export const confirmDeliveryBodySchema = z
  .object({
    notes: optionalTrimmed(1000),
    lines: z
      .array(
        z
          .object({
            challanLineId: uuidSchema,
            deliveredQtyDelta: qtySchema('deliveredQtyDelta'),
          })
          .strict(),
      )
      .min(1)
      .max(100),
  })
  .strict();

export const cancelChallanBodySchema = z
  .object({
    reason: z.string().trim().min(3, 'Cancellation reason is required').max(1000),
  })
  .strict();

export const listChallansQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.string().trim().optional(),
  search: z.string().trim().optional(),
  salesOrderId: uuidSchema.optional(),
});
