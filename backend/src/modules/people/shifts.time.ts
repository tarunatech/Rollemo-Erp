import { ApiError } from '../../utils/ApiError.js';
import type { ShiftProductionDateAnchor } from './shifts.types.js';

export interface ShiftBreakInputItem {
  breakName: string;
  startTime: string;
  endTime: string;
  isPaid: boolean;
  displayOrder?: number;
}

export interface NormalizedShiftBreakItem {
  breakName: string;
  startTime: string;
  endTime: string;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  durationMinutes: number;
  isPaid: boolean;
  displayOrder: number;
}

export interface ComputedShiftTimingResult {
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  grossDurationMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingMinutes: number;
  breaks: NormalizedShiftBreakItem[];
}

export function normalizeClockTime(value: string): string {
  const trimmed = value.trim();
  const match = /^([01]\d|2[0-3]):([0-5]\d)(?::[0-5]\d)?$/.exec(trimmed);
  if (!match) {
    throw ApiError.badRequest(`Invalid local time "${value}"; expected HH:MM in 24-hour format`);
  }
  return `${match[1]}:${match[2]}`;
}

export function parseClockTimeToMinutes(value: string): number {
  const normalized = normalizeClockTime(value);
  const [hh, mm] = normalized.split(':').map(Number);
  return hh! * 60 + mm!;
}

