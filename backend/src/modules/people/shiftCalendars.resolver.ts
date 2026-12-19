import { ApiError } from '../../utils/ApiError.js';
import {
  assertValidIanaTimezone,
  getLocalIsoDateInTimezone,
  isValidIsoCalendarDate,
  resolveShiftWindowForProductionDate,
  zonedWallClockToUtcInstant,
} from './shifts.time.js';
import type { ShiftRevisionRecord } from './shifts.types.js';
import type {
  CalendarDateResolutionResult,
  ResolvedShiftSlotResult,
  ShiftCalendarExceptionRecord,
  ShiftCalendarHolidayRecord,
  ShiftCalendarRecord,
  ShiftCalendarScheduleRecord,
  ShiftSummaryRef,
  ShiftWithRevisionsForResolution,
  WeeklyOffRuleRecord,
} from './shiftCalendars.types.js';

const WEEKDAY_SHORT_TO_ISO: Record<string, number> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

/**
 * Computes ISO-8601 weekday (1 = Monday .. 7 = Sunday) for an ISO calendar date
 * interpreted strictly in the target IANA timezone, never host local timezone.
 */
export function getIsoWeekdayInTimezone(isoDate: string, timeZone: string): number {
  const validTz = assertValidIanaTimezone(timeZone);
  // Noon in the target zone avoids midnight boundary edge cases during weekday lookup
  const utcInstant = zonedWallClockToUtcInstant(isoDate, '12:00', validTz);
  const label = new Intl.DateTimeFormat('en-US', {
    timeZone: validTz,
    weekday: 'short',
  }).format(utcInstant);
  const iso = WEEKDAY_SHORT_TO_ISO[label];
  if (!iso) {
    throw ApiError.conflict(`Unable to resolve ISO weekday for ${isoDate} in timezone "${validTz}"`);
  }
  return iso;
}

function toShiftSummaryRef(s: ShiftWithRevisionsForResolution): ShiftSummaryRef {
  return {
    shiftDefinitionId: s.id,
    shiftCode: s.shiftCode,
    shiftName: s.shiftName,
    category: s.category,
    isActive: s.isActive,
  };
}

function getEffectiveDeactivationDate(
  entity: {
    isActive: boolean;
    deactivatedEffectiveDate?: string | null;
    deactivatedAt?: Date | null;
  },
  timeZone: string,
): string | null {
  if (entity.isActive) {
    return null;
  }
  if (entity.deactivatedEffectiveDate) {
    return entity.deactivatedEffectiveDate;
  }
  if (entity.deactivatedAt) {
    return getLocalIsoDateInTimezone(entity.deactivatedAt, timeZone);
  }
  // No recorded deactivation timestamp/date: conservatively treat as deactivated without inventing a date.
  return '0000-01-01';
}

function isEntityDeactivatedOnDate(
  entity: {
    isActive: boolean;
    deactivatedEffectiveDate?: string | null;
    deactivatedAt?: Date | null;
  },
  productionDate: string,
  timeZone: string,
): boolean {
  const effectiveDeactDate = getEffectiveDeactivationDate(entity, timeZone);
  if (!effectiveDeactDate) {
    return false;
  }
  return productionDate >= effectiveDeactDate;
}

function findRevisionForDate(
  revisions: readonly ShiftRevisionRecord[],
  productionDate: string,
): ShiftRevisionRecord | null {
  for (const rev of revisions) {
    if (
      rev.effectiveFrom <= productionDate &&
      (rev.effectiveTo === null || rev.effectiveTo >= productionDate)
    ) {
      return rev;
    }
  }
  return null;
}

export interface ResolveCalendarDateInput {
  calendar: ShiftCalendarRecord;
  productionDate: string;
  shiftId?: string;
  weeklyOffRules: readonly WeeklyOffRuleRecord[];
  shiftSchedules: readonly ShiftCalendarScheduleRecord[];
  holidays: readonly ShiftCalendarHolidayRecord[];
  exceptions: readonly ShiftCalendarExceptionRecord[];
  shiftsById: ReadonlyMap<string, ShiftWithRevisionsForResolution>;
}

/**
 * Pure deterministic calendar date resolver obeying strict precedence:
 * 1. Shift-specific exception
 * 2. Calendar-wide exception
 * 3. Shift-specific holiday, then calendar-wide holiday
 * 4. Shift-specific weekly off, then calendar-wide weekly off
 * 5. Normal working-day baseline (scheduled active shifts + asOfDate revision under SHIFT_START_DATE)
 */
