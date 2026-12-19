// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { EmployeeProfileDetailPage } from '@/modules/people/pages/EmployeeProfileDetailPage';
import { ShiftAssignmentsPage } from '@/modules/people/pages/ShiftAssignmentsPage';
import { ShiftCalendarsPage } from '@/modules/people/pages/ShiftCalendarsPage';
import { ShiftDefinitionsPage } from '@/modules/people/pages/ShiftDefinitionsPage';
import { ShiftDetailPage } from '@/modules/people/pages/ShiftDetailPage';
import { SkillMatrixPage } from '@/modules/people/pages/SkillMatrixPage';
import { peopleService } from '@/modules/people/services/people.service';
import type {
  EmployeeProfile,
  EmployeeShiftAssignment,
  EmployeeSkillRecord,
  OperationalEmployeeSummary,
  ShiftCalendarDetail,
  ShiftDefinition,
} from '@/modules/people/types/people.types';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER_MGR_ID = '11111111-1111-4111-8111-111111111110';
const USER_OP_ID = '11111111-1111-4111-8111-111111111120';
const EMP_1_ID = '22222222-2222-4222-8222-222222222201';
const SHIFT_1_ID = '33333333-3333-4333-8333-333333333301';
const REV_1_ID = '44444444-4444-4444-8444-444444444401';
const CAL_1_ID = '55555555-5555-4555-8555-555555555501';
const ASSIGN_1_ID = '66666666-6666-4666-8666-666666666601';
const SKILL_CAT_ID = '77777777-7777-4777-8777-777777777701';
const SKILL_SCALE_ID = '88888888-8888-4888-8888-888888888801';
const SKILL_LVL_ID = '88888888-8888-4888-8888-888888888802';
const SKILL_DEF_ID = '99999999-9999-4999-8999-999999999901';
const EMP_SKILL_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DOC_1_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function buildUser(
  permissions: string[],
  roleCode = 'PRODUCTION_MANAGER',
  id = USER_MGR_ID,
): AuthenticatedUser {
  return {
    id,
    email: `${roleCode.toLowerCase()}@rollamo.in`,
    status: 'ACTIVE',
    employeeProfileId: roleCode === 'OPERATOR' ? EMP_1_ID : null,
    roles: [{ id: `role-${roleCode}`, code: roleCode, name: roleCode }],
    permissions,
  };
}

const OP_EMP: OperationalEmployeeSummary = {
  id: EMP_1_ID,
  employeeCode: 'EMP-101',
  firstName: 'Ramesh',
  lastName: 'Nair',
  designation: 'CNC Setter',
  department: 'CNC Turning',
  employmentStatus: 'ACTIVE',
  isActive: true,
};

function buildShift(overrides: Partial<ShiftDefinition> = {}): ShiftDefinition {
  return {
    id: SHIFT_1_ID,
    shiftCode: 'SHIFT-EVE',
    shiftName: 'Evening Production Shift',
    category: 'EVENING',
    description: 'Night carryover shift',
    isActive: true,
    currentRevisionId: REV_1_ID,
    deactivatedAt: null,
    deactivatedBy: null,
    deactivatedEffectiveDate: null,
    deactivationReason: null,
    createdBy: USER_MGR_ID,
    updatedBy: USER_MGR_ID,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    currentRevision: {
      id: REV_1_ID,
      shiftDefinitionId: SHIFT_1_ID,
      revisionNumber: 1,
      status: 'ACTIVE',
      startTime: '22:00',
      endTime: '06:00',
      timezone: 'Asia/Kolkata',
      isOvernight: true,
      productionDateAnchor: 'SHIFT_START_DATE',
      grossDurationMinutes: 480,
      paidBreakMinutes: 0,
      unpaidBreakMinutes: 30,
      netWorkingMinutes: 450,
      effectiveFrom: '2026-01-01',
      effectiveTo: null,
      changeReason: 'Initial setup',
      supersededAt: null,
      supersededBy: null,
      createdBy: USER_MGR_ID,
      createdAt: '2026-01-01T00:00:00.000Z',
      breaks: [
        {
          id: 'brk-1',
          shiftRevisionId: REV_1_ID,
          breakName: 'Midnight Meal',
          startTime: '01:00',
          endTime: '01:30',
          startOffsetMinutes: 180,
          endOffsetMinutes: 210,
          isPaid: false,
          durationMinutes: 30,
          displayOrder: 1,
          createdAt: '2026-01-01T00:00:00.000Z',
        },
      ],
    },
    ...overrides,
  };
}

