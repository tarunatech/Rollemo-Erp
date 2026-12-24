import { z } from 'zod';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

export const workOrderIdParamSchema = z.object({
  workOrderId: z.string().uuid(),
});

export const workOrderOperationParamsSchema = z.object({
  workOrderId: z.string().uuid(),
  operationId: z.string().uuid(),
});

export const workOrderDocumentParamsSchema = z.object({
  workOrderId: z.string().uuid(),
  documentLinkId: z.string().uuid(),
});

export const workOrderStatusValues = [
  'DRAFT',
  'RELEASED',
  'IN_PROGRESS',
  'ON_HOLD',
  'COMPLETED',
  'CANCELLED',
] as const;

export const workOrderPriorityValues = ['LOW', 'NORMAL', 'HIGH', 'URGENT'] as const;

export const workOrderSourceTypeValues = [
  'SALES_ORDER',
  'STOCK_REPLENISHMENT',
  'REWORK',
  'TRIAL',
] as const;

export const listWorkOrdersQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(workOrderStatusValues).optional(),
  priority: z.enum(workOrderPriorityValues).optional(),
  sourceType: z.enum(workOrderSourceTypeValues).optional(),
  salesOrderId: z.string().uuid().optional(),
  partId: z.string().uuid().optional(),
  search: z.string().trim().max(120).optional(),
});

export const createWorkOrderSchema = z
  .object({
    sourceType: z.enum(workOrderSourceTypeValues).default('SALES_ORDER'),
    salesOrderId: z.string().uuid().nullable().optional(),
    salesOrderItemId: z.string().uuid().nullable().optional(),
    partId: z.string().uuid(),
    routingId: z.string().uuid().nullable().optional(),
    routingRevisionId: z.string().uuid().nullable().optional(),
    bomRevisionId: z.string().uuid().nullable().optional(),
    plannedQty: z.coerce.number().positive().max(1_000_000),
    priority: z.enum(workOrderPriorityValues).default('NORMAL'),
    lotNumber: z.string().trim().max(80).nullable().optional(),
    plannedStartDate: z.string().regex(isoDateRegex, 'Must be YYYY-MM-DD').nullable().optional(),
    plannedDueDate: z.string().regex(isoDateRegex, 'Must be YYYY-MM-DD').nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    releaseImmediately: z.boolean().optional().default(false),
    machineAssignments: z.record(z.string().uuid(), z.string().uuid()).optional(),
    employeeAssignments: z.record(z.string().uuid(), z.string().uuid()).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.sourceType === 'SALES_ORDER' && !val.salesOrderId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['salesOrderId'],
        message: 'salesOrderId is required when sourceType is SALES_ORDER',
      });
    }
    if (val.plannedStartDate && val.plannedDueDate && val.plannedDueDate < val.plannedStartDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['plannedDueDate'],
        message: 'plannedDueDate cannot be earlier than plannedStartDate',
      });
    }
  });

export const updateWorkOrderSchema = z
  .object({
    priority: z.enum(workOrderPriorityValues).optional(),
    lotNumber: z.string().trim().max(80).nullable().optional(),
    plannedStartDate: z.string().regex(isoDateRegex, 'Must be YYYY-MM-DD').nullable().optional(),
    plannedDueDate: z.string().regex(isoDateRegex, 'Must be YYYY-MM-DD').nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    plannedQty: z.coerce.number().positive().max(1_000_000).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.plannedStartDate && val.plannedDueDate && val.plannedDueDate < val.plannedStartDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['plannedDueDate'],
        message: 'plannedDueDate cannot be earlier than plannedStartDate',
      });
    }
  });

export const reasonActionSchema = z.object({
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(1000),
});

export const assignOperationResourcesSchema = z.object({
  machineId: z.string().uuid().nullable().optional(),
  employeeId: z.string().uuid().nullable().optional(),
  reason: z.string().trim().max(1000).nullable().optional(),
});

export const operationNotesSchema = z.object({
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const logProductionEntrySchema = z
  .object({
    idempotencyKey: z.string().trim().min(4).max(120).nullable().optional(),
    machineId: z.string().uuid().nullable().optional(),
    employeeId: z.string().uuid().nullable().optional(),
    productionDate: z.string().regex(isoDateRegex, 'Must be YYYY-MM-DD').nullable().optional(),
    goodQty: z.coerce.number().min(0).max(1_000_000),
    scrapQty: z.coerce.number().min(0).max(1_000_000).optional().default(0),
    reworkQty: z.coerce.number().min(0).max(1_000_000).optional().default(0),
    setupMinutes: z.coerce.number().int().min(0).max(10000).optional().default(0),
    runMinutes: z.coerce.number().int().min(0).max(10000).optional().default(0),
    downtimeMinutes: z.coerce.number().int().min(0).max(10000).optional().default(0),
    downtimeReason: z.string().trim().max(240).nullable().optional(),
    scrapReason: z.string().trim().max(240).nullable().optional(),
    notes: z.string().trim().max(1000).nullable().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.goodQty + (val.scrapQty ?? 0) <= 0) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['goodQty'],
        message: 'goodQty + scrapQty must be greater than 0',
      });
    }
    if ((val.scrapQty ?? 0) > 0 && (!val.scrapReason || val.scrapReason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['scrapReason'],
        message: 'scrapReason (minimum 3 characters) is required when scrapQty > 0',
      });
    }
    if ((val.downtimeMinutes ?? 0) > 0 && (!val.downtimeReason || val.downtimeReason.trim().length < 3)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['downtimeReason'],
        message: 'downtimeReason (minimum 3 characters) is required when downtimeMinutes > 0',
      });
    }
  });

export const submitOperationQcSchema = z.object({
  batchQty: z.coerce.number().positive().max(1_000_000).nullable().optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
});

export const uploadWorkOrderDocumentSchema = z.object({
  operationId: z.string().uuid().nullable().optional(),
  documentCategory: z
    .enum(['WORK_INSTRUCTION', 'SETUP_SHEET', 'TRAVELER_PACKET', 'INSPECTION_EVIDENCE', 'OTHER'])
    .optional()
    .default('WORK_INSTRUCTION'),
  notes: z.string().trim().max(500).nullable().optional(),
});

export const listWorkOrdersValidation = { query: listWorkOrdersQuerySchema };
export const workOrderIdValidation = { params: workOrderIdParamSchema };
export const createWorkOrderValidation = { body: createWorkOrderSchema };
export const updateWorkOrderValidation = {
  params: workOrderIdParamSchema,
  body: updateWorkOrderSchema,
};
export const reasonActionValidation = {
  params: workOrderIdParamSchema,
  body: reasonActionSchema,
};
export const workOrderOperationValidation = { params: workOrderOperationParamsSchema };
export const assignOperationResourcesValidation = {
  params: workOrderOperationParamsSchema,
  body: assignOperationResourcesSchema,
};
export const operationNotesValidation = {
  params: workOrderOperationParamsSchema,
  body: operationNotesSchema,
};
export const logProductionEntryValidation = {
  params: workOrderOperationParamsSchema,
  body: logProductionEntrySchema,
};
export const submitOperationQcValidation = {
  params: workOrderOperationParamsSchema,
  body: submitOperationQcSchema,
};
export const workOrderDocumentValidation = { params: workOrderDocumentParamsSchema };