export function resolveShiftCalendarDate(
  input: ResolveCalendarDateInput,
): CalendarDateResolutionResult {
  if (!isValidIsoCalendarDate(input.productionDate)) {
    throw ApiError.badRequest(`Invalid productionDate "${input.productionDate}"`);
  }

  const validTz = assertValidIanaTimezone(input.calendar.timezone);
  const date = input.productionDate;
  const isoWeekday = getIsoWeekdayInTimezone(date, validTz);

  if (isEntityDeactivatedOnDate(input.calendar, date, validTz)) {
    return {
      calendarId: input.calendar.id,
      calendarCode: input.calendar.calendarCode,
      calendarName: input.calendar.calendarName,
      timezone: validTz,
      productionDate: date,
      isoWeekday,
      calendarStatus: 'CALENDAR_INACTIVE',
      isWorking: false,
      winningRule: 'CALENDAR_UNAVAILABLE',
      winningRuleSource: 'shift_calendars',
      winningRuleId: input.calendar.id,
      explanation: `Shift calendar "${input.calendar.calendarCode}" is inactive as of ${getEffectiveDeactivationDate(input.calendar, validTz) ?? date}.`,
      applicableHoliday: null,
      applicableWeeklyOff: null,
      originalShift: null,
      substituteShift: null,
      applicableShiftRevision: null,
      resolvedWindow: null,
      shifts: [],
    };
  }

  if (
    date < input.calendar.effectiveFrom ||
    (input.calendar.effectiveTo !== null && date > input.calendar.effectiveTo)
  ) {
    return {
      calendarId: input.calendar.id,
      calendarCode: input.calendar.calendarCode,
      calendarName: input.calendar.calendarName,
      timezone: validTz,
      productionDate: date,
      isoWeekday,
      calendarStatus: 'OUT_OF_EFFECTIVE_RANGE',
      isWorking: false,
      winningRule: 'CALENDAR_UNAVAILABLE',
      winningRuleSource: 'shift_calendars',
      winningRuleId: input.calendar.id,
      explanation: `Date ${date} falls outside calendar effective range [${input.calendar.effectiveFrom}, ${input.calendar.effectiveTo ?? 'open'}].`,
      applicableHoliday: null,
      applicableWeeklyOff: null,
      originalShift: null,
      substituteShift: null,
      applicableShiftRevision: null,
      resolvedWindow: null,
      shifts: [],
    };
  }

  const activeExceptionsOnDate = input.exceptions.filter(
    (e) => e.isActive && e.exceptionDate === date,
  );
  const calendarWideException =
    activeExceptionsOnDate.find((e) => e.targetShiftDefinitionId === null) ?? null;

  const activeHolidaysOnDate = input.holidays.filter((h) => h.isActive && h.holidayDate === date);
  const calendarWideHoliday =
    activeHolidaysOnDate.find((h) => h.shiftDefinitionId === null) ?? null;

  // Weekly-off rules & shift schedules are effective-dated: a closed historical period (isActive=false,
  // effectiveTo set) remains authoritative for dates inside [effectiveFrom, effectiveTo].
  const activeWeeklyOffsOnDate = input.weeklyOffRules.filter(
    (r) =>
      r.isoWeekday === isoWeekday &&
      r.effectiveFrom <= date &&
      (r.effectiveTo === null || r.effectiveTo >= date),
  );
  const calendarWideWeeklyOff =
    activeWeeklyOffsOnDate.find((r) => r.shiftDefinitionId === null) ?? null;

  const activeSchedulesOnDate = input.shiftSchedules.filter(
    (s) =>
      s.effectiveFrom <= date &&
      (s.effectiveTo === null || s.effectiveTo >= date) &&
      (s.isoWeekday === null || s.isoWeekday === isoWeekday),
  );

  function formatHolidayContext(h: ShiftCalendarHolidayRecord | null) {
    if (!h) return null;
    return {
      id: h.id,
      holidayName: h.holidayName,
      holidayType: h.holidayType,
      scope: (h.shiftDefinitionId ? 'SHIFT' : 'CALENDAR') as 'SHIFT' | 'CALENDAR',
    };
  }

  function formatWeeklyOffContext(w: WeeklyOffRuleRecord | null) {
    if (!w) return null;
    return {
      id: w.id,
      isoWeekday: w.isoWeekday,
      recurrencePattern: w.recurrencePattern,
      scope: (w.shiftDefinitionId ? 'SHIFT' : 'CALENDAR') as 'SHIFT' | 'CALENDAR',
    };
  }

  function buildWorkingSlot(
    targetShiftId: string,
    opts: {
      winningRule: ResolvedShiftSlotResult['winningRule'];
      winningRuleSource: ResolvedShiftSlotResult['winningRuleSource'];
      winningRuleId: string;
      explanationPrefix: string;
      substituteShiftId?: string | null;
      holidayContext: ResolvedShiftSlotResult['applicableHoliday'];
      weeklyOffContext: ResolvedShiftSlotResult['applicableWeeklyOff'];
    },
  ): ResolvedShiftSlotResult {
    const origShift = input.shiftsById.get(targetShiftId) ?? null;
    const origRef = origShift ? toShiftSummaryRef(origShift) : null;
    const origHistRev = origShift ? findRevisionForDate(origShift.revisions, date) : null;

    if (!origShift || isEntityDeactivatedOnDate(origShift, date, origHistRev?.timezone ?? validTz)) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'UNSCHEDULED',
        winningRule: 'UNCONFIGURED',
        winningRuleSource: opts.winningRuleSource,
        winningRuleId: opts.winningRuleId,
        explanation: `${opts.explanationPrefix}: target shift is inactive on ${date} or missing.`,
        originalShift: origRef,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: opts.holidayContext,
        applicableWeeklyOff: opts.weeklyOffContext,
      };
    }

    const effectiveShift = opts.substituteShiftId
      ? (input.shiftsById.get(opts.substituteShiftId) ?? null)
      : origShift;
    const subRef = opts.substituteShiftId && effectiveShift ? toShiftSummaryRef(effectiveShift) : null;
    const effHistRev = effectiveShift ? findRevisionForDate(effectiveShift.revisions, date) : null;

    if (!effectiveShift || isEntityDeactivatedOnDate(effectiveShift, date, effHistRev?.timezone ?? validTz)) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'UNSCHEDULED',
        winningRule: 'UNCONFIGURED',
        winningRuleSource: opts.winningRuleSource,
        winningRuleId: opts.winningRuleId,
        explanation: `${opts.explanationPrefix}: substitute shift is inactive on ${date} or missing.`,
        originalShift: origRef,
        substituteShift: subRef,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: opts.holidayContext,
        applicableWeeklyOff: opts.weeklyOffContext,
      };
    }

    // Historical & future date resolution: use revision active asOf date, NEVER blindly currentRevision
    const rev = findRevisionForDate(effectiveShift.revisions, date);
    if (!rev) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'UNSCHEDULED',
        winningRule: 'UNCONFIGURED',
        winningRuleSource: opts.winningRuleSource,
        winningRuleId: opts.winningRuleId,
        explanation: `${opts.explanationPrefix}: no revision of shift "${effectiveShift.shiftCode}" applies on ${date}.`,
        originalShift: origRef,
        substituteShift: subRef,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: opts.holidayContext,
        applicableWeeklyOff: opts.weeklyOffContext,
      };
    }

    const resolvedWindow = resolveShiftWindowForProductionDate(rev, date);
    return {
      shiftDefinitionId: targetShiftId,
      isWorking: true,
      calendarStatus: 'WORKING',
      winningRule: opts.winningRule,
      winningRuleSource: opts.winningRuleSource,
      winningRuleId: opts.winningRuleId,
      explanation: opts.explanationPrefix,
      originalShift: origRef,
      substituteShift: subRef,
      applicableShiftRevision: rev,
      resolvedWindow,
      applicableHoliday: opts.holidayContext,
      applicableWeeklyOff: opts.weeklyOffContext,
    };
  }

  function resolveForShift(targetShiftId: string): ResolvedShiftSlotResult {
    const origShift = input.shiftsById.get(targetShiftId) ?? null;
    const origRef = origShift ? toShiftSummaryRef(origShift) : null;

    const shiftException =
      activeExceptionsOnDate.find((e) => e.targetShiftDefinitionId === targetShiftId) ?? null;
    const shiftHoliday =
      activeHolidaysOnDate.find((h) => h.shiftDefinitionId === targetShiftId) ?? null;
    const effectiveHoliday = shiftHoliday ?? calendarWideHoliday;
    const holidayContext = formatHolidayContext(effectiveHoliday);

    const shiftWeeklyOff =
      activeWeeklyOffsOnDate.find((w) => w.shiftDefinitionId === targetShiftId) ?? null;
    const effectiveWeeklyOff = shiftWeeklyOff ?? calendarWideWeeklyOff;
    const weeklyOffContext = formatWeeklyOffContext(effectiveWeeklyOff);

    // Precedence 1: Shift-specific exception
    if (shiftException) {
      if (shiftException.exceptionType === 'NON_WORKING_DAY_OVERRIDE') {
        return {
          shiftDefinitionId: targetShiftId,
          isWorking: false,
          calendarStatus: 'NON_WORKING',
          winningRule: 'SHIFT_EXCEPTION',
          winningRuleSource: 'shift_calendar_exceptions',
          winningRuleId: shiftException.id,
          explanation: `Shift non-working override: ${shiftException.reason}`,
          originalShift: origRef,
          substituteShift: null,
          applicableShiftRevision: null,
          resolvedWindow: null,
          applicableHoliday: holidayContext,
          applicableWeeklyOff: weeklyOffContext,
        };
      }
      if (shiftException.exceptionType === 'SHIFT_SUBSTITUTION') {
        const substituteId = shiftException.substituteShiftDefinitionId;
        const substituteConflictExc = substituteId
          ? activeExceptionsOnDate.find(
              (e) =>
                e.targetShiftDefinitionId === substituteId &&
                e.exceptionType === 'NON_WORKING_DAY_OVERRIDE',
            )
          : null;
        if (substituteConflictExc) {
          const subShiftObj = substituteId ? (input.shiftsById.get(substituteId) ?? null) : null;
          return {
            shiftDefinitionId: targetShiftId,
            isWorking: false,
            calendarStatus: 'NON_WORKING',
            winningRule: 'SHIFT_EXCEPTION',
            winningRuleSource: 'shift_calendar_exceptions',
            winningRuleId: substituteConflictExc.id,
            explanation: `Shift substitution blocked: substitute shift "${subShiftObj?.shiftCode ?? substituteId}" has an active NON_WORKING_DAY_OVERRIDE (${substituteConflictExc.reason}) on ${date}.`,
            originalShift: origRef,
            substituteShift: subShiftObj ? toShiftSummaryRef(subShiftObj) : null,
            applicableShiftRevision: null,
            resolvedWindow: null,
            applicableHoliday: holidayContext,
            applicableWeeklyOff: weeklyOffContext,
          };
        }
        return buildWorkingSlot(targetShiftId, {
          winningRule: 'SHIFT_EXCEPTION',
          winningRuleSource: 'shift_calendar_exceptions',
          winningRuleId: shiftException.id,
          explanationPrefix: `Shift substitution active: ${shiftException.reason}`,
          substituteShiftId: substituteId,
          holidayContext,
          weeklyOffContext,
        });
      }
      return buildWorkingSlot(targetShiftId, {
        winningRule: 'SHIFT_EXCEPTION',
        winningRuleSource: 'shift_calendar_exceptions',
        winningRuleId: shiftException.id,
        explanationPrefix: `Shift working exception (${shiftException.exceptionType}): ${shiftException.reason}`,
        holidayContext,
        weeklyOffContext,
      });
    }

    // Precedence 2: Calendar-wide exception
    if (calendarWideException) {
      if (calendarWideException.exceptionType === 'NON_WORKING_DAY_OVERRIDE') {
        return {
          shiftDefinitionId: targetShiftId,
          isWorking: false,
          calendarStatus: 'NON_WORKING',
          winningRule: 'CALENDAR_EXCEPTION',
          winningRuleSource: 'shift_calendar_exceptions',
          winningRuleId: calendarWideException.id,
          explanation: `Calendar non-working override: ${calendarWideException.reason}`,
          originalShift: origRef,
          substituteShift: null,
          applicableShiftRevision: null,
          resolvedWindow: null,
          applicableHoliday: holidayContext,
          applicableWeeklyOff: weeklyOffContext,
        };
      }
      return buildWorkingSlot(targetShiftId, {
        winningRule: 'CALENDAR_EXCEPTION',
        winningRuleSource: 'shift_calendar_exceptions',
        winningRuleId: calendarWideException.id,
        explanationPrefix: `Calendar working exception (${calendarWideException.exceptionType}): ${calendarWideException.reason}`,
        holidayContext,
        weeklyOffContext,
      });
    }

    // Precedence 3: Shift-specific holiday, then calendar-wide holiday
    if (shiftHoliday) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'NON_WORKING',
        winningRule: 'SHIFT_HOLIDAY',
        winningRuleSource: 'shift_calendar_holidays',
        winningRuleId: shiftHoliday.id,
        explanation: `Shift holiday (${shiftHoliday.holidayType}): ${shiftHoliday.holidayName}`,
        originalShift: origRef,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: formatHolidayContext(shiftHoliday),
        applicableWeeklyOff: weeklyOffContext,
      };
    }
    if (calendarWideHoliday) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'NON_WORKING',
        winningRule: 'CALENDAR_HOLIDAY',
        winningRuleSource: 'shift_calendar_holidays',
        winningRuleId: calendarWideHoliday.id,
        explanation: `Calendar holiday (${calendarWideHoliday.holidayType}): ${calendarWideHoliday.holidayName}`,
        originalShift: origRef,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: formatHolidayContext(calendarWideHoliday),
        applicableWeeklyOff: weeklyOffContext,
      };
    }

    // Precedence 4: Shift-specific weekly off, then calendar-wide weekly off
    if (shiftWeeklyOff) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'NON_WORKING',
        winningRule: 'SHIFT_WEEKLY_OFF',
        winningRuleSource: 'shift_calendar_weekly_off_rules',
        winningRuleId: shiftWeeklyOff.id,
        explanation: `Shift weekly off (ISO weekday ${isoWeekday}): ${shiftWeeklyOff.reason}`,
        originalShift: origRef,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: null,
        applicableWeeklyOff: formatWeeklyOffContext(shiftWeeklyOff),
      };
    }
    if (calendarWideWeeklyOff) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'NON_WORKING',
        winningRule: 'CALENDAR_WEEKLY_OFF',
        winningRuleSource: 'shift_calendar_weekly_off_rules',
        winningRuleId: calendarWideWeeklyOff.id,
        explanation: `Calendar weekly off (ISO weekday ${isoWeekday}): ${calendarWideWeeklyOff.reason}`,
        originalShift: origRef,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: null,
        applicableWeeklyOff: formatWeeklyOffContext(calendarWideWeeklyOff),
      };
    }

    // Precedence 5: Normal working-day baseline via shift_calendar_shift_schedules
    const matchingSchedule =
      activeSchedulesOnDate.find((s) => s.shiftDefinitionId === targetShiftId) ?? null;

    if (!matchingSchedule) {
      return {
        shiftDefinitionId: targetShiftId,
        isWorking: false,
        calendarStatus: 'UNSCHEDULED',
        winningRule: 'UNCONFIGURED',
        winningRuleSource: null,
        winningRuleId: null,
        explanation: `Shift is not scheduled on calendar "${input.calendar.calendarCode}" for ${date}.`,
        originalShift: origRef,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        applicableHoliday: null,
        applicableWeeklyOff: null,
      };
    }

    return buildWorkingSlot(targetShiftId, {
      winningRule: 'WORKING_DAY',
      winningRuleSource: 'shift_calendar_shift_schedules',
      winningRuleId: matchingSchedule.id,
      explanationPrefix: `Normal scheduled working day for shift on ${date}.`,
      holidayContext: null,
      weeklyOffContext: null,
    });
  }

  // Case A: Caller requested a specific shift
  if (input.shiftId) {
    const slot = resolveForShift(input.shiftId);
    return {
      calendarId: input.calendar.id,
      calendarCode: input.calendar.calendarCode,
      calendarName: input.calendar.calendarName,
      timezone: validTz,
      productionDate: date,
      isoWeekday,
      calendarStatus: slot.calendarStatus,
      isWorking: slot.isWorking,
      winningRule: slot.winningRule,
      winningRuleSource: slot.winningRuleSource,
      winningRuleId: slot.winningRuleId,
      explanation: slot.explanation,
      applicableHoliday: slot.applicableHoliday,
      applicableWeeklyOff: slot.applicableWeeklyOff,
      originalShift: slot.originalShift,
      substituteShift: slot.substituteShift,
      applicableShiftRevision: slot.applicableShiftRevision,
      resolvedWindow: slot.resolvedWindow,
      shifts: [slot],
    };
  }

  // Case B: Whole-day resolution across all candidate shifts configured for this calendar/date
  const candidateIdsSet = new Set<string>();
  for (const sched of activeSchedulesOnDate) {
    candidateIdsSet.add(sched.shiftDefinitionId);
  }
  for (const exc of activeExceptionsOnDate) {
    if (exc.targetShiftDefinitionId) {
      candidateIdsSet.add(exc.targetShiftDefinitionId);
    }
  }
  for (const hol of activeHolidaysOnDate) {
    if (hol.shiftDefinitionId) {
      candidateIdsSet.add(hol.shiftDefinitionId);
    }
  }

  const candidateIds = [...candidateIdsSet].sort((a, b) => {
    const sa = input.shiftsById.get(a)?.shiftCode ?? a;
    const sb = input.shiftsById.get(b)?.shiftCode ?? b;
    return sa.localeCompare(sb);
  });

  if (candidateIds.length === 0) {
    // Evaluate day-level calendar rules cleanly without inventing shifts
    if (calendarWideException && calendarWideException.exceptionType === 'NON_WORKING_DAY_OVERRIDE') {
      return {
        calendarId: input.calendar.id,
        calendarCode: input.calendar.calendarCode,
        calendarName: input.calendar.calendarName,
        timezone: validTz,
        productionDate: date,
        isoWeekday,
        calendarStatus: 'NON_WORKING',
        isWorking: false,
        winningRule: 'CALENDAR_EXCEPTION',
        winningRuleSource: 'shift_calendar_exceptions',
        winningRuleId: calendarWideException.id,
        explanation: `Calendar non-working override: ${calendarWideException.reason}`,
        applicableHoliday: formatHolidayContext(calendarWideHoliday),
        applicableWeeklyOff: formatWeeklyOffContext(calendarWideWeeklyOff),
        originalShift: null,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        shifts: [],
      };
    }

    const calWorkingOverride =
      calendarWideException &&
      (calendarWideException.exceptionType === 'WORKING_DAY_OVERRIDE' ||
        calendarWideException.exceptionType === 'SPECIAL_OPERATING_DAY');

    if (!calWorkingOverride && calendarWideHoliday) {
      return {
        calendarId: input.calendar.id,
        calendarCode: input.calendar.calendarCode,
        calendarName: input.calendar.calendarName,
        timezone: validTz,
        productionDate: date,
        isoWeekday,
        calendarStatus: 'NON_WORKING',
        isWorking: false,
        winningRule: 'CALENDAR_HOLIDAY',
        winningRuleSource: 'shift_calendar_holidays',
        winningRuleId: calendarWideHoliday.id,
        explanation: `Calendar holiday (${calendarWideHoliday.holidayType}): ${calendarWideHoliday.holidayName}`,
        applicableHoliday: formatHolidayContext(calendarWideHoliday),
        applicableWeeklyOff: formatWeeklyOffContext(calendarWideWeeklyOff),
        originalShift: null,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        shifts: [],
      };
    }

    if (!calWorkingOverride && calendarWideWeeklyOff) {
      return {
        calendarId: input.calendar.id,
        calendarCode: input.calendar.calendarCode,
        calendarName: input.calendar.calendarName,
        timezone: validTz,
        productionDate: date,
        isoWeekday,
        calendarStatus: 'NON_WORKING',
        isWorking: false,
        winningRule: 'CALENDAR_WEEKLY_OFF',
        winningRuleSource: 'shift_calendar_weekly_off_rules',
        winningRuleId: calendarWideWeeklyOff.id,
        explanation: `Calendar weekly off (ISO weekday ${isoWeekday}): ${calendarWideWeeklyOff.reason}`,
        applicableHoliday: formatHolidayContext(calendarWideHoliday),
        applicableWeeklyOff: formatWeeklyOffContext(calendarWideWeeklyOff),
        originalShift: null,
        substituteShift: null,
        applicableShiftRevision: null,
        resolvedWindow: null,
        shifts: [],
      };
    }

    return {
      calendarId: input.calendar.id,
      calendarCode: input.calendar.calendarCode,
      calendarName: input.calendar.calendarName,
      timezone: validTz,
      productionDate: date,
      isoWeekday,
      calendarStatus: 'UNSCHEDULED',
      isWorking: false,
      winningRule: 'UNCONFIGURED',
      winningRuleSource: calWorkingOverride ? 'shift_calendar_exceptions' : null,
      winningRuleId: calWorkingOverride ? calendarWideException!.id : null,
      explanation: `No operating shifts are scheduled on calendar "${input.calendar.calendarCode}" for ${date}.`,
      applicableHoliday: formatHolidayContext(calendarWideHoliday),
      applicableWeeklyOff: formatWeeklyOffContext(calendarWideWeeklyOff),
      originalShift: null,
      substituteShift: null,
      applicableShiftRevision: null,
      resolvedWindow: null,
      shifts: [],
    };
  }

  const rawSlots = candidateIds.map(resolveForShift);

  // Deduplicate active working slots that converge on the same effective shift (e.g. SHIFT_SUBSTITUTION
  // targeting an already-scheduled shift or multiple substitutions converging onto one shift).
  const slotsByEffectiveShift = new Map<string, ResolvedShiftSlotResult[]>();
  for (const s of rawSlots) {
    if (!s.isWorking) continue;
    const effShiftId = s.substituteShift?.shiftDefinitionId ?? s.shiftDefinitionId;
    const group = slotsByEffectiveShift.get(effShiftId) ?? [];
    group.push(s);
    slotsByEffectiveShift.set(effShiftId, group);
  }

  const suppressedSlotIds = new Map<string, { winnerCode: string }>();
  for (const group of slotsByEffectiveShift.values()) {
    if (group.length <= 1) continue;
    // Prefer direct non-substituted slot if scheduled & working; otherwise lexically first shift code
    const sorted = [...group].sort((a, b) => {
      const aDirect = a.substituteShift === null ? 0 : 1;
      const bDirect = b.substituteShift === null ? 0 : 1;
      if (aDirect !== bDirect) return aDirect - bDirect;
      const aCode = a.originalShift?.shiftCode ?? a.shiftDefinitionId;
      const bCode = b.originalShift?.shiftCode ?? b.shiftDefinitionId;
      return aCode.localeCompare(bCode);
    });
    const winner = sorted[0]!;
    const winnerCode =
      winner.substituteShift?.shiftCode ?? winner.originalShift?.shiftCode ?? winner.shiftDefinitionId;
    for (let i = 1; i < sorted.length; i++) {
      suppressedSlotIds.set(sorted[i]!.shiftDefinitionId, { winnerCode });
    }
  }

  const slots = rawSlots.map((slot) => {
    const sup = suppressedSlotIds.get(slot.shiftDefinitionId);
    if (!sup) return slot;
    return {
      ...slot,
      isWorking: false,
      calendarStatus: 'NON_WORKING' as const,
      applicableShiftRevision: null,
      resolvedWindow: null,
      explanation: `${slot.explanation} (consolidated into active shift ${sup.winnerCode} to prevent duplicate working slot)`,
    };
  });

  const workingSlots = slots.filter((s) => s.isWorking);
  const primarySlot = workingSlots[0] ?? slots[0]!;

  return {
    calendarId: input.calendar.id,
    calendarCode: input.calendar.calendarCode,
    calendarName: input.calendar.calendarName,
    timezone: validTz,
    productionDate: date,
    isoWeekday,
    calendarStatus: workingSlots.length > 0 ? 'WORKING' : primarySlot.calendarStatus,
    isWorking: workingSlots.length > 0,
    winningRule: primarySlot.winningRule,
    winningRuleSource: primarySlot.winningRuleSource,
    winningRuleId: primarySlot.winningRuleId,
    explanation:
      workingSlots.length > 0
        ? `${workingSlots.length} of ${slots.length} shift(s) working on ${date} (${primarySlot.explanation})`
        : primarySlot.explanation,
    applicableHoliday: formatHolidayContext(calendarWideHoliday) ?? primarySlot.applicableHoliday,
    applicableWeeklyOff:
      formatWeeklyOffContext(calendarWideWeeklyOff) ?? primarySlot.applicableWeeklyOff,
    originalShift: primarySlot.originalShift,
    substituteShift: primarySlot.substituteShift,
    applicableShiftRevision: primarySlot.applicableShiftRevision,
    resolvedWindow: primarySlot.resolvedWindow,
    shifts: slots,
  };
}
