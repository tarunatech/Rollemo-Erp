import { z } from 'zod';
import { isValidIsoCalendarDate } from './shifts.time.js';
import {
  SHIFT_CALENDAR_EXCEPTION_TYPES,
  SHIFT_HOLIDAY_TYPES,
  SHIFT_WEEKLY_OFF_RECURRENCES,
} from './shiftCalendars.types.js';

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

export const calendarCodeSchema = z
  .string()
  .trim()
  .min(2, 'Calendar code must be at least 2 characters')
  .max(32, 'Calendar code must not exceed 32 characters')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    'Calendar code must contain only letters, digits, hyphens, or underscores',
  )
  .transform((v) => v.toUpperCase());

export const listCalendarsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    isDefault: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    asOfDate: isoDateSchema.optional(),
  })
  .strict();

export const createCalendarBodySchema = z
  .object({
    calendarCode: calendarCodeSchema,
    calendarName: z.string().trim().min(2, 'Calendar name must be at least 2 characters').max(120),
    description: optionalNullableTrimmedString(1000),
    isDefault: z.boolean().default(true),
    timezone: z.string().trim().min(2).max(80).optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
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

export const updateCalendarBodySchema = z
  .object({
    calendarName: z.string().trim().min(2).max(120).optional(),
    description: optionalNullableTrimmedString(1000),
    isDefault: z.boolean().optional(),
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    'At least one updatable calendar field must be provided',
  );

export const activateCalendarBodySchema = z
  .object({
    reason: optionalNullableTrimmedString(500),
  })
  .strict();

export const deactivateCalendarBodySchema = z
  .object({
    reason: reasonRequiredSchema,
  })
  .strict();

export const listCalendarRulesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(50),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    fromDate: isoDateSchema.optional(),
    toDate: isoDateSchema.optional(),
  })
  .strict();

export const createWeeklyOffRuleBodySchema = z
  .object({
    shiftDefinitionId: z.union([uuidSchema, z.null()]).optional(),
    isoWeekday: z.number().int().min(1).max(7),
    recurrencePattern: z.enum(SHIFT_WEEKLY_OFF_RECURRENCES).default('EVERY_WEEK'),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    reason: reasonRequiredSchema,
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

export const closeCalendarBindingBodySchema = z
  .object({
    effectiveTo: isoDateSchema,
    reason: reasonRequiredSchema,
  })
  .strict();

export const createShiftScheduleBodySchema = z
  .object({
    shiftDefinitionId: uuidSchema,
    isoWeekday: z.union([z.number().int().min(1).max(7), z.null()]).optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    reason: reasonRequiredSchema,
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

export const createHolidayBodySchema = z
  .object({
    holidayDate: isoDateSchema,
    holidayName: z.string().trim().min(2).max(150),
    description: optionalNullableTrimmedString(1000),
    holidayType: z.enum(SHIFT_HOLIDAY_TYPES).default('PUBLIC_HOLIDAY'),
    shiftDefinitionId: z.union([uuidSchema, z.null()]).optional(),
  })
  .strict();

export const cancelHolidayBodySchema = z
  .object({
    reason: reasonRequiredSchema,
  })
  .strict();

export const createExceptionBodySchema = z
  .object({
    exceptionDate: isoDateSchema,
    exceptionType: z.enum(SHIFT_CALENDAR_EXCEPTION_TYPES),
    targetShiftDefinitionId: z.union([uuidSchema, z.null()]).optional(),
    substituteShiftDefinitionId: z.union([uuidSchema, z.null()]).optional(),
    reason: reasonRequiredSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.exceptionType === 'SHIFT_SUBSTITUTION') {
      if (!data.targetShiftDefinitionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'SHIFT_SUBSTITUTION requires targetShiftDefinitionId',
          path: ['targetShiftDefinitionId'],
        });
      }
      if (!data.substituteShiftDefinitionId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'SHIFT_SUBSTITUTION requires substituteShiftDefinitionId',
          path: ['substituteShiftDefinitionId'],
        });
      }
      if (
        data.targetShiftDefinitionId &&
        data.substituteShiftDefinitionId &&
        data.targetShiftDefinitionId === data.substituteShiftDefinitionId
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'substituteShiftDefinitionId must differ from targetShiftDefinitionId',
          path: ['substituteShiftDefinitionId'],
        });
      }
    } else if (data.substituteShiftDefinitionId) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'substituteShiftDefinitionId is only allowed when exceptionType is SHIFT_SUBSTITUTION',
        path: ['substituteShiftDefinitionId'],
      });
    }
  });

