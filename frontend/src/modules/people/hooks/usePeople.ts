import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { peopleService } from '../services/people.service';
import type {
  CreatePeopleEmployeeInput,
  CreateShiftInput,
  EmployeeSkillDocumentKind,
  ListShiftsQuery,
  OperationalEmployeesListQuery,
  PeopleEmployeesListQuery,
  ShiftCalendarExceptionType,
  ShiftHolidayType,
  UpdatePeopleEmployeeInput,
  UpdateShiftInput,
} from '../types/people.types';

export function usePeopleEmployeesListQuery(
  query: PeopleEmployeesListQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.employees.list(query as Record<string, unknown>),
    queryFn: () => peopleService.listEmployees(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function usePeopleEmployeeDetailQuery(
  employeeId: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.employees.detail(employeeId),
    queryFn: () => peopleService.getEmployeeById(employeeId),
    enabled: Boolean(employeeId) && (options.enabled ?? true),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useOperationalEmployeesListQuery(
  query: OperationalEmployeesListQuery,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.operationalEmployees.list(query as Record<string, unknown>),
    queryFn: () => peopleService.listOperationalEmployees(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function usePeopleEmployeeMutations(employeeId?: string) {
  const queryClient = useQueryClient();

  const invalidateEmployeeCaches = async (targetId?: string) => {
    const id = targetId ?? employeeId;
    const tasks: Array<Promise<void>> = [
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.employees.all }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.operationalEmployees.all }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.employees.all }),
    ];
    if (id) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.employees.detail(id) }),
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.admin.employees.detail(id) }),
      );
    }
    await Promise.all(tasks);
  };

  const createEmployee = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreatePeopleEmployeeInput) => peopleService.createEmployee(payload),
    onSuccess: async (created) => {
      queryClient.setQueryData(QUERY_KEYS.people.employees.detail(created.id), created);
      await invalidateEmployeeCaches(created.id);
      toast.success(`Employee profile ${created.employeeCode} created.`);
    },
  });

  const updateEmployee = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      targetEmployeeId,
      payload,
    }: {
      targetEmployeeId?: string;
      payload: UpdatePeopleEmployeeInput;
    }) => {
      const id = targetEmployeeId ?? employeeId;
      if (!id) throw new Error('Employee ID is required.');
      return peopleService.updateEmployee(id, payload);
    },
    onSuccess: async (updated) => {
      queryClient.setQueryData(QUERY_KEYS.people.employees.detail(updated.id), updated);
      await invalidateEmployeeCaches(updated.id);
      toast.success(`Employee profile ${updated.employeeCode} updated.`);
    },
  });

  return { createEmployee, updateEmployee };
}

// ── Shifts & Breaks Hooks ────────────────────────────────────────────────────
export function useShiftsListQuery(
  query: ListShiftsQuery = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shifts.list(query as Record<string, unknown>),
    queryFn: () => peopleService.listShifts(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftDetailQuery(shiftId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shifts.detail(shiftId),
    queryFn: () => peopleService.getShiftById(shiftId),
    enabled: Boolean(shiftId) && (options.enabled ?? true),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftRevisionsQuery(shiftId: string, options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shifts.revisions(shiftId),
    queryFn: () => peopleService.listShiftRevisions(shiftId),
    enabled: Boolean(shiftId) && (options.enabled ?? true),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftMutations(shiftId?: string) {
  const queryClient = useQueryClient();

  const invalidateShifts = async (targetId?: string) => {
    const id = targetId ?? shiftId;
    const tasks: Array<Promise<void>> = [
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shifts.all }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shiftCalendars.all }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shiftAssignments.all }),
    ];
    if (id) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shifts.detail(id) }),
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shifts.revisions(id) }),
      );
    }
    await Promise.all(tasks);
  };

  const createShift = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: (payload: CreateShiftInput) => peopleService.createShift(payload),
    onSuccess: async (created) => {
      await invalidateShifts(created.id);
      toast.success(`Shift ${created.shiftCode} created.`);
    },
  });

  const updateShift = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetId, payload }: { targetId?: string; payload: UpdateShiftInput }) =>
      peopleService.updateShift(targetId ?? shiftId!, payload),
    onSuccess: async (updated) => {
      await invalidateShifts(updated.id);
      toast.success(`Shift ${updated.shiftCode} updated.`);
    },
  });

  const activateShift = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetId, reason }: { targetId?: string; reason?: string | null }) =>
      peopleService.activateShift(targetId ?? shiftId!, { reason }),
    onSuccess: async (updated) => {
      await invalidateShifts(updated.id);
      toast.success(`Shift ${updated.shiftCode} activated.`);
    },
  });

  const deactivateShift = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ targetId, reason }: { targetId?: string; reason: string }) =>
      peopleService.deactivateShift(targetId ?? shiftId!, { reason }),
    onSuccess: async (updated) => {
      await invalidateShifts(updated.id);
      toast.success(`Shift ${updated.shiftCode} deactivated.`);
    },
  });

  return { createShift, updateShift, activateShift, deactivateShift };
}

