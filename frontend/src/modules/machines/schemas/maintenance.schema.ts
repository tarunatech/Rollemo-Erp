import { z } from 'zod';
import {
  MAINTENANCE_SEVERITIES,
  PM_RECURRENCE_UNITS,
} from '../types/maintenance.types';

const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;
const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isValidIsoDate(val: string): boolean {
  if (!ISO_DATE_REGEX.test(val)) return false;
  const [y, m, d] = val.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export const isoDateFieldSchema = z
  .string()
  .trim()
  .refine(isValidIsoDate, 'Enter a valid calendar date (YYYY-MM-DD).');

export const uuidFieldSchema = z
  .string()
  .trim()
  .regex(UUID_REGEX, 'Select a valid record UUID.');

export const checklistTemplateItemFormSchema = z.object({
  stepKey: z
    .string()
    .trim()
    .min(1, 'Step key is required.')
    .max(64, 'Step key cannot exceed 64 characters.')
    .regex(/^[a-z0-9_-]+$/, 'Step key must use lowercase letters, digits, "-" or "_".'),
  label: z
    .string()
    .trim()
    .min(2, 'Step label must be at least 2 characters.')
    .max(200, 'Step label cannot exceed 200 characters.'),
  instructions: z.string().trim().max(500).nullable().optional(),
  isRequired: z.boolean(),
});

export const createMaintenancePlanFormSchema = z.object({
  machineId: uuidFieldSchema,
  planCode: z
    .string()
    .trim()
    .min(2, 'Plan code must be at least 2 characters.')
    .max(64, 'Plan code cannot exceed 64 characters.')
    .regex(
      /^[A-Za-z0-9][A-Za-z0-9_-]*$/,
      'Plan code must start with a letter or digit and use only letters, numbers, "-" or "_".',
    )
    .transform((v) => v.toUpperCase()),
  planName: z
    .string()
    .trim()
    .min(2, 'Plan name must be at least 2 characters.')
    .max(200, 'Plan name cannot exceed 200 characters.'),
  maintenanceCategory: z
    .string()
    .trim()
    .min(2, 'Maintenance category must be at least 2 characters.')
    .max(80, 'Maintenance category cannot exceed 80 characters.'),
  description: z.string().trim().max(2000).optional(),
  recurrenceUnit: z.enum(PM_RECURRENCE_UNITS),
  intervalValue: z.coerce
    .number()
    .int('Interval must be a whole number.')
    .min(1, 'Interval must be at least 1.')
    .max(3650, 'Interval cannot exceed 3650.'),
  anchorDate: isoDateFieldSchema,
  leadTimeDays: z.coerce
    .number()
    .int('Lead time must be a whole number.')
    .min(0, 'Lead time cannot be negative.')
    .max(365, 'Lead time cannot exceed 365 days.'),
  requiresVerification: z.boolean(),
  maxPostponementsPerCycle: z
    .union([
      z.literal(''),
      z.coerce.number().int().min(1, 'Minimum 1 postponement.').max(100, 'Max 100.'),
    ])
    .optional(),
  maxPostponementExtensionDays: z
    .union([
      z.literal(''),
      z.coerce.number().int().min(1, 'Minimum 1 day.').max(365, 'Max 365 days.'),
    ])
    .optional(),
  checklistTemplate: z.array(checklistTemplateItemFormSchema).max(50),
});

export const postponeMaintenancePlanFormSchema = z.object({
  revisedDueDate: isoDateFieldSchema,
  reason: z
    .string()
    .trim()
    .min(3, 'Postponement reason must be at least 3 characters.')
    .max(1000, 'Reason cannot exceed 1000 characters.'),
});

export const deactivateMaintenancePlanFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Deactivation reason must be at least 3 characters.')
    .max(1000, 'Reason cannot exceed 1000 characters.'),
});

export const createCorrectiveOrderFormSchema = z.object({
  machineId: uuidFieldSchema,
  severity: z.enum(MAINTENANCE_SEVERITIES),
  title: z
    .string()
    .trim()
    .min(3, 'Breakdown title must be at least 3 characters.')
    .max(200, 'Title cannot exceed 200 characters.'),
  problemDescription: z.string().trim().max(2000).optional(),
  dueDate: z.union([z.literal(''), isoDateFieldSchema]).optional(),
  assignedEmployeeId: z.union([z.literal(''), uuidFieldSchema]).optional(),
});

export const assignTechnicianFormSchema = z.object({
  assignedEmployeeId: uuidFieldSchema,
});

export const releaseMaintenanceOrderFormSchema = z.object({
  releaseNotes: z
    .string()
    .trim()
    .min(3, 'Release notes must be at least 3 characters.')
    .max(1000, 'Release notes cannot exceed 1000 characters.'),
});

export const cancelMaintenanceOrderFormSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(3, 'Cancellation reason must be at least 3 characters.')
    .max(1000, 'Reason cannot exceed 1000 characters.'),
});
