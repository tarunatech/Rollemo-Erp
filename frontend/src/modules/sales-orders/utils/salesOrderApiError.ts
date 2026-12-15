import { NormalizedApiError } from '@/services/api/errors';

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

export function getSafeSalesOrderErrorMessage(
  error: unknown,
  fallback = 'Unable to complete this sales order request. Please try again.',
): string {
  if (!(error instanceof NormalizedApiError)) {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  switch (error.statusCode) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return (
        error.message ||
        'You do not have permission or segregation clearance to perform this sales order action.'
      );
    case 404:
      return (
        error.message ||
        'The requested sales order, source quotation, delivery schedule, or document was not found.'
      );
    case 409:
      return (
        error.message ||
        'This action conflicts with the current sales order status, PO uniqueness, quotation remaining quantity, or pending amendment state.'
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
      return error.message || 'Please review the sales order fields and try again.';
    }
    case 0:
      return error.message || fallback;
    default:
      if (error.statusCode >= 500) {
        return 'A server error occurred while processing the sales order request. Please retry or contact an administrator.';
      }
      return error.message || fallback;
  }
}
