import type { AxiosHeaders } from 'axios';
import {
  apiClient,
  apiGet,
  apiGetPaginated,
  apiPatch,
  apiPost,
  type PaginatedResult,
} from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { ApiSuccessResponse } from '@/types/api.types';

function triggerBlobDownload(blob: Blob, fileName: string) {
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.URL.revokeObjectURL(url);
}
import type {
  CalendarResolveResponse,
  CreatePeopleEmployeeInput,
  CreateShiftInput,
  EmployeeProfile,
  EmployeeShiftAssignment,
  EmployeeSkillDocument,
  EmployeeSkillDocumentKind,
  EmployeeSkillRecord,
  ListShiftsQuery,
  MissingSkillReportEntry,
  OperationalEmployeeSummary,
  OperationalEmployeesListQuery,
  PeopleEmployeesListQuery,
  ResolvedAssignmentDay,
  ShiftCalendar,
  ShiftCalendarDetail,
  ShiftCalendarException,
  ShiftCalendarExceptionType,
  ShiftCalendarHoliday,
  ShiftCalendarSchedule,
  ShiftDefinition,
  ShiftHolidayType,
  ShiftRevision,
  SkillCategory,
  SkillDefinition,
  SkillMatrixResponse,
  SkillProficiencyScale,
  UpdatePeopleEmployeeInput,
  UpdateShiftInput,
  WeeklyOffRule,
} from '../types/people.types';

function cleanEmployeeListParams(query?: PeopleEmployeesListQuery): Record<string, unknown> | undefined {
  if (!query) return undefined;
  const params: Record<string, unknown> = {};
  if (query.page !== undefined) params.page = query.page;
  if (query.limit !== undefined) params.limit = query.limit;
  if (query.search?.trim()) params.search = query.search.trim();
  if (query.department?.trim()) params.department = query.department.trim();
  if (query.employmentStatus) params.employmentStatus = query.employmentStatus;
  if (query.linkedOnly !== undefined) params.linkedOnly = query.linkedOnly;
  return params;
}

function cleanOperationalParams(
  query?: OperationalEmployeesListQuery,
): Record<string, unknown> | undefined {
  if (!query) return undefined;
  const params: Record<string, unknown> = {};
  if (query.page !== undefined) params.page = query.page;
  if (query.limit !== undefined) params.limit = query.limit;
  if (query.search?.trim()) params.search = query.search.trim();
  if (query.department?.trim()) params.department = query.department.trim();
  return params;
}

function stripEmpty<T extends Record<string, unknown>>(obj?: T): Record<string, unknown> | undefined {
  if (!obj) return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined && v !== '') out[k] = v;
  }
  return out;
}

