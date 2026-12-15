import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { NormalizedApiError } from '@/services/api/errors';

export const DFM_ASSESSMENT_ALLOWED_FIELDS = [
  'targetRevisionId',
  'noDrawingWaiverReason',
  'feasibilityOutcome',
  'riskLevel',
  'recommendedMaterial',
  'materialHardness',
  'materialThicknessMm',
  'materialWidthMm',
  'surfaceTreatment',
  'recommendedProcess',
  'recommendedToolingType',
  'estimatedPressTonnage',
  'machineClass',
  'machineCapacityNotes',
  'bedSizeRequirementMm',
  'shutHeightMm',
  'edmRequired',
  'wireCutRequired',
  'vmcRequired',
  'otherCapabilityNotes',
  'cavityCount',
  'surfaceFinish',
  'toleranceClass',
  'cycleTimeEstimateSec',
  'subcontractingRequired',
  'engineeringSummary',
  'conditionsSummary',
  'technicalNotes',
] as const;

export const DFM_OBSERVATION_ALLOWED_FIELDS = [
  'drawingRevisionId',
  'category',
  'severity',
  'title',
  'description',
  'requiresCustomerClarification',
] as const;

interface ZodFlattenDetails {
  formErrors?: string[];
  fieldErrors?: Record<string, string[] | undefined>;
}

function isZodFlattenDetails(details: unknown): details is ZodFlattenDetails {
  if (!details || typeof details !== 'object') return false;
  const candidate = details as ZodFlattenDetails;
  return (
    (candidate.fieldErrors !== undefined && typeof candidate.fieldErrors === 'object') ||
    Array.isArray(candidate.formErrors)
  );
}

export function getSafeEngineeringErrorMessage(
  error: unknown,
  fallback = 'Unable to complete this engineering request. Please try again.',
): string {
  if (!(error instanceof NormalizedApiError)) {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  switch (error.statusCode) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this engineering operation.';
    case 404:
      return error.message || 'The requested engineering review, item, or drawing revision was not found.';
    case 409:
      return (
        error.message ||
        'This action conflicts with the current DFM lifecycle state, parent RFQ state, or active records.'
      );
    case 413:
      return error.message || 'The uploaded drawing file exceeds the maximum allowed size.';
    case 400:
    case 422: {
      if (isZodFlattenDetails(error.details)) {
        const firstFormErr = error.details.formErrors?.[0];
        if (firstFormErr) return firstFormErr;
        const firstFieldErr = Object.values(error.details.fieldErrors ?? {})
          .flat()
          .find((msg): msg is string => typeof msg === 'string' && msg.length > 0);
        if (firstFieldErr) return firstFieldErr;
      }
      return error.message || 'Please review the highlighted technical fields and try again.';
    }
    case 0:
      return error.message || fallback;
    default:
      if (error.statusCode >= 500) {
        return 'A server error occurred while processing the engineering request. Please retry or contact an administrator.';
      }
      return error.message || fallback;
  }
}

export function applyEngineeringApiFieldErrors<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>,
  allowedFields: readonly string[],
): string {
  if (error instanceof NormalizedApiError && isZodFlattenDetails(error.details)) {
    for (const [field, messages] of Object.entries(error.details.fieldErrors ?? {})) {
      const message = messages?.[0];
      if (message && allowedFields.includes(field)) {
        setError(field as FieldPath<TFieldValues>, {
          type: 'server',
          message,
        });
      }
    }
  }
  return getSafeEngineeringErrorMessage(error);
}