// ── Shift Calendars Hooks ────────────────────────────────────────────────────
export function useShiftCalendarsListQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shiftCalendars.list(query),
    queryFn: () => peopleService.listCalendars(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftCalendarDetailQuery(
  calendarId: string,
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shiftCalendars.detail(calendarId),
    queryFn: () => peopleService.getCalendarById(calendarId),
    enabled: Boolean(calendarId) && (options.enabled ?? true),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftCalendarResolveQuery(
  calendarId: string,
  params: { date?: string; from?: string; to?: string; shiftId?: string },
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shiftCalendars.resolve(calendarId, params),
    queryFn: () => peopleService.resolveCalendarDates(calendarId, params),
    enabled:
      Boolean(calendarId) &&
      Boolean(params.date || (params.from && params.to)) &&
      (options.enabled ?? true),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftCalendarMutations(calendarId?: string) {
  const queryClient = useQueryClient();

  const invalidateCalendar = async (targetId?: string) => {
    const id = targetId ?? calendarId;
    const tasks: Array<Promise<void>> = [
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shiftCalendars.all }),
      queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shiftAssignments.all }),
    ];
    if (id) {
      tasks.push(
        queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shiftCalendars.detail(id) }),
      );
    }
    await Promise.all(tasks);
  };

  const createCalendar = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.createCalendar,
    onSuccess: async (c) => {
      await invalidateCalendar(c.id);
      toast.success(`Shift calendar ${c.calendarCode} created.`);
    },
  });

  const updateCalendar = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof peopleService.updateCalendar>[1];
    }) => peopleService.updateCalendar(id, payload),
    onSuccess: async (c) => {
      await invalidateCalendar(c.id);
      toast.success(`Shift calendar ${c.calendarCode} updated.`);
    },
  });

  const activateCalendar = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, reason }: { id: string; reason?: string }) =>
      peopleService.activateCalendar(id, reason),
    onSuccess: async (c) => {
      await invalidateCalendar(c.id);
      toast.success(`Calendar ${c.calendarCode} activated.`);
    },
  });

  const deactivateCalendar = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      peopleService.deactivateCalendar(id, reason),
    onSuccess: async (c) => {
      await invalidateCalendar(c.id);
      toast.success(`Calendar ${c.calendarCode} deactivated.`);
    },
  });

  const createWeeklyOff = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof peopleService.createWeeklyOffRule>[1];
    }) => peopleService.createWeeklyOffRule(id, payload),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Weekly-off rule added.');
    },
  });

  const closeWeeklyOff = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      calId,
      ruleId,
      payload,
    }: {
      calId: string;
      ruleId: string;
      payload: { effectiveTo: string; reason: string };
    }) => peopleService.closeWeeklyOffRule(calId, ruleId, payload),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Weekly-off rule closed.');
    },
  });

  const createSchedule = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: Parameters<typeof peopleService.createShiftSchedule>[1];
    }) => peopleService.createShiftSchedule(id, payload),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Shift schedule binding created.');
    },
  });

  const closeSchedule = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      calId,
      scheduleId,
      payload,
    }: {
      calId: string;
      scheduleId: string;
      payload: { effectiveTo: string; reason: string };
    }) => peopleService.closeShiftSchedule(calId, scheduleId, payload),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Shift schedule binding closed.');
    },
  });

  const createHoliday = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        holidayDate: string;
        holidayName: string;
        description?: string | null;
        holidayType: ShiftHolidayType;
        shiftDefinitionId?: string | null;
      };
    }) => peopleService.createHoliday(id, payload),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Holiday recorded.');
    },
  });

  const cancelHoliday = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ calId, holidayId, reason }: { calId: string; holidayId: string; reason: string }) =>
      peopleService.cancelHoliday(calId, holidayId, reason),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Holiday cancelled.');
    },
  });

  const createException = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      id,
      payload,
    }: {
      id: string;
      payload: {
        exceptionDate: string;
        exceptionType: ShiftCalendarExceptionType;
        targetShiftDefinitionId?: string | null;
        substituteShiftDefinitionId?: string | null;
        reason: string;
      };
    }) => peopleService.createException(id, payload),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Calendar exception recorded.');
    },
  });

  const revokeException = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      calId,
      exceptionId,
      reason,
    }: {
      calId: string;
      exceptionId: string;
      reason: string;
    }) => peopleService.revokeException(calId, exceptionId, reason),
    onSuccess: async () => {
      await invalidateCalendar();
      toast.success('Calendar exception revoked.');
    },
  });

  return {
    createCalendar,
    updateCalendar,
    activateCalendar,
    deactivateCalendar,
    createWeeklyOff,
    closeWeeklyOff,
    createSchedule,
    closeSchedule,
    createHoliday,
    cancelHoliday,
    createException,
    revokeException,
  };
}

