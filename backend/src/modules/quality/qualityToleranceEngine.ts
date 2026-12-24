import { ApiError } from '../../utils/ApiError.js';
import type {
  CharacteristicEvaluationInput,
  EvaluatedInspectionSummary,
  MeasurementSampleInput,
  QcDispositionDecision,
  QcEquipmentStatus,
} from './quality.types.js';

const QTY_EPSILON = 0.0005;

export function toFiniteNumber(value: unknown, fieldName = 'numeric value'): number {
  const n = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(n)) {
    throw ApiError.badRequest(`Invalid ${fieldName}: must be a finite number`);
  }
  return n;
}

export function roundQty3(value: number): number {
  return Math.round(value * 1000) / 1000;
}

export function formatQty3(value: number): string {
  return roundQty3(value).toFixed(3);
}

/**
 * Authoritative backend sample tolerance evaluation.
 * Never trusts client-supplied pass/fail flags.
 */
export function evaluateSampleWithinTolerance(params: {
  dataType: 'NUMERIC' | 'PASS_FAIL';
  lowerLimit: string | null;
  upperLimit: string | null;
  measuredNumericValue: number | null;
  measuredPass: boolean | null;
}): boolean {
  if (params.dataType === 'PASS_FAIL') {
    if (params.measuredPass === null || params.measuredPass === undefined) {
      throw ApiError.badRequest('PASS_FAIL characteristic requires boolean measuredPass');
    }
    return params.measuredPass === true;
  }

  if (params.measuredNumericValue === null || !Number.isFinite(params.measuredNumericValue)) {
    throw ApiError.badRequest('NUMERIC characteristic requires finite measuredNumericValue');
  }
  if (params.lowerLimit === null || params.upperLimit === null) {
    throw ApiError.badRequest('NUMERIC characteristic snapshot is missing lowerLimit or upperLimit');
  }

  const lower = toFiniteNumber(params.lowerLimit, 'lowerLimit');
  const upper = toFiniteNumber(params.upperLimit, 'upperLimit');
  if (lower > upper) {
    throw ApiError.badRequest('Characteristic tolerance limits are invalid (lowerLimit > upperLimit)');
  }

  return params.measuredNumericValue >= lower && params.measuredNumericValue <= upper;
}

/**
 * Computes inspection completeness and PASS/FAIL evaluation from normalized measurement rows.
 */
export function evaluateInspectionSummary(
  characteristics: readonly CharacteristicEvaluationInput[],
  samples: readonly (MeasurementSampleInput & { isWithinTolerance: boolean })[],
): EvaluatedInspectionSummary {
  if (characteristics.length === 0) {
    // Visual / attribute inspection without parametric plan: complete once at least 1 observation or allowed directly
    return {
      autoEvaluationResult: 'PASS',
      missingMandatoryMeasurements: false,
      totalRequiredSamples: 0,
      totalRecordedSamples: samples.length,
      totalFailedSamples: samples.filter((s) => !s.isWithinTolerance).length,
      hasCriticalFailure: false,
      characteristics: [],
    };
  }

  const bySequence = new Map<number, Array<MeasurementSampleInput & { isWithinTolerance: boolean }>>();
  for (const s of samples) {
    const arr = bySequence.get(s.characteristicSequence) ?? [];
    arr.push(s);
    bySequence.set(s.characteristicSequence, arr);
  }

  let totalRequiredSamples = 0;
  let totalRecordedSamples = 0;
  let totalFailedSamples = 0;
  let missingMandatoryMeasurements = false;
  let hasCriticalFailure = false;
  const charResults = [];

  for (const ch of characteristics) {
    const reqCount = Math.max(1, ch.requiredSampleCount);
    totalRequiredSamples += reqCount;
    const recorded = bySequence.get(ch.sequenceNumber) ?? [];
    totalRecordedSamples += recorded.length;

    const recordedIndices = new Set(recorded.map((r) => r.sampleIndex));
    let missing = false;
    for (let idx = 1; idx <= reqCount; idx += 1) {
      if (!recordedIndices.has(idx)) {
        missing = true;
        break;
      }
    }
    if (missing) {
      missingMandatoryMeasurements = true;
    }

    const failedCount = recorded.filter((r) => !r.isWithinTolerance).length;
    totalFailedSamples += failedCount;
    if (failedCount > 0 && ch.criticality === 'CRITICAL') {
      hasCriticalFailure = true;
    }

    charResults.push({
      sequenceNumber: ch.sequenceNumber,
      characteristicName: ch.characteristicName,
      criticality: ch.criticality,
      requiredSampleCount: reqCount,
      recordedSampleCount: recorded.length,
      failedSampleCount: failedCount,
      missingSamples: missing,
      passed: !missing && failedCount === 0,
    });
  }

  const autoEvaluationResult = missingMandatoryMeasurements
    ? 'INCOMPLETE'
    : totalFailedSamples === 0
      ? 'PASS'
      : 'FAIL';

  return {
    autoEvaluationResult,
    missingMandatoryMeasurements,
    totalRequiredSamples,
    totalRecordedSamples,
    totalFailedSamples,
    hasCriticalFailure,
    characteristics: charResults,
  };
}

/**
 * Reconciles inspection disposition quantities against total inspected quantity.
 */
