import { z } from 'zod';
import type {
  CreateDfmObservationPayload,
  DfmFeasibilityOutcome,
  DfmObservationCategory,
  DfmObservationSeverity,
  DfmReviewDetailRecord,
  DfmReviewStatus,
  DfmRiskLevel,
  DrawingType,
  UpdateDfmAssessmentPayload,
} from '../types/engineering.types';

export const DFM_REVIEW_STATUSES: readonly DfmReviewStatus[] = [
  'DRAFT',
  'IN_REVIEW',
  'CLARIFICATION_REQUIRED',
  'SUBMITTED_FOR_APPROVAL',
  'APPROVED',
  'REJECTED',
  'CANCELLED',
  'SUPERSEDED',
] as const;

export const DFM_FEASIBILITY_OUTCOMES: readonly DfmFeasibilityOutcome[] = [
  'FEASIBLE',
  'FEASIBLE_WITH_CONDITIONS',
  'NOT_FEASIBLE',
] as const;

export const DFM_RISK_LEVELS: readonly DfmRiskLevel[] = [
  'LOW',
  'MEDIUM',
  'HIGH',
  'CRITICAL',
] as const;

export const DRAWING_TYPES: readonly DrawingType[] = [
  'PART_2D_PDF',
  'CAD_3D_STEP',
  'CAD_IGES',
  'DXF_FLAT',
  'GD_AND_T',
  'SPECIFICATION',
  'REVISION_NOTES',
  'OTHER',
] as const;

export const DFM_OBSERVATION_CATEGORIES: readonly DfmObservationCategory[] = [
  'GEOMETRY',
  'TOLERANCE',
  'MATERIAL',
  'TOOLING',
  'PRESS_TONNAGE',
  'HEAT_TREATMENT',
  'SURFACE_FINISH',
  'INSPECTION',
  'DOCUMENTATION',
  'OTHER',
] as const;

export const DFM_OBSERVATION_SEVERITIES: readonly DfmObservationSeverity[] = [
  'INFO',
  'MINOR',
  'MAJOR',
  'CRITICAL',
] as const;

export const DFM_EDITABLE_STATUSES: readonly DfmReviewStatus[] = [
  'DRAFT',
  'IN_REVIEW',
  'CLARIFICATION_REQUIRED',
] as const;

export function isDfmReviewEditable(status: DfmReviewStatus): boolean {
  return DFM_EDITABLE_STATUSES.includes(status);
}

function getPositiveDecimalError(
  value: string,
  maxIntegerDigits: number,
  maxDecimalPlaces: number,
  label: string,
): string | null {
  const trimmed = value.trim();
  const pattern = new RegExp(`^\\d{1,${maxIntegerDigits}}(\\.\\d{1,${maxDecimalPlaces}})?$`);
  if (!pattern.test(trimmed)) {
    return `${label} must be a positive decimal with up to ${maxIntegerDigits} integer and ${maxDecimalPlaces} decimal digits.`;
  }
  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return `${label} must be greater than zero.`;
  }
  return null;
}

function optionalPositiveDecimalString(
  maxIntegerDigits: number,
  maxDecimalPlaces: number,
  label: string,
) {
  return z.string().superRefine((val, ctx) => {
    const trimmed = val.trim();
    if (!trimmed) return;
    const message = getPositiveDecimalError(trimmed, maxIntegerDigits, maxDecimalPlaces, label);
    if (message) {
      ctx.addIssue({
        code: 'custom',
        message,
      });
    }
  });
}