// ── Shift Assignments Hooks ──────────────────────────────────────────────────
export function useShiftAssignmentsListQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shiftAssignments.list(query),
    queryFn: () => peopleService.listShiftAssignments(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMyShiftAssignmentsQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.shiftAssignments.mine(query),
    queryFn: () => peopleService.listMyShiftAssignments(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftAssignmentResolveQuery(
  query: { employeeId?: string; date?: string; from?: string; to?: string; selfOnly?: boolean },
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: query.selfOnly
      ? QUERY_KEYS.people.shiftAssignments.mineResolve(query)
      : QUERY_KEYS.people.shiftAssignments.resolve(query),
    queryFn: () =>
      query.selfOnly
        ? peopleService.resolveMyAssignment({ date: query.date, from: query.from, to: query.to })
        : peopleService.resolveEmployeeAssignment({
            employeeId: query.employeeId!,
            date: query.date,
            from: query.from,
            to: query.to,
          }),
    enabled:
      Boolean(query.selfOnly || query.employeeId) &&
      Boolean(query.date || (query.from && query.to)) &&
      (options.enabled ?? true),
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useShiftAssignmentMutations() {
  const queryClient = useQueryClient();

  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.shiftAssignments.all });

  const createAssignment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.createShiftAssignment,
    onSuccess: async () => {
      await invalidate();
      toast.success('Employee shift assignment created.');
    },
  });

  const bulkAssign = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.bulkCreateShiftAssignments,
    onSuccess: async (res) => {
      await invalidate();
      toast.success(`Assigned shift to ${res.createdCount} employee(s).`);
    },
  });

  const supersedeAssignment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      assignmentId,
      payload,
    }: {
      assignmentId: string;
      payload: Parameters<typeof peopleService.supersedeShiftAssignment>[1];
    }) => peopleService.supersedeShiftAssignment(assignmentId, payload),
    onSuccess: async () => {
      await invalidate();
      toast.success('Shift assignment superseded with preserved history.');
    },
  });

  const closeAssignment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      assignmentId,
      effectiveTo,
      reason,
    }: {
      assignmentId: string;
      effectiveTo: string;
      reason: string;
    }) => peopleService.closeShiftAssignment(assignmentId, { effectiveTo, reason }),
    onSuccess: async () => {
      await invalidate();
      toast.success('Shift assignment closed.');
    },
  });

  const cancelAssignment = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ assignmentId, reason }: { assignmentId: string; reason: string }) =>
      peopleService.cancelShiftAssignment(assignmentId, { reason }),
    onSuccess: async () => {
      await invalidate();
      toast.success('Shift assignment cancelled.');
    },
  });

  return { createAssignment, bulkAssign, supersedeAssignment, closeAssignment, cancelAssignment };
}