export function isValidIsoCalendarDate(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const [yStr, mStr, dStr] = value.split('-');
  const y = Number(yStr);
  const m = Number(mStr);
  const d = Number(dStr);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

export function getLocalIsoDateInTimezone(instant: Date, timeZone: string): string {
  const validTz = assertValidIanaTimezone(timeZone);
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: validTz,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(instant);
}

export function addDaysIsoDate(isoDate: string, deltaDays: number): string {
  if (!isValidIsoCalendarDate(isoDate)) {
    throw ApiError.badRequest(`Invalid ISO calendar date "${isoDate}"`);
  }
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  const yy = String(dt.getUTCFullYear()).padStart(4, '0');
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const dd = String(dt.getUTCDate()).padStart(2, '0');
  return `${yy}-${mm}-${dd}`;
}

/**
 * Validates that timezone is a non-empty, supported IANA timezone name.
 * Never falls back silently to Asia/Kolkata, UTC, or host OS timezone.
 */
export function assertValidIanaTimezone(timeZone: string | null | undefined): string {
  const trimmed = typeof timeZone === 'string' ? timeZone.trim() : '';
  if (!trimmed) {
    throw ApiError.badRequest('Shift timezone is required and must be a valid IANA timezone');
  }
  if (/^[+-]\d{2}:?\d{2}$/.test(trimmed) || /^(UTC|GMT)[+-]/i.test(trimmed)) {
    throw ApiError.badRequest(
      `Fixed UTC offset "${trimmed}" is not permitted; specify a valid IANA timezone such as "Asia/Kolkata"`,
    );
  }
  if (!/^[A-Za-z_]+(?:\/[A-Za-z0-9_+-]+)+$/.test(trimmed)) {
    throw ApiError.badRequest(
      `Invalid IANA timezone "${trimmed}"; specify a Region/Locality IANA identifier such as "Asia/Kolkata"`,
    );
  }
  try {
    new Intl.DateTimeFormat('en-CA', {
      timeZone: trimmed,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    });
    return trimmed;
  } catch {
    throw ApiError.badRequest(`Invalid or unsupported IANA timezone "${trimmed}"`);
  }
}

export function computeShiftTimingAndBreaks(
  rawStartTime: string,
  rawEndTime: string,
  rawBreaks: readonly ShiftBreakInputItem[] = [],
): ComputedShiftTimingResult {
  const startTime = normalizeClockTime(rawStartTime);
  const endTime = normalizeClockTime(rawEndTime);
  const startMins = parseClockTimeToMinutes(startTime);
  const endMins = parseClockTimeToMinutes(endTime);

  if (startMins === endMins) {
    throw ApiError.badRequest('Shift startTime and endTime cannot be identical (zero duration)');
  }

  const isOvernight = endMins < startMins;
  const grossDurationMinutes = isOvernight ? 1440 - startMins + endMins : endMins - startMins;

  const seenBreakNames = new Set<string>();
  const seenDisplayOrders = new Set<number>();

  const normalizedBreaks: NormalizedShiftBreakItem[] = rawBreaks.map((item, idx) => {
    const breakName = item.breakName.trim();
    if (!breakName) {
      throw ApiError.badRequest(`Break #${idx + 1} requires a non-empty name`);
    }
    const lowerName = breakName.toLowerCase();
    if (seenBreakNames.has(lowerName)) {
      throw ApiError.badRequest(`Duplicate break name "${breakName}" within the same shift`);
    }
    seenBreakNames.add(lowerName);

    const bStart = normalizeClockTime(item.startTime);
    const bEnd = normalizeClockTime(item.endTime);
    const bStartMins = parseClockTimeToMinutes(bStart);
    const bEndMins = parseClockTimeToMinutes(bEnd);

    if (bStartMins === bEndMins) {
      throw ApiError.badRequest(
        `Break "${breakName}" cannot have identical startTime and endTime`,
      );
    }

    const startOffset = (bStartMins - startMins + 1440) % 1440;
    const endOffset = (bEndMins - startMins + 1440) % 1440;

    // A break interval fits contiguously inside [startTime, startTime + grossDurationMinutes]
    // iff 0 <= startOffset < endOffset <= grossDurationMinutes.
    if (endOffset <= startOffset || endOffset > grossDurationMinutes) {
      throw ApiError.badRequest(
        `Break "${breakName}" (${bStart}–${bEnd}) falls outside the configured shift window (${startTime}–${endTime})`,
      );
    }

    const displayOrder = item.displayOrder ?? idx + 1;
    if (!Number.isInteger(displayOrder) || displayOrder < 1) {
      throw ApiError.badRequest(
        `Break "${breakName}" displayOrder must be a positive integer`,
      );
    }
    if (seenDisplayOrders.has(displayOrder)) {
      throw ApiError.badRequest(`Duplicate break displayOrder ${displayOrder}`);
    }
    seenDisplayOrders.add(displayOrder);

    return {
      breakName,
      startTime: bStart,
      endTime: bEnd,
      startOffsetMinutes: startOffset,
      endOffsetMinutes: endOffset,
      durationMinutes: endOffset - startOffset,
      isPaid: Boolean(item.isPaid),
      displayOrder,
    };
  });

  // Validate chronological non-overlap independent of supplied displayOrder
  const byTime = [...normalizedBreaks].sort((a, b) => a.startOffsetMinutes - b.startOffsetMinutes);
  for (let i = 1; i < byTime.length; i++) {
    const prev = byTime[i - 1]!;
    const curr = byTime[i]!;
    if (curr.startOffsetMinutes < prev.endOffsetMinutes) {
      throw ApiError.badRequest(
        `Break "${curr.breakName}" (${curr.startTime}–${curr.endTime}) overlaps with "${prev.breakName}" (${prev.startTime}–${prev.endTime})`,
      );
    }
  }

  let paidBreakMinutes = 0;
  let unpaidBreakMinutes = 0;
  for (const brk of normalizedBreaks) {
    if (brk.isPaid) {
      paidBreakMinutes += brk.durationMinutes;
    } else {
      unpaidBreakMinutes += brk.durationMinutes;
    }
  }

  if (paidBreakMinutes + unpaidBreakMinutes >= grossDurationMinutes) {
    throw ApiError.badRequest(
      'Total break duration must be strictly less than gross shift duration',
    );
  }

  const netWorkingMinutes = grossDurationMinutes - unpaidBreakMinutes;
  if (netWorkingMinutes <= 0) {
    throw ApiError.badRequest('Net scheduled working time must be greater than zero minutes');
  }

  const sortedByDisplayOrder = [...normalizedBreaks].sort(
    (a, b) => a.displayOrder - b.displayOrder,
  );

  return {
    startTime,
    endTime,
    isOvernight,
    grossDurationMinutes,
    paidBreakMinutes,
    unpaidBreakMinutes,
    netWorkingMinutes,
    breaks: sortedByDisplayOrder,
  };
}

function getZonedDateTimeParts(
  utcDate: Date,
  timeZone: string,
): { year: number; month: number; day: number; hour: number; minute: number } {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hour12: false,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  });
  const parts = formatter.formatToParts(utcDate);
  const map: Record<string, string> = {};
  for (const p of parts) {
    if (p.type !== 'literal') {
      map[p.type] = p.value;
    }
  }
  const hour = Number(map.hour) === 24 ? 0 : Number(map.hour);
  return {
    year: Number(map.year),
    month: Number(map.month),
    day: Number(map.day),
    hour,
    minute: Number(map.minute),
  };
}

