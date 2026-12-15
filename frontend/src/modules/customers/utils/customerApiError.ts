import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { NormalizedApiError } from '@/services/api/errors';

export const CUSTOMER_FORM_ALLOWED_FIELDS = [
  'customerCode',
  'name',
  'legalName',
  'customerType',
  'gstin',
  'pan',
  'taxRegistrationNumber',
  'currency',
  'paymentTerms',
  'creditDays',
  'isActive',
  'billingAddress',
  'billingCity',
  'billingState',
  'billingPostalCode',
  'billingCountry',
  'shippingAddress',
  'shippingCity',
  'shippingState',
  'shippingPostalCode',
  'shippingCountry',
  'primaryContactName',
  'primaryContactDesignation',
  'primaryContactEmail',
  'primaryContactPhone',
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

export function getSafeCustomerErrorMessage(
  error: unknown,
  fallback = 'Unable to complete this Customer request. Please try again.',
): string {
  if (!(error instanceof NormalizedApiError)) {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  switch (error.statusCode) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return 'You do not have permission to perform this customer operation.';
    case 404:
      return error.message || 'The requested customer record could not be found.';
    case 409:
      return (
        error.message ||
        'This change conflicts with an existing customer record or active primary contact.'
      );
    case 413:
      return error.message || 'The selected file exceeds the maximum allowed upload size.';
    case 400: {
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
        return 'A server error occurred while processing the customer request. Please retry or contact an administrator.';
      }
      return error.message || fallback;
  }
}

export function applyCustomerApiFieldErrors<TFieldValues extends FieldValues>(
  error: unknown,
  setError: UseFormSetError<TFieldValues>,
  allowedFields: readonly string[],
): string {
  if (error instanceof NormalizedApiError) {
    if (error.statusCode === 409 && error.message.toLowerCase().includes('customer code')) {
      if (allowedFields.includes('customerCode')) {
        setError('customerCode' as FieldPath<TFieldValues>, {
          type: 'server',
          message: error.message,
        });
      }
    }

    if (isZodFlattenDetails(error.details) && error.details.fieldErrors) {
      for (const [field, messages] of Object.entries(error.details.fieldErrors)) {
        const message = messages?.[0];
        if (message && allowedFields.includes(field)) {
          setError(field as FieldPath<TFieldValues>, {
            type: 'server',
            message,
          });
        }
      }
    }
  }

  return getSafeCustomerErrorMessage(error);
}