function buildCalendarDetail(): ShiftCalendarDetail {
  return {
    id: CAL_1_ID,
    calendarCode: 'ROLLAMO-MAIN',
    calendarName: 'Rollamo Main Plant Calendar',
    description: 'Single operating location calendar',
    timezone: 'Asia/Kolkata',
    isDefault: true,
    isActive: true,
    effectiveFrom: '2026-01-01',
    effectiveTo: '2029-12-31',
    deactivatedAt: null,
    deactivatedBy: null,
    deactivatedEffectiveDate: null,
    deactivationReason: null,
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    weeklyOffRules: [
      {
        id: 'wo-1',
        calendarId: CAL_1_ID,
        shiftDefinitionId: null,
        isoWeekday: 7,
        recurrencePattern: 'EVERY_WEEK',
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        isActive: true,
        reason: 'Sunday plant weekly off',
        closeReason: null,
      },
    ],
    shiftSchedules: [
      {
        id: 'sched-1',
        calendarId: CAL_1_ID,
        shiftDefinitionId: SHIFT_1_ID,
        shift: {
          shiftDefinitionId: SHIFT_1_ID,
          shiftCode: 'SHIFT-EVE',
          shiftName: 'Evening Production Shift',
          category: 'EVENING',
          isActive: true,
        },
        isoWeekday: null,
        effectiveFrom: '2026-01-01',
        effectiveTo: null,
        isActive: true,
        reason: 'Active production shift',
        closeReason: null,
      },
    ],
    holidays: [
      {
        id: 'hol-1',
        calendarId: CAL_1_ID,
        holidayDate: '2026-08-15',
        holidayName: 'Independence Day',
        holidayType: 'PUBLIC_HOLIDAY',
        description: null,
        shiftDefinitionId: null,
        isActive: true,
        cancellationReason: null,
      },
    ],
    exceptions: [
      {
        id: 'exc-1',
        calendarId: CAL_1_ID,
        exceptionDate: '2026-08-16',
        exceptionType: 'SHIFT_SUBSTITUTION',
        targetShiftDefinitionId: SHIFT_1_ID,
        targetShift: {
          shiftDefinitionId: SHIFT_1_ID,
          shiftCode: 'SHIFT-EVE',
          shiftName: 'Evening Production Shift',
          category: 'EVENING',
          isActive: true,
        },
        substituteShiftDefinitionId: SHIFT_1_ID,
        substituteShift: {
          shiftDefinitionId: SHIFT_1_ID,
          shiftCode: 'SHIFT-GEN',
          shiftName: 'General Shift',
          category: 'GENERAL',
          isActive: true,
        },
        reason: 'Customer dispatch catch-up',
        isActive: true,
        revocationReason: null,
      },
    ],
  };
}