/**
 * Converts a local calendar date + HH:MM in an explicit IANA timezone into a UTC Date
 * completely independent of the host process local timezone.
 */
export function zonedWallClockToUtcInstant(
  isoDate: string,
  clockTime: string,
  timeZone: string,
): Date {
  if (!isValidIsoCalendarDate(isoDate)) {
    throw ApiError.badRequest(`Invalid ISO date "${isoDate}"`);
  }
  const validTz = assertValidIanaTimezone(timeZone);
  const normalizedTime = normalizeClockTime(clockTime);
  const [y, m, d] = isoDate.split('-').map(Number);
  const [hh, mm] = normalizedTime.split(':').map(Number);

  const targetAsUtcMs = Date.UTC(y!, m! - 1, d!, hh!, mm!, 0, 0);
  let guessMs = targetAsUtcMs;

  // Converge local wall-clock offset using two passes (handles half-hour & DST transitions).
  for (let i = 0; i < 3; i++) {
    const zoned = getZonedDateTimeParts(new Date(guessMs), validTz);
    const zonedAsUtcMs = Date.UTC(zoned.year, zoned.month - 1, zoned.day, zoned.hour, zoned.minute, 0, 0);
    const diffMs = targetAsUtcMs - zonedAsUtcMs;
    if (diffMs === 0) {
      return new Date(guessMs);
    }
    guessMs += diffMs;
  }

  return new Date(guessMs);
}

/**
 * Resolves exact UTC timestamps for a shift revision anchored to SHIFT_START_DATE.
 */
export function resolveShiftWindowForProductionDate(
  revision: {
    startTime: string;
    endTime: string;
    isOvernight: boolean;
    timezone: string;
    productionDateAnchor: ShiftProductionDateAnchor;
    grossDurationMinutes: number;
    paidBreakMinutes: number;
    unpaidBreakMinutes: number;
    netWorkingMinutes: number;
    effectiveFrom: string;
    effectiveTo: string | null;
  },
  productionDate: string,
) {
  if (!isValidIsoCalendarDate(productionDate)) {
    throw ApiError.badRequest(`Invalid productionDate "${productionDate}"`);
  }
  if (productionDate < revision.effectiveFrom) {
    throw ApiError.conflict(
      `Production date ${productionDate} precedes shift revision effectiveFrom (${revision.effectiveFrom})`,
    );
  }
  if (revision.effectiveTo && productionDate > revision.effectiveTo) {
    throw ApiError.conflict(
      `Production date ${productionDate} is after shift revision effectiveTo (${revision.effectiveTo})`,
    );
  }

  const endLocalDate = revision.isOvernight ? addDaysIsoDate(productionDate, 1) : productionDate;
  const startsAtUtc = zonedWallClockToUtcInstant(productionDate, revision.startTime, revision.timezone);
  const endsAtUtc = zonedWallClockToUtcInstant(endLocalDate, revision.endTime, revision.timezone);
  const elapsedUtcMinutes = Math.round((endsAtUtc.getTime() - startsAtUtc.getTime()) / 60_000);

  return {
    productionDate,
    endLocalDate,
    productionDateAnchor: revision.productionDateAnchor,
    timezone: revision.timezone,
    isOvernight: revision.isOvernight,
    startsAtUtc,
    endsAtUtc,
    nominalGrossMinutes: revision.grossDurationMinutes,
    elapsedUtcMinutes,
    paidBreakMinutes: revision.paidBreakMinutes,
    unpaidBreakMinutes: revision.unpaidBreakMinutes,
    netWorkingMinutes: revision.netWorkingMinutes,
  };
}