// ── Skill Matrix Hooks ───────────────────────────────────────────────────────
export function useSkillCategoriesQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.categories(query),
    queryFn: () => peopleService.listSkillCategories(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useProficiencyScalesQuery(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.scales,
    queryFn: () => peopleService.listProficiencyScales(),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useSkillDefinitionsQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.definitions(query),
    queryFn: () => peopleService.listSkillDefinitions(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useSkillMatrixQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.matrix(query),
    queryFn: () => peopleService.getSkillMatrix(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useExpiringSkillsReportQuery(
  query: { withinDays?: number; includeExpired?: boolean; department?: string } = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.expiring(query),
    queryFn: () => peopleService.getExpiringSkillsReport(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMissingSkillsReportQuery(
  query: { department?: string; categoryId?: string; requireVerified?: boolean } = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.missing(query),
    queryFn: () => peopleService.getMissingSkillsReport(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useEmployeeSkillsListQuery(
  query: Record<string, unknown> = {},
  options: { enabled?: boolean } = {},
) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.employeeSkills(query),
    queryFn: () => peopleService.listEmployeeSkills(query),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useMySkillsQuery(options: { enabled?: boolean } = {}) {
  return useQuery({
    queryKey: QUERY_KEYS.people.skills.mine(),
    queryFn: () => peopleService.listMySkills(),
    enabled: options.enabled ?? true,
    ...CACHE_POLICIES.STANDARD,
  });
}

export function useSkillMutations() {
  const queryClient = useQueryClient();

  const invalidateAllSkills = () =>
    queryClient.invalidateQueries({ queryKey: QUERY_KEYS.people.skills.all });

  const createCategory = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.createSkillCategory,
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Skill category created.');
    },
  });

  const deactivateCategory = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      peopleService.deactivateSkillCategory(id, reason),
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Skill category deactivated.');
    },
  });

  const createScale = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.createProficiencyScale,
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Proficiency scale created.');
    },
  });

  const createDefinition = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.createSkillDefinition,
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Skill definition created.');
    },
  });

  const activateDefinition = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.activateSkillDefinition,
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Skill definition activated.');
    },
  });

  const deactivateDefinition = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ id, reason }: { id: string; reason: string }) =>
      peopleService.deactivateSkillDefinition(id, reason),
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Skill definition deactivated.');
    },
  });

  const addEmployeeSkill = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: peopleService.addEmployeeSkill,
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Employee skill recorded in DRAFT state.');
    },
  });

  const submitEmployeeSkill = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ recordId, notes }: { recordId: string; notes?: string | null }) =>
      peopleService.submitEmployeeSkill(recordId, notes),
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Skill submitted for independent verification.');
    },
  });

  const verifyEmployeeSkill = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      recordId,
      decision,
      reason,
    }: {
      recordId: string;
      decision: 'APPROVE' | 'REJECT';
      reason: string;
    }) => peopleService.verifyEmployeeSkill(recordId, { decision, reason }),
    onSuccess: async (updated) => {
      await invalidateAllSkills();
      toast.success(`Skill record marked ${updated.status}.`);
    },
  });

  const renewEmployeeSkill = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      recordId,
      payload,
    }: {
      recordId: string;
      payload: Parameters<typeof peopleService.renewEmployeeSkill>[1];
    }) => peopleService.renewEmployeeSkill(recordId, payload),
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Prior record superseded and renewal DRAFT created.');
    },
  });

  const revokeEmployeeSkill = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({ recordId, reason }: { recordId: string; reason: string }) =>
      peopleService.revokeEmployeeSkill(recordId, reason),
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Employee skill revoked.');
    },
  });

  const uploadSkillDocument = useMutation({
    meta: { skipErrorToast: true },
    mutationFn: ({
      recordId,
      file,
      documentKind,
      remarks,
    }: {
      recordId: string;
      file: File;
      documentKind: EmployeeSkillDocumentKind;
      remarks?: string | null;
    }) => peopleService.uploadSkillDocument(recordId, { file, documentKind, remarks }),
    onSuccess: async () => {
      await invalidateAllSkills();
      toast.success('Evidence uploaded to secure vault.');
    },
  });

  return {
    createCategory,
    deactivateCategory,
    createScale,
    createDefinition,
    activateDefinition,
    deactivateDefinition,
    addEmployeeSkill,
    submitEmployeeSkill,
    verifyEmployeeSkill,
    renewEmployeeSkill,
    revokeEmployeeSkill,
    uploadSkillDocument,
  };
}
