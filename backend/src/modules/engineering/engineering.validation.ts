import { z } from 'zod';
import { schema } from '../../database/index.js';
import { validateRequest } from '../../middleware/validate.middleware.js';
import { parseStrictFixedDecimal } from '../rfqs/rfq.validation.js';

type RequestValidationSchemas = Parameters<typeof validateRequest>[0];

const {
  dfmFeasibilityOutcomeEnum,
  dfmObservationCategoryEnum,
  dfmObservationSeverityEnum,
  dfmReviewStatusEnum,
  dfmRiskLevelEnum,
  drawingTypeEnum,
  rfqItemStatusEnum,
  rfqStatusEnum,
} = schema;

const uuidSchema = z.string().uuid('Must be a valid UUID');
const rfqStatusSchema = z.enum(rfqStatusEnum.enumValues);
const rfqItemStatusSchema = z.enum(rfqItemStatusEnum.enumValues);
const dfmReviewStatusSchema = z.enum(dfmReviewStatusEnum.enumValues);
const feasibilityOutcomeSchema = z.enum(dfmFeasibilityOutcomeEnum.enumValues);
const riskLevelSchema = z.enum(dfmRiskLevelEnum.enumValues);
const drawingTypeSchema = z.enum(drawingTypeEnum.enumValues);
const observationCategorySchema = z.enum(dfmObservationCategoryEnum.enumValues);
const observationSeveritySchema = z.enum(dfmObservationSeverityEnum.enumValues);

const SERIES_KEY_PATTERN = /^[A-Z0-9][A-Z0-9_-]{0,79}$/;
const REVISION_CODE_PATTERN = /^[A-Za-z0-9._-]{1,32}$/;

const sortFieldSchema = z.enum([
  'rfqDate',
  'submissionDeadline',
  'dfmCreatedAt',
  'rfqNumber',
  'lineNumber',
  'reviewStatus',
  'riskLevel',
]);

const sortOrderSchema = z.enum(['asc', 'desc']);

function parseOptionalDate(val: unknown): unknown {
  if (val === undefined || val === null) {
    return val;
  }
  if (val instanceof Date) {
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length === 0) {
      return val;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? val : parsed;
  }
  return val;
}

const optionalDateSchema = z.preprocess(
  (val) => (val === undefined ? undefined : parseOptionalDate(val)),
  z.date().optional(),
);

const optionalBooleanQuerySchema = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}, z.boolean().optional());

const nullableTrimmedTextSchema = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen, `Text must not exceed ${maxLen} characters`)
    .transform((value) => (value.length === 0 ? null : value))
    .nullable()
    .optional();

function createOptionalNullableDecimalSchema(options: {
  fieldName: string;
  precision: number;
  scale: number;
  allowZero?: boolean;
}) {
  const strictSchema = z.any().transform((val, ctx) => {
    const parsed = parseStrictFixedDecimal(val, {
      fieldName: options.fieldName,
      precision: options.precision,
      scale: options.scale,
      allowZero: options.allowZero ?? false,
    });
    if (!parsed.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.message,
      });
      return z.NEVER;
    }
    return parsed.value;
  });

  return z.union([z.null(), strictSchema]).optional();
}

export const seriesKeySchema = z
  .string()
  .trim()
  .min(1, 'Series key is required')
  .max(80, 'Series key must not exceed 80 characters')
  .transform((v) => v.toUpperCase())
  .refine((v) => SERIES_KEY_PATTERN.test(v), {
    message: 'Series key must contain only A-Z, 0-9, underscore, or hyphen characters',
  });

export const revisionCodeSchema = z
  .string()
  .trim()
  .min(1, 'Revision code is required')
  .max(32, 'Revision code must not exceed 32 characters')
  .refine((v) => REVISION_CODE_PATTERN.test(v), {
    message: 'Revision code may contain only alphanumeric, dot, underscore, or hyphen characters',
  });

export const supplementalAttributesSchema = z
  .record(
    z.string().trim().min(1, 'Attribute key cannot be empty').max(64),
    z.union([z.string().max(500), z.number().finite(), z.boolean(), z.null()]),
  )
  .refine((record) => Object.keys(record).length <= 25, {
    message: 'Supplemental attributes cannot contain more than 25 keys',
  })
  .nullable()
  .optional();

export const rfqItemIdParamsSchema = z
  .object({
    rfqItemId: uuidSchema,
  })
  .strict();

export const dfmReviewIdParamsSchema = z
  .object({
    reviewId: uuidSchema,
  })
  .strict();

export const dfmObservationParamsSchema = z
  .object({
    reviewId: uuidSchema,
    observationId: uuidSchema,
  })
  .strict();

export const drawingRevisionParamsSchema = z
  .object({
    rfqItemId: uuidSchema,
    revisionId: uuidSchema,
  })
  .strict();

