import { z } from 'zod';
import { checkpointTypeEnumSchema } from '../quality/quality.validation.js';

const uuidSchema = z.string().uuid();
const isoDateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Date must use YYYY-MM-DD format');
const codeSchema = z
  .string()
  .trim()
  .min(2)
  .max(64)
  .transform((v) => v.toUpperCase());

export const routingTimeUnitSchema = z.enum(['SECONDS', 'MINUTES', 'HOURS']);
export const routingOutputBasisSchema = z.enum(['PER_PIECE', 'PER_CYCLE', 'PER_BATCH']);

export const routingOperationBodySchema = z
  .object({
    operationSequence: z.coerce.number().int().min(1).max(100000),
    operationCode: codeSchema,
    operationName: z.string().trim().min(2).max(160),
    workInstructions: z.string().trim().max(4000).nullable().optional(),
    machineCategoryId: uuidSchema.nullable().optional(),
    setupTime: z.coerce.number().min(0).nullable().optional(),
    cycleTime: z.coerce.number().min(0).nullable().optional(),
    timeUnit: routingTimeUnitSchema.default('MINUTES'),
    expectedOutputBasis: routingOutputBasisSchema.default('PER_PIECE'),
    expectedOutputQty: z.coerce.number().positive().default(1),
    inputOutputRatio: z.coerce.number().positive().default(1),
    dependsOnOperationSequence: z.coerce.number().int().min(1).nullable().optional(),
    isQcRequired: z.literal(true).default(true),
    checkpointType: checkpointTypeEnumSchema.default('IN_PROCESS_PHASE'),
    qualityGateId: uuidSchema.nullable().optional(),
    inspectionPlanId: uuidSchema.nullable().optional(),
    operationNotes: z.string().trim().max(2000).nullable().optional(),
    isActive: z.boolean().default(true),
    eligibleMachines: z
      .array(
        z.object({
          machineId: uuidSchema,
          isPreferred: z.boolean().default(false),
          notes: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .optional(),
    requiredSkills: z
      .array(
        z.object({
          skillId: uuidSchema,
          minimumLevelId: uuidSchema.nullable().optional(),
          isMandatory: z.boolean().default(true),
          notes: z.string().trim().max(500).nullable().optional(),
        }),
      )
      .optional(),
  })
  .superRefine((val, ctx) => {
    if (
      val.dependsOnOperationSequence !== null &&
      val.dependsOnOperationSequence !== undefined &&
      val.dependsOnOperationSequence >= val.operationSequence
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'dependsOnOperationSequence must be strictly lower than operationSequence',
      });
    }
  });

export const listRoutingsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    partId: uuidSchema.optional(),
    status: z
      .enum(['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'ACTIVE', 'SUPERSEDED', 'INACTIVE'])
      .optional(),
    effectiveState: z.enum(['ALL', 'CURRENT', 'FUTURE', 'EXPIRED']).optional(),
    isActive: z
      .enum(['true', 'false'])
      .transform((v) => v === 'true')
      .optional(),
  }),
};

export const routingIdParamValidation = {
  params: z.object({ routingId: uuidSchema }),
};

export const routingRevisionParamValidation = {
  params: z.object({ routingId: uuidSchema, revisionId: uuidSchema }),
};

export const routingOperationParamValidation = {
  params: z.object({
    routingId: uuidSchema,
    revisionId: uuidSchema,
    operationId: uuidSchema,
  }),
};

export const routingDocumentParamValidation = {
  params: z.object({
    routingId: uuidSchema,
    revisionId: uuidSchema,
    documentLinkId: uuidSchema,
  }),
};

export const createRoutingValidation = {
  body: z
    .object({
      routingCode: codeSchema.optional(),
      routingName: z.string().trim().min(2).max(200),
      partId: uuidSchema,
      bomId: uuidSchema.nullable().optional(),
      bomRevisionId: uuidSchema.nullable().optional(),
      description: z.string().trim().max(2000).nullable().optional(),
      manufacturingInstructions: z.string().trim().max(4000).nullable().optional(),
      isDefaultForPart: z.boolean().default(false),
      effectiveFrom: isoDateSchema.nullable().optional(),
      effectiveTo: isoDateSchema.nullable().optional(),
      notes: z.string().trim().max(2000).nullable().optional(),
      operations: z.array(routingOperationBodySchema).optional(),
    })
    .superRefine((val, ctx) => {
      if (val.effectiveFrom && val.effectiveTo && val.effectiveTo < val.effectiveFrom) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'effectiveTo cannot precede effectiveFrom',
        });
      }
    }),
};

