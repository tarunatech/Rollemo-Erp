import { z } from 'zod';
import {
  INITIAL_MACHINE_OPERATIONAL_STATUSES,
  MACHINE_OPERATIONAL_STATUSES,
  POWER_REQUIREMENT_UNITS,
  type MachineCapacityMetric,
  type MachineSpecifications,
} from '../types/machines.types';

const MACHINE_CODE_REGEX = /^[A-Za-z0-9][A-Za-z0-9_-]*$/;
const METRIC_KEY_REGEX = /^[a-z0-9_]+$/;
const ISO_DATE_REGEX = /^\d{4}-\d{2}-\d{2}$/;

function isValidCalendarDate(dateText: string): boolean {
  if (!ISO_DATE_REGEX.test(dateText)) {
    return false;
  }
  const [year, month, day] = dateText.split('-').map(Number);
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year &&
    utc.getUTCMonth() === month - 1 &&
    utc.getUTCDate() === day
  );
}

export const machineStatusReasonSchema = z
  .string()
  .trim()
  .min(3, 'Reason must be at least 3 characters.')
  .max(1000, 'Reason cannot exceed 1000 characters.');

export const changeMachineStatusFormSchema = z.object({
  status: z.enum(MACHINE_OPERATIONAL_STATUSES, {
    message: 'Select a target operational status.',
  }),
  expectedCurrentStatus: z.enum(MACHINE_OPERATIONAL_STATUSES).optional(),
  reason: machineStatusReasonSchema,
});

export const deactivateMachineFormSchema = z.object({
  reason: machineStatusReasonSchema,
});

export const reactivateMachineFormSchema = z.object({
  reason: machineStatusReasonSchema,
});

export const retireMachineFormSchema = z.object({
  reason: machineStatusReasonSchema,
});

export const createDowntimeFormSchema = z.object({
  category: z.enum([
    'BREAKDOWN',
    'SETUP',
    'MATERIAL_WAIT',
    'REWORK',
    'MAINTENANCE',
    'OTHER',
  ]),
  reasonDetail: z
    .string()
    .trim()
    .min(3, 'Downtime reason must be at least 3 characters.')
    .max(1000, 'Downtime reason cannot exceed 1000 characters.'),
  resolutionNotes: z.string().trim().max(1000).optional(),
});

export const resolveDowntimeFormSchema = z.object({
  resolutionNotes: z
    .string()
    .trim()
    .min(3, 'Resolution notes must be at least 3 characters.')
    .max(1000, 'Resolution notes cannot exceed 1000 characters.'),
});

export interface CapacityMetricDraft {
  rowId: string;
  key: string;
  label: string;
  value: string;
  unit: string;
}

export interface MachineFormValues {
  machineCode: string;
  machineName: string;
  categoryId: string;
  manufacturer: string;
  model: string;
  serialNumber: string;
  assetTag: string;
  commissioningDate: string;
  locationDescription: string;
  initialStatus: (typeof INITIAL_MACHINE_OPERATIONAL_STATUSES)[number];
  statusReason: string;
  notes: string;
  specSummary: string;
  specController: string;
  specPowerValue: string;
  specPowerUnit: (typeof POWER_REQUIREMENT_UNITS)[number];
  specAxesCount: string;
  specNotes: string;
  capacityMetrics: CapacityMetricDraft[];
}

export type MachineFormFieldErrors = Partial<Record<keyof MachineFormValues, string>> & {
  capacityMetricRows?: Record<string, Partial<Record<'key' | 'label' | 'value' | 'unit', string>>>;
};

const machineCodeSchema = z
  .string()
  .trim()
  .min(2, 'Machine code must be at least 2 characters.')
  .max(64, 'Machine code cannot exceed 64 characters.')
  .regex(
    MACHINE_CODE_REGEX,
    'Machine code must start with a letter or digit and use only letters, numbers, "_" or "-".',
  )
  .transform((value) => value.toUpperCase());

const machineNameSchema = z
  .string()
  .trim()
  .min(2, 'Machine name must be at least 2 characters.')
  .max(200, 'Machine name cannot exceed 200 characters.');

const categoryIdSchema = z.string().uuid('Select a valid machine category.');

