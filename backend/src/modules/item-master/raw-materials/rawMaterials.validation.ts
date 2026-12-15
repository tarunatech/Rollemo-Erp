import { z } from 'zod';

const optionalTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => (v.length > 0 ? v : null))
    .nullable()
    .optional();

const optionalFilterTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined));

export const rawMaterialIdParamValidation = {
  params: z.object({
    id: z.string().uuid('Invalid raw material ID'),
  }),
};

export const listRawMaterialsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: optionalFilterTrimmed(120),
    isActive: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    materialGrade: optionalFilterTrimmed(120),
    materialNumber: optionalFilterTrimmed(64),
    sortBy: z.enum(['materialGrade', 'materialNumber', 'createdAt']).default('materialGrade'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
};

export const createRawMaterialValidation = {
  body: z
    .object({
      materialGrade: z
        .string()
        .trim()
        .refine((v) => v.trim().length > 0, 'Material grade is required')
        .refine((v) => v.trim().length <= 120, 'Material grade must be at most 120 characters'),
      materialNumber: optionalTrimmed(64),
      description: optionalTrimmed(2000),
    })
    .strict(),
};

export const updateRawMaterialValidation = {
  params: rawMaterialIdParamValidation.params,
  body: z
    .object({
      materialGrade: z
        .string()
        .trim()
        .refine((v) => v.trim().length > 0, 'Material grade cannot be empty')
        .refine((v) => v.trim().length <= 120, 'Material grade must be at most 120 characters')
        .optional(),
      materialNumber: optionalTrimmed(64),
      description: optionalTrimmed(2000),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),
};
