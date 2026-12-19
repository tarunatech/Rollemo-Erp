import { z } from 'zod';
import {
  ACTIVE_REPORT_KEYS,
  REPORT_CATEGORY_KEYS,
  type ReportFilterInput,
} from './reports.types.js';

const isoDateRegex = /^\d{4}-\d{2}-\d{2}$/;

const optionalIsoDateSchema = z
  .string()
  .trim()
  .regex(isoDateRegex, 'Date must be YYYY-MM-DD')
  .refine((val) => {
    const [y, m, d] = val.split('-').map(Number);
    const dt = new Date(Date.UTC(y!, m! - 1, d!));
    return (
      !Number.isNaN(dt.getTime()) &&
      dt.getUTCFullYear() === y &&
      dt.getUTCMonth() + 1 === m &&
      dt.getUTCDate() === d
    );
  }, 'Invalid calendar date')
  .optional();

export const reportCategoryParamSchema = z.object({
  category: z.enum(REPORT_CATEGORY_KEYS),
});

export const reportKeyParamSchema = z.object({
  reportKey: z.enum(ACTIVE_REPORT_KEYS),
});

export const reportBaseQuerySchema = z
  .object({
    dateFrom: optionalIsoDateSchema,
    dateTo: optionalIsoDateSchema,
    comparePreviousPeriod: z.coerce.boolean().optional(),
    customerId: z.string().uuid().optional(),
    vendorId: z.string().uuid().optional(),
    machineId: z.string().uuid().optional(),
    shiftDefinitionId: z.string().uuid().optional(),
    assignedToUserId: z.string().uuid().optional(),
    status: z.string().trim().min(1).max(60).optional(),
    search: z.string().trim().min(1).max(120).optional(),
    sortBy: z.string().trim().min(1).max(64).optional(),
    sortDir: z.enum(['asc', 'desc']).optional(),
    page: z.coerce.number().int().min(1).max(1000).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    // Explicitly reject client-supplied organizationId to enforce single-org isolation
    organizationId: z.never({ message: 'organizationId filter is not permitted' }).optional(),
  })
  .superRefine((val, ctx) => {
    if (val.dateFrom && val.dateTo) {
      if (val.dateFrom > val.dateTo) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['dateTo'],
          message: 'dateTo must be on or after dateFrom',
        });
      } else {
        const [y1, m1, d1] = val.dateFrom.split('-').map(Number);
        const [y2, m2, d2] = val.dateTo.split('-').map(Number);
        const spanDays =
          Math.floor((Date.UTC(y2!, m2! - 1, d2!) - Date.UTC(y1!, m1! - 1, d1!)) / 86_400_000) + 1;
        if (spanDays > 1096) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ['dateTo'],
            message: 'Date range cannot exceed 1096 days (3 years)',
          });
        }
      }
    }
  });

export const reportExportQuerySchema = reportBaseQuerySchema.safeExtend({
  format: z.enum(['csv', 'xlsx', 'pdf']).default('csv'),
});

export const executiveOverviewValidation = {
  query: reportBaseQuerySchema,
};

export const categorySummaryValidation = {
  params: reportCategoryParamSchema,
  query: reportBaseQuerySchema,
};

export const reportDetailValidation = {
  params: reportKeyParamSchema,
  query: reportBaseQuerySchema,
};

export const reportExportValidation = {
  params: reportKeyParamSchema,
  query: reportExportQuerySchema,
};

export function normalizeReportFilters(
  raw: Partial<z.infer<typeof reportBaseQuerySchema>>,
): ReportFilterInput {
  return {
    dateFrom: raw.dateFrom,
    dateTo: raw.dateTo,
    comparePreviousPeriod: raw.comparePreviousPeriod,
    customerId: raw.customerId,
    vendorId: raw.vendorId,
    machineId: raw.machineId,
    shiftDefinitionId: raw.shiftDefinitionId,
    assignedToUserId: raw.assignedToUserId,
    status: raw.status,
    search: raw.search,
    sortBy: raw.sortBy,
    sortDir: raw.sortDir,
    page: typeof raw.page === 'number' && Number.isFinite(raw.page) ? raw.page : 1,
    limit: typeof raw.limit === 'number' && Number.isFinite(raw.limit) ? raw.limit : 25,
  };
}