export const listDfmQueueQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
    rfqId: uuidSchema.optional(),
    rfqStatus: rfqStatusSchema.optional(),
    itemStatus: rfqItemStatusSchema.optional(),
    reviewStatus: dfmReviewStatusSchema.optional(),
    assignedEngineerId: uuidSchema.optional(),
    unassignedOnly: optionalBooleanQuerySchema,
    riskLevel: riskLevelSchema.optional(),
    deadlineFrom: optionalDateSchema,
    deadlineTo: optionalDateSchema,
    createdFrom: optionalDateSchema,
    createdTo: optionalDateSchema,
    sortBy: sortFieldSchema.default('rfqDate'),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.unassignedOnly === true && data.assignedEngineerId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['unassignedOnly'],
        message: 'unassignedOnly=true cannot be combined with assignedEngineerId',
      });
    }
    if (data.deadlineFrom && data.deadlineTo && data.deadlineFrom > data.deadlineTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deadlineTo'],
        message: 'deadlineTo must be on or after deadlineFrom',
      });
    }
    if (data.createdFrom && data.createdTo && data.createdFrom > data.createdTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['createdTo'],
        message: 'createdTo must be on or after createdFrom',
      });
    }
  });

export const startDfmReviewBodySchema = z
  .object({
    assignedEngineerId: uuidSchema.nullable().optional(),
    targetRevisionId: uuidSchema.nullable().optional(),
    noDrawingWaiverReason: nullableTrimmedTextSchema(1000),
  })
  .strict();

export const assignDfmReviewBodySchema = z
  .object({
    assignedEngineerId: uuidSchema.nullable(),
  })
  .strict();

export const updateDfmAssessmentBodySchema = z
  .object({
    targetRevisionId: uuidSchema.nullable().optional(),
    noDrawingWaiverReason: nullableTrimmedTextSchema(1000),
    feasibilityOutcome: feasibilityOutcomeSchema.nullable().optional(),
    recommendedMaterial: nullableTrimmedTextSchema(200),
    materialHardness: nullableTrimmedTextSchema(120),
    materialThicknessMm: createOptionalNullableDecimalSchema({
      fieldName: 'materialThicknessMm',
      precision: 10,
      scale: 3,
    }),
    materialWidthMm: createOptionalNullableDecimalSchema({
      fieldName: 'materialWidthMm',
      precision: 10,
      scale: 3,
    }),
    surfaceTreatment: nullableTrimmedTextSchema(200),
    recommendedProcess: nullableTrimmedTextSchema(200),
    recommendedToolingType: nullableTrimmedTextSchema(120),
    estimatedPressTonnage: createOptionalNullableDecimalSchema({
      fieldName: 'estimatedPressTonnage',
      precision: 10,
      scale: 2,
    }),
    machineClass: nullableTrimmedTextSchema(120),
    machineCapacityNotes: nullableTrimmedTextSchema(4000),
    bedSizeRequirementMm: nullableTrimmedTextSchema(120),
    shutHeightMm: createOptionalNullableDecimalSchema({
      fieldName: 'shutHeightMm',
      precision: 10,
      scale: 2,
    }),
    edmRequired: z.boolean().optional(),
    wireCutRequired: z.boolean().optional(),
    vmcRequired: z.boolean().optional(),
    otherCapabilityNotes: nullableTrimmedTextSchema(4000),
    cavityCount: z.number().int().min(1).max(1000).nullable().optional(),
    surfaceFinish: nullableTrimmedTextSchema(120),
    toleranceClass: nullableTrimmedTextSchema(120),
    cycleTimeEstimateSec: createOptionalNullableDecimalSchema({
      fieldName: 'cycleTimeEstimateSec',
      precision: 10,
      scale: 2,
    }),
    subcontractingRequired: z.boolean().optional(),
    riskLevel: riskLevelSchema.nullable().optional(),
    engineeringSummary: nullableTrimmedTextSchema(8000),
    conditionsSummary: nullableTrimmedTextSchema(4000),
    technicalNotes: nullableTrimmedTextSchema(8000),
    supplementalAttributes: supplementalAttributesSchema,
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one updatable assessment field must be provided',
  });

export const reasonRequiredBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Reason must be at least 3 characters')
      .max(2000, 'Reason must not exceed 2000 characters'),
  })
  .strict();

export const optionalNoteBodySchema = z
  .object({
    notes: nullableTrimmedTextSchema(2000),
  })
  .strict();

export const reopenDfmReviewBodySchema = z
  .object({
    targetRevisionId: uuidSchema,
    reason: z
      .string()
      .trim()
      .min(3, 'Reopening reason must be at least 3 characters')
      .max(2000, 'Reopening reason must not exceed 2000 characters'),
    assignedEngineerId: uuidSchema.nullable().optional(),
  })
  .strict();