export const revokeExceptionBodySchema = z
  .object({
    reason: reasonRequiredSchema,
  })
  .strict();

function diffDaysInclusiveIso(fromIso: string, toIso: string): number {
  const [y1, m1, d1] = fromIso.split('-').map(Number);
  const [y2, m2, d2] = toIso.split('-').map(Number);
  const ms = Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!);
  return Math.floor(ms / 86_400_000) + 1;
}

export const resolveCalendarQuerySchema = z
  .object({
    date: isoDateSchema.optional(),
    from: isoDateSchema.optional(),
    to: isoDateSchema.optional(),
    shiftId: uuidSchema.optional(),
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
          message: 'Date resolution range cannot exceed 62 days',
          path: ['to'],
        });
      }
    }
  });

export const calendarIdParamValidation = {
  params: z.object({ calendarId: uuidSchema }).strict(),
};

export const calendarRuleIdParamValidation = {
  params: z.object({ calendarId: uuidSchema, ruleId: uuidSchema }).strict(),
};

export const calendarScheduleIdParamValidation = {
  params: z.object({ calendarId: uuidSchema, scheduleId: uuidSchema }).strict(),
};

export const calendarHolidayIdParamValidation = {
  params: z.object({ calendarId: uuidSchema, holidayId: uuidSchema }).strict(),
};

export const calendarExceptionIdParamValidation = {
  params: z.object({ calendarId: uuidSchema, exceptionId: uuidSchema }).strict(),
};

export const listCalendarsValidation = { query: listCalendarsQuerySchema };
export const createCalendarValidation = { body: createCalendarBodySchema };
export const updateCalendarValidation = {
  params: calendarIdParamValidation.params,
  body: updateCalendarBodySchema,
};
export const activateCalendarValidation = {
  params: calendarIdParamValidation.params,
  body: activateCalendarBodySchema,
};
export const deactivateCalendarValidation = {
  params: calendarIdParamValidation.params,
  body: deactivateCalendarBodySchema,
};
export const listCalendarSubresourceValidation = {
  params: calendarIdParamValidation.params,
  query: listCalendarRulesQuerySchema,
};
export const createWeeklyOffValidation = {
  params: calendarIdParamValidation.params,
  body: createWeeklyOffRuleBodySchema,
};
export const closeWeeklyOffValidation = {
  params: calendarRuleIdParamValidation.params,
  body: closeCalendarBindingBodySchema,
};
export const createShiftScheduleValidation = {
  params: calendarIdParamValidation.params,
  body: createShiftScheduleBodySchema,
};
export const closeShiftScheduleValidation = {
  params: calendarScheduleIdParamValidation.params,
  body: closeCalendarBindingBodySchema,
};
export const createHolidayValidation = {
  params: calendarIdParamValidation.params,
  body: createHolidayBodySchema,
};
export const cancelHolidayValidation = {
  params: calendarHolidayIdParamValidation.params,
  body: cancelHolidayBodySchema,
};
export const createExceptionValidation = {
  params: calendarIdParamValidation.params,
  body: createExceptionBodySchema,
};
export const revokeExceptionValidation = {
  params: calendarExceptionIdParamValidation.params,
  body: revokeExceptionBodySchema,
};
export const resolveCalendarValidation = {
  params: calendarIdParamValidation.params,
  query: resolveCalendarQuerySchema,
};

export type ListCalendarsQuery = z.infer<typeof listCalendarsQuerySchema>;
export type CreateCalendarInput = z.infer<typeof createCalendarBodySchema>;
export type UpdateCalendarInput = z.infer<typeof updateCalendarBodySchema>;
export type ActivateCalendarInput = z.infer<typeof activateCalendarBodySchema>;
export type DeactivateCalendarInput = z.infer<typeof deactivateCalendarBodySchema>;
export type ListCalendarRulesQuery = z.infer<typeof listCalendarRulesQuerySchema>;
export type CreateWeeklyOffRuleInput = z.infer<typeof createWeeklyOffRuleBodySchema>;
export type CloseCalendarBindingInput = z.infer<typeof closeCalendarBindingBodySchema>;
export type CreateShiftScheduleInput = z.infer<typeof createShiftScheduleBodySchema>;
export type CreateHolidayInput = z.infer<typeof createHolidayBodySchema>;
export type CancelHolidayInput = z.infer<typeof cancelHolidayBodySchema>;
export type CreateExceptionInput = z.infer<typeof createExceptionBodySchema>;
export type RevokeExceptionInput = z.infer<typeof revokeExceptionBodySchema>;
export type ResolveCalendarQuery = z.infer<typeof resolveCalendarQuerySchema>;
