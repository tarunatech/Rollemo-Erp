import type { FieldPath, FieldValues, UseFormSetError } from 'react-hook-form';
import { NormalizedApiError } from '@/services/api/errors';

export const COSTING_HEADER_ALLOWED_FIELDS = [
  'currencyCode',
  'exchangeRateToInr',
  'baseQuantity',
  'unitOfMeasure',
  'pricingMethod',
  'targetMarginOrMarkupPct',
  'contingencyPct',
  'roundingStep',
  'validityDays',
  'leadTimeDays',
  'paymentTerms',
  'deliveryTerms',
  'assumptions',
  'internalNotes',
] as const;

export const COSTING_MATERIAL_ALLOWED_FIELDS = [
  'lineOrder',
  'materialName',
  'materialGrade',
  'materialSpec',
  'materialForm',
  'inputBasis',
  'netWeightKg',
  'grossInputWeightKg',
  'scrapAllowancePct',
  'recoverableScrapWeightKg',
  'materialRatePerKg',
  'scrapRecoveryRatePerKg',
  'scrapRecoveryPct',
  'notes',
] as const;

export const COSTING_PROCESS_ALLOWED_FIELDS = [
  'operationNumber',
  'operationName',
  'processCategory',
  'machineClass',
  'isSubcontracted',
  'subcontractVendorHint',
  'subcontractUnitRate',
  'cycleTimeSec',
  'cavitiesPerCycle',
  'machineRatePerHr',
  'setupTimeMins',
  'setupLabourRatePerHr',
  'batchCapacity',
  'yieldLossPct',
  'labourBasis',
  'operatorCount',
  'directLabourHoursPerUnit',
  'labourRatePerHr',
  'notes',
] as const;

export const COSTING_CHARGE_ALLOWED_FIELDS = [
  'lineOrder',
  'chargeDomain',
  'description',
  'allocationType',
  'amount',
  'percentageValue',
  'amortizationQuantity',
  'expectedToolLifeQty',
  'batchSize',
  'notes',
] as const;

export const COSTING_QTY_BREAK_ALLOWED_FIELDS = [
  'tierOrder',
  'minQty',
  'maxQty',
  'referenceQty',
  'isPrimaryRfqTier',
  'pricingMethodOverride',
  'targetMarginOrMarkupPctOverride',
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

export function getSafeCostingErrorMessage(
  error: unknown,
  fallback = 'Unable to complete this costing request. Please try again.',
): string {
  if (!(error instanceof NormalizedApiError)) {
    return error instanceof Error && error.message ? error.message : fallback;
  }

  switch (error.statusCode) {
    case 401:
      return 'Your session has expired. Please sign in again.';
    case 403:
      return error.message || 'You do not have permission to perform this costing operation.';
    case 404:
      return error.message || 'The requested costing sheet, RFQ item, or line record was not found.';
    case 409:
      return (
        error.message ||
        'This action conflicts with the current costing status, engineering baseline, or calculation state.'
      );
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
      return error.message || 'Please review the highlighted financial/numeric fields and try again.';
    }
    case 0:
      return error.message || fallback;
    default:
      if (error.statusCode >= 500) {
        return 'A server error occurred while processing the costing request. Please retry or contact an administrator.';
      }
      return error.message || fallback;
  }
}

export function applyCostingApiFieldErrors<TFieldValues extends FieldValues>(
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
  return getSafeCostingErrorMessage(error);
}