function buildAssignment(): EmployeeShiftAssignment {
  return {
    id: ASSIGN_1_ID,
    employeeId: EMP_1_ID,
    shiftDefinitionId: SHIFT_1_ID,
    calendarId: CAL_1_ID,
    effectiveFrom: '2026-06-01',
    effectiveTo: null,
    status: 'ACTIVE',
    assignmentReason: 'Q2 CNC Turning Evening Roster',
    notes: null,
    closeReason: null,
    supersededByAssignmentId: null,
    cancellationReason: null,
    createdAt: '2026-06-01T00:00:00.000Z',
    updatedAt: '2026-06-01T00:00:00.000Z',
    employee: OP_EMP,
    shift: {
      shiftDefinitionId: SHIFT_1_ID,
      shiftCode: 'SHIFT-EVE',
      shiftName: 'Evening Production Shift',
      category: 'EVENING',
      isActive: true,
    },
    calendar: {
      id: CAL_1_ID,
      calendarCode: 'ROLLAMO-MAIN',
      calendarName: 'Rollamo Main Plant Calendar',
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
  };
}

function buildSkillRecord(overrides: Partial<EmployeeSkillRecord> = {}): EmployeeSkillRecord {
  return {
    id: EMP_SKILL_ID,
    employeeId: EMP_1_ID,
    skillId: SKILL_DEF_ID,
    proficiencyLevelId: SKILL_LVL_ID,
    assessmentDate: '2026-05-01',
    expiryDate: '2027-05-01',
    status: 'PENDING_VERIFICATION',
    effectiveStatus: 'PENDING_VERIFICATION',
    isCurrentlyVerified: false,
    isExpired: false,
    daysUntilExpiry: 320,
    competencyNotes: 'Completed 5-axis setup evaluation',
    submittedBy: USER_MGR_ID,
    submittedAt: '2026-05-01T10:00:00.000Z',
    submissionNotes: 'Ready for QC verification',
    verifiedBy: null,
    verifiedAt: null,
    verificationReason: null,
    rejectedBy: null,
    rejectedAt: null,
    rejectionReason: null,
    revokedBy: null,
    revokedAt: null,
    revocationReason: null,
    supersedesRecordId: null,
    createdBy: USER_MGR_ID,
    employee: OP_EMP,
    skill: {
      id: SKILL_DEF_ID,
      skillCode: 'CNC-SETUP-L2',
      skillName: 'CNC Milling 5-Axis Setup',
      categoryId: SKILL_CAT_ID,
      categoryCode: 'MACHINING',
      categoryName: 'CNC Machining',
      requiresVerification: true,
      requiresExpiry: true,
      requiresEvidence: true,
      isActive: true,
    },
    proficiencyLevel: {
      id: SKILL_LVL_ID,
      scaleId: SKILL_SCALE_ID,
      levelRank: 3,
      levelCode: 'L3',
      levelName: 'Independent Operator',
      description: null,
      isActive: true,
    },
    documents: [
      {
        id: 'skdoc-1',
        employeeSkillId: EMP_SKILL_ID,
        documentId: DOC_1_ID,
        documentKind: 'CERTIFICATE',
        remarks: 'Stamped evaluation sheet',
        createdAt: '2026-05-01T09:00:00.000Z',
        fileName: 'cnc-cert.pdf',
        mimeType: 'application/pdf',
        fileSizeBytes: 1024,
        sha256Checksum: 'a'.repeat(64),
      },
    ],
    ...overrides,
  };
}

function setNativeInputValue(
  el: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    el instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : el instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const setter = Object.getOwnPropertyDescriptor(proto, 'value')?.set;
  setter?.call(el, value);
  el.dispatchEvent(new Event('input', { bubbles: true }));
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Module 21 Complete — Shifts, Calendars, Assignments & Skill Matrix Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;

  const flushPromises = () =>
    act(async () => {
      await new Promise((r) => setTimeout(r, 0));
    });

  let renderSeq = 0;

  const renderWithRouter = async (ui: React.ReactElement, initialEntries: string[]) => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    renderSeq += 1;
    await act(async () => {
      root.render(
        <QueryClientProvider key={renderSeq} client={qc}>
          <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
        </QueryClientProvider>,
      );
    });
    await flushPromises();
  };

  const clickButtonByText = (text: string, rootEl: ParentNode = container) => {
    const btn = Array.from(rootEl.querySelectorAll('button')).find((b) =>
      b.textContent?.includes(text),
    );
    if (!btn) throw new Error(`Button "${text}" not found`);
    btn.click();
  };

  beforeEach(() => {
    vi.restoreAllMocks();
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers Module 21 navigation items and blocks unauthorized access via ProtectedRoute', async () => {
    expect(MODULE_NAVIGATION.find((n) => n.path === ROUTES.PEOPLE_SHIFTS)?.permission).toBe(
      'people.shifts.read',
    );
    expect(MODULE_NAVIGATION.find((n) => n.path === ROUTES.PEOPLE_CALENDARS)?.permission).toBe(
      'people.shift_calendars.read',
    );
    expect(MODULE_NAVIGATION.find((n) => n.path === ROUTES.PEOPLE_ASSIGNMENTS)?.permissions).toEqual([
      'people.shift_assignments.read',
      'people.shift_assignments.read_self',
    ]);
    expect(MODULE_NAVIGATION.find((n) => n.path === ROUTES.PEOPLE_SKILLS)?.permissions).toEqual([
      'people.skills.read',
      'people.skills.verify',
      'people.skills.read_self',
    ]);

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['employees.profiles.read'], 'HR_VIEWER'),
    });

    await renderWithRouter(
      <Routes>
        <Route element={<ProtectedRoute requiredPermissions={['people.shifts.read']} />}>
          <Route path={ROUTES.PEOPLE_SHIFTS} element={<ShiftDefinitionsPage />} />
        </Route>
      </Routes>,
      [ROUTES.PEOPLE_SHIFTS],
    );
    expect(container.textContent).toContain('Access Denied');
  });

  it('renders ShiftDefinitionsPage and ShiftDetailPage, validates required shift inputs, and submits creation', async () => {
    vi.spyOn(peopleService, 'listShifts').mockResolvedValue({
      data: [buildShift()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    const createSpy = vi.spyOn(peopleService, 'createShift').mockResolvedValue(buildShift());

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['people.shifts.read', 'people.shifts.manage']),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_SHIFTS} element={<ShiftDefinitionsPage />} />
      </Routes>,
      [ROUTES.PEOPLE_SHIFTS],
    );

    expect(container.textContent).toContain('SHIFT-EVE');
    expect(container.textContent).toContain('Overnight');
    expect(container.textContent).toContain('Net 7h 30m (450m)');

    await act(async () => {
      clickButtonByText('New Shift');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(container.textContent).toContain('Shift code must be');
    expect(createSpy).not.toHaveBeenCalled();

    const codeInput = container.querySelector('input[name="shiftCode"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[name="shiftName"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(codeInput, 'shift-mrn');
      setNativeInputValue(nameInput, 'Morning CNC');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        shiftCode: 'SHIFT-MRN',
        shiftName: 'Morning CNC',
        timezone: 'Asia/Kolkata',
      }),
    );

    // Editing shift timing without entering New Effective From triggers inline validation instead of sending invalid empty date
    const updateSpy = vi.spyOn(peopleService, 'updateShift').mockResolvedValue(buildShift());
    await act(async () => {
      clickButtonByText('Revise');
    });
    const endInput = container.querySelector('[role="dialog"] input[name="endTime"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(endInput, '06:30');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(container.textContent).toContain('New Effective From');
    expect(updateSpy).not.toHaveBeenCalled();

    vi.spyOn(peopleService, 'getShiftById').mockResolvedValue(buildShift());
    vi.spyOn(peopleService, 'listShiftRevisions').mockResolvedValue([buildShift().currentRevision!]);
    vi.spyOn(peopleService, 'listShiftAssignments').mockResolvedValue({
      data: [buildAssignment()],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_SHIFT_DETAIL} element={<ShiftDetailPage />} />
      </Routes>,
      [ROUTES.peopleShiftDetail(SHIFT_1_ID)],
    );
    expect(container.textContent).toContain('Midnight Meal');
    expect(container.textContent).toContain('Initial setup');
  });

  it('renders ShiftCalendarsPage with weekly offs, holidays, exceptions, and deterministic resolution', async () => {
    vi.spyOn(peopleService, 'listCalendars').mockResolvedValue({
      data: [buildCalendarDetail()],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listShifts').mockResolvedValue({
      data: [buildShift()],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'getCalendarById').mockResolvedValue(buildCalendarDetail());
    vi.spyOn(peopleService, 'resolveCalendarDates').mockResolvedValue({
      calendarId: CAL_1_ID,
      calendarCode: 'ROLLAMO-MAIN',
      calendarName: 'Rollamo Main Plant Calendar',
      timezone: 'Asia/Kolkata',
      from: '2026-08-15',
      to: '2026-08-15',
      days: [
        {
          calendarId: CAL_1_ID,
          calendarCode: 'ROLLAMO-MAIN',
          calendarName: 'Rollamo Main Plant Calendar',
          timezone: 'Asia/Kolkata',
          productionDate: '2026-08-15',
          isoWeekday: 6,
          calendarStatus: 'NON_WORKING',
          isWorking: false,
          winningRule: 'HOLIDAY',
          winningRuleSource: 'hol-1',
          explanation: 'Holiday: Independence Day',
          originalShift: null,
          substituteShift: null,
          applicableShiftRevision: null,
          resolvedWindow: null,
          shifts: [],
        },
      ],
    });

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['people.shift_calendars.read', 'people.shift_calendars.manage', 'people.shifts.read']),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_CALENDARS} element={<ShiftCalendarsPage />} />
      </Routes>,
      [ROUTES.PEOPLE_CALENDARS],
    );
    await flushPromises();

    expect(container.textContent).toContain('ROLLAMO-MAIN');
    expect(container.textContent).toContain('Sunday');
    expect(container.textContent).toContain('Sunday plant weekly off');

    await act(async () => {
      clickButtonByText('Resolution Preview');
    });
    await flushPromises();
    expect(container.textContent).toContain('Holiday: Independence Day');
  });

  it('supports ShiftAssignmentsPage manager workflow (conflict error & supersede) and operator self-service', async () => {
    vi.spyOn(peopleService, 'listShiftAssignments').mockResolvedValue({
      data: [buildAssignment()],
      meta: { page: 1, limit: 30, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listShifts').mockResolvedValue({
      data: [buildShift()],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listCalendars').mockResolvedValue({
      data: [buildCalendarDetail()],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listOperationalEmployees').mockResolvedValue({
      data: [OP_EMP],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'resolveEmployeeAssignment').mockResolvedValue({
      employeeId: EMP_1_ID,
      from: '2026-06-02',
      to: '2026-06-02',
      days: [
        {
          productionDate: '2026-06-02',
          employee: OP_EMP,
          assignmentId: ASSIGN_1_ID,
          assignmentStatus: 'ASSIGNED_WORKING',
          assignmentRecordStatus: 'ACTIVE',
          calendarCode: 'ROLLAMO-MAIN',
          timezone: 'Asia/Kolkata',
          shiftDefinition: {
            shiftDefinitionId: SHIFT_1_ID,
            shiftCode: 'SHIFT-EVE',
            shiftName: 'Evening Production Shift',
            category: 'EVENING',
            isActive: true,
          },
          originalShift: null,
          substituteShift: null,
          applicableShiftRevision: buildShift().currentRevision,
          startsAtUtc: '2026-06-02T16:30:00.000Z',
          endsAtUtc: '2026-06-03T00:30:00.000Z',
          endLocalDate: '2026-06-03',
          calendarWorkingStatus: 'WORKING',
          isWorking: true,
          winningCalendarRule: 'REGULAR_SCHEDULE',
          explanation: 'Scheduled on Evening Production Shift',
        },
      ],
    });
    const supersedeSpy = vi.spyOn(peopleService, 'supersedeShiftAssignment').mockResolvedValue({
      closedAssignment: buildAssignment(),
      newAssignment: buildAssignment(),
    });

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser([
        'people.shift_assignments.read',
        'people.shift_assignments.manage',
        'people.operational_directory.read',
      ]),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_ASSIGNMENTS} element={<ShiftAssignmentsPage />} />
      </Routes>,
      [ROUTES.PEOPLE_ASSIGNMENTS],
    );

    expect(container.textContent).toContain('EMP-101 — Ramesh Nair');
    expect(container.textContent).toContain('Q2 CNC Turning Evening Roster');

    await act(async () => {
      clickButtonByText('Supersede');
    });
    const reasonInput = container.querySelector(
      '[role="dialog"] input[placeholder*="reason" i], [role="dialog"] input',
    ) as HTMLInputElement;
    // Set new effective date & reason inside supersede dialog
    const inputs = Array.from(container.querySelectorAll('[role="dialog"] input')) as HTMLInputElement[];
    const dateInput = inputs.find((i) => i.type === 'date')!;
    const txtInput = inputs.find((i) => i.type !== 'date') ?? reasonInput;
    await act(async () => {
      setNativeInputValue(dateInput, '2026-07-01');
      setNativeInputValue(txtInput, 'Line rotation to Morning');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(supersedeSpy).toHaveBeenCalledWith(
      ASSIGN_1_ID,
      expect.objectContaining({
        effectiveFrom: '2026-07-01',
        reason: 'Line rotation to Morning',
      }),
    );

    // Operator self-service mode hides manager buttons & uses /my endpoint
    const mySpy = vi.spyOn(peopleService, 'listMyShiftAssignments').mockResolvedValue({
      data: { employee: OP_EMP, items: [buildAssignment()] },
      meta: { page: 1, limit: 30, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'resolveMyAssignment').mockResolvedValue({
      employeeId: EMP_1_ID,
      from: '2026-06-02',
      to: '2026-06-02',
      days: [],
    });

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['people.shift_assignments.read_self'], 'OPERATOR', USER_OP_ID),
    });
    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_ASSIGNMENTS} element={<ShiftAssignmentsPage />} />
      </Routes>,
      [ROUTES.PEOPLE_ASSIGNMENTS],
    );
    expect(mySpy).toHaveBeenCalled();
    expect(container.textContent).not.toContain('Assign Shift');
    expect(container.textContent).not.toContain('Supersede');
  });

  it('supports SkillMatrixPage verification/download and live EmployeeProfileDetailPage integration', async () => {
    vi.spyOn(peopleService, 'getSkillMatrix').mockResolvedValue({
      data: {
        referenceDate: '2026-06-01',
        summary: {
          totalEmployeesEvaluated: 1,
          totalSkillsEvaluated: 1,
          verifiedCount: 0,
          pendingVerificationCount: 1,
          draftCount: 0,
          expiredCount: 0,
          expiringWithin30DaysCount: 0,
        },
        proficiencyDistribution: [],
        departmentBreakdown: [],
        columns: [
          {
            id: SKILL_DEF_ID,
            skillCode: 'CNC-SETUP-L2',
            skillName: 'CNC Milling 5-Axis Setup',
            categoryName: 'CNC Machining',
            requiresVerification: true,
            requiresExpiry: true,
          },
        ],
        rows: [
          {
            employee: OP_EMP,
            skills: {
              [SKILL_DEF_ID]: {
                recordId: EMP_SKILL_ID,
                status: 'PENDING_VERIFICATION',
                effectiveStatus: 'PENDING_VERIFICATION',
                proficiencyLevelCode: 'L3',
                proficiencyLevelName: 'Independent Operator',
                levelRank: 3,
                expiryDate: '2027-05-01',
                isCurrentlyVerified: false,
                daysUntilExpiry: 320,
              },
            },
          },
        ],
      },
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listEmployeeSkills').mockResolvedValue({
      data: [buildSkillRecord()],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listSkillCategories').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
    });
    vi.spyOn(peopleService, 'listProficiencyScales').mockResolvedValue([]);
    vi.spyOn(peopleService, 'listSkillDefinitions').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 100, total: 0, totalPages: 1 },
    });
    const downloadSpy = vi.spyOn(peopleService, 'downloadSkillDocument').mockResolvedValue(undefined);
    const verifySpy = vi
      .spyOn(peopleService, 'verifyEmployeeSkill')
      .mockResolvedValue(buildSkillRecord({ status: 'VERIFIED', effectiveStatus: 'VERIFIED', isCurrentlyVerified: true }));

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['people.skills.read', 'people.skills.verify'], 'QUALITY_HEAD', '99999999-0000-4000-8000-000000000099'),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_SKILLS} element={<SkillMatrixPage />} />
      </Routes>,
      [ROUTES.PEOPLE_SKILLS],
    );

    expect(container.textContent).toContain('CNC-SETUP-L2');
    expect(container.textContent).toContain('L3 · PENDING_VERIFICATION');

    await act(async () => {
      clickButtonByText('Verification & Records');
    });
    await flushPromises();

    expect(container.textContent).toContain('cnc-cert.pdf');
    await act(async () => {
      clickButtonByText('cnc-cert.pdf');
    });
    expect(downloadSpy).toHaveBeenCalledWith(EMP_SKILL_ID, DOC_1_ID, 'cnc-cert.pdf');

    await act(async () => {
      clickButtonByText('Verify');
    });
    const verifyInput = container.querySelector('[role="dialog"] input') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(verifyInput, 'Verified practical tolerance test');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(verifySpy).toHaveBeenCalledWith(
      EMP_SKILL_ID,
      expect.objectContaining({
        decision: 'APPROVE',
        reason: 'Verified practical tolerance test',
      }),
    );

    // Upload modal for QUALITY_HEAD (verify without manage) filters Document Kind strictly to VERIFICATION_EVIDENCE
    await act(async () => {
      clickButtonByText('Upload');
    });
    const uploadSelect = container.querySelector('[role="dialog"] select') as HTMLSelectElement;
    expect(Array.from(uploadSelect.options).map((o) => o.value)).toEqual(['VERIFICATION_EVIDENCE']);
    await act(async () => {
      clickButtonByText('Cancel', container.querySelector('[role="dialog"]')!);
    });

    // Self-submitted / self-created record displays SoD Locked instead of Verify button
    vi.spyOn(peopleService, 'listEmployeeSkills').mockResolvedValue({
      data: [buildSkillRecord({ createdBy: '99999999-0000-4000-8000-000000000099', submittedBy: '99999999-0000-4000-8000-000000000099' })],
      meta: { page: 1, limit: 50, total: 1, totalPages: 1 },
    });
    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_SKILLS} element={<SkillMatrixPage />} />
      </Routes>,
      [ROUTES.PEOPLE_SKILLS],
    );
    await act(async () => {
      clickButtonByText('Verification & Records');
    });
    await flushPromises();
    expect(container.textContent).toContain('SoD Locked');
    expect(
      Array.from(container.querySelectorAll('button')).some((b) => b.textContent?.trim() === 'Verify'),
    ).toBe(false);

    // Live integration on EmployeeProfileDetailPage
    vi.spyOn(peopleService, 'getEmployeeById').mockResolvedValue({
      ...OP_EMP,
      userId: USER_OP_ID,
      phone: '+91 98765 11111',
      email: 'ramesh@rollamo.in',
      joinedAt: '2024-03-15T00:00:00.000Z',
      createdAt: '2026-01-01T00:00:00.000Z',
      updatedAt: '2026-01-01T00:00:00.000Z',
      linkedUser: { id: USER_OP_ID, email: 'ramesh@rollamo.in', status: 'ACTIVE' },
    } satisfies EmployeeProfile);
    vi.spyOn(peopleService, 'listShiftAssignments').mockResolvedValue({
      data: [buildAssignment()],
      meta: { page: 1, limit: 10, total: 1, totalPages: 1 },
    });

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser([
        'employees.profiles.read',
        'people.shift_assignments.read',
        'people.skills.read',
      ]),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.PEOPLE_DETAIL} element={<EmployeeProfileDetailPage />} />
      </Routes>,
      [ROUTES.peopleDetail(EMP_1_ID)],
    );
    expect(container.textContent).toContain('SHIFT-EVE — Evening Production Shift');
    expect(container.textContent).toContain('CNC-SETUP-L2 — CNC Milling 5-Axis Setup');
  });
});
