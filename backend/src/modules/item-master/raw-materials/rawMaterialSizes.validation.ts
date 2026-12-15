import { z } from 'zod';

const optionalFilterTrimmed = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v && v.length > 0 ? v : undefined));

const sizeLabelSchema = z
  .string()
  .trim()
  .refine((v) => v.trim().length > 0, 'Size label is required')
  .refine((v) => v.trim().length <= 80, 'Size label must be at most 80 characters');

export const rawMaterialSizeParentParamValidation = {
  params: z.object({
    id: z.string().uuid('Invalid raw material ID'),
  }),
};

export const rawMaterialSizeIdParamValidation = {
  params: z.object({
    id: z.string().uuid('Invalid raw material ID'),
    sizeId: z.string().uuid('Invalid raw material size ID'),
  }),
};

export const listRawMaterialSizesValidation = {
  params: rawMaterialSizeParentParamValidation.params,
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: optionalFilterTrimmed(80),
    isActive: z
      .enum(['true', 'false'])
      .optional()
      .transform((v) => (v === undefined ? undefined : v === 'true')),
    sortBy: z.enum(['sizeLabel', 'createdAt']).default('sizeLabel'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
};

export const createRawMaterialSizesValidation = {
  params: rawMaterialSizeParentParamValidation.params,
  body: z
    .object({
      sizes: z
        .array(
          z
            .object({
              sizeLabel: sizeLabelSchema,
            })
            .strict(),
        )
        .min(1, 'At least one size is required')
        .max(100, 'Cannot add more than 100 sizes in a single request'),
    })
    .strict(),
};

export const updateRawMaterialSizeValidation = {
  params: rawMaterialSizeIdParamValidation.params,
  body: z
    .object({
      sizeLabel: sizeLabelSchema.optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field (sizeLabel or isActive) must be provided',
    }),
};