export const dfmAssessmentFormSchema = z
  .object({
    targetRevisionId: z.string(),
    noDrawingWaiverReason: z.string().max(500, 'Waiver rationale cannot exceed 500 characters.'),
    feasibilityOutcome: z.enum(['', 'FEASIBLE', 'FEASIBLE_WITH_CONDITIONS', 'NOT_FEASIBLE']),
    riskLevel: z.enum(['', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL']),
    recommendedMaterial: z.string().max(200),
    materialHardness: z.string().max(100),
    materialThicknessMm: optionalPositiveDecimalString(7, 3, 'Material thickness (mm)'),
    materialWidthMm: optionalPositiveDecimalString(7, 3, 'Material width (mm)'),
    surfaceTreatment: z.string().max(150),
    recommendedProcess: z.string().max(200),
    recommendedToolingType: z.string().max(150),
    estimatedPressTonnage: optionalPositiveDecimalString(8, 2, 'Estimated press tonnage'),
    machineClass: z.string().max(120),
    machineCapacityNotes: z.string().max(2000),
    bedSizeRequirementMm: z.string().max(120),
    shutHeightMm: optionalPositiveDecimalString(8, 2, 'Shut height (mm)'),
    edmRequired: z.boolean(),
    wireCutRequired: z.boolean(),
    vmcRequired: z.boolean(),
    otherCapabilityNotes: z.string().max(2000),
    cavityCount: z.string().superRefine((val, ctx) => {
      const trimmed = val.trim();
      if (!trimmed) return;
      if (!/^\d+$/.test(trimmed)) {
        ctx.addIssue({ code: 'custom', message: 'Cavity count must be a whole positive number.' });
        return;
      }
      const parsed = Number(trimmed);
      if (parsed < 1 || parsed > 1000) {
        ctx.addIssue({ code: 'custom', message: 'Cavity count must be between 1 and 1000.' });
      }
    }),
    surfaceFinish: z.string().max(120),
    toleranceClass: z.string().max(120),
    cycleTimeEstimateSec: optionalPositiveDecimalString(8, 2, 'Cycle time estimate (sec)'),
    subcontractingRequired: z.boolean(),
    engineeringSummary: z.string().max(4000),
    conditionsSummary: z.string().max(4000),
    technicalNotes: z.string().max(4000),
  })
  .superRefine((values, ctx) => {
    const hasRev = values.targetRevisionId.trim().length > 0;
    const hasWaiver = values.noDrawingWaiverReason.trim().length > 0;
    if (hasRev && hasWaiver) {
      ctx.addIssue({
        code: 'custom',
        path: ['noDrawingWaiverReason'],
        message: 'Clear the no-drawing waiver rationale when an active drawing revision is selected.',
      });
    }
    if (!hasRev && hasWaiver && values.noDrawingWaiverReason.trim().length < 5) {
      ctx.addIssue({
        code: 'custom',
        path: ['noDrawingWaiverReason'],
        message: 'No-drawing waiver rationale must be at least 5 characters.',
      });
    }
    if (
      values.feasibilityOutcome === 'FEASIBLE_WITH_CONDITIONS' &&
      values.conditionsSummary.trim().length === 0
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['conditionsSummary'],
        message: 'Conditions summary is recommended and required before submitting FEASIBLE_WITH_CONDITIONS.',
      });
    }
  });

export type DfmAssessmentFormValues = z.infer<typeof dfmAssessmentFormSchema>;

export function mapDfmReviewToAssessmentForm(review: DfmReviewDetailRecord): DfmAssessmentFormValues {
  return {
    targetRevisionId: review.targetRevisionId ?? '',
    noDrawingWaiverReason: review.noDrawingWaiverReason ?? '',
    feasibilityOutcome: review.feasibilityOutcome ?? '',
    riskLevel: review.riskLevel ?? '',
    recommendedMaterial: review.recommendedMaterial ?? '',
    materialHardness: review.materialHardness ?? '',
    materialThicknessMm: review.materialThicknessMm ?? '',
    materialWidthMm: review.materialWidthMm ?? '',
    surfaceTreatment: review.surfaceTreatment ?? '',
    recommendedProcess: review.recommendedProcess ?? '',
    recommendedToolingType: review.recommendedToolingType ?? '',
    estimatedPressTonnage: review.estimatedPressTonnage ?? '',
    machineClass: review.machineClass ?? '',
    machineCapacityNotes: review.machineCapacityNotes ?? '',
    bedSizeRequirementMm: review.bedSizeRequirementMm ?? '',
    shutHeightMm: review.shutHeightMm ?? '',
    edmRequired: review.edmRequired,
    wireCutRequired: review.wireCutRequired,
    vmcRequired: review.vmcRequired,
    otherCapabilityNotes: review.otherCapabilityNotes ?? '',
    cavityCount: review.cavityCount !== null ? String(review.cavityCount) : '',
    surfaceFinish: review.surfaceFinish ?? '',
    toleranceClass: review.toleranceClass ?? '',
    cycleTimeEstimateSec: review.cycleTimeEstimateSec ?? '',
    subcontractingRequired: review.subcontractingRequired,
    engineeringSummary: review.engineeringSummary ?? '',
    conditionsSummary: review.conditionsSummary ?? '',
    technicalNotes: review.technicalNotes ?? '',
  };
}

