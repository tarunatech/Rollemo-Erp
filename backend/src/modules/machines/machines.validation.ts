import { z } from 'zod';
import {
  MACHINE_DOWNTIME_CATEGORIES,
  MACHINE_DOWNTIME_STATUSES,
  MACHINE_OPERATIONAL_STATUSES,
} from './machines.types.js';

const uuidSchema = z.string().uuid('Invalid UUID identifier');

function optionalNullableTrimmedString(maxLen: number) {
  return z
    .union([z.string().trim().max(maxLen), z.null()])
    .transform((val) => {
      if (val === null || val === '') return null;
      return val;
    })
    .optional();
}

function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const isoDateSchema = z
  .string()
  .trim()
  .refine(isValidIsoCalendarDate, 'Date must be a valid YYYY-MM-DD calendar date');

export const machineOperationalStatusSchema = z.enum(MACHINE_OPERATIONAL_STATUSES);

export const machineCodeSchema = z
  .string()
  .trim()
  .min(2, 'Machine code must be at least 2 characters')
  .max(64, 'Machine code must not exceed 64 characters')
  .regex(
    /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
    'Machine code must contain only letters, digits, hyphens, or underscores',
  )
  .transform((val) => val.toUpperCase());

export const machineCapacityMetricSchema = z
  .object({
    key: z
      .string()
      .trim()
      .min(2)
      .max(50)
      .regex(/^[a-z0-9_]+$/, 'Metric key must use lowercase letters, digits, or underscores'),
    label: z.string().trim().min(1).max(80),
    value: z.union([
      z.string().trim().min(1).max(120),
      z.number().finite(),
    ]),
    unit: optionalNullableTrimmedString(24),
  })
  .strict();

export const machineSpecificationsSchema = z
  .object({
    summary: optionalNullableTrimmedString(500),
    controller: optionalNullableTrimmedString(120),
    powerRequirement: z
      .object({
        value: z.number().finite().positive('Power value must be positive').max(100_000),
        unit: z.enum(['kW', 'kVA', 'HP']),
      })
      .strict()
      .nullable()
      .optional(),
    axesCount: z
      .number()
      .int('Axes count must be an integer')
      .min(1)
      .max(12)
      .nullable()
      .optional(),
    capacityMetrics: z
      .array(machineCapacityMetricSchema)
      .max(30, 'At most 30 capacity metrics are permitted')
      .superRefine((metrics, ctx) => {
        const seen = new Set<string>();
        metrics.forEach((metric, idx) => {
          if (seen.has(metric.key)) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: `Duplicate capacity metric key "${metric.key}"`,
              path: [idx, 'key'],
            });
          }
          seen.add(metric.key);
        });
      })
      .optional(),
    notes: optionalNullableTrimmedString(2000),
  })
  .strict();

export const createMachineBodySchema = z
  .object({
    machineCode: machineCodeSchema,
    machineName: z
      .string()
      .trim()
      .min(2, 'Machine name must be at least 2 characters')
      .max(200, 'Machine name must not exceed 200 characters'),
    categoryId: uuidSchema,
    manufacturer: optionalNullableTrimmedString(150),
    model: optionalNullableTrimmedString(150),
    serialNumber: optionalNullableTrimmedString(120),
    assetTag: optionalNullableTrimmedString(80),
    commissioningDate: z.union([isoDateSchema, z.null()]).optional(),
    locationDescription: optionalNullableTrimmedString(200),
    specifications: machineSpecificationsSchema.optional(),
    initialStatus: z.enum(['IDLE', 'RUNNING', 'MAINTENANCE', 'BREAKDOWN']).optional(),
    statusReason: optionalNullableTrimmedString(500),
    notes: optionalNullableTrimmedString(2000),
  })
  .strict();

export const updateMachineBodySchema = z
  .object({
    machineCode: machineCodeSchema.optional(),
    machineName: z
      .string()
      .trim()
      .min(2, 'Machine name must be at least 2 characters')
      .max(200, 'Machine name must not exceed 200 characters')
      .optional(),
    categoryId: uuidSchema.optional(),
    manufacturer: optionalNullableTrimmedString(150),
    model: optionalNullableTrimmedString(150),
    serialNumber: optionalNullableTrimmedString(120),
    assetTag: optionalNullableTrimmedString(80),
    commissioningDate: z.union([isoDateSchema, z.null()]).optional(),
    locationDescription: optionalNullableTrimmedString(200),
    specifications: machineSpecificationsSchema.optional(),
    notes: optionalNullableTrimmedString(2000),
  })
  .strict()
  .refine(
    (data) => Object.values(data).some((v) => v !== undefined),
    'At least one updatable field must be provided',
  );

export const changeMachineStatusBodySchema = z
  .object({
    status: machineOperationalStatusSchema,
    expectedCurrentStatus: machineOperationalStatusSchema.optional(),
    reason: z
      .string()
      .trim()
      .min(3, 'Status change reason must be at least 3 characters')
      .max(1000, 'Status change reason must not exceed 1000 characters'),
  })
  .strict();

