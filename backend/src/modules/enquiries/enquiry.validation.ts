import { z } from 'zod';
import { schema } from '../../database/index.js';
import { validateRequest } from '../../middleware/validate.middleware.js';

type RequestValidationSchemas = Parameters<typeof validateRequest>[0];

const {
  commercialActivityTypeEnum,
  enquiryPriorityEnum,
  enquirySourceEnum,
  enquiryStatusEnum,
} = schema;

const uuidSchema = z.string().uuid('Must be a valid UUID');

const enquirySourceSchema = z.enum(enquirySourceEnum.enumValues);
const enquiryPrioritySchema = z.enum(enquiryPriorityEnum.enumValues);
const enquiryStatusSchema = z.enum(enquiryStatusEnum.enumValues);
const enquiryActivityTypeSchema = z.enum(commercialActivityTypeEnum.enumValues);

const enquiryTerminalStatusSchema = z.enum(['WON', 'LOST', 'CLOSED', 'CANCELLED']);

const enquirySortFieldSchema = z.enum([
  'receivedAt',
  'createdAt',
  'updatedAt',
  'enquiryNumber',
  'priority',
  'status',
  'targetQuoteDate',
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

const nullableTrimmedTextSchema = z
  .string()
  .trim()
  .max(4000, 'Text must not exceed 4000 characters')
  .transform((value) => (value.length === 0 ? null : value))
  .nullable()
  .optional();

const subjectSchema = z
  .string()
  .trim()
  .min(3, 'Subject must be at least 3 characters')
  .max(255, 'Subject must not exceed 255 characters');

const optionalBooleanQuerySchema = z.preprocess((value) => {
  if (typeof value === 'string') {
    const normalized = value.trim().toLowerCase();
    if (normalized === 'true') return true;
    if (normalized === 'false') return false;
  }
  return value;
}, z.boolean().optional());

export const enquiryIdParamsSchema = z.object({
  enquiryId: uuidSchema,
});

export const listEnquiriesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(120).optional(),
    status: enquiryStatusSchema.optional(),
    priority: enquiryPrioritySchema.optional(),
    source: enquirySourceSchema.optional(),
    customerId: uuidSchema.optional(),
    assignedToUserId: uuidSchema.optional(),
    unassignedOnly: optionalBooleanQuerySchema,
    receivedFrom: optionalDateSchema,
    receivedTo: optionalDateSchema,
    sortBy: enquirySortFieldSchema.default('receivedAt'),
    sortOrder: sortOrderSchema.default('desc'),
  })
  .superRefine((data, ctx) => {
    if (data.unassignedOnly === true && data.assignedToUserId !== undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['unassignedOnly'],
        message: 'unassignedOnly=true cannot be combined with assignedToUserId',
      });
    }
  });

export const createEnquiryBodySchema = z
  .object({
    customerId: uuidSchema,
    contactId: uuidSchema.nullable().optional(),
    subject: subjectSchema,
    description: nullableTrimmedTextSchema,
    source: enquirySourceSchema.default('DIRECT'),
    priority: enquiryPrioritySchema.default('MEDIUM'),
    assignedToUserId: uuidSchema.nullable().optional(),
    receivedAt: optionalDateSchema,
    targetQuoteDate: optionalNullableDateSchema,
  })
  .strict();

export const updateEnquiryBodySchema = z
  .object({
    customerId: uuidSchema.optional(),
    contactId: uuidSchema.nullable().optional(),
    subject: subjectSchema.optional(),
    description: nullableTrimmedTextSchema,
    source: enquirySourceSchema.optional(),
    priority: enquiryPrioritySchema.optional(),
    receivedAt: optionalDateSchema,
    targetQuoteDate: optionalNullableDateSchema,
  })
  .strict()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'At least one updatable field must be provided',
  });

export const assignEnquiryBodySchema = z
  .object({
    assignedToUserId: uuidSchema.nullable(),
  })
  .strict();

export const updateEnquiryStatusBodySchema = z
  .object({
    status: enquiryStatusSchema,
    reason: z
      .string()
      .trim()
      .max(1000, 'Reason must not exceed 1000 characters')
      .transform((value) => (value.length === 0 ? null : value))
      .nullable()
      .optional(),
  })
  .strict();

export const closeEnquiryBodySchema = z
  .object({
    status: enquiryTerminalStatusSchema,
    closureReason: z
      .string()
      .trim()
      .max(2000, 'Closure reason must not exceed 2000 characters')
      .transform((value) => (value.length === 0 ? null : value))
      .nullable()
      .optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (
      (data.status === 'LOST' || data.status === 'CANCELLED') &&
      (!data.closureReason || data.closureReason.trim().length === 0)
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['closureReason'],
        message: `Closure reason is required when closing an enquiry as ${data.status}`,
      });
    }
  });

export const listEnquiryActivitiesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  activityType: enquiryActivityTypeSchema.optional(),
  sortOrder: sortOrderSchema.default('desc'),
});

export const enquiryIdParamValidation: RequestValidationSchemas = {
  params: enquiryIdParamsSchema,
};

export const listEnquiriesValidation: RequestValidationSchemas = {
  query: listEnquiriesQuerySchema,
};

export const createEnquiryValidation: RequestValidationSchemas = {
  body: createEnquiryBodySchema,
};

export const updateEnquiryValidation: RequestValidationSchemas = {
  params: enquiryIdParamsSchema,
  body: updateEnquiryBodySchema,
};

export const assignEnquiryValidation: RequestValidationSchemas = {
  params: enquiryIdParamsSchema,
  body: assignEnquiryBodySchema,
};

export const updateEnquiryStatusValidation: RequestValidationSchemas = {
  params: enquiryIdParamsSchema,
  body: updateEnquiryStatusBodySchema,
};

export const closeEnquiryValidation: RequestValidationSchemas = {
  params: enquiryIdParamsSchema,
  body: closeEnquiryBodySchema,
};

export const listEnquiryActivitiesValidation: RequestValidationSchemas = {
  params: enquiryIdParamsSchema,
  query: listEnquiryActivitiesQuerySchema,
};

export type CreateEnquiryInput = z.infer<typeof createEnquiryBodySchema>;
export type UpdateEnquiryInput = z.infer<typeof updateEnquiryBodySchema>;
export type AssignEnquiryInput = z.infer<typeof assignEnquiryBodySchema>;
export type UpdateEnquiryStatusInput = z.infer<typeof updateEnquiryStatusBodySchema>;
export type CloseEnquiryInput = z.infer<typeof closeEnquiryBodySchema>;
export type ListEnquiriesQuery = z.infer<typeof listEnquiriesQuerySchema>;
export type ListEnquiryActivitiesQuery = z.infer<typeof listEnquiryActivitiesQuerySchema>;
