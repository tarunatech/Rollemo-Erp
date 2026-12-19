import { z } from 'zod';
import {
  MAINTENANCE_DOCUMENT_KINDS,
  MAINTENANCE_ORDER_STATUSES,
  MAINTENANCE_SEVERITIES,
  MAINTENANCE_TYPES,
  PM_RECURRENCE_UNITS,
} from './maintenance.types.js';
import { isoDateSchema } from './machines.validation.js';

const uuidSchema = z.string().uuid('Invalid UUID identifier');

function optionalNullableTrimmed(maxLen: number) {
  return z
    .union([z.string().trim().max(maxLen), z.null()])
    .transform((v) => (v === null || v === '' ? null : v))
    .optional();
}

export const checklistTemplateItemSchema = z
  .object({
    stepKey: z
      .string()
      .trim()
      .min(1)
      .max(64)
      .regex(/^[a-z0-9_-]+$/, 'stepKey must use lowercase letters, digits, "-" or "_"'),
    label: z.string().trim().min(2).max(200),
    instructions: optionalNullableTrimmed(500),
    isRequired: z.boolean().default(true),
  })
  .strict();

export const checklistExecutionItemSchema = z
  .object({
    stepKey: z.string().trim().min(1).max(64),
    label: z.string().trim().min(1).max(200),
    isRequired: z.boolean(),
    completed: z.boolean(),
    notes: optionalNullableTrimmed(500),
  })
  .strict();

export const createMaintenancePlanBodySchema = z
  .object({
    machineId: uuidSchema,
    planCode: z
      .string()
      .trim()
      .min(2)
      .max(64)
      .regex(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)
      .transform((v) => v.toUpperCase()),
    planName: z.string().trim().min(2).max(200),
    maintenanceCategory: z.string().trim().min(2).max(80),
    description: optionalNullableTrimmed(2000),
    recurrenceUnit: z.enum(PM_RECURRENCE_UNITS),
    intervalValue: z.number().int().min(1).max(3650).default(1),
    anchorDate: isoDateSchema,
    leadTimeDays: z.number().int().min(0).max(365).default(3),
    checklistTemplate: z.array(checklistTemplateItemSchema).max(50).default([]),
    requiresVerification: z.boolean().default(true),
    maxPostponementsPerCycle: z.number().int().min(1).max(100).nullable().optional(),
    maxPostponementExtensionDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict();

export const updateMaintenancePlanBodySchema = z
  .object({
    planName: z.string().trim().min(2).max(200).optional(),
    maintenanceCategory: z.string().trim().min(2).max(80).optional(),
    description: optionalNullableTrimmed(2000),
    leadTimeDays: z.number().int().min(0).max(365).optional(),
    checklistTemplate: z.array(checklistTemplateItemSchema).max(50).optional(),
    requiresVerification: z.boolean().optional(),
    maxPostponementsPerCycle: z.number().int().min(1).max(100).nullable().optional(),
    maxPostponementExtensionDays: z.number().int().min(1).max(365).nullable().optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    'At least one updatable PM plan field must be provided',
  );

export const deactivateMaintenancePlanBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

export const postponeMaintenancePlanBodySchema = z
  .object({
    revisedDueDate: isoDateSchema,
    reason: z.string().trim().min(3).max(1000),
    requestedByUserId: uuidSchema.optional(),
  })
  .strict();

export const generatePmSchedulesBodySchema = z
  .object({
    asOfDate: isoDateSchema.optional(),
    planId: uuidSchema.optional(),
    regenerateCancelled: z.boolean().optional().default(false),
  })
  .strict();

export const listMaintenancePlansQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    machineId: uuidSchema.optional(),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const createMaintenanceOrderBodySchema = z
  .object({
    machineId: uuidSchema,
    severity: z.enum(MAINTENANCE_SEVERITIES).default('MEDIUM'),
    title: z.string().trim().min(3).max(200),
    problemDescription: optionalNullableTrimmed(2000),
    dueDate: z.union([isoDateSchema, z.null()]).optional(),
    assignedEmployeeId: uuidSchema.optional(),
  })
  .strict();

export const updateMaintenanceOrderBodySchema = z
  .object({
    severity: z.enum(MAINTENANCE_SEVERITIES).optional(),
    title: z.string().trim().min(3).max(200).optional(),
    problemDescription: optionalNullableTrimmed(2000),
    diagnosisSummary: optionalNullableTrimmed(2000),
    workNotes: optionalNullableTrimmed(4000),
    checklistExecution: z.array(checklistExecutionItemSchema).max(50).optional(),
    downtimeStartedAt: z.union([z.string().datetime({ offset: true }), z.null()]).optional(),
    downtimeEndedAt: z.union([z.string().datetime({ offset: true }), z.null()]).optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    'At least one updatable maintenance order field must be provided',
  );

export const assignMaintenanceOrderBodySchema = z
  .object({
    assignedEmployeeId: uuidSchema,
  })
  .strict();

export const startMaintenanceOrderBodySchema = z
  .object({
    downtimeStartedAt: z.string().datetime({ offset: true }).optional(),
    notes: optionalNullableTrimmed(1000),
  })
  .strict();

export const completeMaintenanceOrderBodySchema = z
  .object({
    diagnosisSummary: optionalNullableTrimmed(2000),
    workNotes: optionalNullableTrimmed(4000),
    checklistExecution: z.array(checklistExecutionItemSchema).max(50).optional(),
    downtimeStartedAt: z.string().datetime({ offset: true }).optional(),
    downtimeEndedAt: z.string().datetime({ offset: true }).optional(),
    downtimeMinutes: z.number().int().min(0).max(525_600).optional(),
  })
  .strict();

export const verifyMaintenanceOrderBodySchema = z
  .object({
    verificationNotes: optionalNullableTrimmed(2000),
  })
  .strict();

export const releaseMaintenanceOrderBodySchema = z
  .object({
    releaseNotes: z.string().trim().min(3).max(1000),
  })
  .strict();

export const closeMaintenanceOrderBodySchema = z
  .object({
    closureNotes: optionalNullableTrimmed(1000),
  })
  .strict();

export const cancelMaintenanceOrderBodySchema = z
  .object({
    reason: z.string().trim().min(3).max(1000),
  })
  .strict();

export const listMaintenanceOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    machineId: uuidSchema.optional(),
    planId: uuidSchema.optional(),
    maintenanceType: z.enum(MAINTENANCE_TYPES).optional(),
    severity: z.enum(MAINTENANCE_SEVERITIES).optional(),
    status: z.enum(MAINTENANCE_ORDER_STATUSES).optional(),
    blockingHoldActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    assignedEmployeeId: uuidSchema.optional(),
    dueDate: isoDateSchema.optional(),
    search: z.string().trim().max(120).optional(),
  })
  .strict();

export const uploadMaintenanceDocumentQuerySchema = z
  .object({
    documentKind: z.enum(MAINTENANCE_DOCUMENT_KINDS).default('REPAIR_REPORT'),
    remarks: optionalNullableTrimmed(500),
  })
  .strict();

export const planIdParamValidation = { params: z.object({ planId: uuidSchema }) };
export const orderIdParamValidation = { params: z.object({ orderId: uuidSchema }) };
export const orderDocumentParamValidation = {
  params: z.object({ orderId: uuidSchema, documentId: uuidSchema }),
};
export const listPlansValidation = { query: listMaintenancePlansQuerySchema };
export const createPlanValidation = { body: createMaintenancePlanBodySchema };
export const updatePlanValidation = {
  params: z.object({ planId: uuidSchema }),
  body: updateMaintenancePlanBodySchema,
};
export const deactivatePlanValidation = {
  params: z.object({ planId: uuidSchema }),
  body: deactivateMaintenancePlanBodySchema,
};
export const postponePlanValidation = {
  params: z.object({ planId: uuidSchema }),
  body: postponeMaintenancePlanBodySchema,
};
export const generatePmValidation = { body: generatePmSchedulesBodySchema };
export const listOrdersValidation = { query: listMaintenanceOrdersQuerySchema };
export const createOrderValidation = { body: createMaintenanceOrderBodySchema };
export const updateOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: updateMaintenanceOrderBodySchema,
};
export const assignOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: assignMaintenanceOrderBodySchema,
};
export const startOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: startMaintenanceOrderBodySchema,
};
export const completeOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: completeMaintenanceOrderBodySchema,
};
export const verifyOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: verifyMaintenanceOrderBodySchema,
};
export const releaseOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: releaseMaintenanceOrderBodySchema,
};
export const closeOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: closeMaintenanceOrderBodySchema,
};
export const cancelOrderValidation = {
  params: z.object({ orderId: uuidSchema }),
  body: cancelMaintenanceOrderBodySchema,
};
export const uploadDocumentValidation = {
  params: z.object({ orderId: uuidSchema }),
  query: uploadMaintenanceDocumentQuerySchema,
};

