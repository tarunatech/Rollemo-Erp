import { z } from 'zod';
import { schema } from '../../database/index.js';
import { validateRequest } from '../../middleware/validate.middleware.js';

type RequestValidationSchemas = Parameters<typeof validateRequest>[0];

const { commercialActivityTypeEnum, rfqStatusEnum } = schema;

const uuidSchema = z.string().uuid('Must be a valid UUID');
const rfqStatusSchema = z.enum(rfqStatusEnum.enumValues);
const rfqActivityTypeSchema = z.enum(commercialActivityTypeEnum.enumValues);

const CURRENCY_PATTERN = /^[A-Z]{3}$/;
const STRICT_DECIMAL_PATTERN = /^([+-])?(?:(\d+)(?:\.(\d+))?)$/;

const rfqSortFieldSchema = z.enum([
  'rfqDate',
  'submissionDeadline',
  'createdAt',
  'updatedAt',
  'rfqNumber',
  'status',
]);

const sortOrderSchema = z.enum(['asc', 'desc']);

function parseOptionalNullableDate(val: unknown): unknown {
  if (val === undefined || val === null) {
    return val;
  }
  if (val instanceof Date) {
    return val;
  }
  if (typeof val === 'string') {
    const trimmed = val.trim();
    if (trimmed.length === 0) {
      return null;
    }
    const parsed = new Date(trimmed);
    return Number.isNaN(parsed.getTime()) ? val : parsed;
  }
  return val;
}

function parseRequiredDate(val: unknown): unknown {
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

const optionalNullableDateSchema = z.preprocess(
  parseOptionalNullableDate,
  z.date().nullable().optional(),
);

const optionalDateSchema = z.preprocess(
  (val) => (val === undefined ? undefined : parseRequiredDate(val)),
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

const currencySchema = z
  .string()
  .trim()
  .max(10, 'Currency code must not exceed 10 characters')
  .transform((value) => value.toUpperCase())
  .refine((value) => CURRENCY_PATTERN.test(value), {
    message: 'Currency must be a 3-letter ISO currency code (e.g. INR, USD)',
  });

/**
 * Normalizes a decimal-string input against PostgreSQL `numeric(precision, scale)`
 * bounds without rounding or floating-point precision loss. Rejects numeric values.
 */
export function parseStrictFixedDecimal(
  raw: unknown,
  options: {
    fieldName: string;
    precision: number;
    scale: number;
    allowZero: boolean;
  },
): { ok: true; value: string } | { ok: false; message: string } {
  const maxIntegerDigits = options.precision - options.scale;
  if (typeof raw === 'number') {
    return {
      ok: false,
      message: `${options.fieldName} must be provided as a decimal string; numeric values are not accepted`,
    };
  }
  if (typeof raw !== 'string') {
    return { ok: false, message: `${options.fieldName} must be provided as a decimal string` };
  }

  const text = raw.trim();
  if (text.length === 0) {
    return { ok: false, message: `${options.fieldName} cannot be empty` };
  }

  const match = STRICT_DECIMAL_PATTERN.exec(text);
  if (!match) {
    return { ok: false, message: `${options.fieldName} must be a valid decimal value` };
  }

  const [, sign, rawInt = '', rawFrac = ''] = match;
  if (sign === '-') {
    return {
      ok: false,
      message: options.allowZero
        ? `${options.fieldName} cannot be negative`
        : `${options.fieldName} must be greater than zero`,
    };
  }

  if (rawFrac.length > options.scale) {
    return {
      ok: false,
      message: `${options.fieldName} must not exceed ${options.scale} decimal places`,
    };
  }

  const normalizedInt = rawInt.replace(/^0+/, '') || '0';
  if (normalizedInt.length > maxIntegerDigits) {
    return {
      ok: false,
      message: `${options.fieldName} exceeds maximum precision numeric(${options.precision}, ${options.scale})`,
    };
  }

  const isZero = normalizedInt === '0' && /^0*$/.test(rawFrac);
  if (isZero && !options.allowZero) {
    return { ok: false, message: `${options.fieldName} must be greater than zero` };
  }

  const normalizedFrac = rawFrac.padEnd(options.scale, '0');
  return {
    ok: true,
    value: `${normalizedInt}.${normalizedFrac}`,
  };
}

function createFixedDecimalSchema(options: {
  fieldName: string;
  precision: number;
  scale: number;
  allowZero: boolean;
}) {
  return z.any().transform((val, ctx) => {
    const parsed = parseStrictFixedDecimal(val, options);
    if (!parsed.ok) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: parsed.message,
      });
      return z.NEVER;
    }
    return parsed.value;
  });
}

export const quantityDecimalSchema = createFixedDecimalSchema({
  fieldName: 'quantity',
  precision: 14,
  scale: 3,
  allowZero: false,
});

