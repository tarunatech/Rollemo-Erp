import { z } from 'zod';

const optionalTrimmedText = (max: number) =>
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

export const rawMaterialSupplierParentParamValidation = {
  params: z.object({
    id: z.string().uuid('Invalid raw material ID'),
  }),
};

export const rawMaterialSupplierIdParamValidation = {
  params: z.object({
    id: z.string().uuid('Invalid raw material ID'),
    supplierId: z.string().uuid('Invalid supplier association ID'),
  }),
};

export const listRawMaterialSuppliersValidation = {
  params: rawMaterialSupplierParentParamValidation.params,
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: optionalFilterTrimmed(200),
    vendorId: z.string().uuid('Invalid vendor ID').optional(),
    sizeId: z.string().uuid('Invalid size ID').optional(),
    scope: z.enum(['ALL', 'MATERIAL_ONLY', 'SIZE_SPECIFIC']).default('ALL'),
    matchStatus: z.enum(['VERIFIED', 'NEEDS_REVIEW']).optional(),
    isActive: z
      .enum(['true', 'false', 'all'])
      .default('true')
      .transform((v) => (v === 'all' ? undefined : v === 'true')),
    sortBy: z.enum(['createdAt', 'matchStatus']).default('createdAt'),
    sortOrder: z.enum(['asc', 'desc']).default('desc'),
  }),
};

export const createRawMaterialSupplierValidation = {
  params: rawMaterialSupplierParentParamValidation.params,
  body: z
    .object({
      vendorId: z.string().uuid('Invalid vendor ID').nullable().optional(),
      sizeId: z.string().uuid('Invalid size ID').nullable().optional(),
      rawSupplierText: optionalTrimmedText(2000),
      matchStatus: z.enum(['VERIFIED', 'NEEDS_REVIEW']).optional(),
    })
    .strict()
    .refine(
      (data) => Boolean(data.vendorId) || (typeof data.rawSupplierText === 'string' && data.rawSupplierText.length > 0),
      { message: 'Either vendorId or rawSupplierText must be provided' },
    )
    .refine(
      (data) => data.matchStatus !== 'VERIFIED' || Boolean(data.vendorId),
      { message: 'VERIFIED status requires a valid vendorId' },
    ),
};

export const updateRawMaterialSupplierValidation = {
  params: rawMaterialSupplierIdParamValidation.params,
  body: z
    .object({
      vendorId: z.string().uuid('Invalid vendor ID').nullable().optional(),
      sizeId: z.string().uuid('Invalid size ID').nullable().optional(),
      rawSupplierText: optionalTrimmedText(2000),
      matchStatus: z.enum(['VERIFIED', 'NEEDS_REVIEW']).optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),
};
