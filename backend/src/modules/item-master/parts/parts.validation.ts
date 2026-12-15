import { z } from 'zod';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const WEIGHT_DECIMAL_REGEX = /^\d{1,8}(\.\d{1,4})?$/;

export function isValidIsoCalendarDate(value: string): boolean {
  if (!ISO_DATE_REGEX.test(value)) return false;
  const [yearStr, monthStr, dayStr] = value.split('-');
  const year = Number(yearStr);
  const month = Number(monthStr);
  const day = Number(dayStr);
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (month < 1 || month > 12 || day < 1 || day > 31) return false;
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export function isPositiveWeightDecimal(value: string): boolean {
  if (!WEIGHT_DECIMAL_REGEX.test(value)) return false;
  const [intPart, fracPart = ''] = value.split('.');
  const scaled = BigInt(`${intPart}${fracPart.padEnd(4, '0')}`);
  return scaled > 0n;
}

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

const partNumberSchema = z
  .string()
  .trim()
  .refine((v) => v.trim().length > 0, 'Part number is required')
  .refine((v) => v.trim().length <= 120, 'Part number must be at most 120 characters');

const partDescriptionSchema = z
  .string()
  .trim()
  .refine((v) => v.trim().length > 0, 'Part description is required')
  .refine((v) => v.trim().length <= 255, 'Part description must be at most 255 characters');

const drawingRevisionDateSchema = z
  .string()
  .trim()
  .refine((v) => v.length === 0 || isValidIsoCalendarDate(v), {
    message: 'Drawing revision date must be a valid YYYY-MM-DD date',
  })
  .transform((v) => (v.length > 0 ? v : null))
  .nullable()
  .optional();

const weightPerPieceKgSchema = z
  .union([z.string(), z.number()])
  .transform((v) => (typeof v === 'number' ? String(v) : v.trim()))
  .refine((v) => WEIGHT_DECIMAL_REGEX.test(v), {
    message: 'Weight per piece must be a valid decimal with up to 8 integer and 4 decimal digits',
  })
  .refine((v) => isPositiveWeightDecimal(v), {
    message: 'Weight per piece must be greater than zero',
  });

export const partIdParamValidation = {
  params: z.object({
    id: z.string().uuid('Invalid part ID'),
  }),
};

export const listPartsValidation = {
  query: z.object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: optionalFilterTrimmed(120),
    partNumber: optionalFilterTrimmed(120),
    drawingRevision: optionalFilterTrimmed(32),
    rawMaterialId: z.string().uuid('Invalid raw material ID').optional(),
    rawMaterialSizeId: z.string().uuid('Invalid raw material size ID').optional(),
    isActive: z
      .enum(['true', 'false', 'all'])
      .default('true')
      .transform((v) => (v === 'all' ? undefined : v === 'true')),
    sortBy: z
      .enum(['partNumber', 'partDescription', 'drawingRevisionDate', 'createdAt'])
      .default('partNumber'),
    sortOrder: z.enum(['asc', 'desc']).default('asc'),
  }),
};

export const createPartValidation = {
  body: z
    .object({
      serialNumber: optionalTrimmed(40),
      partNumber: partNumberSchema,
      drawingRevision: optionalTrimmed(32),
      drawingRevisionDate: drawingRevisionDateSchema,
      codeNumber: optionalTrimmed(64),
      partDescription: partDescriptionSchema,
      rawMaterialId: z.string().uuid('Invalid raw material ID'),
      rawMaterialSizeId: z.string().uuid('Invalid raw material size ID'),
      weightPerPieceKg: weightPerPieceKgSchema,
    })
    .strict(),
};

export const updatePartValidation = {
  params: partIdParamValidation.params,
  body: z
    .object({
      serialNumber: optionalTrimmed(40),
      partNumber: partNumberSchema.optional(),
      drawingRevision: optionalTrimmed(32),
      drawingRevisionDate: drawingRevisionDateSchema,
      codeNumber: optionalTrimmed(64),
      partDescription: partDescriptionSchema.optional(),
      rawMaterialId: z.string().uuid('Invalid raw material ID').optional(),
      rawMaterialSizeId: z.string().uuid('Invalid raw material size ID').optional(),
      weightPerPieceKg: weightPerPieceKgSchema.optional(),
      isActive: z.boolean().optional(),
    })
    .strict()
    .refine((data) => Object.keys(data).length > 0, {
      message: 'At least one field must be provided for update',
    }),
};
