import { z } from 'zod';
import { ALLOWED_BOM_UOMS, BOM_EXPLOSION_MAX_DEPTH } from './bom.types.js';

const QUANTITY_DECIMAL_REGEX = /^\d{1,10}(\.\d{1,4})?$/;
const SCRAP_DECIMAL_REGEX = /^\d{1,3}(\.\d{1,4})?$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d || m < 1 || m > 12 || d < 1 || d > 31) return false;
  const utc = new Date(Date.UTC(y, m - 1, d));
  return utc.getUTCFullYear() === y && utc.getUTCMonth() === m - 1 && utc.getUTCDate() === d;
}

function isPositiveDecimal(value: string): boolean {
  if (!QUANTITY_DECIMAL_REGEX.test(value)) return false;
  const [intPart, fracPart = ''] = value.split('.');
  return BigInt(`${intPart}${fracPart.padEnd(4, '0')}`) > 0n;
}

function isValidScrapPct(value: string): boolean {
  if (!SCRAP_DECIMAL_REGEX.test(value)) return false;
  const [intPart, fracPart = ''] = value.split('.');
  const scaled = BigInt(`${intPart}${fracPart.padEnd(4, '0')}`);
  return scaled >= 0n && scaled <= 1_000_000n; // 100.0000
}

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

const quantitySchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim()))
  .refine((v) => QUANTITY_DECIMAL_REGEX.test(v), {
    message: 'Quantity must be a valid decimal with up to 10 integer and 4 decimal digits',
  })
  .refine((v) => isPositiveDecimal(v), {
    message: 'Quantity must be greater than zero',
  });

const scrapPctSchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim()))
  .refine((v) => isValidScrapPct(v), {
    message: 'Scrap percentage must be between 0 and 100 with up to 4 decimal places',
  });

const uomSchema = z
  .string()
  .trim()
  .toUpperCase()
  .refine((v): v is (typeof ALLOWED_BOM_UOMS)[number] =>
    (ALLOWED_BOM_UOMS as readonly string[]).includes(v),
  {
    message: `UOM must be one of: ${ALLOWED_BOM_UOMS.join(', ')}`,
  });

const optionalDateSchema = z
  .string()
  .trim()
  .refine((v) => v.length === 0 || isValidIsoCalendarDate(v), {
    message: 'Effective date must be a valid YYYY-MM-DD date',
  })
  .transform((v) => (v.length > 0 ? v : null))
  .nullable()
  .optional();

export const bomIdParamValidation = {
  params: z.object({
    bomId: z.string().uuid('Invalid BOM ID'),
  }),
};

export const bomRevisionParamValidation = {
  params: z.object({
    bomId: z.string().uuid('Invalid BOM ID'),
    revisionId: z.string().uuid('Invalid BOM revision ID'),
  }),
};

export const bomLineParamValidation = {
  params: z.object({
    bomId: z.string().uuid('Invalid BOM ID'),
    revisionId: z.string().uuid('Invalid BOM revision ID'),
    lineId: z.string().uuid('Invalid BOM line ID'),
  }),
};

export const listBomsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: optionalFilterTrimmed(120),
    parentPartId: z.string().uuid('Invalid parent part ID').optional(),
    isActive: z
      .enum(['true', 'false', 'all'])
      .default('true')
      .transform((v) => (v === 'all' ? undefined : v === 'true')),
    revisionStatus: z.enum(['DRAFT', 'ACTIVE', 'SUPERSEDED']).optional(),
    sortBy: z.enum(['bomNumber', 'partNumber', 'createdAt', 'updatedAt']).default('bomNumber'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
};

export const createBomValidation = {
  body: z
    .object({
      parentPartId: z.string().uuid('Invalid parent part ID'),
      description: optionalTrimmedText(2000),
      notes: optionalTrimmedText(2000),
      effectiveFrom: optionalDateSchema,
    })
    .strict(),
};

export const updateBomHeaderValidation = {
  params: bomIdParamValidation.params,
  body: z
    .object({
      description: optionalTrimmedText(2000),
    })
    .strict()
    .refine((data) => data.description !== undefined, {
      message: 'At least one editable header field (description) must be provided',
    }),
};