function emptyToNull(val: string): string | null {
  const trimmed = val.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function toUpdateDfmAssessmentPayload(
  values: DfmAssessmentFormValues,
): UpdateDfmAssessmentPayload {
  const targetRevisionId = emptyToNull(values.targetRevisionId);
  const noDrawingWaiverReason = emptyToNull(values.noDrawingWaiverReason);

  return {
    targetRevisionId,
    noDrawingWaiverReason: targetRevisionId ? null : noDrawingWaiverReason,
    feasibilityOutcome: values.feasibilityOutcome || null,
    riskLevel: values.riskLevel || null,
    recommendedMaterial: emptyToNull(values.recommendedMaterial),
    materialHardness: emptyToNull(values.materialHardness),
    materialThicknessMm: emptyToNull(values.materialThicknessMm),
    materialWidthMm: emptyToNull(values.materialWidthMm),
    surfaceTreatment: emptyToNull(values.surfaceTreatment),
    recommendedProcess: emptyToNull(values.recommendedProcess),
    recommendedToolingType: emptyToNull(values.recommendedToolingType),
    estimatedPressTonnage: emptyToNull(values.estimatedPressTonnage),
    machineClass: emptyToNull(values.machineClass),
    machineCapacityNotes: emptyToNull(values.machineCapacityNotes),
    bedSizeRequirementMm: emptyToNull(values.bedSizeRequirementMm),
    shutHeightMm: emptyToNull(values.shutHeightMm),
    edmRequired: values.edmRequired,
    wireCutRequired: values.wireCutRequired,
    vmcRequired: values.vmcRequired,
    otherCapabilityNotes: emptyToNull(values.otherCapabilityNotes),
    cavityCount: values.cavityCount.trim() ? Number(values.cavityCount.trim()) : null,
    surfaceFinish: emptyToNull(values.surfaceFinish),
    toleranceClass: emptyToNull(values.toleranceClass),
    cycleTimeEstimateSec: emptyToNull(values.cycleTimeEstimateSec),
    subcontractingRequired: values.subcontractingRequired,
    engineeringSummary: emptyToNull(values.engineeringSummary),
    conditionsSummary: emptyToNull(values.conditionsSummary),
    technicalNotes: emptyToNull(values.technicalNotes),
  };
}

export const drawingRevisionMetadataSchema = z.object({
  seriesKey: z
    .string()
    .trim()
    .min(1, 'Series key is required.')
    .max(60, 'Series key cannot exceed 60 characters.'),
  drawingType: z.enum(DRAWING_TYPES as [DrawingType, ...DrawingType[]]),
  revisionCode: z
    .string()
    .trim()
    .min(1, 'Revision code is required.')
    .max(30, 'Revision code cannot exceed 30 characters.'),
  changeSummary: z.string().max(1000, 'Change summary cannot exceed 1000 characters.'),
  isCustomerSupplied: z.boolean(),
});

export type DrawingRevisionMetadataValues = z.infer<typeof drawingRevisionMetadataSchema>;

export const dfmObservationFormSchema = z.object({
  drawingRevisionId: z.string(),
  category: z.enum(DFM_OBSERVATION_CATEGORIES as [DfmObservationCategory, ...DfmObservationCategory[]]),
  severity: z.enum(DFM_OBSERVATION_SEVERITIES as [DfmObservationSeverity, ...DfmObservationSeverity[]]),
  title: z
    .string()
    .trim()
    .min(3, 'Title must be at least 3 characters.')
    .max(200, 'Title cannot exceed 200 characters.'),
  description: z
    .string()
    .trim()
    .min(3, 'Description must be at least 3 characters.')
    .max(4000, 'Description cannot exceed 4000 characters.'),
  requiresCustomerClarification: z.boolean(),
});

export type DfmObservationFormValues = z.infer<typeof dfmObservationFormSchema>;

export function toCreateDfmObservationPayload(
  values: DfmObservationFormValues,
): CreateDfmObservationPayload {
  return {
    drawingRevisionId: emptyToNull(values.drawingRevisionId),
    category: values.category,
    severity: values.severity,
    title: values.title.trim(),
    description: values.description.trim(),
    requiresCustomerClarification: values.requiresCustomerClarification,
  };
}