export const deactivateMachineBodySchema = z
  .object({
    reason: z
      .string()
      .trim()
      .min(3, 'Deactivation reason must be at least 3 characters')
      .max(1000, 'Deactivation reason must not exceed 1000 characters'),
  })
  .strict();

export const listMachinesQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    search: z.string().trim().max(120).optional(),
    categoryId: uuidSchema.optional(),
    categoryCode: z
      .string()
      .trim()
      .max(64)
      .transform((v) => v.toUpperCase())
      .optional(),
    status: machineOperationalStatusSchema.optional(),
    isActive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
    sortBy: z
      .enum(['machineCode', 'machineName', 'status', 'createdAt', 'updatedAt'])
      .optional(),
    sortOrder: z.enum(['asc', 'desc']).optional(),
  })
  .strict();

export const listMachineCategoriesQuerySchema = z
  .object({
    includeInactive: z
      .union([z.boolean(), z.enum(['true', 'false']).transform((v) => v === 'true')])
      .optional(),
  })
  .strict();

export const machineIdParamValidation = {
  params: z.object({ machineId: uuidSchema }),
};

export const listMachineCategoriesValidation = {
  query: listMachineCategoriesQuerySchema,
};

export const listMachinesValidation = {
  query: listMachinesQuerySchema,
};

export const createMachineValidation = {
  body: createMachineBodySchema,
};

export const updateMachineValidation = {
  params: z.object({ machineId: uuidSchema }),
  body: updateMachineBodySchema,
};

export const changeMachineStatusValidation = {
  params: z.object({ machineId: uuidSchema }),
  body: changeMachineStatusBodySchema,
};

export const deactivateMachineValidation = {
  params: z.object({ machineId: uuidSchema }),
  body: deactivateMachineBodySchema,
};

export const reactivateMachineBodySchema = deactivateMachineBodySchema;
export const retireMachineBodySchema = deactivateMachineBodySchema;

export const createDowntimeBodySchema = z
  .object({
    category: z.enum(MACHINE_DOWNTIME_CATEGORIES),
    workOrderId: uuidSchema.nullable().optional(),
    operationId: uuidSchema.nullable().optional(),
    startedAt: z.string().datetime({ offset: true }).optional(),
    endedAt: z.string().datetime({ offset: true }).nullable().optional(),
    reasonDetail: z
      .string()
      .trim()
      .min(3, 'Reason detail must be at least 3 characters')
      .max(1000, 'Reason detail must not exceed 1000 characters'),
    resolutionNotes: optionalNullableTrimmedString(1000),
  })
  .strict();

export const resolveDowntimeBodySchema = z
  .object({
    endedAt: z.string().datetime({ offset: true }).optional(),
    resolutionNotes: z
      .string()
      .trim()
      .min(3, 'Resolution notes must be at least 3 characters')
      .max(1000, 'Resolution notes must not exceed 1000 characters'),
  })
  .strict();

export const listDowntimeQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(25),
    category: z.enum(MACHINE_DOWNTIME_CATEGORIES).optional(),
    status: z.enum(MACHINE_DOWNTIME_STATUSES).optional(),
    dateFrom: isoDateSchema.optional(),
    dateTo: isoDateSchema.optional(),
  })
  .strict();

export const machineOutcomesQuerySchema = z
  .object({
    dateFrom: isoDateSchema.optional(),
    dateTo: isoDateSchema.optional(),
  })
  .strict();

export const reactivateMachineValidation = {
  params: z.object({ machineId: uuidSchema }),
  body: reactivateMachineBodySchema,
};

export const retireMachineValidation = {
  params: z.object({ machineId: uuidSchema }),
  body: retireMachineBodySchema,
};

export const listDowntimeValidation = {
  params: z.object({ machineId: uuidSchema }),
  query: listDowntimeQuerySchema,
};

export const createDowntimeValidation = {
  params: z.object({ machineId: uuidSchema }),
  body: createDowntimeBodySchema,
};

export const resolveDowntimeValidation = {
  params: z.object({ machineId: uuidSchema, downtimeId: uuidSchema }),
  body: resolveDowntimeBodySchema,
};

export const machineOutcomesValidation = {
  params: z.object({ machineId: uuidSchema }),
  query: machineOutcomesQuerySchema,
};

export type CreateMachineInput = z.infer<typeof createMachineBodySchema>;
export type UpdateMachineInput = z.infer<typeof updateMachineBodySchema>;
export type ChangeMachineStatusInput = z.infer<typeof changeMachineStatusBodySchema>;
export type DeactivateMachineInput = z.infer<typeof deactivateMachineBodySchema>;
export type ReactivateMachineInput = z.infer<typeof reactivateMachineBodySchema>;
export type RetireMachineInput = z.infer<typeof retireMachineBodySchema>;
export type CreateDowntimeInput = z.infer<typeof createDowntimeBodySchema>;
export type ResolveDowntimeInput = z.infer<typeof resolveDowntimeBodySchema>;
export type ListDowntimeQuery = z.infer<typeof listDowntimeQuerySchema>;
export type MachineOutcomesQuery = z.infer<typeof machineOutcomesQuerySchema>;
export type ListMachinesQuery = z.infer<typeof listMachinesQuerySchema>;