export const setBomActiveStatusValidation = {
  params: bomIdParamValidation.params,
  body: z
    .object({
      isActive: z.boolean(),
    })
    .strict(),
};

export const createBomRevisionValidation = {
  params: bomIdParamValidation.params,
  body: z
    .object({
      notes: optionalTrimmedText(2000),
      effectiveFrom: optionalDateSchema,
    })
    .strict()
    .default({}),
};

export const addBomLineValidation = {
  params: bomRevisionParamValidation.params,
  body: z
    .object({
      lineNumber: z.coerce.number().int().min(1, 'Line number must be >= 1'),
      componentType: z.enum(['PART', 'RAW_MATERIAL_SIZE']),
      componentPartId: z.string().uuid('Invalid component part ID').nullable().optional(),
      rawMaterialId: z.string().uuid('Invalid raw material ID').nullable().optional(),
      rawMaterialSizeId: z.string().uuid('Invalid raw material size ID').nullable().optional(),
      quantityPerParent: quantitySchema,
      uom: uomSchema.optional(),
      scrapPct: scrapPctSchema.default('0.0000'),
      makeBuy: z.enum(['MAKE', 'BUY']).optional(),
      notes: optionalTrimmedText(2000),
    })
    .strict()
    .superRefine((data, ctx) => {
      if (data.componentType === 'PART') {
        if (!data.componentPartId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'componentPartId is required when componentType is PART',
            path: ['componentPartId'],
          });
        }
        if (data.rawMaterialId || data.rawMaterialSizeId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'rawMaterialId and rawMaterialSizeId must be null for PART lines',
            path: ['componentType'],
          });
        }
      } else {
        if (!data.rawMaterialId || !data.rawMaterialSizeId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message:
              'rawMaterialId and rawMaterialSizeId are required when componentType is RAW_MATERIAL_SIZE',
            path: ['rawMaterialSizeId'],
          });
        }
        if (data.componentPartId) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: 'componentPartId must be null for RAW_MATERIAL_SIZE lines',
            path: ['componentPartId'],
          });
        }
      }
    }),
};

export const updateBomLineValidation = {
  params: bomLineParamValidation.params,
  body: z
    .object({
      lineNumber: z.coerce.number().int().min(1).optional(),
      componentType: z.enum(['PART', 'RAW_MATERIAL_SIZE']).optional(),
      componentPartId: z.string().uuid('Invalid component part ID').nullable().optional(),
      rawMaterialId: z.string().uuid('Invalid raw material ID').nullable().optional(),
      rawMaterialSizeId: z.string().uuid('Invalid raw material size ID').nullable().optional(),
      quantityPerParent: quantitySchema.optional(),
      uom: uomSchema.optional(),
      scrapPct: scrapPctSchema.optional(),
      makeBuy: z.enum(['MAKE', 'BUY']).optional(),
      notes: optionalTrimmedText(2000),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for line update',
    }),
};

export const bomExplosionQueryValidation = {
  params: bomRevisionParamValidation.params,
  query: z.object({
    qty: quantitySchema.default('1.0000'),
    maxDepth: z.coerce
      .number()
      .int()
      .min(1)
      .max(BOM_EXPLOSION_MAX_DEPTH)
      .default(BOM_EXPLOSION_MAX_DEPTH),
  }),
};

export const whereUsedPartValidation = {
  params: z.object({
    partId: z.string().uuid('Invalid part ID'),
  }),
  query: z.object({
    includeHistorical: z
      .enum(['true', 'false'])
      .default('false')
      .transform((v) => v === 'true'),
    maxDepth: z.coerce
      .number()
      .int()
      .min(1)
      .max(BOM_EXPLOSION_MAX_DEPTH)
      .default(BOM_EXPLOSION_MAX_DEPTH),
  }),
};

export const whereUsedMaterialSizeValidation = {
  params: z.object({
    sizeId: z.string().uuid('Invalid raw material size ID'),
  }),
  query: whereUsedPartValidation.query,
};
