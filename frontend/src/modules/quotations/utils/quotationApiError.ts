import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { NormalizedApiError } from '@/services/api/errors';

export const QUOTATION_HEADER_ALLOWED_FIELDS = [
  'contactId',
  'currencyCode',
  'exchangeRateToInr',
  'validityDays',
  'taxRegime',
  'gstSupplyType',
  'placeOfSupplyState',
  'supplyTypeOverrideReason',
  'headerDiscountType',
  'headerDiscountValue',
  'roundingStep',
  'internalNotes',
] as const;

interface ZodFlattenDetails {
  formErrors?: string[];
  fieldErrors?: Record<string, string[] | undefined>;
  issues?: Array<{ path?: string; message?: string }>;
}

function isStructuredErrorDetails(details: unknown): details is ZodFlattenDetails {
  if (!details || typeof details !== 'object') return false;
  const candidate = details as ZodFlattenDetails;
  return (
    Array.isArray(candidate.issues) ||
    Array.isArray(candidate.formErrors) ||
    (candidate.fieldErrors !== undefined && typeof candidate.fieldErrors === 'object')
  );
}

export function getSafeQuotationErrorMessage(
  error: unknown,
  fallback = 'Unable to complete this quotation request. Please try again.',
): string {
  if (!(error instanceof NormalizedApiError)) {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  switch (error.statusCode) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return error.message || 'You do not have permission to perform this quotation operation.';
    case 404:
      return error.message || 'The requested quotation, customer, or document record was not found.';
    case 409:
      return (
        error.message ||
        'This action conflicts with the current quotation lifecycle status, frozen costing snapshot, or engineering state.'
      );
    case 400:
    case 422: {
      if (isStructuredErrorDetails(error.details)) {
        const firstIssue = error.details.issues?.find((i) => i.message)?.message;
        if (firstIssue) return firstIssue;
        const firstFormErr = error.details.formErrors?.[0];
        if (firstFormErr) return firstFormErr;
        const firstFieldErr = Object.values(error.details.fieldErrors ?? {})
          .flat()
          .find((msg): msg is string => typeof msg === 'string' && msg.length > 0);
        if (firstFieldErr) return firstFieldErr;
      }
      return error.message || 'Please review the commercial or tax fields and try again.';
    }
    case 0:
      return error.message || fallback;
    default:
      if (error.statusCode >= 500) {
        return 'A server error occurred while processing the quotation request. Please retry or contact an administrator.';
      }
      return error.message || fallback;
  }
}

export function applyQuotationApiFieldErrors<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>,
  allowedFields: readonly string[] = QUOTATION_HEADER_ALLOWED_FIELDS,
): string {
  if (error instanceof NormalizedApiError && isStructuredErrorDetails(error.details)) {
    for (const [field, messages] of Object.entries(error.details.fieldErrors ?? {})) {
      const message = messages?.[0];
      if (message && allowedFields.includes(field)) {
        setError(field as FieldPath<TFieldValues>, {
          type: 'server',
          message,
        });
      }
    }
    for (const iss of error.details.issues ?? []) {
      if (iss.path && iss.message && allowedFields.includes(iss.path)) {
        setError(iss.path as FieldPath<TFieldValues>, {
          type: 'server',
          message: iss.message,
        });
      }
    }
  }
  return getSafeQuotationErrorMessage(error);
}