export const updateRoutingHeaderValidation = {
  ...routingIdParamValidation,
  body: z.object({
    routingName: z.string().trim().min(2).max(200).optional(),
    bomId: uuidSchema.nullable().optional(),
    description: z.string().trim().max(2000).nullable().optional(),
    manufacturingInstructions: z.string().trim().max(4000).nullable().optional(),
    isDefaultForPart: z.boolean().optional(),
    isActive: z.boolean().optional(),
  }),
};

export const createRoutingRevisionValidation = {
  ...routingIdParamValidation,
  body: z
    .object({
      bomRevisionId: uuidSchema.nullable().optional(),
      effectiveFrom: isoDateSchema.nullable().optional(),
      effectiveTo: isoDateSchema.nullable().optional(),
      notes: z.string().trim().max(2000).nullable().optional(),
      changeSummary: z.string().trim().max(2000).nullable().optional(),
      copyFromRevisionId: uuidSchema.nullable().optional(),
    })
    .superRefine((val, ctx) => {
      if (val.effectiveFrom && val.effectiveTo && val.effectiveTo < val.effectiveFrom) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'effectiveTo cannot precede effectiveFrom',
        });
      }
    }),
};

export const updateRoutingRevisionValidation = {
  ...routingRevisionParamValidation,
  body: z
    .object({
      bomRevisionId: uuidSchema.nullable().optional(),
      effectiveFrom: isoDateSchema.nullable().optional(),
      effectiveTo: isoDateSchema.nullable().optional(),
      notes: z.string().trim().max(2000).nullable().optional(),
      changeSummary: z.string().trim().max(2000).nullable().optional(),
    })
    .superRefine((val, ctx) => {
      if (val.effectiveFrom && val.effectiveTo && val.effectiveTo < val.effectiveFrom) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'effectiveTo cannot precede effectiveFrom',
        });
      }
    }),
};

export const approveRoutingRevisionValidation = {
  ...routingRevisionParamValidation,
  body: z.object({
    activateImmediately: z.boolean().default(true),
    notes: z.string().trim().max(1000).nullable().optional(),
  }),
};

export const rejectRoutingRevisionValidation = {
  ...routingRevisionParamValidation,
  body: z
    .object({
      notes: z.string().trim().max(1000).nullable().optional(),
    })
    .optional()
    .default({}),
};

export const compareRevisionsQueryValidation = {
  ...routingIdParamValidation,
  query: z.object({
    baseRevisionId: uuidSchema,
    targetRevisionId: uuidSchema,
  }),
};

export const addRoutingOperationValidation = {
  ...routingRevisionParamValidation,
  body: routingOperationBodySchema,
};

export const updateRoutingOperationValidation = {
  ...routingOperationParamValidation,
  body: routingOperationBodySchema,
};

export const reorderRoutingOperationsValidation = {
  ...routingRevisionParamValidation,
  body: z.object({
    items: z
      .array(
        z.object({
          operationId: uuidSchema,
          operationSequence: z.coerce.number().int().min(1).max(100000),
          dependsOnOperationSequence: z.coerce.number().int().min(1).nullable().optional(),
        }),
      )
      .min(1),
  }),
};

export const attachRoutingDocumentValidation = {
  ...routingRevisionParamValidation,
  body: z.object({
    routingOperationId: uuidSchema.nullable().optional(),
    documentId: uuidSchema,
    drawingRevisionId: uuidSchema.nullable().optional(),
    documentRole: z
      .enum(['WORK_INSTRUCTION', 'DRAWING', 'CONTROL_PLAN', 'SETUP_SHEET', 'OTHER'])
      .default('WORK_INSTRUCTION'),
    notes: z.string().trim().max(1000).nullable().optional(),
  }),
};

export const instantiateProductionFromRoutingValidation = {
  ...routingIdParamValidation,
  body: z.object({
    routingRevisionId: uuidSchema.nullable().optional(),
    bomRevisionId: uuidSchema.nullable().optional(),
    salesOrderId: uuidSchema.nullable().optional(),
    lotNumber: z.string().trim().max(80).nullable().optional(),
    plannedQty: z.coerce.number().positive(),
    notes: z.string().trim().max(2000).nullable().optional(),
    machineAssignments: z.record(z.string().uuid(), uuidSchema).optional(),
  }),
};