function validateOptionalTrimmed(
  value: string,
  maxLength: number,
  label: string,
): { value: string | null; error?: string } {
  const trimmed = value.trim();
  if (!trimmed) {
    return { value: null };
  }
  if (trimmed.length > maxLength) {
    return { value: null, error: `${label} cannot exceed ${maxLength} characters.` };
  }
  return { value: trimmed };
}

export interface ValidatedMachineFormPayload {
  machineCode: string;
  machineName: string;
  categoryId: string;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  assetTag: string | null;
  commissioningDate: string | null;
  locationDescription: string | null;
  notes: string | null;
  specifications: MachineSpecifications;
  initialStatus?: (typeof INITIAL_MACHINE_OPERATIONAL_STATUSES)[number];
  statusReason?: string | null;
}

/**
 * Validates the create/edit Machine Master form synchronously against the backend schema rules
 * and converts empty strings to clean null/omitted specification fields.
 */
export function validateMachineFormValues(
  values: MachineFormValues,
  mode: 'create' | 'edit',
):
  | { data: ValidatedMachineFormPayload; errors?: undefined }
  | { data?: undefined; errors: MachineFormFieldErrors } {
  const errors: MachineFormFieldErrors = {};

  const codeResult = machineCodeSchema.safeParse(values.machineCode);
  if (!codeResult.success) {
    errors.machineCode = codeResult.error.issues[0]?.message ?? 'Invalid machine code.';
  }

  const nameResult = machineNameSchema.safeParse(values.machineName);
  if (!nameResult.success) {
    errors.machineName = nameResult.error.issues[0]?.message ?? 'Invalid machine name.';
  }

  const categoryResult = categoryIdSchema.safeParse(values.categoryId);
  if (!categoryResult.success) {
    errors.categoryId = categoryResult.error.issues[0]?.message ?? 'Select a machine category.';
  }

  const manufacturerRes = validateOptionalTrimmed(values.manufacturer, 150, 'Manufacturer');
  if (manufacturerRes.error) errors.manufacturer = manufacturerRes.error;

  const modelRes = validateOptionalTrimmed(values.model, 150, 'Model');
  if (modelRes.error) errors.model = modelRes.error;

  const serialRes = validateOptionalTrimmed(values.serialNumber, 120, 'Serial number');
  if (serialRes.error) errors.serialNumber = serialRes.error;

  const assetTagRes = validateOptionalTrimmed(values.assetTag, 80, 'Asset tag');
  if (assetTagRes.error) errors.assetTag = assetTagRes.error;

  const locationRes = validateOptionalTrimmed(
    values.locationDescription,
    200,
    'Location description',
  );
  if (locationRes.error) errors.locationDescription = locationRes.error;

  const notesRes = validateOptionalTrimmed(values.notes, 2000, 'Notes');
  if (notesRes.error) errors.notes = notesRes.error;

  const dateTrimmed = values.commissioningDate.trim();
  let commissioningDate: string | null = null;
  if (dateTrimmed) {
    if (!isValidCalendarDate(dateTrimmed)) {
      errors.commissioningDate = 'Commissioning date must be a valid YYYY-MM-DD calendar date.';
    } else {
      commissioningDate = dateTrimmed;
    }
  }

  let statusReason: string | null = null;
  if (mode === 'create') {
    const trimmedReason = values.statusReason.trim();
    if (trimmedReason.length > 500) {
      errors.statusReason = 'Initial status note cannot exceed 500 characters.';
    } else {
      statusReason = trimmedReason || null;
    }
  }

  // Structured specifications validation
  const specifications: MachineSpecifications = {};
  const summaryRes = validateOptionalTrimmed(values.specSummary, 500, 'Specification summary');
  if (summaryRes.error) {
    errors.specSummary = summaryRes.error;
  } else if (summaryRes.value) {
    specifications.summary = summaryRes.value;
  }

  const controllerRes = validateOptionalTrimmed(values.specController, 120, 'Controller');
  if (controllerRes.error) {
    errors.specController = controllerRes.error;
  } else if (controllerRes.value) {
    specifications.controller = controllerRes.value;
  }

  const powerTrimmed = values.specPowerValue.trim();
  if (powerTrimmed) {
    const parsedPower = Number(powerTrimmed);
    if (!Number.isFinite(parsedPower) || parsedPower <= 0 || parsedPower > 100000) {
      errors.specPowerValue = 'Power value must be greater than 0 and at most 100,000.';
    } else {
      specifications.powerRequirement = {
        value: parsedPower,
        unit: values.specPowerUnit,
      };
    }
  } else {
    specifications.powerRequirement = null;
  }

  const axesTrimmed = values.specAxesCount.trim();
  if (axesTrimmed) {
    const parsedAxes = Number(axesTrimmed);
    if (!Number.isInteger(parsedAxes) || parsedAxes < 1 || parsedAxes > 12) {
      errors.specAxesCount = 'Axes count must be a whole number between 1 and 12.';
    } else {
      specifications.axesCount = parsedAxes;
    }
  } else {
    specifications.axesCount = null;
  }

  const specNotesRes = validateOptionalTrimmed(values.specNotes, 2000, 'Specification notes');
  if (specNotesRes.error) {
    errors.specNotes = specNotesRes.error;
  } else if (specNotesRes.value) {
    specifications.notes = specNotesRes.value;
  }

  const rowErrors: NonNullable<MachineFormFieldErrors['capacityMetricRows']> = {};
  const seenKeys = new Set<string>();
  const compiledMetrics: MachineCapacityMetric[] = [];

  if (values.capacityMetrics.length > 30) {
    errors.capacityMetrics = 'At most 30 capacity metrics are allowed.';
  }

  for (const row of values.capacityMetrics) {
    const keyTrimmed = row.key.trim().toLowerCase();
    const labelTrimmed = row.label.trim();
    const valueTrimmed = row.value.trim();
    const unitTrimmed = row.unit.trim();

    if (!keyTrimmed && !labelTrimmed && !valueTrimmed && !unitTrimmed) {
      continue;
    }

    const metricErr: Partial<Record<'key' | 'label' | 'value' | 'unit', string>> = {};

    if (
      keyTrimmed.length < 2 ||
      keyTrimmed.length > 50 ||
      !METRIC_KEY_REGEX.test(keyTrimmed)
    ) {
      metricErr.key = 'Key must be 2–50 lowercase letters, digits, or "_".';
    } else if (seenKeys.has(keyTrimmed)) {
      metricErr.key = `Duplicate metric key "${keyTrimmed}".`;
    } else {
      seenKeys.add(keyTrimmed);
    }

    if (!labelTrimmed || labelTrimmed.length > 80) {
      metricErr.label = 'Label is required (max 80 characters).';
    }

    if (!valueTrimmed || valueTrimmed.length > 120) {
      metricErr.value = 'Value is required (max 120 characters).';
    }

    if (unitTrimmed.length > 24) {
      metricErr.unit = 'Unit cannot exceed 24 characters.';
    }

    if (Object.keys(metricErr).length > 0) {
      rowErrors[row.rowId] = metricErr;
      continue;
    }

    const numericCandidate = Number(valueTrimmed);
    const parsedValue =
      valueTrimmed !== '' && Number.isFinite(numericCandidate) && !valueTrimmed.startsWith('0x')
        ? numericCandidate
        : valueTrimmed;

    compiledMetrics.push({
      key: keyTrimmed,
      label: labelTrimmed,
      value: parsedValue,
      unit: unitTrimmed || null,
    });
  }

  if (Object.keys(rowErrors).length > 0) {
    errors.capacityMetricRows = rowErrors;
  }

  if (compiledMetrics.length > 0) {
    specifications.capacityMetrics = compiledMetrics;
  }

  if (Object.keys(errors).length > 0) {
    return { errors };
  }

  const payload: ValidatedMachineFormPayload = {
    machineCode: codeResult.success ? codeResult.data : '',
    machineName: nameResult.success ? nameResult.data : '',
    categoryId: categoryResult.success ? categoryResult.data : '',
    manufacturer: manufacturerRes.value,
    model: modelRes.value,
    serialNumber: serialRes.value,
    assetTag: assetTagRes.value,
    commissioningDate,
    locationDescription: locationRes.value,
    notes: notesRes.value,
    specifications,
    ...(mode === 'create'
      ? {
          initialStatus: values.initialStatus,
          ...(statusReason ? { statusReason } : {}),
        }
      : {}),
  };

  return { data: payload };
}