export type CreateMaintenancePlanInput = z.infer<typeof createMaintenancePlanBodySchema>;
export type UpdateMaintenancePlanInput = z.infer<typeof updateMaintenancePlanBodySchema>;
export type DeactivateMaintenancePlanInput = z.infer<typeof deactivateMaintenancePlanBodySchema>;
export type PostponeMaintenancePlanInput = z.infer<typeof postponeMaintenancePlanBodySchema>;
export type GeneratePmSchedulesInput = z.infer<typeof generatePmSchedulesBodySchema>;
export type ListMaintenancePlansQuery = z.infer<typeof listMaintenancePlansQuerySchema>;
export type CreateMaintenanceOrderInput = z.infer<typeof createMaintenanceOrderBodySchema>;
export type UpdateMaintenanceOrderInput = z.infer<typeof updateMaintenanceOrderBodySchema>;
export type AssignMaintenanceOrderInput = z.infer<typeof assignMaintenanceOrderBodySchema>;
export type StartMaintenanceOrderInput = z.infer<typeof startMaintenanceOrderBodySchema>;
export type CompleteMaintenanceOrderInput = z.infer<typeof completeMaintenanceOrderBodySchema>;
export type VerifyMaintenanceOrderInput = z.infer<typeof verifyMaintenanceOrderBodySchema>;
export type ReleaseMaintenanceOrderInput = z.infer<typeof releaseMaintenanceOrderBodySchema>;
export type CloseMaintenanceOrderInput = z.infer<typeof closeMaintenanceOrderBodySchema>;
export type CancelMaintenanceOrderInput = z.infer<typeof cancelMaintenanceOrderBodySchema>;
export type ListMaintenanceOrdersQuery = z.infer<typeof listMaintenanceOrdersQuerySchema>;
