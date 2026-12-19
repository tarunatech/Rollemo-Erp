import type { EmployeeProfile, EmploymentStatus } from '@/modules/admin/types/admin.types';

export type { EmployeeProfile, EmploymentStatus };

export const EMPLOYMENT_STATUS_VALUES: readonly EmploymentStatus[] = [
  'ACTIVE',
  'INACTIVE',
  'ON_LEAVE',
  'TERMINATED',
] as const;

export interface PeopleEmployeesListQuery {
  page?: number;
  limit?: number;
  search?: string;
  department?: string;
  employmentStatus?: EmploymentStatus;
  linkedOnly?: boolean;
}

export interface OperationalEmployeeSummary {
  id: string;
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation: string | null;
  department: string | null;
  employmentStatus: EmploymentStatus;
  isActive: boolean;
}

export interface OperationalEmployeesListQuery {
  page?: number;
  limit?: number;
  search?: string;
  department?: string;
}

export interface CreatePeopleEmployeeInput {
  employeeCode: string;
  firstName: string;
  lastName: string;
  designation?: string | null;
  department?: string | null;
  phone?: string | null;
  email?: string | null;
  employmentStatus: EmploymentStatus;
  joinedAt?: string | null;
  userId?: string | null;
}

export type UpdatePeopleEmployeeInput = Partial<CreatePeopleEmployeeInput>;

// ── Shifts & Breaks ──────────────────────────────────────────────────────────
export const SHIFT_CATEGORIES = ['GENERAL', 'MORNING', 'EVENING', 'CUSTOM'] as const;
export type ShiftCategory = (typeof SHIFT_CATEGORIES)[number];

export interface ShiftBreakInterval {
  id: string;
  shiftRevisionId: string;
  breakName: string;
  startTime: string;
  endTime: string;
  startOffsetMinutes: number;
  endOffsetMinutes: number;
  durationMinutes: number;
  isPaid: boolean;
  displayOrder: number;
  createdAt: string;
}

export interface ShiftRevision {
  id: string;
  shiftDefinitionId: string;
  revisionNumber: number;
  status: 'ACTIVE' | 'SUPERSEDED';
  startTime: string;
  endTime: string;
  isOvernight: boolean;
  timezone: string;
  productionDateAnchor: 'SHIFT_START_DATE';
  grossDurationMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingMinutes: number;
  effectiveFrom: string;
  effectiveTo: string | null;
  changeReason: string | null;
  supersededAt: string | null;
  supersededBy: string | null;
  createdBy: string | null;
  createdAt: string;
  breaks: ShiftBreakInterval[];
}

export interface ShiftDefinition {
  id: string;
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  description: string | null;
  currentRevisionId: string | null;
  isActive: boolean;
  deactivatedEffectiveDate?: string | null;
  deactivatedAt: string | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdBy: string | null;
  updatedBy: string | null;
  createdAt: string;
  updatedAt: string;
  currentRevision: ShiftRevision | null;
}

export interface ShiftBreakInput {
  breakName: string;
  startTime: string;
  endTime: string;
  isPaid: boolean;
  displayOrder?: number;
}

export interface CreateShiftInput {
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  description?: string | null;
  startTime: string;
  endTime: string;
  timezone?: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  breaks: ShiftBreakInput[];
  changeReason?: string | null;
}

export interface UpdateShiftInput {
  shiftName?: string;
  category?: ShiftCategory;
  description?: string | null;
  startTime?: string;
  endTime?: string;
  timezone?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  breaks?: ShiftBreakInput[];
  changeReason?: string | null;
  expectedRevisionNumber?: number;
}

export interface ListShiftsQuery {
  page?: number;
  limit?: number;
  search?: string;
  category?: ShiftCategory;
  isActive?: boolean;
  isOvernight?: boolean;
  asOfDate?: string;
}

// ── Shift Calendars, Weekly Offs, Holidays & Exceptions ──────────────────────
export const SHIFT_HOLIDAY_TYPES = ['PUBLIC_HOLIDAY', 'PLANT_HOLIDAY'] as const;
export type ShiftHolidayType = (typeof SHIFT_HOLIDAY_TYPES)[number];

export const SHIFT_CALENDAR_EXCEPTION_TYPES = [
  'WORKING_DAY_OVERRIDE',
  'NON_WORKING_DAY_OVERRIDE',
  'SHIFT_SUBSTITUTION',
  'SPECIAL_OPERATING_DAY',
] as const;
export type ShiftCalendarExceptionType = (typeof SHIFT_CALENDAR_EXCEPTION_TYPES)[number];

export interface ShiftSummaryRef {
  shiftDefinitionId: string;
  shiftCode: string;
  shiftName: string;
  category: ShiftCategory;
  isActive: boolean;
}