export const peopleService = {
  // ── Employee Directory & Operational Lookup ─────────────────────────────────
  listEmployees(query?: PeopleEmployeesListQuery): Promise<PaginatedResult<EmployeeProfile>> {
    return apiGetPaginated<EmployeeProfile>(API_ENDPOINTS.PEOPLE.EMPLOYEES, {
      params: cleanEmployeeListParams(query),
    });
  },

  listOperationalEmployees(
    query?: OperationalEmployeesListQuery,
  ): Promise<PaginatedResult<OperationalEmployeeSummary>> {
    return apiGetPaginated<OperationalEmployeeSummary>(
      API_ENDPOINTS.PEOPLE.OPERATIONAL_EMPLOYEES,
      { params: cleanOperationalParams(query) },
    );
  },

  getEmployeeById(employeeId: string): Promise<EmployeeProfile> {
    return apiGet<EmployeeProfile>(API_ENDPOINTS.PEOPLE.employeeDetail(employeeId));
  },

  createEmployee(payload: CreatePeopleEmployeeInput): Promise<EmployeeProfile> {
    return apiPost<EmployeeProfile, CreatePeopleEmployeeInput>(
      API_ENDPOINTS.PEOPLE.EMPLOYEES,
      payload,
    );
  },

  updateEmployee(employeeId: string, payload: UpdatePeopleEmployeeInput): Promise<EmployeeProfile> {
    return apiPatch<EmployeeProfile, UpdatePeopleEmployeeInput>(
      API_ENDPOINTS.PEOPLE.employeeDetail(employeeId),
      payload,
    );
  },

  // ── Shift Definitions & Breaks ──────────────────────────────────────────────
  listShifts(query?: ListShiftsQuery): Promise<PaginatedResult<ShiftDefinition>> {
    return apiGetPaginated<ShiftDefinition>(API_ENDPOINTS.PEOPLE.SHIFTS, {
      params: stripEmpty(query as Record<string, unknown>),
    });
  },

  getShiftById(shiftId: string): Promise<ShiftDefinition> {
    return apiGet<ShiftDefinition>(API_ENDPOINTS.PEOPLE.shiftDetail(shiftId));
  },

  listShiftRevisions(shiftId: string): Promise<ShiftRevision[]> {
    return apiGet<ShiftRevision[]>(API_ENDPOINTS.PEOPLE.shiftRevisions(shiftId));
  },

  createShift(payload: CreateShiftInput): Promise<ShiftDefinition> {
    return apiPost<ShiftDefinition, CreateShiftInput>(API_ENDPOINTS.PEOPLE.SHIFTS, payload);
  },

  updateShift(shiftId: string, payload: UpdateShiftInput): Promise<ShiftDefinition> {
    return apiPatch<ShiftDefinition, UpdateShiftInput>(
      API_ENDPOINTS.PEOPLE.shiftDetail(shiftId),
      payload,
    );
  },

  activateShift(shiftId: string, payload: { reason?: string | null } = {}): Promise<ShiftDefinition> {
    return apiPost<ShiftDefinition, { reason?: string | null }>(
      API_ENDPOINTS.PEOPLE.shiftActivate(shiftId),
      payload,
    );
  },

  deactivateShift(shiftId: string, payload: { reason: string }): Promise<ShiftDefinition> {
    return apiPost<ShiftDefinition, { reason: string }>(
      API_ENDPOINTS.PEOPLE.shiftDeactivate(shiftId),
      payload,
    );
  },

  // ── Shift Calendars, Weekly Offs, Schedules, Holidays & Exceptions ──────────
  listCalendars(query?: {
    page?: number;
    limit?: number;
    search?: string;
    isActive?: boolean;
    isDefault?: boolean;
  }): Promise<PaginatedResult<ShiftCalendar>> {
    return apiGetPaginated<ShiftCalendar>(API_ENDPOINTS.PEOPLE.SHIFT_CALENDARS, {
      params: stripEmpty(query),
    });
  },

  getCalendarById(calendarId: string): Promise<ShiftCalendarDetail> {
    return apiGet<ShiftCalendarDetail>(API_ENDPOINTS.PEOPLE.shiftCalendarDetail(calendarId));
  },

  createCalendar(payload: {
    calendarCode: string;
    calendarName: string;
    description?: string | null;
    isDefault: boolean;
    timezone?: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
  }): Promise<ShiftCalendarDetail> {
    return apiPost<ShiftCalendarDetail, typeof payload>(
      API_ENDPOINTS.PEOPLE.SHIFT_CALENDARS,
      payload,
    );
  },

  updateCalendar(
    calendarId: string,
    payload: {
      calendarName?: string;
      description?: string | null;
      isDefault?: boolean;
      effectiveTo?: string | null;
    },
  ): Promise<ShiftCalendarDetail> {
    return apiPatch<ShiftCalendarDetail, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarDetail(calendarId),
      payload,
    );
  },

  activateCalendar(calendarId: string, reason?: string | null): Promise<ShiftCalendarDetail> {
    return apiPost<ShiftCalendarDetail, { reason?: string | null }>(
      API_ENDPOINTS.PEOPLE.shiftCalendarActivate(calendarId),
      { reason: reason ?? null },
    );
  },

  deactivateCalendar(calendarId: string, reason: string): Promise<ShiftCalendarDetail> {
    return apiPost<ShiftCalendarDetail, { reason: string }>(
      API_ENDPOINTS.PEOPLE.shiftCalendarDeactivate(calendarId),
      { reason },
    );
  },

  createWeeklyOffRule(
    calendarId: string,
    payload: {
      shiftDefinitionId?: string | null;
      isoWeekday: number;
      effectiveFrom: string;
      effectiveTo?: string | null;
      reason: string;
    },
  ): Promise<WeeklyOffRule> {
    return apiPost<WeeklyOffRule, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarWeeklyOffs(calendarId),
      payload,
    );
  },

  closeWeeklyOffRule(
    calendarId: string,
    ruleId: string,
    payload: { effectiveTo: string; reason: string },
  ): Promise<WeeklyOffRule> {
    return apiPost<WeeklyOffRule, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarCloseWeeklyOff(calendarId, ruleId),
      payload,
    );
  },

  createShiftSchedule(
    calendarId: string,
    payload: {
      shiftDefinitionId: string;
      isoWeekday?: number | null;
      effectiveFrom: string;
      effectiveTo?: string | null;
      reason: string;
    },
  ): Promise<ShiftCalendarSchedule> {
    return apiPost<ShiftCalendarSchedule, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarSchedules(calendarId),
      payload,
    );
  },

  closeShiftSchedule(
    calendarId: string,
    scheduleId: string,
    payload: { effectiveTo: string; reason: string },
  ): Promise<ShiftCalendarSchedule> {
    return apiPost<ShiftCalendarSchedule, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarCloseSchedule(calendarId, scheduleId),
      payload,
    );
  },

  createHoliday(
    calendarId: string,
    payload: {
      holidayDate: string;
      holidayName: string;
      description?: string | null;
      holidayType: ShiftHolidayType;
      shiftDefinitionId?: string | null;
    },
  ): Promise<ShiftCalendarHoliday> {
    return apiPost<ShiftCalendarHoliday, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarHolidays(calendarId),
      payload,
    );
  },

  cancelHoliday(calendarId: string, holidayId: string, reason: string): Promise<ShiftCalendarHoliday> {
    return apiPost<ShiftCalendarHoliday, { reason: string }>(
      API_ENDPOINTS.PEOPLE.shiftCalendarCancelHoliday(calendarId, holidayId),
      { reason },
    );
  },

  createException(
    calendarId: string,
    payload: {
      exceptionDate: string;
      exceptionType: ShiftCalendarExceptionType;
      targetShiftDefinitionId?: string | null;
      substituteShiftDefinitionId?: string | null;
      reason: string;
    },
  ): Promise<ShiftCalendarException> {
    return apiPost<ShiftCalendarException, typeof payload>(
      API_ENDPOINTS.PEOPLE.shiftCalendarExceptions(calendarId),
      payload,
    );
  },

  revokeException(
    calendarId: string,
    exceptionId: string,
    reason: string,
  ): Promise<ShiftCalendarException> {
    return apiPost<ShiftCalendarException, { reason: string }>(
      API_ENDPOINTS.PEOPLE.shiftCalendarRevokeException(calendarId, exceptionId),
      { reason },
    );
  },

  resolveCalendarDates(
    calendarId: string,
    query: { date?: string; from?: string; to?: string; shiftId?: string },
  ): Promise<CalendarResolveResponse> {
    return apiGet<CalendarResolveResponse>(API_ENDPOINTS.PEOPLE.shiftCalendarResolve(calendarId), {
      params: stripEmpty(query),
    });
  },

  // ── Employee Shift Assignments ──────────────────────────────────────────────
  listShiftAssignments(query?: {
    page?: number;
    limit?: number;
    employeeId?: string;
    shiftDefinitionId?: string;
    status?: string;
    search?: string;
    asOfDate?: string;
    department?: string;
  }): Promise<PaginatedResult<EmployeeShiftAssignment>> {
    return apiGetPaginated<EmployeeShiftAssignment>(API_ENDPOINTS.PEOPLE.SHIFT_ASSIGNMENTS, {
      params: stripEmpty(query),
    });
  },

  listMyShiftAssignments(query?: {
    page?: number;
    limit?: number;
    asOfDate?: string;
  }): Promise<{
    data: { employee: OperationalEmployeeSummary | null; items: EmployeeShiftAssignment[] };
    meta: PaginatedResult<EmployeeShiftAssignment>['meta'];
  }> {
    return apiClient
      .get(API_ENDPOINTS.PEOPLE.MY_SHIFT_ASSIGNMENTS, { params: stripEmpty(query) })
      .then((res) => res.data);
  },

  resolveEmployeeAssignment(query: {
    employeeId: string;
    date?: string;
    from?: string;
    to?: string;
  }): Promise<{ employeeId: string; from: string; to: string; days: ResolvedAssignmentDay[] }> {
    return apiGet(API_ENDPOINTS.PEOPLE.SHIFT_ASSIGNMENTS_RESOLVE, { params: stripEmpty(query) });
  },

  resolveMyAssignment(query: {
    date?: string;
    from?: string;
    to?: string;
  }): Promise<{ employeeId: string; from: string; to: string; days: ResolvedAssignmentDay[] }> {
    return apiGet(API_ENDPOINTS.PEOPLE.MY_SHIFT_ASSIGNMENTS_RESOLVE, { params: stripEmpty(query) });
  },

  createShiftAssignment(payload: {
    employeeId: string;
    shiftDefinitionId: string;
    calendarId?: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    assignmentReason: string;
    notes?: string | null;
  }): Promise<EmployeeShiftAssignment> {
    return apiPost<EmployeeShiftAssignment, typeof payload>(
      API_ENDPOINTS.PEOPLE.SHIFT_ASSIGNMENTS,
      payload,
    );
  },

  bulkCreateShiftAssignments(payload: {
    employeeIds: string[];
    shiftDefinitionId: string;
    calendarId?: string;
    effectiveFrom: string;
    effectiveTo?: string | null;
    assignmentReason: string;
    notes?: string | null;
  }): Promise<{ createdCount: number; items: EmployeeShiftAssignment[] }> {
    return apiPost(API_ENDPOINTS.PEOPLE.SHIFT_ASSIGNMENTS_BULK, payload);
  },

  supersedeShiftAssignment(
    assignmentId: string,
    payload: {
      shiftDefinitionId: string;
      calendarId?: string;
      effectiveFrom: string;
      effectiveTo?: string | null;
      reason: string;
      notes?: string | null;
    },
  ): Promise<{ closedAssignment: EmployeeShiftAssignment; newAssignment: EmployeeShiftAssignment }> {
    return apiPost(API_ENDPOINTS.PEOPLE.shiftAssignmentSupersede(assignmentId), payload);
  },

  closeShiftAssignment(
    assignmentId: string,
    payload: { effectiveTo: string; reason: string },
  ): Promise<EmployeeShiftAssignment> {
    return apiPost(API_ENDPOINTS.PEOPLE.shiftAssignmentClose(assignmentId), payload);
  },

  cancelShiftAssignment(
    assignmentId: string,
    payload: { reason: string },
  ): Promise<EmployeeShiftAssignment> {
    return apiPost(API_ENDPOINTS.PEOPLE.shiftAssignmentCancel(assignmentId), payload);
  },

  // ── Skill Matrix & Verification ─────────────────────────────────────────────
  listSkillCategories(query?: {
    page?: number;
    limit?: number;
    isActive?: boolean;
    search?: string;
  }): Promise<PaginatedResult<SkillCategory>> {
    return apiGetPaginated<SkillCategory>(API_ENDPOINTS.PEOPLE.SKILL_CATEGORIES, {
      params: stripEmpty(query),
    });
  },

  createSkillCategory(payload: {
    categoryCode: string;
    categoryName: string;
    description?: string | null;
    displayOrder: number;
  }): Promise<SkillCategory> {
    return apiPost(API_ENDPOINTS.PEOPLE.SKILL_CATEGORIES, payload);
  },

  deactivateSkillCategory(categoryId: string, reason: string): Promise<SkillCategory> {
    return apiPost(API_ENDPOINTS.PEOPLE.skillCategoryDeactivate(categoryId), { reason });
  },

  listProficiencyScales(): Promise<SkillProficiencyScale[]> {
    return apiGet<SkillProficiencyScale[]>(API_ENDPOINTS.PEOPLE.SKILL_SCALES);
  },

  createProficiencyScale(payload: {
    scaleCode: string;
    scaleName: string;
    description?: string | null;
    isDefault: boolean;
    levels: Array<{
      levelRank: number;
      levelCode: string;
      levelName: string;
      description?: string | null;
    }>;
  }): Promise<SkillProficiencyScale> {
    return apiPost(API_ENDPOINTS.PEOPLE.SKILL_SCALES, payload);
  },

  listSkillDefinitions(query?: {
    page?: number;
    limit?: number;
    categoryId?: string;
    isActive?: boolean;
    search?: string;
  }): Promise<PaginatedResult<SkillDefinition>> {
    return apiGetPaginated<SkillDefinition>(API_ENDPOINTS.PEOPLE.SKILL_DEFINITIONS, {
      params: stripEmpty(query),
    });
  },

  createSkillDefinition(payload: {
    categoryId: string;
    proficiencyScaleId: string;
    skillCode: string;
    skillName: string;
    description?: string | null;
    requiresVerification: boolean;
    requiresExpiry: boolean;
    defaultValidityDays?: number | null;
    requiresEvidence: boolean;
  }): Promise<SkillDefinition> {
    return apiPost(API_ENDPOINTS.PEOPLE.SKILL_DEFINITIONS, payload);
  },

  activateSkillDefinition(skillId: string): Promise<SkillDefinition> {
    return apiPost(API_ENDPOINTS.PEOPLE.skillDefinitionActivate(skillId), {});
  },

  deactivateSkillDefinition(skillId: string, reason: string): Promise<SkillDefinition> {
    return apiPost(API_ENDPOINTS.PEOPLE.skillDefinitionDeactivate(skillId), { reason });
  },

  getSkillMatrix(query?: {
    department?: string;
    categoryId?: string;
    skillId?: string;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{ data: SkillMatrixResponse; meta: PaginatedResult<unknown>['meta'] }> {
    return apiClient
      .get(API_ENDPOINTS.PEOPLE.SKILL_MATRIX, { params: stripEmpty(query) })
      .then((res) => res.data);
  },

  getExpiringSkillsReport(query?: {
    withinDays?: number;
    includeExpired?: boolean;
    department?: string;
  }): Promise<{ referenceDate: string; withinDays: number; items: EmployeeSkillRecord[] }> {
    return apiGet(API_ENDPOINTS.PEOPLE.SKILL_REPORT_EXPIRING, { params: stripEmpty(query) });
  },

  getMissingSkillsReport(query?: {
    department?: string;
    categoryId?: string;
    requireVerified?: boolean;
  }): Promise<{ referenceDate: string; items: MissingSkillReportEntry[] }> {
    return apiGet(API_ENDPOINTS.PEOPLE.SKILL_REPORT_MISSING, { params: stripEmpty(query) });
  },

  listEmployeeSkills(query?: {
    page?: number;
    limit?: number;
    employeeId?: string;
    skillId?: string;
    categoryId?: string;
    department?: string;
    status?: string;
    search?: string;
  }): Promise<PaginatedResult<EmployeeSkillRecord>> {
    return apiGetPaginated<EmployeeSkillRecord>(API_ENDPOINTS.PEOPLE.EMPLOYEE_SKILLS, {
      params: stripEmpty(query),
    });
  },

  listMySkills(query?: {
    page?: number;
    limit?: number;
  }): Promise<{ data: { employee: OperationalEmployeeSummary | null; items: EmployeeSkillRecord[] }; meta: PaginatedResult<unknown>['meta'] }> {
    return apiClient
      .get(API_ENDPOINTS.PEOPLE.MY_SKILLS, { params: stripEmpty(query) })
      .then((res) => res.data);
  },

  getEmployeeSkillById(recordId: string): Promise<EmployeeSkillRecord> {
    return apiGet<EmployeeSkillRecord>(API_ENDPOINTS.PEOPLE.employeeSkillDetail(recordId));
  },

  addEmployeeSkill(payload: {
    employeeId: string;
    skillId: string;
    proficiencyLevelId: string;
    assessmentDate: string;
    expiryDate?: string | null;
    competencyNotes?: string | null;
  }): Promise<EmployeeSkillRecord> {
    return apiPost(API_ENDPOINTS.PEOPLE.EMPLOYEE_SKILLS, payload);
  },

  submitEmployeeSkill(recordId: string, submissionNotes?: string | null): Promise<EmployeeSkillRecord> {
    return apiPost(API_ENDPOINTS.PEOPLE.employeeSkillSubmit(recordId), {
      submissionNotes: submissionNotes ?? null,
    });
  },

  verifyEmployeeSkill(
    recordId: string,
    payload: { decision: 'APPROVE' | 'REJECT'; reason: string },
  ): Promise<EmployeeSkillRecord> {
    return apiPost(API_ENDPOINTS.PEOPLE.employeeSkillVerify(recordId), payload);
  },

  renewEmployeeSkill(
    recordId: string,
    payload: {
      proficiencyLevelId: string;
      assessmentDate: string;
      expiryDate?: string | null;
      competencyNotes?: string | null;
      renewalReason: string;
    },
  ): Promise<{ supersededRecord: EmployeeSkillRecord; newRecord: EmployeeSkillRecord }> {
    return apiPost(API_ENDPOINTS.PEOPLE.employeeSkillRenew(recordId), payload);
  },

  revokeEmployeeSkill(recordId: string, reason: string): Promise<EmployeeSkillRecord> {
    return apiPost(API_ENDPOINTS.PEOPLE.employeeSkillRevoke(recordId), { reason });
  },

  async uploadSkillDocument(
    recordId: string,
    payload: {
      file: File;
      documentKind: EmployeeSkillDocumentKind;
      remarks?: string | null;
    },
  ): Promise<EmployeeSkillDocument> {
    const formData = new FormData();
    formData.append('file', payload.file);
    const res = await apiClient.post<ApiSuccessResponse<EmployeeSkillDocument>>(
      API_ENDPOINTS.PEOPLE.employeeSkillDocuments(recordId),
      formData,
      {
        params: {
          documentKind: payload.documentKind,
          remarks: payload.remarks?.trim() || undefined,
        },
        headers: { 'Content-Type': undefined },
        transformRequest: (data: unknown, reqHeaders: AxiosHeaders) => {
          reqHeaders.delete('Content-Type');
          return data;
        },
      },
    );
    return res.data.data;
  },

  async downloadSkillDocument(
    recordId: string,
    documentId: string,
    fileName: string,
  ): Promise<void> {
    const res = await apiClient.get<Blob>(
      API_ENDPOINTS.PEOPLE.employeeSkillDocumentDownload(recordId, documentId),
      { responseType: 'blob' },
    );
    triggerBlobDownload(res.data, fileName);
  },
};
