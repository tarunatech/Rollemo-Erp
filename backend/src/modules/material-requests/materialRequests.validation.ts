import { z } from 'zod';

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date format YYYY-MM-DD');

const positiveDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Quantity must be a positive decimal with up to 4 decimals')
  .refine((v) => Number(v) > 0, 'Quantity must be greater than zero');

const nonNegativeDecimal = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Quantity must be a non-negative decimal with up to 4 decimals');

const mrLineSchema = z
  .object({
    itemKind: z.enum(['PART', 'RAW_MATERIAL_SIZE']),
    partId: z.string().uuid().nullable().optional(),
    rawMaterialId: z.string().uuid().nullable().optional(),
    rawMaterialSizeId: z.string().uuid().nullable().optional(),
    requestedQty: positiveDecimal,
    uom: z.string().trim().min(1).max(30),
    requiredByDate: isoDate.nullable().optional(),
    remarks: z.string().trim().max(500).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.itemKind === 'PART' && !val.partId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'partId is required when itemKind is PART',
        path: ['partId'],
      });
    }
    if (val.itemKind === 'RAW_MATERIAL_SIZE' && (!val.rawMaterialId || !val.rawMaterialSizeId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rawMaterialId and rawMaterialSizeId are required for RAW_MATERIAL_SIZE',
        path: ['rawMaterialSizeId'],
      });
    }
  });

export const mrIdParamValidation = {
  params: z.object({
    id: z.string().uuid(),
  }),
};

export const listMaterialRequestsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z
      .enum([
        'DRAFT',
        'SUBMITTED',
        'PARTIALLY_APPROVED',
        'APPROVED',
        'PARTIALLY_FULFILLED',
        'FULFILLED',
        'REJECTED',
        'CANCELLED',
      ])
      .optional(),
    sourceType: z.enum(['MANUAL', 'WORK_ORDER', 'MRP_SHORTAGE']).optional(),
    department: z.string().trim().max(120).optional(),
  }),
};

export const createMaterialRequestValidation = {
  body: z.object({
    sourceType: z.enum(['MANUAL', 'WORK_ORDER']).default('MANUAL'),
    requestingDepartment: z.string().trim().min(2).max(120),
    workOrderId: z.string().uuid().nullable().optional(),
    requiredByDate: isoDate,
    purpose: z.string().trim().min(2).max(240),
    remarks: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(mrLineSchema).min(1).max(200),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const updateMaterialRequestValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    requestingDepartment: z.string().trim().min(2).max(120).optional(),
    requiredByDate: isoDate.optional(),
    purpose: z.string().trim().min(2).max(240).optional(),
    remarks: z.string().trim().max(1000).nullable().optional(),
    lines: z.array(mrLineSchema).min(1).max(200).optional(),
  }),
};

export const createFromMrpValidation = {
  body: z.object({
    mrpPlanRunId: z.string().uuid(),
    requestingDepartment: z.string().trim().min(2).max(120),
    requiredByDate: isoDate,
    purpose: z.string().trim().min(2).max(240),
    remarks: z.string().trim().max(1000).nullable().optional(),
    shortageSelections: z
      .array(
        z.object({
          mrpShortageId: z.string().uuid(),
          requestedQty: positiveDecimal,
          remarks: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .min(1)
      .max(200),
    idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
  }),
};

export const submitMaterialRequestValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    notes: z.string().trim().max(500).nullable().optional(),
  }),
};

export const reviewMaterialRequestValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    notes: z.string().trim().max(500).nullable().optional(),
    lineDecisions: z
      .array(
        z.object({
          lineId: z.string().uuid(),
          approvedQty: nonNegativeDecimal,
          decision: z.enum(['APPROVE', 'REJECT']),
          remarks: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .min(1),
  }),
};

export const cancelMaterialRequestValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    reason: z.string().trim().min(3).max(500),
  }),
};

export const fulfillMaterialRequestValidation = {
  params: z.object({ id: z.string().uuid() }),
  body: z.object({
    notes: z.string().trim().max(500).nullable().optional(),
    lines: z
      .array(
        z
          .object({
            lineId: z.string().uuid(),
            fulfillQty: positiveDecimal,
            inventoryIssueId: z.string().uuid().nullable().optional(),
            inventoryReservationId: z.string().uuid().nullable().optional(),
            remarks: z.string().trim().max(500).nullable().optional(),
          })
          .superRefine((v, ctx) => {
            if (!v.inventoryIssueId && !v.inventoryReservationId) {
              ctx.addIssue({
                code: z.ZodIssueCode.custom,
                message: 'Either inventoryIssueId or inventoryReservationId must be provided',
                path: ['inventoryIssueId'],
              });
            }
          }),
      )
      .min(1),
  }),
};