export function reconcileDispositionQuantities(params: {
  inspectedQty: number;
  decision: QcDispositionDecision;
  acceptedQty: number;
  reworkQty: number;
  rejectedQty: number;
}): {
  acceptedQty: number;
  reworkQty: number;
  rejectedQty: number;
  resultingStatus: 'PASSED' | 'FAILED' | 'PARTIALLY_ACCEPTED' | 'REWORK_REQUIRED';
} {
  const inspected = roundQty3(toFiniteNumber(params.inspectedQty, 'inspectedQty'));
  const accepted = roundQty3(toFiniteNumber(params.acceptedQty, 'acceptedQty'));
  const rework = roundQty3(toFiniteNumber(params.reworkQty, 'reworkQty'));
  const rejected = roundQty3(toFiniteNumber(params.rejectedQty, 'rejectedQty'));

  if (inspected <= 0) {
    throw ApiError.badRequest('inspectedQty must be greater than zero');
  }
  if (accepted < 0 || rework < 0 || rejected < 0) {
    throw ApiError.badRequest('Disposition quantities cannot be negative');
  }

  const sum = roundQty3(accepted + rework + rejected);
  if (Math.abs(sum - inspected) > QTY_EPSILON) {
    throw ApiError.badRequest(
      `Quantity reconciliation failed: accepted (${accepted}) + rework (${rework}) + rejected (${rejected}) = ${sum}, expected ${inspected}`,
    );
  }

  switch (params.decision) {
    case 'PASS': {
      if (Math.abs(accepted - inspected) > QTY_EPSILON || rework > QTY_EPSILON || rejected > QTY_EPSILON) {
        throw ApiError.badRequest('PASS disposition requires acceptedQty = inspectedQty and 0 rework/rejected');
      }
      return { acceptedQty: inspected, reworkQty: 0, rejectedQty: 0, resultingStatus: 'PASSED' };
    }
    case 'PARTIAL_ACCEPT': {
      if (accepted <= QTY_EPSILON || (rework <= QTY_EPSILON && rejected <= QTY_EPSILON)) {
        throw ApiError.badRequest(
          'PARTIAL_ACCEPT requires acceptedQty > 0 and at least one of reworkQty or rejectedQty > 0',
        );
      }
      return { acceptedQty: accepted, reworkQty: rework, rejectedQty: rejected, resultingStatus: 'PARTIALLY_ACCEPTED' };
    }
    case 'REWORK': {
      if (rework <= QTY_EPSILON || accepted > QTY_EPSILON) {
        throw ApiError.badRequest(
          'REWORK disposition requires acceptedQty = 0 and reworkQty > 0 (use PARTIAL_ACCEPT when releasing partial good qty)',
        );
      }
      return { acceptedQty: 0, reworkQty: rework, rejectedQty: rejected, resultingStatus: 'REWORK_REQUIRED' };
    }
    case 'FAIL':
    case 'SCRAP': {
      if (accepted > QTY_EPSILON) {
        throw ApiError.badRequest('FAIL / SCRAP disposition cannot release acceptedQty > 0');
      }
      if (rework > QTY_EPSILON && rejected <= QTY_EPSILON && params.decision === 'FAIL') {
        return { acceptedQty: 0, reworkQty: rework, rejectedQty: 0, resultingStatus: 'REWORK_REQUIRED' };
      }
      if (rework > QTY_EPSILON && rejected > QTY_EPSILON) {
        return { acceptedQty: 0, reworkQty: rework, rejectedQty: rejected, resultingStatus: 'REWORK_REQUIRED' };
      }
      return { acceptedQty: 0, reworkQty: 0, rejectedQty: rejected, resultingStatus: 'FAILED' };
    }
  }
}

/**
 * Validates organization IANA timezone explicitly without silent Asia/Kolkata or UTC fallbacks,
 * then returns YYYY-MM-DD for the organization's current calendar date.
 */
export function getOrganizationTodayIsoDate(timezone: string | null | undefined, now: Date = new Date()): string {
  const tz = typeof timezone === 'string' ? timezone.trim() : '';
  if (!tz) {
    throw ApiError.conflict('Organization timezone must be configured before evaluating calibration due dates');
  }

  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone: tz,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
  } catch {
    throw ApiError.conflict(`Unsupported organization timezone "${tz}" for calibration evaluation`);
  }

  const parts = formatter.formatToParts(now);
  const year = parts.find((p) => p.type === 'year')?.value;
  const month = parts.find((p) => p.type === 'month')?.value;
  const day = parts.find((p) => p.type === 'day')?.value;
  if (!year || !month || !day) {
    throw new ApiError(500, 'Failed to compute calendar date for organization timezone', 'INTERNAL_ERROR');
  }
  return `${year}-${month}-${day}`;
}

/**
 * Verifies equipment is usable for metrology inspection measurements.
 */
export function assertEquipmentUsableForInspection(params: {
  equipmentCode: string;
  isActive: boolean;
  status: QcEquipmentStatus;
  nextDueDate: string | null;
  orgTodayIso: string;
  requireValidDueDate?: boolean;
}): void {
  if (!params.isActive || params.status === 'INACTIVE') {
    throw ApiError.conflict(`Measuring equipment ${params.equipmentCode} is INACTIVE and cannot be used`);
  }
  if (params.status === 'OUT_OF_TOLERANCE') {
    throw ApiError.conflict(
      `Measuring equipment ${params.equipmentCode} is flagged OUT_OF_TOLERANCE and blocked from inspection`,
    );
  }
  if (params.status === 'OVERDUE' || (params.nextDueDate && params.nextDueDate < params.orgTodayIso)) {
    throw ApiError.conflict(
      `Measuring equipment ${params.equipmentCode} calibration is OVERDUE (due ${params.nextDueDate ?? 'unknown'}) and blocked from inspection`,
    );
  }
  if (params.requireValidDueDate && !params.nextDueDate) {
    throw ApiError.conflict(
      `Measuring equipment ${params.equipmentCode} has no calibration next due date and cannot satisfy a calibration-mandatory gate`,
    );
  }
}
