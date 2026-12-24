import { ApiError } from '../../utils/ApiError.js';
import type { LotQcStatus, LotQuantitySnapshot } from './inventory.types.js';

export const SCALE_4 = 4;
export const SCALE_6 = 6;
export const FACTOR_4 = 10_000n;
export const FACTOR_6 = 1_000_000n;
export const INVENTORY_TIMEZONE = 'Asia/Kolkata';

const DECIMAL_RE = /^(-)?(\d+)(?:\.(\d+))?$/;

/**
 * Parses a numeric/string quantity or currency amount into exact fixed-point BigInt (`targetScale` fractional digits).
 * Rejects floating point precision loss or malformed numbers.
 */
export function parseScaled(
  value: string | number | bigint,
  targetScale: number,
  fieldName = 'decimal value',
): bigint {
  if (typeof value === 'bigint') {
    return value * 10n ** BigInt(targetScale);
  }
  const raw = (typeof value === 'number' ? String(value) : value).trim();
  const match = DECIMAL_RE.exec(raw);
  if (!match) {
    throw ApiError.badRequest(`Invalid ${fieldName}: "${raw}"`);
  }
  const neg = Boolean(match[1]);
  const intPart = match[2] ?? '0';
  const fracPart = match[3] ?? '';
  if (fracPart.length > targetScale) {
    const excess = fracPart.slice(targetScale);
    if (!/^0*$/.test(excess)) {
      // Round half-up cleanly from arbitrary input precision into targetScale
      const base = BigInt(`${intPart}${fracPart.slice(0, targetScale).padEnd(targetScale, '0')}`);
      const nextDigit = Number(excess[0] ?? '0');
      const roundUp = nextDigit >= 5;
      const adjusted = roundUp ? base + 1n : base;
      return neg ? -adjusted : adjusted;
    }
  }
  const padded = fracPart.slice(0, targetScale).padEnd(targetScale, '0');
  const combined = BigInt(`${intPart}${padded}`);
  return neg && combined > 0n ? -combined : combined;
}

export function parseQty4(value: string | number | bigint, fieldName = 'quantity'): bigint {
  return parseScaled(value, SCALE_4, fieldName);
}

export function parseFactor6(value: string | number | bigint, fieldName = 'conversion factor'): bigint {
  return parseScaled(value, SCALE_6, fieldName);
}

export function formatScaled(value: bigint, scale: number): string {
  const neg = value < 0n;
  const abs = neg ? -value : value;
  const base = 10n ** BigInt(scale);
  const intPart = abs / base;
  const fracPart = String(abs % base).padStart(scale, '0');
  return `${neg && abs > 0n ? '-' : ''}${intPart}.${fracPart}`;
}

export function formatQty4(value: bigint): string {
  return formatScaled(value, SCALE_4);
}

export function formatFactor6(value: bigint): string {
  return formatScaled(value, SCALE_6);
}

/**
 * HALF_UP integer division of signed/unsigned BigInt ratio.
 */
export function divHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator === 0n) {
    throw new Error('Division by zero in exact inventory decimal calculation');
  }
  const neg = (numerator < 0n) !== (denominator < 0n);
  const absNum = numerator < 0n ? -numerator : numerator;
  const absDen = denominator < 0n ? -denominator : denominator;
  const q = absNum / absDen;
  const r = absNum % absDen;
  const rounded = r * 2n >= absDen ? q + 1n : q;
  return neg && rounded > 0n ? -rounded : rounded;
}

/**
 * Computes extendedCost = roundHalfUp4(qtyScaled4 * unitCostScaled4 / 10_000).
 */
export function multiplyQtyByUnitCost4(qty4: bigint, unitCost4: bigint): bigint {
  return divHalfUp(qty4 * unitCost4, FACTOR_4);
}

/**
 * Converts enteredQty (scale 4) * factor (scale 6) -> baseQty (scale 4) using HALF_UP.
 */
