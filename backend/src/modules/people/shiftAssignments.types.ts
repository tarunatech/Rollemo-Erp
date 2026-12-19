import type { EmploymentStatus } from '../admin/employee.repository.js';
import type {
  CalendarDayStatus,
  CalendarWinningRule,
  CalendarWinningRuleSource,
  ShiftSummaryRef,
} from './shiftCalendars.types.js';
import type { ShiftRevisionRecord } from './shifts.types.js';

export const EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES = ['ACTIVE', 'CLOSED', 'CANCELLED'] as const;
export type EmployeeShiftAssignmentStatus = (typeof EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES)[number];

export interface EmployeeSummaryRef {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  employmentStatus: EmploymentStatus;
  isActive: boolean;
}

export interface CalendarSummaryRef {
  id: string;
  calendarCode: string;
  calendarName: string;
  timezone: string;
  isActive: boolean;
}

export interface EmployeeShiftAssignmentRecord {
  id: string;
  employeeId: string;
  shiftDefinitionId: string;
  calendarId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: EmployeeShiftAssignmentStatus;
  assignmentReason: string;
  notes: string | null;
  closedAt: Date | null;
  closedBy: string | null;
  closeReason: string | null;
  supersededByAssignmentId: string | null;
  cancelledAt: Date | null;
  cancelledBy: string | null;
  cancellationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: Date;
  updatedAt: Date;
  employee: EmployeeSummaryRef;
  shift: ShiftSummaryRef;
  calendar: CalendarSummaryRef;
}

export type ResolvedAssignmentStatus =
  | 'ASSIGNED_WORKING'
  | 'ASSIGNED_NON_WORKING_CALENDAR'
  | 'ASSIGNED_UNSCHEDULED'
  | 'UNASSIGNED';

export interface EmployeeShiftAssignmentDateResolution {
  productionDate: string;
  employee: EmployeeSummaryRef;
  assignmentId: string | null;
  assignmentStatus: ResolvedAssignmentStatus;
  assignmentRecordStatus: EmployeeShiftAssignmentStatus | null;
  calendarId: string | null;
  calendarCode: string | null;
  calendarName: string | null;
  timezone: string | null;
  shiftDefinition: ShiftSummaryRef | null;
  originalShift: ShiftSummaryRef | null;
  substituteShift: ShiftSummaryRef | null;
  applicableShiftRevision: ShiftRevisionRecord | null;
  startsAtUtc: Date | null;
  endsAtUtc: Date | null;
  endLocalDate: string | null;
  calendarWorkingStatus: CalendarDayStatus | 'UNASSIGNED';
  isWorking: boolean;
  winningCalendarRule: CalendarWinningRule | 'UNASSIGNED';
  winningRuleSource: CalendarWinningRuleSource | 'employee_shift_assignments' | null;
  winningRuleId: string | null;
  explanation: string;
  applicableHoliday: {
    id: string;
    holidayName: string;
    holidayType: string;
    scope: 'CALENDAR' | 'SHIFT';
  } | null;
  applicableWeeklyOff: {
    id: string;
    isoWeekday: number;
    recurrencePattern: string;
    scope: 'CALENDAR' | 'SHIFT';
  } | null;
}

export interface BulkShiftAssignmentResult {
  createdCount: number;
  items: EmployeeShiftAssignmentRecord[];
  warnings: Array<{ employeeId: string; employeeCode: string; message: string }>;
}