export interface ShiftCalendar {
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
  deactivatedAt: string | null;
  deactivatedBy: string | null;
  deactivationReason: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface WeeklyOffRule {
  id: string;
  calendarId: string;
  shiftDefinitionId: string | null;
  shift?: ShiftSummaryRef | null;
  isoWeekday: number;
  recurrencePattern: 'EVERY_WEEK';
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  isActive: boolean;
  closeReason: string | null;
}

export interface ShiftCalendarSchedule {
  id: string;
  calendarId: string;
  shiftDefinitionId: string;
  shift?: ShiftSummaryRef | null;
  isoWeekday: number | null;
  effectiveFrom: string;
  effectiveTo: string | null;
  reason: string;
  isActive: boolean;
  closeReason: string | null;
}

export interface ShiftCalendarHoliday {
  id: string;
  calendarId: string;
  holidayDate: string;
  holidayName: string;
  description: string | null;
  holidayType: ShiftHolidayType;
  shiftDefinitionId: string | null;
  shift?: ShiftSummaryRef | null;
  isActive: boolean;
  cancellationReason: string | null;
}

export interface ShiftCalendarException {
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
  revocationReason: string | null;
}

export interface ShiftCalendarDetail extends ShiftCalendar {
  weeklyOffRules: WeeklyOffRule[];
  shiftSchedules: ShiftCalendarSchedule[];
  holidays: ShiftCalendarHoliday[];
  exceptions: ShiftCalendarException[];
}

export interface ResolvedShiftWindow {
  productionDate: string;
  endLocalDate: string;
  productionDateAnchor: 'SHIFT_START_DATE';
  timezone: string;
  isOvernight: boolean;
  startsAtUtc: string;
  endsAtUtc: string;
  nominalGrossMinutes: number;
  elapsedUtcMinutes: number;
  paidBreakMinutes: number;
  unpaidBreakMinutes: number;
  netWorkingMinutes: number;
}

export interface CalendarDateResolutionDay {
  calendarId: string;
  calendarCode: string;
  calendarName: string;
  timezone: string;
  productionDate: string;
  isoWeekday: number;
  calendarStatus: 'WORKING' | 'NON_WORKING' | 'UNSCHEDULED' | 'CALENDAR_INACTIVE' | 'OUT_OF_EFFECTIVE_RANGE';
  isWorking: boolean;
  winningRule: string;
  winningRuleSource: string | null;
  explanation: string;
  originalShift: ShiftSummaryRef | null;
  substituteShift: ShiftSummaryRef | null;
  applicableShiftRevision: ShiftRevision | null;
  resolvedWindow: ResolvedShiftWindow | null;
  shifts: Array<{
    shiftDefinitionId: string;
    isWorking: boolean;
    calendarStatus: string;
    winningRule: string;
    explanation: string;
    originalShift: ShiftSummaryRef | null;
    substituteShift: ShiftSummaryRef | null;
    applicableShiftRevision: ShiftRevision | null;
    resolvedWindow: ResolvedShiftWindow | null;
  }>;
}

export interface CalendarResolveResponse {
  calendarId: string;
  calendarCode: string;
  calendarName: string;
  timezone: string;
  from: string;
  to: string;
  days: CalendarDateResolutionDay[];
}

// ── Employee Shift Assignments ───────────────────────────────────────────────
export const EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES = ['ACTIVE', 'CLOSED', 'CANCELLED'] as const;
export type EmployeeShiftAssignmentStatus = (typeof EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES)[number];

export interface EmployeeShiftAssignment {
  id: string;
  employeeId: string;
  shiftDefinitionId: string;
  calendarId: string;
  effectiveFrom: string;
  effectiveTo: string | null;
  status: EmployeeShiftAssignmentStatus;
  assignmentReason: string;
  notes: string | null;
  closeReason: string | null;
  supersededByAssignmentId: string | null;
  cancellationReason: string | null;
  createdAt: string;
  updatedAt: string;
  employee: OperationalEmployeeSummary;
  shift: ShiftSummaryRef;
  calendar: {
    id: string;
    calendarCode: string;
    calendarName: string;
    timezone: string;
    isActive: boolean;
  };
}

export interface ResolvedAssignmentDay {
  productionDate: string;
  employee: OperationalEmployeeSummary;
  assignmentId: string | null;
  assignmentStatus: 'ASSIGNED_WORKING' | 'ASSIGNED_NON_WORKING_CALENDAR' | 'ASSIGNED_UNSCHEDULED' | 'UNASSIGNED';
  assignmentRecordStatus: EmployeeShiftAssignmentStatus | null;
  calendarCode: string | null;
  timezone: string | null;
  shiftDefinition: ShiftSummaryRef | null;
  originalShift: ShiftSummaryRef | null;
  substituteShift: ShiftSummaryRef | null;
  applicableShiftRevision: ShiftRevision | null;
  startsAtUtc: string | null;
  endsAtUtc: string | null;
  endLocalDate: string | null;
  calendarWorkingStatus: string;
  isWorking: boolean;
  winningCalendarRule: string;
  explanation: string;
}

// ── Skill Matrix & Verification ──────────────────────────────────────────────
export const EMPLOYEE_SKILL_STATUSES = [
  'DRAFT',
  'PENDING_VERIFICATION',
  'VERIFIED',
  'REJECTED',
  'EXPIRED',
  'REVOKED',
  'SUPERSEDED',
] as const;
export type EmployeeSkillStatus = (typeof EMPLOYEE_SKILL_STATUSES)[number];

export const EMPLOYEE_SKILL_DOCUMENT_KINDS = [
  'CERTIFICATE',
  'TRAINING_RECORD',
  'ASSESSMENT_EVIDENCE',
  'VERIFICATION_EVIDENCE',
] as const;
export type EmployeeSkillDocumentKind = (typeof EMPLOYEE_SKILL_DOCUMENT_KINDS)[number];

export interface SkillCategory {
  id: string;
  categoryCode: string;
  categoryName: string;
  description: string | null;
  displayOrder: number;
  isActive: boolean;
}

export interface SkillProficiencyLevel {
  id: string;
  scaleId: string;
  levelRank: number;
  levelCode: string;
  levelName: string;
  description: string | null;
  isActive: boolean;
}

export interface SkillProficiencyScale {
  id: string;
  scaleCode: string;
  scaleName: string;
  description: string | null;
  isDefault: boolean;
  isActive: boolean;
  levels: SkillProficiencyLevel[];
}

export interface SkillDefinition {
  id: string;
  categoryId: string;
  proficiencyScaleId: string;
  skillCode: string;
  skillName: string;
  description: string | null;
  requiresVerification: boolean;
  requiresExpiry: boolean;
  defaultValidityDays: number | null;
  requiresEvidence: boolean;
  isActive: boolean;
  category: { id: string; categoryCode: string; categoryName: string };
  proficiencyScale: {
    id: string;
    scaleCode: string;
    scaleName: string;
    levels: SkillProficiencyLevel[];
  };
}

export interface EmployeeSkillDocument {
  id: string;
  employeeSkillId: string;
  documentId: string;
  documentKind: EmployeeSkillDocumentKind;
  remarks: string | null;
  createdAt: string;
  fileName: string;
  mimeType: string;
  fileSizeBytes: number;
  sha256Checksum: string;
}

export interface EmployeeSkillRecord {
  id: string;
  employeeId: string;
  skillId: string;
  proficiencyLevelId: string;
  assessmentDate: string;
  expiryDate: string | null;
  status: EmployeeSkillStatus;
  effectiveStatus: EmployeeSkillStatus;
  isCurrentlyVerified: boolean;
  isExpired: boolean;
  daysUntilExpiry: number | null;
  competencyNotes: string | null;
  submittedBy: string | null;
  submittedAt: string | null;
  submissionNotes: string | null;
  verifiedBy: string | null;
  verifiedAt: string | null;
  verificationReason: string | null;
  rejectedBy: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  revokedBy: string | null;
  revokedAt: string | null;
  revocationReason: string | null;
  supersedesRecordId: string | null;
  createdBy: string | null;
  employee: OperationalEmployeeSummary;
  skill: {
    id: string;
    skillCode: string;
    skillName: string;
    categoryId: string;
    categoryCode: string;
    categoryName: string;
    requiresVerification: boolean;
    requiresExpiry: boolean;
    requiresEvidence: boolean;
    isActive: boolean;
  };
  proficiencyLevel: SkillProficiencyLevel;
  documents: EmployeeSkillDocument[];
}

export interface SkillMatrixResponse {
  referenceDate: string;
  summary: {
    totalEmployeesEvaluated: number;
    totalSkillsEvaluated: number;
    verifiedCount: number;
    pendingVerificationCount: number;
    draftCount: number;
    expiredCount: number;
    expiringWithin30DaysCount: number;
  };
  proficiencyDistribution: Array<{
    levelId: string;
    levelCode: string;
    levelName: string;
    levelRank: number;
    scaleCode: string;
    totalCount: number;
    verifiedCount: number;
  }>;
  departmentBreakdown: Array<{
    department: string;
    employeeCount: number;
    verifiedCount: number;
    pendingCount: number;
    expiredCount: number;
  }>;
  rows: Array<{
    employee: OperationalEmployeeSummary;
    skills: Record<
      string,
      {
        recordId: string;
        proficiencyLevelCode: string;
        proficiencyLevelName: string;
        levelRank: number;
        status: EmployeeSkillStatus;
        effectiveStatus: EmployeeSkillStatus;
        isCurrentlyVerified: boolean;
        expiryDate: string | null;
        daysUntilExpiry: number | null;
      } | null
    >;
  }>;
  columns: Array<{
    id: string;
    skillCode: string;
    skillName: string;
    categoryName: string;
    requiresVerification: boolean;
    requiresExpiry: boolean;
  }>;
}

export interface MissingSkillReportEntry {
  employee: OperationalEmployeeSummary;
  missingSkills: Array<{
    skillId: string;
    skillCode: string;
    skillName: string;
    categoryName: string;
    currentStatus: EmployeeSkillStatus | 'NOT_RECORDED';
  }>;
}
