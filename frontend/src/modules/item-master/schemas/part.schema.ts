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

/**
 * Formats an ISO YYYY-MM-DD date string as DD.MM.YYYY without timezone conversion.
 */
export function formatIsoDateDisplay(value: string | null | undefined): string {
  if (!value) return '—';
  const trimmed = value.trim();
  if (!ISO_DATE_REGEX.test(trimmed)) return trimmed;
  const [year, month, day] = trimmed.split('-');
  return `${day}.${month}.${year}`;
}

export const partFormSchema = z.object({
  serialNumber: z
    .string()
    .trim()
    .max(40, 'Serial number must be at most 40 characters')
    .optional()
    .or(z.literal('')),
  partNumber: z
    .string()
    .trim()
    .min(1, 'Part number is required')
    .max(120, 'Part number must be at most 120 characters'),
  drawingRevision: z
    .string()
    .trim()
    .max(32, 'Drawing revision must be at most 32 characters')
    .optional()
    .or(z.literal('')),
  drawingRevisionDate: z
    .string()
    .trim()
    .refine((v) => v.length === 0 || isValidIsoCalendarDate(v), {
      message: 'Drawing revision date must be a valid YYYY-MM-DD date',
    })
    .optional()
    .or(z.literal('')),
  codeNumber: z
    .string()
    .trim()
    .max(64, 'Code number must be at most 64 characters')
    .optional()
    .or(z.literal('')),
  partDescription: z
    .string()
    .trim()
    .min(1, 'Part description is required')
    .max(255, 'Part description must be at most 255 characters'),
  rawMaterialId: z.string().uuid('Please select a valid raw material'),
  rawMaterialSizeId: z.string().uuid('Please select a valid raw material size'),
  weightPerPieceKg: z
    .string()
    .trim()
    .min(1, 'Weight per piece is required')
    .refine((v) => WEIGHT_DECIMAL_REGEX.test(v), {
      message: 'Weight must be a decimal with up to 8 integer and 4 decimal digits',
    })
    .refine((v) => isPositiveWeightDecimal(v), {
      message: 'Weight per piece must be greater than zero',
    }),
});

export type PartFormValues = z.infer<typeof partFormSchema>;