export function convertEnteredQtyToBase4(enteredQty4: bigint, factor6: bigint): bigint {
  return divHalfUp(enteredQty4 * factor6, FACTOR_6);
}

/**
 * Computes unitCostInr (scale 4) = extendedCost (scale 4) * 10_000 / baseQty (scale 4).
 */
export function deriveUnitCostFromExtended4(extendedCost4: bigint, baseQty4: bigint): bigint {
  if (baseQty4 <= 0n) {
    throw ApiError.badRequest('Base quantity must be greater than zero to derive unit cost');
  }
  return divHalfUp(extendedCost4 * FACTOR_4, baseQty4);
}

/**
 * Computes proportional reversal/return cost using exact residual preservation when the final remaining
 * unit(s) close out the allocation or line so sum(partial reversed cost) === original extended cost.
 */
export function computeProportionalOrResidualCost4(params: {
  actionQty4: bigint;
  remainingQtyBeforeAction4: bigint;
  totalExtendedCost4: bigint;
  alreadyReversedCost4: bigint;
  fallbackUnitCost4: bigint;
}): bigint {
  if (params.actionQty4 <= 0n) return 0n;
  if (params.actionQty4 === params.remainingQtyBeforeAction4) {
    const residual = params.totalExtendedCost4 - params.alreadyReversedCost4;
    return residual > 0n ? residual : 0n;
  }
  const computed = multiplyQtyByUnitCost4(params.actionQty4, params.fallbackUnitCost4);
  const maxRemainingCost = params.totalExtendedCost4 - params.alreadyReversedCost4;
  if (maxRemainingCost <= 0n) return 0n;
  return computed > maxRemainingCost ? maxRemainingCost : computed;
}

export function normalizeUom(uom: string): string {
  const norm = uom.trim().toUpperCase();
  if (!norm || norm.length > 30) {
    throw ApiError.badRequest('UOM must be between 1 and 30 characters');
  }
  return norm;
}

/**
 * Exact built-in SI intra-family conversions when no explicit conversion row is needed.
 */
export function resolveBuiltInUomFactor6(fromUom: string, baseUom: string): bigint | null {
  const from = normalizeUom(fromUom);
  const to = normalizeUom(baseUom);
  if (from === to) return FACTOR_6;
  if (from === 'KG' && to === 'G') return 1000n * FACTOR_6;
  if (from === 'G' && to === 'KG') return FACTOR_6 / 1000n;
  if (from === 'MTR' && to === 'MM') return 1000n * FACTOR_6;
  if (from === 'MM' && to === 'MTR') return FACTOR_6 / 1000n;
  return null;
}

/**
 * Validates fractional policy when `allowFractionalQty === false`.
 */
export function assertFractionPolicy4(
  qty4: bigint,
  allowFractionalQty: boolean,
  label = 'Quantity',
  allowZero = false,
): void {
  if (qty4 < 0n || (!allowZero && qty4 === 0n)) {
    throw ApiError.badRequest(`${label} must be greater than zero`);
  }
  if (qty4 > 0n && !allowFractionalQty && qty4 % FACTOR_4 !== 0n) {
    throw ApiError.badRequest(`${label} must be a whole integer for this item configuration`);
  }
}

/**
 * Returns YYYY-MM-DD in Asia/Kolkata business timezone.
 */
export function getAsiaKolkataTodayIso(now: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: INVENTORY_TIMEZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(now);
}

/**
 * Derives canonical lot `quality_status` strictly consistent with `inv_lots_qc_status_chk`
 * & `inv_lots_hold_no_avail_chk`, preserving historical hold flags on depleted lots.
 */