export const targetPriceDecimalSchema = createFixedDecimalSchema({
  fieldName: 'targetPrice',
  precision: 14,
  scale: 4,
  allowZero: true,
});

export const optionalNullableTargetPriceSchema = z.union([
  z.null(),
  targetPriceDecimalSchema,
]).optional();

export const rfqIdParamsSchema = z
  .object({
    rfqId: uuidSchema,
  })
  .strict();

export const rfqItemParamsSchema = z
  .object({
    rfqId: uuidSchema,
    itemId: uuidSchema,
  })
  .strict();

export const rfqEnquiryIdParamsSchema = z
  .object({
    enquiryId: uuidSchema,
  })
  .strict();

export const listRfqsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
    customerId: uuidSchema.optional(),
    enquiryId: uuidSchema.optional(),
    status: rfqStatusSchema.optional(),
    assignedToUserId: uuidSchema.optional(),
    unassignedOnly: optionalBooleanQuerySchema,
    rfqDateFrom: optionalDateSchema,
    rfqDateTo: optionalDateSchema,
    deadlineFrom: optionalDateSchema,
    deadlineTo: optionalDateSchema,
    sortBy: rfqSortFieldSchema.default('rfqDate'),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.unassignedOnly === true && data.assignedToUserId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['unassignedOnly'],
        message: 'unassignedOnly=true cannot be combined with assignedToUserId',
      });
    }
    if (data.rfqDateFrom && data.rfqDateTo && data.rfqDateFrom > data.rfqDateTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['rfqDateTo'],
        message: 'rfqDateTo must be on or after rfqDateFrom',
      });
    }
    if (data.deadlineFrom && data.deadlineTo && data.deadlineFrom > data.deadlineTo) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['deadlineTo'],
        message: 'deadlineTo must be on or after deadlineFrom',
      });
    }
  });

export const createRfqItemBodySchema = z
  .object({
    customerPartNumber: z
      .string()
      .trim()
      .min(1, 'Customer part number is required')
      .max(120, 'Customer part number must not exceed 120 characters'),
    partName: z
      .string()
      .trim()
      .min(2, 'Part name must be at least 2 characters')
      .max(200, 'Part name must not exceed 200 characters'),
    description: nullableTrimmedTextSchema(4000),
    materialSpec: nullableTrimmedTextSchema(200),
    quantity: quantityDecimalSchema,
    uom: z
      .string()
      .trim()
      .min(1, 'UOM cannot be empty')
      .max(30, 'UOM must not exceed 30 characters')
      .default('NOS'),
    targetPrice: optionalNullableTargetPriceSchema,
    toolingType: nullableTrimmedTextSchema(120),
    technicalNotes: nullableTrimmedTextSchema(4000),
  })
  .strict();

export const updateRfqItemBodySchema = z
  .object({
    customerPartNumber: z
      .string()
      .trim()
      .min(1, 'Customer part number cannot be empty')
      .max(120, 'Customer part number must not exceed 120 characters')
      .optional(),
    partName: z
      .string()
      .trim()
      .min(2, 'Part name must be at least 2 characters')
      .max(200, 'Part name must not exceed 200 characters')
      .optional(),
    description: nullableTrimmedTextSchema(4000),
    materialSpec: nullableTrimmedTextSchema(200),
    quantity: quantityDecimalSchema.optional(),
    uom: z
      .string()
      .trim()
      .min(1, 'UOM cannot be empty')
      .max(30, 'UOM must not exceed 30 characters')
      .optional(),
    targetPrice: optionalNullableTargetPriceSchema,
    toolingType: nullableTrimmedTextSchema(120),
    technicalNotes: nullableTrimmedTextSchema(4000),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one updatable item field must be provided',
  });

export const cancelRfqItemBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Cancellation reason must be at least 3 characters')
      .max(1000, 'Cancellation reason must not exceed 1000 characters'),
  })
  .strict();

export const createRfqBodySchema = z
  .object({
    customerId: uuidSchema,
    enquiryId: uuidSchema.nullable().optional(),
    contactId: uuidSchema.nullable().optional(),
    customerRfqRef: nullableTrimmedTextSchema(120),
    rfqDate: optionalDateSchema,
    submissionDeadline: optionalNullableDateSchema,
    assignedToUserId: uuidSchema.nullable().optional(),
    commercialTerms: nullableTrimmedTextSchema(8000),
    deliveryExpectations: nullableTrimmedTextSchema(4000),
    currency: currencySchema.optional(),
    items: z
      .array(createRfqItemBodySchema)
      .max(200, 'Cannot include more than 200 initial items')
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.rfqDate && data.submissionDeadline && data.submissionDeadline < data.rfqDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['submissionDeadline'],
        message: 'Submission deadline must be on or after rfqDate',
      });
    }
  });

