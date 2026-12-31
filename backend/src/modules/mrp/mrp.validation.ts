import { z } from 'zod';

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'Expected date format YYYY-MM-DD');

const positiveDecimalStr = z
  .string()
  .trim()
  .regex(/^\d+(\.\d{1,4})?$/, 'Quantity must be a positive decimal with up to 4 fractional digits')
  .refine((v) => Number(v) > 0, 'Quantity must be greater than zero');

const itemMappingSchema = z.object({
  salesOrderItemId: z.string().uuid(),
  partId: z.string().uuid(),
});

const manualIncomingSupplySchema = z
  .object({
    sourceKey: z.string().trim().min(1).max(160),
    sourceReference: z.string().trim().min(1).max(160),
    itemKind: z.enum(['PART', 'RAW_MATERIAL_SIZE']),
    partId: z.string().uuid().nullable().optional(),
    rawMaterialId: z.string().uuid().nullable().optional(),
    rawMaterialSizeId: z.string().uuid().nullable().optional(),
    qty: positiveDecimalStr,
    uom: z.string().trim().min(1).max(30),
    expectedDate: isoDate,
    status: z.enum(['CONFIRMED', 'EXPECTED', 'DRAFT', 'CANCELLED', 'ON_HOLD']).default('CONFIRMED'),
  })
  .superRefine((val, ctx) => {
    if (val.itemKind === 'PART' && !val.partId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'partId is required for PART incoming supply',
        path: ['partId'],
      });
    }
    if (val.itemKind === 'RAW_MATERIAL_SIZE' && (!val.rawMaterialId || !val.rawMaterialSizeId)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'rawMaterialId and rawMaterialSizeId are required for RAW_MATERIAL_SIZE incoming supply',
        path: ['rawMaterialSizeId'],
      });
    }
  });

export const mrpPlanIdParamValidation = {
  params: z.object({
    planId: z.string().uuid(),
  }),
};

export const mrpShortageIdParamValidation = {
  params: z.object({
    shortageId: z.string().uuid(),
  }),
};

export const listMrpPlansValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z
      .enum(['COMPLETED', 'COMPLETED_WITH_WARNINGS', 'SUPERSEDED', 'FAILED'])
      .optional(),
  }),
};

export const getMrpPlanDetailValidation = {
  params: z.object({
    planId: z.string().uuid(),
  }),
  query: z.object({
    runId: z.string().uuid().optional(),
  }),
};

export const compareMrpRunsValidation = {
  params: z.object({
    planId: z.string().uuid(),
  }),
  query: z.object({
    fromRunId: z.string().uuid().optional(),
    toRunId: z.string().uuid().optional(),
  }),
};

export const createMrpPlanValidation = {
  body: z
    .object({
      planName: z.string().trim().min(2).max(200),
      horizonStartDate: isoDate.nullable().optional(),
      horizonEndDate: isoDate.nullable().optional(),
      includeActiveWorkOrders: z.boolean().default(true),
      includeSafetyStock: z.boolean().default(false),
      maxBomDepth: z.coerce.number().int().min(1).max(20).default(20),
      selectedSalesOrderIds: z.array(z.string().uuid()).max(200).default([]),
      selectedWorkOrderIds: z.array(z.string().uuid()).max(200).default([]),
      itemMappings: z.array(itemMappingSchema).max(500).default([]),
      manualIncomingSupplies: z.array(manualIncomingSupplySchema).max(200).default([]),
      notes: z.string().trim().max(1000).nullable().optional(),
      idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    })
    .superRefine((val, ctx) => {
      if (val.horizonStartDate && val.horizonEndDate && val.horizonEndDate < val.horizonStartDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'horizonEndDate cannot be earlier than horizonStartDate',
          path: ['horizonEndDate'],
        });
      }
    }),
};

export const recalculateMrpPlanValidation = {
  params: z.object({
    planId: z.string().uuid(),
  }),
  body: z
    .object({
      horizonStartDate: isoDate.nullable().optional(),
      horizonEndDate: isoDate.nullable().optional(),
      includeActiveWorkOrders: z.boolean().optional(),
      includeSafetyStock: z.boolean().optional(),
      maxBomDepth: z.coerce.number().int().min(1).max(20).optional(),
      selectedSalesOrderIds: z.array(z.string().uuid()).max(200).optional(),
      selectedWorkOrderIds: z.array(z.string().uuid()).max(200).optional(),
      itemMappings: z.array(itemMappingSchema).max(500).optional(),
      manualIncomingSupplies: z.array(manualIncomingSupplySchema).max(200).optional(),
      reason: z.string().trim().max(500).nullable().optional(),
      idempotencyKey: z.string().trim().min(1).max(120).nullable().optional(),
    })
    .superRefine((val, ctx) => {
      if (val.horizonStartDate && val.horizonEndDate && val.horizonEndDate < val.horizonStartDate) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'horizonEndDate cannot be earlier than horizonStartDate',
          path: ['horizonEndDate'],
        });
      }
    }),
};

export const listMrpShortagesValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    status: z
      .enum(['OPEN', 'MATERIAL_REQUEST_PENDING', 'ACKNOWLEDGED', 'RESOLVED'])
      .optional(),
    planId: z.string().uuid().optional(),
    onlyLatestRuns: z
      .union([z.boolean(), z.enum(['true', 'false'])])
      .optional()
      .transform((v) => (v === undefined ? true : v === true || v === 'true')),
  }),
};

export const acknowledgeMrpShortageValidation = {
  params: z.object({
    shortageId: z.string().uuid(),
  }),
  body: z.object({
    notes: z.string().trim().min(3).max(500),
  }),
};
