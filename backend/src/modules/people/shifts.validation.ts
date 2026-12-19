import { z } from 'zod';
import { isValidIsoCalendarDate } from './shifts.time.js';
import { SHIFT_CATEGORIES } from './shifts.types.js';

const uuidSchema = z.string().uuid('Invalid UUID identifier');

const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoCalendarDate, 'Date must be a valid YYYY-MM-DD calendar date');

const clockTimeSchema = z
  .string()
  .trim()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must use 24-hour HH:MM format');

function optionalNullableTrimmedString(maxLen: number) {
  return z
    .union([z.string().trim().max(maxLen), z.null()])
    .transform((val) => {
      if (val === null || val === '') return null;
      return val;
    })
    .optional();
}

export const shiftCodeSchema = z
  .string()
  .trim()
  .min(2, 'Shift code must be at least 2 characters')
  .max(32, 'Shift code must not exceed 32 characters')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    'Shift code must contain only letters, digits, hyphens, or underscores',
  )
  .transform((v) => v.toUpperCase());

export const shiftBreakIntervalInputSchema = z
  .object({
    breakName: z.string().trim().min(1, 'Break name is required').max(100),
    startTime: clockTimeSchema,
    endTime: clockTimeSchema,
    isPaid: z.boolean().default(false),
    displayOrder: z.number().int().min(1).max(100).optional(),
  })
  .strict();

export const createShiftBodySchema = z
  .object({
    shiftCode: shiftCodeSchema,
    shiftName: z.string().trim().min(2, 'Shift name must be at least 2 characters').max(120),
    category: z.enum(SHIFT_CATEGORIES),
    description: optionalNullableTrimmedString(1000),
    startTime: clockTimeSchema,
    endTime: clockTimeSchema,
    timezone: z.string().trim().min(2).max(80).optional(),
    effectiveFrom: isoDateSchema,
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    breaks: z.array(shiftBreakIntervalInputSchema).max(20).default([]),
    changeReason: optionalNullableTrimmedString(500),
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

export const updateShiftBodySchema = z
  .object({
    shiftName: z.string().trim().min(2, 'Shift name must be at least 2 characters').max(120).optional(),
    category: z.enum(SHIFT_CATEGORIES).optional(),
    description: optionalNullableTrimmedString(1000),
    startTime: clockTimeSchema.optional(),
    endTime: clockTimeSchema.optional(),
    timezone: z.string().trim().min(2).max(80).optional(),
    effectiveFrom: isoDateSchema.optional(),
    effectiveTo: z.union([isoDateSchema, z.null()]).optional(),
    breaks: z.array(shiftBreakIntervalInputSchema).max(20).optional(),
    changeReason: optionalNullableTrimmedString(500),
    expectedRevisionNumber: z.number().int().min(1).optional(),
  })
  .strict()
  .refine(
    (data) =>
      data.shiftName !== undefined ||
      data.category !== undefined ||
      data.description !== undefined ||
      data.startTime !== undefined ||
      data.endTime !== undefined ||
      data.timezone !== undefined ||
      data.effectiveFrom !== undefined ||
      data.effectiveTo !== undefined ||
      data.breaks !== undefined,
    'At least one updatable shift field must be provided',
  );

export const activateShiftBodySchema = z
  .object({
    reason: optionalNullableTrimmedString(500),
  })
  .strict();

export const deactivateShiftBodySchema = z
  .object({
    reason: z.string().trim().min(3, 'Deactivation reason must be at least 3 characters').max(500),
  })
  .strict();

export const listShiftsQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().min(1).max(120).optional(),
    category: z.enum(SHIFT_CATEGORIES).optional(),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    isOvernight: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    asOfDate: isoDateSchema.optional(),
  })
  .strict();

export const shiftIdParamValidation = {
  params: z.object({ shiftId: uuidSchema }).strict(),
};

export const listShiftsValidation = {
  query: listShiftsQuerySchema,
};

export const createShiftValidation = {
  body: createShiftBodySchema,
};

export const updateShiftValidation = {
  params: shiftIdParamValidation.params,
  body: updateShiftBodySchema,
};

export const activateShiftValidation = {
  params: shiftIdParamValidation.params,
  body: activateShiftBodySchema,
};

export const deactivateShiftValidation = {
  params: shiftIdParamValidation.params,
  body: deactivateShiftBodySchema,
};

export type CreateShiftInput = z.infer<typeof createShiftBodySchema>;
export type UpdateShiftInput = z.infer<typeof updateShiftBodySchema>;
export type ActivateShiftInput = z.infer<typeof activateShiftBodySchema>;
export type DeactivateShiftInput = z.infer<typeof deactivateShiftBodySchema>;
export type ListShiftsQuery = z.infer<typeof listShiftsQuerySchema>;
