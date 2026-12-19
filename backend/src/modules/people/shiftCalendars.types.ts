import type { AuthenticatedUser } from '../../types/api.types.js';
import type {
  ResolvedShiftWindow,
  ShiftCategory,
  ShiftRevisionRecord,
} from './shifts.types.js';

export const SHIFT_WEEKLY_OFF_RECURRENCES = ['EVERY_WEEK'] as const;
export type ShiftWeeklyOffRecurrence = (typeof SHIFT_WEEKLY_OFF_RECURRENCES)[number];

export const SHIFT_HOLIDAY_TYPES = ['PUBLIC_HOLIDAY', 'PLANT_HOLIDAY'] as const;
export type ShiftHolidayType = (typeof SHIFT_HOLIDAY_TYPES)[number];

export const SHIFT_CALENDAR_EXCEPTION_TYPES = [
  'WORKING_DAY_OVERRIDE',
  'NON_WORKING_DAY_OVERRIDE',
  'SHIFT_SUBSTITUTION',
  'SPECIAL_OPERATING_DAY',
] as const;
export type ShiftCalendarExceptionType = (typeof SHIFT_CALENDAR_EXCEPTION_TYPES)[number];

export interface ShiftCalendarActorContext {
  userId: string;
  authenticatedUser?: AuthenticatedUser;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export interface ShiftSummaryRef {
  shiftDefinitionId: string;
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  isActive: boolean;
}

export interface ShiftCalendarRecord {
  id: string;
  calendarCode: string;
  calendarName: string;
  description: string | null;
  isDefault: boolean;
  timezone: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  isActive: boolean;
  deactivatedEffectiveDate?: string | null;
  deactivatedAt: Date | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface WeeklyOffRuleRecord {
  id: string;
  calendarId: string;
  shiftDefinitionId: string | null;
  shift?: ShiftSummaryRef | null;
  isoWeekday: number;
  recurrencePattern: ShiftWeeklyOffRecurrence;
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  isActive: boolean;
  closedAt: Date | null;
  closedBy: string | null;
  closeReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShiftCalendarScheduleRecord {
  id: string;
  calendarId: string;
  shiftDefinitionId: string;
  shift?: ShiftSummaryRef | null;
  isoWeekday: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  isActive: boolean;
  closedAt: Date | null;
  closedBy: string | null;
  closeReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShiftCalendarHolidayRecord {
  id: string;
  calendarId: string;
  holidayDate: string;
  holidayName: string;
  description: string | null;
  holidayType: ShiftHolidayType;
  shiftDefinitionId: string | null;
  shift?: ShiftSummaryRef | null;
  isActive: boolean;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShiftCalendarExceptionRecord {
  id: string;
  calendarId: string;
  exceptionDate: string;
  exceptionType: ShiftCalendarExceptionType;
  targetShiftDefinitionId: string | null;
  targetShift?: ShiftSummaryRef | null;
  substituteShiftDefinitionId: string | null;
  substituteShift?: ShiftSummaryRef | null;
  reason: string;
  isActive: boolean;
  revokedAt: Date | null;
  revokedBy: string | null;
  revocationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface ShiftCalendarDetail extends ShiftCalendarRecord {
  weeklyOffRules: WeeklyOffRuleRecord[];
  shiftSchedules: ShiftCalendarScheduleRecord[];
  holidays: ShiftCalendarHolidayRecord[];
  exceptions: ShiftCalendarExceptionRecord[];
}

export type CalendarDayStatus =
  | 'WORKING'
  | 'NON_WORKING'
  | 'UNSCHEDULED'
  | 'CALENDAR_INACTIVE'
  | 'OUT_OF_EFFECTIVE_RANGE';

export type CalendarWinningRule =
  | 'SHIFT_EXCEPTION'
  | 'CALENDAR_EXCEPTION'
  | 'SHIFT_HOLIDAY'
  | 'CALENDAR_HOLIDAY'
  | 'SHIFT_WEEKLY_OFF'
  | 'CALENDAR_WEEKLY_OFF'
  | 'WORKING_DAY'
  | 'CALENDAR_UNAVAILABLE'
  | 'UNCONFIGURED';

export type CalendarWinningRuleSource =
  | 'shift_calendar_exceptions'
  | 'shift_calendar_holidays'
  | 'shift_calendar_weekly_off_rules'
  | 'shift_calendar_shift_schedules'
  | 'shift_calendars'
  | null;

export interface ShiftWithRevisionsForResolution {
  id: string;
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  isActive: boolean;
  deactivatedEffectiveDate?: string | null;
  deactivatedAt: Date | null;
  revisions: ShiftRevisionRecord[];
}

export interface ResolvedShiftSlotResult {
  shiftDefinitionId: string;
  isWorking: boolean;
  calendarStatus: CalendarDayStatus;
  winningRule: CalendarWinningRule;
  winningRuleSource: CalendarWinningRuleSource;
  winningRuleId: string | null;
  explanation: string;
  originalShift: ShiftSummaryRef | null;
  substituteShift: ShiftSummaryRef | null;
  applicableShiftRevision: ShiftRevisionRecord | null;
  resolvedWindow: ResolvedShiftWindow | null;
  applicableHoliday: {
    id: string;
    holidayName: string;
    holidayType: ShiftHolidayType;
    scope: 'CALENDAR' | 'SHIFT';
  } | null;
  applicableWeeklyOff: {
    id: string;
    isoWeekday: number;
    recurrencePattern: ShiftWeeklyOffRecurrence;
    scope: 'CALENDAR' | 'SHIFT';
  } | null;
}

export interface CalendarDateResolutionResult {
  calendarId: string;
  calendarCode: string;
  calendarName: string;
  timezone: string;
  productionDate: string;
  isoWeekday: number;
  calendarStatus: CalendarDayStatus;
  isWorking: boolean;
  winningRule: CalendarWinningRule;
  winningRuleSource: CalendarWinningRuleSource;
  winningRuleId: string | null;
  explanation: string;
  applicableHoliday: {
    id: string;
    holidayName: string;
    holidayType: ShiftHolidayType;
    scope: 'CALENDAR' | 'SHIFT';
  } | null;
  applicableWeeklyOff: {
    id: string;
    isoWeekday: number;
    recurrencePattern: ShiftWeeklyOffRecurrence;
    scope: 'CALENDAR' | 'SHIFT';
  } | null;
  originalShift: ShiftSummaryRef | null;
  substituteShift: ShiftSummaryRef | null;
  applicableShiftRevision: ShiftRevisionRecord | null;
  resolvedWindow: ResolvedShiftWindow | null;
  shifts: ResolvedShiftSlotResult[];
}
