import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { NormalizedApiError } from '@/services/api/errors';

export const RFQ_FORM_ALLOWED_FIELDS = [
  'customerId',
  'enquiryId',
  'contactId',
  'customerRfqRef',
  'rfqDate',
  'submissionDeadline',
  'assignedToUserId',
  'currency',
  'commercialTerms',
  'deliveryExpectations',
] as const;

export const RFQ_ITEM_FORM_ALLOWED_FIELDS = [
  'customerPartNumber',
  'partName',
  'description',
  'materialSpec',
  'quantity',
  'uom',
  'targetPrice',
  'toolingType',
  'technicalNotes',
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

export function getSafeRfqErrorMessage(
  error: unknown,
  fallback = 'Unable to complete this RFQ request. Please try again.',
): string {
  if (!(error instanceof NormalizedApiError)) {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  switch (error.statusCode) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this RFQ operation.';
    case 404:
      return error.message || 'The requested RFQ or linked record could not be found.';
    case 409:
      return (
        error.message ||
        'This action conflicts with the current RFQ lifecycle state or an active linked record.'
      );
    case 413:
      return error.message || 'The selected file exceeds the maximum allowed upload size.';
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
      return error.message || 'Please review the highlighted fields and try again.';
    }
    case 0:
      return error.message || fallback;
    default:
      if (error.statusCode >= 500) {
        return 'A server error occurred while processing the RFQ request. Please retry or contact an administrator.';
      }
      return error.message || fallback;
  }
}

export function applyRfqApiFieldErrors<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>,
  allowedFields: readonly string[] = RFQ_FORM_ALLOWED_FIELDS,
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

  return getSafeRfqErrorMessage(error);
}