export function deriveLotQualityStatus(buckets: {
  availableQty4: bigint;
  reservedQty4: bigint;
  consumedQty4: bigint;
  quarantinedQty4: bigint;
  rejectedQty4: bigint;
  supplierReturnedQty4: bigint;
  hasQcHold: boolean;
  hasExpiryHold: boolean;
}): LotQcStatus {
  const availPlusRes = buckets.availableQty4 + buckets.reservedQty4;
  const onHand = availPlusRes + buckets.quarantinedQty4;

  if (
    buckets.quarantinedQty4 === 0n &&
    buckets.availableQty4 === 0n &&
    buckets.reservedQty4 === 0n &&
    buckets.consumedQty4 === 0n &&
    buckets.rejectedQty4 + buckets.supplierReturnedQty4 > 0n
  ) {
    return 'REJECTED';
  }

  if (buckets.quarantinedQty4 > 0n && availPlusRes > 0n) {
    return 'PARTIALLY_ACCEPTED';
  }

  if (buckets.hasQcHold || buckets.hasExpiryHold) {
    // Active held/expired lot OR depleted held/expired lot (non-rejection)
    return 'QUARANTINED';
  }

  if (buckets.quarantinedQty4 > 0n && availPlusRes === 0n) {
    return 'PENDING_QC';
  }

  if (onHand >= 0n) {
    return 'ACCEPTED';
  }

  return 'ACCEPTED';
}

export function maskLedgerSnapshot(
  snapshot: LotQuantitySnapshot,
  canViewValuation: boolean,
): LotQuantitySnapshot {
  return {
    ...snapshot,
    unitCostInr: canViewValuation ? snapshot.unitCostInr : null,
  };
}

const VALUATION_MASK_KEYS = new Set([
  'unitCostInr',
  'extendedCostInr',
  'reversedCostInr',
  'totalCostInr',
  'totalReversedCostInr',
  'availableValuationInr',
  'onHandValuationInr',
  'totalValuationInr',
]);

/**
 * Recursively masks INR valuation & cost fields from API DTOs when the actor lacks `inventory.valuation.read`.
 */
export function maskInventoryValuationDeep<T>(value: T, canViewValuation: boolean): T {
  if (canViewValuation || value === null || value === undefined) {
    return value;
  }
  if (Array.isArray(value)) {
    return value.map((item) => maskInventoryValuationDeep(item, false)) as unknown as T;
  }
  if (value instanceof Date) {
    return value;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (VALUATION_MASK_KEYS.has(k)) {
        out[k] = null;
      } else {
        out[k] = maskInventoryValuationDeep(v, false);
      }
    }
    return out as T;
  }
  return value;
}

export function buildLotBalanceSnapshot(params: {
  lotNumber: string;
  qualityStatus: LotQcStatus;
  uom: string;
  unitCostInr: string;
  availableQty4: bigint;
  reservedQty4: bigint;
  quarantinedQty4: bigint;
  consumedQty4: bigint;
  rejectedQty4: bigint;
  supplierReturnedQty4: bigint;
  receiptReversedQty4: bigint;
  returnReversedQty4: bigint;
  receivedQty4: bigint;
  returnedQty4: bigint;
  adjustedNetQty4: bigint;
}): LotQuantitySnapshot {
  const onHand4 = params.availableQty4 + params.reservedQty4 + params.quarantinedQty4;
  return {
    lotNumber: params.lotNumber,
    qualityStatus: params.qualityStatus,
    uom: params.uom,
    unitCostInr: params.unitCostInr,
    availableQty: formatQty4(params.availableQty4),
    reservedQty: formatQty4(params.reservedQty4),
    quarantinedQty: formatQty4(params.quarantinedQty4),
    consumedQty: formatQty4(params.consumedQty4),
    rejectedQty: formatQty4(params.rejectedQty4),
    supplierReturnedQty: formatQty4(params.supplierReturnedQty4),
    receiptReversedQty: formatQty4(params.receiptReversedQty4),
    returnReversedQty: formatQty4(params.returnReversedQty4),
    receivedQty: formatQty4(params.receivedQty4),
    returnedQty: formatQty4(params.returnedQty4),
    adjustedNetQty: formatQty4(params.adjustedNetQty4),
    onHandQty: formatQty4(onHand4),
  };
}