export const convertEnquiryToRfqBodySchema = z
  .object({
    contactId: uuidSchema.nullable().optional(),
    customerRfqRef: nullableTrimmedTextSchema(120),
    rfqDate: optionalDateSchema,
    submissionDeadline: optionalNullableDateSchema,
    assignedToUserId: uuidSchema.nullable().optional(),
    commercialTerms: nullableTrimmedTextSchema(8000),
    deliveryExpectations: nullableTrimmedTextSchema(4000),
    currency: currencySchema.optional(),
    items: z
      .array(createRfqItemBodySchema)
      .max(200, 'Cannot include more than 200 initial items')
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.rfqDate && data.submissionDeadline && data.submissionDeadline < data.rfqDate) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['submissionDeadline'],
        message: 'Submission deadline must be on or after rfqDate',
      });
    }
  });

export const updateRfqBodySchema = z
  .object({
    contactId: uuidSchema.nullable().optional(),
    customerRfqRef: nullableTrimmedTextSchema(120),
    rfqDate: optionalDateSchema,
    submissionDeadline: optionalNullableDateSchema,
    commercialTerms: nullableTrimmedTextSchema(8000),
    deliveryExpectations: nullableTrimmedTextSchema(4000),
    currency: currencySchema.optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one updatable RFQ field must be provided',
  })
  .superRefine((data, ctx) => {
    if (
      data.rfqDate !== undefined &&
      data.submissionDeadline !== undefined &&
      data.submissionDeadline !== null &&
      data.submissionDeadline < data.rfqDate
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['submissionDeadline'],
        message: 'Submission deadline must be on or after rfqDate',
      });
    }
  });

export const assignRfqBodySchema = z
  .object({
    assignedToUserId: uuidSchema.nullable(),
  })
  .strict();

export const updateRfqStatusBodySchema = z
  .object({
    status: rfqStatusSchema,
    reason: nullableTrimmedTextSchema(1000),
  })
  .strict();

export const listRfqActivitiesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    activityType: rfqActivityTypeSchema.optional(),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .strict();

export const rfqIdParamValidation: RequestValidationSchemas = {
  params: rfqIdParamsSchema,
};

export const rfqItemParamValidation: RequestValidationSchemas = {
  params: rfqItemParamsSchema,
};

export const listRfqsValidation: RequestValidationSchemas = {
  query: listRfqsQuerySchema,
};

export const createRfqValidation: RequestValidationSchemas = {
  body: createRfqBodySchema,
};

export const convertEnquiryToRfqValidation: RequestValidationSchemas = {
  params: rfqEnquiryIdParamsSchema,
  body: convertEnquiryToRfqBodySchema,
};

export const updateRfqValidation: RequestValidationSchemas = {
  params: rfqIdParamsSchema,
  body: updateRfqBodySchema,
};

export const assignRfqValidation: RequestValidationSchemas = {
  params: rfqIdParamsSchema,
  body: assignRfqBodySchema,
};

export const updateRfqStatusValidation: RequestValidationSchemas = {
  params: rfqIdParamsSchema,
  body: updateRfqStatusBodySchema,
};

export const createRfqItemValidation: RequestValidationSchemas = {
  params: rfqIdParamsSchema,
  body: createRfqItemBodySchema,
};

export const updateRfqItemValidation: RequestValidationSchemas = {
  params: rfqItemParamsSchema,
  body: updateRfqItemBodySchema,
};

export const cancelRfqItemValidation: RequestValidationSchemas = {
  params: rfqItemParamsSchema,
  body: cancelRfqItemBodySchema,
};

export const listRfqActivitiesValidation: RequestValidationSchemas = {
  params: rfqIdParamsSchema,
  query: listRfqActivitiesQuerySchema,
};

export type ListRfqsQuery = z.infer<typeof listRfqsQuerySchema>;
export type CreateRfqInput = z.infer<typeof createRfqBodySchema>;
export type ConvertEnquiryToRfqInput = z.infer<typeof convertEnquiryToRfqBodySchema>;
export type UpdateRfqInput = z.infer<typeof updateRfqBodySchema>;
export type AssignRfqInput = z.infer<typeof assignRfqBodySchema>;
export type UpdateRfqStatusInput = z.infer<typeof updateRfqStatusBodySchema>;
export type CreateRfqItemInput = z.infer<typeof createRfqItemBodySchema>;
export type UpdateRfqItemInput = z.infer<typeof updateRfqItemBodySchema>;
export type CancelRfqItemInput = z.infer<typeof cancelRfqItemBodySchema>;
export type ListRfqActivitiesQuery = z.infer<typeof listRfqActivitiesQuerySchema>;