export const createDfmObservationBodySchema = z
  .object({
    drawingRevisionId: uuidSchema.nullable().optional(),
    category: observationCategorySchema,
    severity: observationSeveritySchema.default('MINOR'),
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters')
      .max(200, 'Title must not exceed 200 characters'),
    description: z
      .string()
      .trim()
      .min(3, 'Description must be at least 3 characters')
      .max(4000, 'Description must not exceed 4000 characters'),
    requiresCustomerClarification: z.boolean().default(false),
  })
  .strict();

export const updateDfmObservationBodySchema = z
  .object({
    drawingRevisionId: uuidSchema.nullable().optional(),
    category: observationCategorySchema.optional(),
    severity: observationSeveritySchema.optional(),
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters')
      .max(200, 'Title must not exceed 200 characters')
      .optional(),
    description: z
      .string()
      .trim()
      .min(3, 'Description must be at least 3 characters')
      .max(4000, 'Description must not exceed 4000 characters')
      .optional(),
    requiresCustomerClarification: z.boolean().optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one updatable observation field must be provided',
  });

export const resolveDfmObservationBodySchema = z
  .object({
    resolutionStatus: z.enum(['ADDRESSED', 'WAIVED', 'CLOSED']),
    resolutionNotes: nullableTrimmedTextSchema(2000),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      data.resolutionStatus === 'WAIVED' &&
      (!data.resolutionNotes || data.resolutionNotes.trim().length < 3)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['resolutionNotes'],
        message: 'Waiving an observation requires rationale of at least 3 characters',
      });
    }
  });

export const registerDrawingRevisionMetadataSchema = z
  .object({
    seriesKey: seriesKeySchema,
    drawingType: drawingTypeSchema,
    revisionCode: revisionCodeSchema,
    changeSummary: nullableTrimmedTextSchema(2000),
    isCustomerSupplied: z.preprocess((val) => {
      if (typeof val === 'string') {
        const lower = val.trim().toLowerCase();
        if (lower === 'true') return true;
        if (lower === 'false') return false;
      }
      return val;
    }, z.boolean().default(true)),
  })
  .strict();

export const registerExistingDocRevisionBodySchema = registerDrawingRevisionMetadataSchema.extend({
  documentId: uuidSchema,
});

export const listDfmQueueValidation: RequestValidationSchemas = {
  query: listDfmQueueQuerySchema,
};

export const rfqItemParamValidation: RequestValidationSchemas = {
  params: rfqItemIdParamsSchema,
};

export const dfmReviewParamValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
};

export const startDfmReviewValidation: RequestValidationSchemas = {
  params: rfqItemIdParamsSchema,
  body: startDfmReviewBodySchema,
};

export const assignDfmReviewValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
  body: assignDfmReviewBodySchema,
};

export const updateDfmAssessmentValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
  body: updateDfmAssessmentBodySchema,
};

export const reasonDfmActionValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
  body: reasonRequiredBodySchema,
};

export const optionalNoteDfmActionValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
  body: optionalNoteBodySchema,
};

export const reopenDfmReviewValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
  body: reopenDfmReviewBodySchema,
};

export const createDfmObservationValidation: RequestValidationSchemas = {
  params: dfmReviewIdParamsSchema,
  body: createDfmObservationBodySchema,
};

export const updateDfmObservationValidation: RequestValidationSchemas = {
  params: dfmObservationParamsSchema,
  body: updateDfmObservationBodySchema,
};

export const resolveDfmObservationValidation: RequestValidationSchemas = {
  params: dfmObservationParamsSchema,
  body: resolveDfmObservationBodySchema,
};

export const registerExistingDocRevisionValidation: RequestValidationSchemas = {
  params: rfqItemIdParamsSchema,
  body: registerExistingDocRevisionBodySchema,
};

export const drawingRevisionParamValidation: RequestValidationSchemas = {
  params: drawingRevisionParamsSchema,
};

export type ListDfmQueueQuery = z.infer<typeof listDfmQueueQuerySchema>;
export type StartDfmReviewInput = z.infer<typeof startDfmReviewBodySchema>;
export type AssignDfmReviewInput = z.infer<typeof assignDfmReviewBodySchema>;
export type UpdateDfmAssessmentInput = z.infer<typeof updateDfmAssessmentBodySchema>;
export type ReasonRequiredInput = z.infer<typeof reasonRequiredBodySchema>;
export type OptionalNoteInput = z.infer<typeof optionalNoteBodySchema>;
export type ReopenDfmReviewInput = z.infer<typeof reopenDfmReviewBodySchema>;
export type CreateDfmObservationInput = z.infer<typeof createDfmObservationBodySchema>;
export type UpdateDfmObservationInput = z.infer<typeof updateDfmObservationBodySchema>;
export type ResolveDfmObservationInput = z.infer<typeof resolveDfmObservationBodySchema>;
export type RegisterDrawingRevisionMetadata = z.infer<typeof registerDrawingRevisionMetadataSchema>;
export type RegisterExistingDocRevisionInput = z.infer<
  typeof registerExistingDocRevisionBodySchema
>;
