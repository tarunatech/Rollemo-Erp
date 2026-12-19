import { z } from 'zod';
import { isValidIsoCalendarDate } from './shifts.time.js';
import { EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES } from './shiftAssignments.types.js';

const uuidSchema = z.string().uuid('Invalid UUID identifier');

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoCalendarDate, 'Date must be a valid YYYY-MM-DD calendar date');

function optionalNullableTrimmedString(maxLen: number) {
  return z
    .union([z.string().trim().max(maxLen), z.null()])
    .transform((val) => {
      if (val === null || val === '') return null;
      return val;
    })
    .optional();
}

const reasonRequiredSchema = z
  .string()
  .trim()
  .min(3, 'Reason must be at least 3 characters')
  .max(500);

function diffDaysInclusiveIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const ms = Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!);
  return Math.floor(ms / 86_400_000) + 1;
}

export const listShiftAssignmentsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    employeeId: uuidSchema.optional(),
    shiftDefinitionId: uuidSchema.optional(),
    calendarId: uuidSchema.optional(),
    status: z.enum(EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES).optional(),
    department: z.string().trim().min(1).max(120).optional(),
    search: z.string().trim().min(1).max(120).optional(),
    asOfDate: isoDateSchema.optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
  })
  .strict();

export const createShiftAssignmentBodySchema = z
  .object({
    employeeId: uuidSchema,
    shiftDefinitionId: uuidSchema,
    calendarId: uuidSchema.optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    assignmentReason: reasonRequiredSchema,
    notes: optionalNullableTrimmedString(1000),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo cannot be earlier than effectiveFrom',
        path: ['effectiveTo'],
      });
    }
  });

export const bulkCreateShiftAssignmentBodySchema = z
  .object({
    employeeIds: z
      .array(uuidSchema)
      .min(1, 'Select at least one employee')
      .max(100, 'Bulk assignment supports up to 100 employees per batch'),
    shiftDefinitionId: uuidSchema,
    calendarId: uuidSchema.optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    assignmentReason: reasonRequiredSchema,
    notes: optionalNullableTrimmedString(1000),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (new Set(data.employeeIds).size !== data.employeeIds.length) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Duplicate employee IDs are not permitted in bulk assignment',
        path: ['employeeIds'],
      });
    }
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo cannot be earlier than effectiveFrom',
        path: ['effectiveTo'],
      });
    }
  });

export const supersedeShiftAssignmentBodySchema = z
  .object({
    shiftDefinitionId: uuidSchema,
    calendarId: uuidSchema.optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    reason: reasonRequiredSchema,
    notes: optionalNullableTrimmedString(1000),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.effectiveTo && data.effectiveTo < data.effectiveFrom) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'effectiveTo cannot be earlier than effectiveFrom',
        path: ['effectiveTo'],
      });
    }
  });

export const closeShiftAssignmentBodySchema = z
  .object({
    effectiveTo: isoDateSchema,
    reason: reasonRequiredSchema,
  })
  .strict();

export const cancelShiftAssignmentBodySchema = z
  .object({
    reason: reasonRequiredSchema,
  })
  .strict();

export const resolveShiftAssignmentQuerySchema = z
  .object({
    employeeId: uuidSchema,
    date: isoDateSchema.optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.date && (data.from || data.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either "date" OR "from"/"to" range, not both',
        path: ['date'],
      });
      return;
    }
    if (!data.date && (!data.from || !data.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either "date" or both "from" and "to" ISO dates',
        path: ['from'],
      });
      return;
    }
    if (data.from && data.to) {
      if (data.to < data.from) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: '"to" cannot be earlier than "from"',
          path: ['to'],
        });
        return;
      }
      if (diffDaysInclusiveIso(data.from, data.to) > 62) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Resolution range cannot exceed 62 days',
          path: ['to'],
        });
      }
    }
  });

export const resolveSelfShiftAssignmentQuerySchema = z
  .object({
    date: isoDateSchema.optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.date && (data.from || data.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either "date" OR "from"/"to" range, not both',
        path: ['date'],
      });
      return;
    }
    if (!data.date && (!data.from || !data.to)) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Provide either "date" or both "from" and "to" ISO dates',
        path: ['from'],
      });
      return;
    }
    if (data.from && data.to) {
      if (data.to < data.from) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: '"to" cannot be earlier than "from"',
          path: ['to'],
        });
        return;
      }
      if (diffDaysInclusiveIso(data.from, data.to) > 62) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Resolution range cannot exceed 62 days',
          path: ['to'],
        });
      }
    }
  });

export const assignmentIdParamSchema = {
  params: z.object({ assignmentId: uuidSchema }).strict(),
};

export const assignmentEmployeeParamSchema = {
  params: z.object({ employeeId: uuidSchema }).strict(),
  query: listShiftAssignmentsQuerySchema,
};

export const assignmentShiftParamSchema = {
  params: z.object({ shiftId: uuidSchema }).strict(),
  query: listShiftAssignmentsQuerySchema,
};

export const listShiftAssignmentsValidation = { query: listShiftAssignmentsQuerySchema };
export const createShiftAssignmentValidation = { body: createShiftAssignmentBodySchema };
export const bulkCreateShiftAssignmentValidation = { body: bulkCreateShiftAssignmentBodySchema };
export const supersedeShiftAssignmentValidation = {
  params: assignmentIdParamSchema.params,
  body: supersedeShiftAssignmentBodySchema,
};
export const closeShiftAssignmentValidation = {
  params: assignmentIdParamSchema.params,
  body: closeShiftAssignmentBodySchema,
};
export const cancelShiftAssignmentValidation = {
  params: assignmentIdParamSchema.params,
  body: cancelShiftAssignmentBodySchema,
};
export const resolveShiftAssignmentValidation = { query: resolveShiftAssignmentQuerySchema };
export const resolveSelfShiftAssignmentValidation = { query: resolveSelfShiftAssignmentQuerySchema };

export type ListShiftAssignmentsQuery = z.infer<typeof listShiftAssignmentsQuerySchema>;
export type CreateShiftAssignmentInput = z.infer<typeof createShiftAssignmentBodySchema>;
export type BulkCreateShiftAssignmentInput = z.infer<typeof bulkCreateShiftAssignmentBodySchema>;
export type SupersedeShiftAssignmentInput = z.infer<typeof supersedeShiftAssignmentBodySchema>;
export type CloseShiftAssignmentInput = z.infer<typeof closeShiftAssignmentBodySchema>;
export type CancelShiftAssignmentInput = z.infer<typeof cancelShiftAssignmentBodySchema>;
export type ResolveShiftAssignmentQuery = z.infer<typeof resolveShiftAssignmentQuerySchema>;
export type ResolveSelfShiftAssignmentQuery = z.infer<typeof resolveSelfShiftAssignmentQuerySchema>;
