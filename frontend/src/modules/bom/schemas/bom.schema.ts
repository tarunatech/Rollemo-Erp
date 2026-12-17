import { z } from 'zod';
import {
  ALLOWED_BOM_UOMS,
  ALLOWED_RAW_MATERIAL_UOMS,
  type BomComponentType,
  type BomMakeBuy,
  type PartItemType,
} from '../types/bom.types';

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

export function isPositiveDecimal(value: string): boolean {
  const trimmed = value.trim();
  if (!QUANTITY_DECIMAL_REGEX.test(trimmed)) return false;
  const [intPart, fracPart = ''] = trimmed.split('.');
  return BigInt(`${intPart}${fracPart.padEnd(4, '0')}`) > 0n;
}

export function isValidScrapPct(value: string): boolean {
  const trimmed = value.trim();
  if (!SCRAP_DECIMAL_REGEX.test(trimmed)) return false;
  const [intPart, fracPart = ''] = trimmed.split('.');
  const scaled = BigInt(`${intPart}${fracPart.padEnd(4, '0')}`);
  return scaled >= 0n && scaled <= 1_000_000n;
}

export function getAllowedMakeBuyOptions(
  componentType: BomComponentType,
  partItemType?: PartItemType | null,
): readonly BomMakeBuy[] {
  if (componentType === 'RAW_MATERIAL_SIZE') {
    return ['BUY'];
  }
  const type = partItemType ?? 'MANUFACTURED';
  if (type === 'BOUGHT_OUT') {
    return ['BUY'];
  }
  if (type === 'ASSEMBLY' || type === 'FINISHED_GOOD') {
    return ['MAKE'];
  }
  return ['MAKE', 'BUY'];
}

export const createBomSchema = z.object({
  parentPartId: z.string().uuid('Please select a valid active parent part'),
  description: z.string().trim().max(2000, 'Description must be 2000 characters or fewer'),
  notes: z.string().trim().max(2000, 'Notes must be 2000 characters or fewer'),
  effectiveFrom: z
    .string()
    .trim()
    .refine((v) => v.length === 0 || isValidIsoCalendarDate(v), {
      message: 'Effective date must be a valid YYYY-MM-DD date',
    }),
});

export type CreateBomFormValues = z.infer<typeof createBomSchema>;

export const updateBomHeaderSchema = z.object({
  description: z.string().trim().max(2000, 'Description must be 2000 characters or fewer'),
});

export type UpdateBomHeaderFormValues = z.infer<typeof updateBomHeaderSchema>;

export const createBomRevisionSchema = z.object({
  notes: z.string().trim().max(2000, 'Notes must be 2000 characters or fewer'),
  effectiveFrom: z
    .string()
    .trim()
    .refine((v) => v.length === 0 || isValidIsoCalendarDate(v), {
      message: 'Effective date must be a valid YYYY-MM-DD date',
    }),
});

export type CreateBomRevisionFormValues = z.infer<typeof createBomRevisionSchema>;

export const bomLineFormSchema = z
  .object({
    lineNumber: z
      .string()
      .trim()
      .refine((v) => /^\d+$/.test(v) && Number(v) >= 1, {
        message: 'Line number must be an integer >= 1',
      }),
    componentType: z.enum(['PART', 'RAW_MATERIAL_SIZE']),
    componentPartId: z.string().optional(),
    rawMaterialId: z.string().optional(),
    rawMaterialSizeId: z.string().optional(),
    quantityPerParent: z
      .string()
      .trim()
      .refine((v) => QUANTITY_DECIMAL_REGEX.test(v), {
        message: 'Quantity must be a positive decimal with up to 4 decimal places',
      })
      .refine((v) => isPositiveDecimal(v), {
        message: 'Quantity must be greater than zero',
      }),
    uom: z
      .string()
      .trim()
      .toUpperCase()
      .refine((v) => (ALLOWED_BOM_UOMS as readonly string[]).includes(v), {
        message: `UOM must be one of: ${ALLOWED_BOM_UOMS.join(', ')}`,
      }),
    scrapPct: z
      .string()
      .trim()
      .refine((v) => isValidScrapPct(v), {
        message: 'Scrap % must be between 0 and 100 with up to 4 decimal places',
      }),
    makeBuy: z.enum(['MAKE', 'BUY']),
    notes: z.string().trim().max(2000, 'Notes must be 2000 characters or fewer'),
  })
  .superRefine((data, ctx) => {
    if (data.componentType === 'PART') {
      if (!data.componentPartId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please select a component part',
          path: ['componentPartId'],
        });
      }
    } else {
      if (!data.rawMaterialId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please select a raw material grade',
          path: ['rawMaterialId'],
        });
      }
      if (!data.rawMaterialSizeId) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'Please select a raw material size',
          path: ['rawMaterialSizeId'],
        });
      }
      if (!(ALLOWED_RAW_MATERIAL_UOMS as readonly string[]).includes(data.uom)) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: `Raw material UOM must be one of: ${ALLOWED_RAW_MATERIAL_UOMS.join(', ')}`,
          path: ['uom'],
        });
      }
      if (data.makeBuy !== 'BUY') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: 'RAW_MATERIAL_SIZE components must use BUY',
          path: ['makeBuy'],
        });
      }
    }
  });

export type BomLineFormValues = z.infer<typeof bomLineFormSchema>;
