import { z } from 'zod';
import { ApiError } from '../../utils/ApiError.js';
import { parseStrictFixedDecimal } from '../rfqs/rfq.validation.js';

const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const SHA256_HEX_PATTERN = /^[0-9a-f]{64}$/;

const uuidSchema = z.string().uuid('Must be a valid UUID');

const isoDateStringSchema = z
  .string()
  .trim()
  .regex(ISO_DATE_PATTERN, 'Date must be formatted as YYYY-MM-DD')
  .refine((val) => {
    const d = new Date(`${val}T00:00:00.000Z`);
    return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === val;
  }, 'Invalid calendar date');

function createDecimalStringZodSchema(opts: {
  fieldName: string;
  precision: number;
  scale: number;
  allowZero: boolean;
}) {
  return z.unknown().transform((val, ctx) => {
    const parsed = parseStrictFixedDecimal(val, opts);
    if (!parsed.ok) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: parsed.message });
      return z.NEVER;
    }
    return parsed.value;
  });
}

const qtySchema = (fieldName: string) =>
  createDecimalStringZodSchema({
    fieldName,
    precision: 14,
    scale: 3,
    allowZero: false,
  });

const nullableTrimmedString = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `Text must not exceed ${maxLen} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional();

const requiredNullString = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `Text must not exceed ${maxLen} characters`)
    .transform((v) => (v.length === 0 ? null : v))
    .nullable()
    .optional()
    .transform((v) => v ?? null);

const addressSnapshotSchema = z
  .object({
    address: requiredNullString(500),
    city: requiredNullString(100),
    state: requiredNullString(100),
    country: requiredNullString(100),
    postalCode: requiredNullString(20),
  })
  .strict();

export const deliveryScheduleInputSchema = z
  .object({
    scheduleNumber: z.number().int().min(1).optional(),
    scheduledQuantity: qtySchema('scheduledQuantity'),
    requestedDeliveryDate: isoDateStringSchema,
    committedDeliveryDate: isoDateStringSchema.nullable().optional(),
    deliveryLocationName: nullableTrimmedString(200),
    deliveryLocationSnapshot: addressSnapshotSchema.nullable().optional(),
    remarks: nullableTrimmedString(2000),
  })
  .strict();

export const createSalesOrderItemInputSchema = z
  .object({
    quotationItemId: uuidSchema,
    orderedQuantity: qtySchema('orderedQuantity').optional(),
    includeOneTimeCharges: z.boolean().optional(),
    deliveryCommitmentDate: isoDateStringSchema.nullable().optional(),
    deliveryCommitmentRef: nullableTrimmedString(120),
    commercialNotes: nullableTrimmedString(2000),
    deliverySchedules: z.array(deliveryScheduleInputSchema).max(50).optional(),
  })
  .strict();

export const createSalesOrderInputSchema = z
  .object({
    customerId: uuidSchema,
    quotationId: uuidSchema,
    expectedQuotationRevision: z.number().int().min(1).optional(),
    expectedQuotationCalculationHash: z
      .string()
      .trim()
      .toLowerCase()
      .regex(SHA256_HEX_PATTERN, 'Invalid SHA-256 calculation hash')
      .optional(),
    contactId: uuidSchema.nullable().optional(),
    orderDate: isoDateStringSchema.optional(),
    requestedDeliveryDate: isoDateStringSchema.nullable().optional(),
    committedDeliveryDate: isoDateStringSchema.nullable().optional(),
    customerPoNumber: z.string().trim().min(1).max(120).optional(),
    customerPoDate: isoDateStringSchema.nullable().optional(),
    customerReference: nullableTrimmedString(160),
    customerInstructions: nullableTrimmedString(5000),
    commercialReference: nullableTrimmedString(160),
    internalNotes: nullableTrimmedString(5000),
    shippingAddressSnapshot: addressSnapshotSchema.nullable().optional(),
    items: z
      .array(createSalesOrderItemInputSchema)
      .min(1, 'At least one quotation item must be selected')
      .max(200)
      .optional(),
  })
  .strict();

export const updateDraftSalesOrderInputSchema = z
  .object({
    contactId: uuidSchema.nullable().optional(),
    orderDate: isoDateStringSchema.optional(),
    requestedDeliveryDate: isoDateStringSchema.nullable().optional(),
    committedDeliveryDate: isoDateStringSchema.nullable().optional(),
    customerPoNumber: z.string().trim().min(1).max(120).nullable().optional(),
    customerPoDate: isoDateStringSchema.nullable().optional(),
    customerReference: nullableTrimmedString(160),
    customerInstructions: nullableTrimmedString(5000),
    commercialReference: nullableTrimmedString(160),
    internalNotes: nullableTrimmedString(5000),
    shippingAddressSnapshot: addressSnapshotSchema.nullable().optional(),
    items: z
      .array(
        z
          .object({
            salesOrderItemId: uuidSchema,
            orderedQuantity: qtySchema('orderedQuantity').optional(),
            deliveryCommitmentDate: isoDateStringSchema.nullable().optional(),
            deliveryCommitmentRef: nullableTrimmedString(120),
            commercialNotes: nullableTrimmedString(2000),
          })
          .strict(),
      )
      .min(1)
      .max(200)
      .optional(),
  })
  .strict();

export const upsertItemDeliverySchedulesInputSchema = z
  .object({
    schedules: z
      .array(
        z
          .object({
            scheduleId: uuidSchema.optional(),
            scheduleNumber: z.number().int().min(1),
            scheduledQuantity: qtySchema('scheduledQuantity'),
            requestedDeliveryDate: isoDateStringSchema,
            committedDeliveryDate: isoDateStringSchema.nullable().optional(),
            deliveryLocationName: nullableTrimmedString(200),
            deliveryLocationSnapshot: addressSnapshotSchema.nullable().optional(),
            status: z.enum(['PENDING', 'COMMITTED', 'CANCELLED']).optional(),
            remarks: nullableTrimmedString(2000),
          })
          .strict(),
      )
      .max(100),
  })
  .strict();

export const submitSalesOrderInputSchema = z
  .object({
    remarks: nullableTrimmedString(2000),
  })
  .strict();

export const approveSalesOrderInputSchema = z
  .object({
    approvalNotes: nullableTrimmedString(2000),
  })
  .strict();

export const rejectSalesOrderInputSchema = z
  .object({
    reason: z.string().trim().min(3, 'Rejection reason is required').max(2000),
  })
  .strict();

export const confirmSalesOrderInputSchema = z
  .object({
    remarks: nullableTrimmedString(2000),
    committedDeliveryDate: isoDateStringSchema.nullable().optional(),
  })
  .strict();

export const holdSalesOrderInputSchema = z
  .object({
    reason: z.string().trim().min(3, 'Hold reason is required').max(2000),
  })
  .strict();

export const resumeSalesOrderInputSchema = z
  .object({
    remarks: nullableTrimmedString(2000),
  })
  .strict();

export const cancelSalesOrderInputSchema = z
  .object({
    reason: z.string().trim().min(3, 'Cancellation reason is required').max(2000),
  })
  .strict();

export const requestAmendmentInputSchema = z
  .object({
    amendmentReason: z.string().trim().min(5, 'Amendment reason is required').max(2000),
    customerPoNumber: z.string().trim().min(1).max(120).optional(),
    customerPoDate: isoDateStringSchema.optional(),
    customerReference: nullableTrimmedString(160),
    customerInstructions: nullableTrimmedString(5000),
    commercialReference: nullableTrimmedString(160),
    requestedDeliveryDate: isoDateStringSchema.nullable().optional(),
    committedDeliveryDate: isoDateStringSchema.nullable().optional(),
    items: z
      .array(
        z
          .object({
            salesOrderItemId: uuidSchema,
            orderedQuantity: qtySchema('orderedQuantity'),
            deliveryCommitmentDate: isoDateStringSchema.nullable().optional(),
            deliveryCommitmentRef: nullableTrimmedString(120),
            commercialNotes: nullableTrimmedString(2000),
          })
          .strict(),
      )
      .max(200)
      .optional(),
    deliverySchedules: z
      .array(
        z
          .object({
            salesOrderItemId: uuidSchema,
            scheduleId: uuidSchema.nullable().optional(),
            scheduleNumber: z.number().int().min(1),
            scheduledQuantity: qtySchema('scheduledQuantity'),
            requestedDeliveryDate: isoDateStringSchema,
            committedDeliveryDate: isoDateStringSchema.nullable().optional(),
            deliveryLocationName: nullableTrimmedString(200),
            deliveryLocationSnapshot: addressSnapshotSchema.nullable().optional(),
            status: z.enum(['PENDING', 'COMMITTED', 'CANCELLED']).optional(),
            remarks: nullableTrimmedString(2000),
          })
          .strict(),
      )
      .max(200)
      .optional(),
  })
  .strict();

export const approveAmendmentInputSchema = z
  .object({
    reviewNotes: nullableTrimmedString(2000),
  })
  .strict();

export const rejectAmendmentInputSchema = z
  .object({
    reviewNotes: z.string().trim().min(3, 'Rejection notes are required').max(2000),
  })
  .strict();

export const salesOrderStatusSchema = z.enum([
  'DRAFT',
  'PENDING_APPROVAL',
  'CONFIRMED',
  'ON_HOLD',
  'PARTIALLY_COMPLETED',
  'COMPLETED',
  'CANCELLED',
]);

export const listSalesOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    customerId: uuidSchema.optional(),
    quotationId: uuidSchema.optional(),
    status: salesOrderStatusSchema.optional(),
    orderDateFrom: isoDateStringSchema.optional(),
    orderDateTo: isoDateStringSchema.optional(),
    sortBy: z
      .enum(['createdAt', 'updatedAt', 'orderDate', 'salesOrderNumber', 'status', 'grandTotal'])
      .optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const salesOrderIdParamValidation = {
  params: z.object({ salesOrderId: uuidSchema }),
};

export const salesOrderItemParamValidation = {
  params: z.object({ salesOrderId: uuidSchema, salesOrderItemId: uuidSchema }),
};

export const salesOrderAmendmentParamValidation = {
  params: z.object({ salesOrderId: uuidSchema, amendmentId: uuidSchema }),
};

export const salesOrderDocumentParamValidation = {
  params: z.object({ salesOrderId: uuidSchema, documentId: uuidSchema }),
};

export const listSalesOrdersValidation = { query: listSalesOrdersQuerySchema };
export const createSalesOrderValidation = { body: createSalesOrderInputSchema };
export const updateDraftSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: updateDraftSalesOrderInputSchema,
};
export const upsertItemDeliverySchedulesValidation = {
  ...salesOrderItemParamValidation,
  body: upsertItemDeliverySchedulesInputSchema,
};
export const submitSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: submitSalesOrderInputSchema.optional().default({}),
};
export const approveSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: approveSalesOrderInputSchema.optional().default({}),
};
export const rejectSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: rejectSalesOrderInputSchema,
};
export const confirmSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: confirmSalesOrderInputSchema.optional().default({}),
};
export const holdSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: holdSalesOrderInputSchema,
};
export const resumeSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: resumeSalesOrderInputSchema.optional().default({}),
};
export const cancelSalesOrderValidation = {
  ...salesOrderIdParamValidation,
  body: cancelSalesOrderInputSchema,
};
export const requestAmendmentValidation = {
  ...salesOrderIdParamValidation,
  body: requestAmendmentInputSchema,
};
export const approveAmendmentValidation = {
  ...salesOrderAmendmentParamValidation,
  body: approveAmendmentInputSchema.optional().default({}),
};
export const rejectAmendmentValidation = {
  ...salesOrderAmendmentParamValidation,
  body: rejectAmendmentInputSchema,
};

export const uploadSalesOrderDocumentQueryValidation = {
  ...salesOrderIdParamValidation,
  query: z.object({
    documentKind: z
      .enum(['CUSTOMER_PO', 'AMENDMENT_DOC', 'COMMERCIAL_ANNEXURE'])
      .default('CUSTOMER_PO'),
    remarks: nullableTrimmedString(1000),
  }),
};

export type CreateSalesOrderServiceInput = z.infer<typeof createSalesOrderInputSchema>;
export type UpdateDraftSalesOrderServiceInput = z.infer<typeof updateDraftSalesOrderInputSchema>;
export type UpsertItemDeliverySchedulesServiceInput = z.infer<
  typeof upsertItemDeliverySchedulesInputSchema
>;
export type SubmitSalesOrderServiceInput = z.infer<typeof submitSalesOrderInputSchema>;
export type ApproveSalesOrderServiceInput = z.infer<typeof approveSalesOrderInputSchema>;
export type RejectSalesOrderServiceInput = z.infer<typeof rejectSalesOrderInputSchema>;
export type ConfirmSalesOrderServiceInput = z.infer<typeof confirmSalesOrderInputSchema>;
export type HoldSalesOrderServiceInput = z.infer<typeof holdSalesOrderInputSchema>;
export type ResumeSalesOrderServiceInput = z.infer<typeof resumeSalesOrderInputSchema>;
export type CancelSalesOrderServiceInput = z.infer<typeof cancelSalesOrderInputSchema>;
export type RequestAmendmentServiceInput = z.infer<typeof requestAmendmentInputSchema>;
export type ApproveAmendmentServiceInput = z.infer<typeof approveAmendmentInputSchema>;
export type RejectAmendmentServiceInput = z.infer<typeof rejectAmendmentInputSchema>;
export type ListSalesOrdersQuery = z.infer<typeof listSalesOrdersQuerySchema>;

export function parseSalesOrderCommand<S extends z.ZodTypeAny>(schemaDef: S, input: unknown): z.infer<S> {
  const result = schemaDef.safeParse(input);
  if (!result.success) {
    throw ApiError.badRequest('Validation failed', result.error.flatten());
  }
  return result.data;
}
