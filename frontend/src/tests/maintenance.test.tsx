// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { MachineWorkspacePage } from '@/modules/machines/pages/MachineWorkspacePage';
import { MaintenanceConsolePage } from '@/modules/machines/pages/MaintenanceConsolePage';
import { MaintenanceOrderWorkspacePage } from '@/modules/machines/pages/MaintenanceOrderWorkspacePage';
import { MaintenancePlanDetailPage } from '@/modules/machines/pages/MaintenancePlanDetailPage';
import { machinesService } from '@/modules/machines/services/machines.service';
import { maintenanceService } from '@/modules/machines/services/maintenance.service';
import { peopleService } from '@/modules/people/services/people.service';
import type {
  MachineCategoryRecord,
  MachineDetailRecord,
  MachineRecord,
} from '@/modules/machines/types/machines.types';
import type {
  MaintenanceOrderDetailRecord,
  MaintenanceOrderSummaryRecord,
  MaintenancePlanDetailRecord,
  MaintenancePlanSummaryRecord,
} from '@/modules/machines/types/maintenance.types';
import { getPermittedUploadDocumentKinds } from '@/modules/machines/utils/maintenanceFormat';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER_PM_ID = '11111111-1111-4111-8111-111111111101';
const USER_TECH_ID = '11111111-1111-4111-8111-111111111102';
const USER_QA_ID = '11111111-1111-4111-8111-111111111103';
const USER_OP_ID = '11111111-1111-4111-8111-111111111104';
const MACHINE_ID = '33333333-3333-4333-8333-333333333301';
const CAT_ID = '22222222-2222-4222-8222-222222222201';
const PLAN_ID = '44444444-4444-4444-8444-444444444401';
const ORDER_1_ID = '55555555-5555-4555-8555-555555555501';
const ORDER_2_ID = '55555555-5555-4555-8555-555555555502';
const EMP_TECH_ID = '66666666-6666-4666-8666-666666666601';

const ALL_PM_PERMS = [
  'machines.master.read',
  'machines.master.update',
  'machines.maintenance.read',
  'machines.maintenance.report',
  'machines.maintenance_plans.manage',
  'machines.maintenance.assign',
  'machines.maintenance.manage',
  'machines.maintenance.verify',
  'machines.maintenance.release',
  'machines.maintenance.postpone',
  'machines.maintenance.cancel',
  'people.operational_directory.read',
];

function buildUser(
  permissions: string[],
  id = USER_PM_ID,
  roleCode = 'PRODUCTION_MANAGER',
): AuthenticatedUser {
  return {
    id,
    email: `${roleCode.toLowerCase()}@rollamo.in`,
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: `role-${roleCode}`, code: roleCode, name: roleCode }],
    permissions,
  };
}

const SAMPLE_CATEGORY: MachineCategoryRecord = {
  id: CAT_ID,
  code: 'CNC_TURNING',
  name: 'CNC Turning',
  description: null,
  sortOrder: 1,
  isSystem: true,
  isActive: true,
  createdAt: '2026-06-01T08:00:00.000Z',
  updatedAt: '2026-06-01T08:00:00.000Z',
};

function buildMachine(overrides: Partial<MachineRecord> = {}): MachineRecord {
  return {
    id: MACHINE_ID,
    machineCode: 'CNC-T-01',
    machineName: 'Haas ST-20 CNC Lathe',
    categoryId: CAT_ID,
    category: { id: CAT_ID, code: 'CNC_TURNING', name: 'CNC Turning' },
    manufacturer: 'Haas Automation',
    model: 'ST-20Y',
    serialNumber: 'SN-ST20-8891',
    assetTag: 'AST-101',
    commissioningDate: '2024-06-15',
    locationDescription: 'Bay A — Cell 1',
    specificationsJson: {},
    status: 'BREAKDOWN',
    statusReason: 'Corrective breakdown MNT-2026-000001',
    statusUpdatedAt: '2026-08-01T08:00:00.000Z',
    statusUpdatedBy: USER_OP_ID,
    isActive: true,
    deactivatedAt: null,
    deactivatedBy: null,
    deactivationReason: null,
    notes: null,
    createdBy: USER_PM_ID,
    updatedBy: USER_PM_ID,
    createdAt: '2026-06-01T08:00:00.000Z',
    updatedAt: '2026-08-01T08:00:00.000Z',
    ...overrides,
  };
}

function buildMachineDetail(overrides: Partial<MachineDetailRecord> = {}): MachineDetailRecord {
  return {
    ...buildMachine(overrides),
    statusHistory: overrides.statusHistory ?? [
      {
        id: 'hist-1',
        machineId: MACHINE_ID,
        fromStatus: 'IDLE',
        toStatus: 'BREAKDOWN',
        reason: 'Corrective breakdown MNT-2026-000001',
        changedBy: USER_OP_ID,
        changedAt: '2026-08-01T08:00:00.000Z',
      },
    ],
  };
}

function buildPlanSummary(
  overrides: Partial<MaintenancePlanSummaryRecord> = {},
): MaintenancePlanSummaryRecord {
  return {
    id: PLAN_ID,
    machineId: MACHINE_ID,
    planCode: 'PM-SPINDLE-01',
    planName: 'Monthly Spindle Runout Check',
    maintenanceCategory: 'SPINDLE_SERVICE',
    description: 'Check spindle taper and lube pressure',
    recurrenceUnit: 'MONTHLY',
    intervalValue: 1,
    recurrenceAnchorMode: 'FIXED_CALENDAR',
    anchorDate: '2026-08-10',
    nextNominalDate: '2026-08-10',
    nextDueDate: '2026-08-10',
    leadTimeDays: 3,
    checklistTemplateJson: [
      { stepKey: 'lube_pressure', label: 'Check lube bar pressure', isRequired: true },
    ],
    requiresVerification: true,
    maxPostponementsPerCycle: null,
    maxPostponementExtensionDays: null,
    isActive: true,
    deactivatedAt: null,
    deactivatedBy: null,
    deactivationReason: null,
    createdBy: USER_PM_ID,
    updatedBy: USER_PM_ID,
    createdAt: '2026-07-01T08:00:00.000Z',
    updatedAt: '2026-07-01T08:00:00.000Z',
    machine: {
      id: MACHINE_ID,
      machineCode: 'CNC-T-01',
      machineName: 'Haas ST-20 CNC Lathe',
      status: 'BREAKDOWN',
      isActive: true,
    },
    ...overrides,
  };
}

function buildPlanDetail(
  overrides: Partial<MaintenancePlanDetailRecord> = {},
): MaintenancePlanDetailRecord {
  return {
    ...buildPlanSummary(overrides),
    postponements: overrides.postponements ?? [],
  };
}

function buildOrderSummary(
  overrides: Partial<MaintenanceOrderSummaryRecord> = {},
): MaintenanceOrderSummaryRecord {
  return {
    id: ORDER_1_ID,
    ticketNumber: 'MNT-2026-000001',
    machineId: MACHINE_ID,
    planId: null,
    maintenanceType: 'CORRECTIVE',
    severity: 'CRITICAL',
    status: 'REPORTED',
    occurrenceKey: null,
    nominalScheduledDate: null,
    dueDate: '2026-08-05',
    title: 'Hydraulic coolant pump seal leak',
    problemDescription: 'Pressure drop below 150 bar',
    requiresVerification: true,
    blockingHoldActive: true,
    reportedByUserId: USER_OP_ID,
    reportedAt: '2026-08-01T08:00:00.000Z',
    assignedEmployeeId: null,
    assignedByUserId: null,
    assignedAt: null,
    startedByUserId: null,
    startedAt: null,
    diagnosisSummary: null,
    workNotes: null,
    checklistExecutionJson: [],
    downtimeStartedAt: null,
    downtimeEndedAt: null,
    downtimeMinutes: null,
    completedByUserId: null,
    completedAt: null,
    verificationNotes: null,
    verifiedByUserId: null,
    verifiedAt: null,
    releasedByUserId: null,
    releasedAt: null,
    releaseNotes: null,
    closedByUserId: null,
    closedAt: null,
    closureNotes: null,
    cancelledByUserId: null,
    cancelledAt: null,
    cancellationReason: null,
    createdAt: '2026-08-01T08:00:00.000Z',
    updatedAt: '2026-08-01T08:00:00.000Z',
    machine: {
      id: MACHINE_ID,
      machineCode: 'CNC-T-01',
      machineName: 'Haas ST-20 CNC Lathe',
      status: 'BREAKDOWN',
      isActive: true,
    },
    assignedEmployee: null,
    ...overrides,
  };
}

function buildOrderDetail(
  overrides: Partial<MaintenanceOrderDetailRecord> = {},
): MaintenanceOrderDetailRecord {
  return {
    ...buildOrderSummary(overrides),
    plan: overrides.plan ?? null,
    documents: overrides.documents ?? [],
    events: overrides.events ?? [],
  };
}

let container: HTMLDivElement;
let root: Root;

function createTestQueryClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });
}

async function flushPromises(rounds = 5) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

let renderSeq = 0;

async function renderWithRouter(ui: React.ReactElement, initialEntries: string[] = ['/']) {
  renderSeq += 1;
  const qc = createTestQueryClient();
  await act(async () => {
    root.render(
      <QueryClientProvider key={renderSeq} client={qc}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await flushPromises();
  return qc;
}

function setNativeInputValue(
  input: HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement,
  value: string,
) {
  const proto =
    input instanceof HTMLSelectElement
      ? HTMLSelectElement.prototype
      : input instanceof HTMLTextAreaElement
        ? HTMLTextAreaElement.prototype
        : HTMLInputElement.prototype;
  const descriptor = Object.getOwnPropertyDescriptor(proto, 'value');
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.dispatchEvent(new Event('change', { bubbles: true }));
}

function clickButtonByText(text: string): HTMLButtonElement {
  const btn = Array.from(container.querySelectorAll('button')).find((b) =>
    b.textContent?.includes(text),
  );
  if (!btn) {
    throw new Error(`Button containing "${text}" not found`);
  }
  btn.click();
  return btn;
}

describe('Maintenance Frontend (Phase 12B.1.2)', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_PM_PERMS),
    });
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers Maintenance navigation and blocks unauthorized users via ProtectedRoute', async () => {
    const navItem = MODULE_NAVIGATION.find((n) => n.id === 'machine-maintenance');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.MACHINES_MAINTENANCE);
    expect(navItem?.permission).toBe('machines.maintenance.read');

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['machines.master.read'], USER_OP_ID, 'EMPLOYEE'),
    });

    await renderWithRouter(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="machines.maintenance.read" />}>
          <Route path={ROUTES.MACHINES_MAINTENANCE} element={<MaintenanceConsolePage />} />
        </Route>
      </Routes>,
      [ROUTES.MACHINES_MAINTENANCE],
    );

    expect(container.textContent).toContain('Access Denied');
    expect(container.textContent).toContain('machines.maintenance.read');
  });

  it('renders due/overdue PM metrics and active blocking holds on Maintenance Overview, and supports breakdown creation', async () => {
    vi.spyOn(machinesService, 'listCategories').mockResolvedValue([SAMPLE_CATEGORY]);
    vi.spyOn(machinesService, 'listMachines').mockResolvedValue({
      data: [buildMachine()],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listPlans').mockResolvedValue({
      data: [buildPlanSummary()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listOrders').mockImplementation(async (q) => {
      if (q?.status === 'DUE') {
        return { data: [], meta: { page: 1, limit: 5, total: 2, totalPages: 1 } };
      }
      if (q?.status === 'OVERDUE') {
        return { data: [], meta: { page: 1, limit: 5, total: 1, totalPages: 1 } };
      }
      return {
        data: [buildOrderSummary()],
        meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
      };
    });

    const createSpy = vi
      .spyOn(maintenanceService, 'createCorrectiveOrder')
      .mockResolvedValue(buildOrderDetail({ id: ORDER_2_ID, ticketNumber: 'MNT-2026-000002' }));

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES_MAINTENANCE} element={<MaintenanceConsolePage />} />
        <Route
          path={ROUTES.MAINTENANCE_ORDER_DETAIL}
          element={<div data-testid="order-dest">Order Workspace Navigated</div>}
        />
      </Routes>,
      [ROUTES.MACHINES_MAINTENANCE],
    );

    expect(container.textContent).toContain('Due Preventive PM');
    expect(container.textContent).toContain('Overdue PM');
    expect(container.textContent).toContain('Machines Held Out of Production (1)');
    expect(container.textContent).toContain('MNT-2026-000001');

    // Open Breakdown modal & report breakdown
    await act(async () => {
      clickButtonByText('Report Breakdown');
    });
    const titleInput = container.querySelector('input[name="breakdownTitle"]') as HTMLInputElement;
    expect(titleInput).toBeTruthy();

    await act(async () => {
      setNativeInputValue(titleInput, 'Main spindle drive fault alarm');
    });
    await act(async () => {
      clickButtonByText('Report Breakdown & Hold Machine');
    });
    await flushPromises();

    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        machineId: MACHINE_ID,
        title: 'Main spindle drive fault alarm',
      }),
    );
    expect(container.textContent).toContain('Order Workspace Navigated');
  });

  it('supports PM plan creation and hides management actions for read-only users', async () => {
    vi.spyOn(machinesService, 'listCategories').mockResolvedValue([SAMPLE_CATEGORY]);
    vi.spyOn(machinesService, 'listMachines').mockResolvedValue({
      data: [buildMachine({ status: 'IDLE' })],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listOrders').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listPlans').mockResolvedValue({
      data: [buildPlanSummary()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    const createPlanSpy = vi
      .spyOn(maintenanceService, 'createPlan')
      .mockResolvedValue(buildPlanDetail());

    // First verify OPERATOR cannot see Create PM Plan or Generate Schedules
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(
        ['machines.master.read', 'machines.maintenance.read', 'machines.maintenance.report'],
        USER_OP_ID,
        'OPERATOR',
      ),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES_MAINTENANCE} element={<MaintenanceConsolePage />} />
      </Routes>,
      [ROUTES.MACHINES_MAINTENANCE],
    );

    expect(container.textContent).not.toContain('Create PM Plan');
    expect(container.textContent).not.toContain('Generate Schedules');
    expect(container.textContent).toContain('Report Breakdown');

    // Now render as Production Manager and create a PM plan
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_PM_PERMS),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES_MAINTENANCE} element={<MaintenanceConsolePage />} />
        <Route path={ROUTES.MAINTENANCE_PLAN_DETAIL} element={<div>Plan Created OK</div>} />
      </Routes>,
      [ROUTES.MACHINES_MAINTENANCE],
    );

    await act(async () => {
      clickButtonByText('Create PM Plan');
    });

    const codeInput = container.querySelector('input[name="planCode"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[name="planName"]') as HTMLInputElement;
    const anchorInput = container.querySelector('input[name="anchorDate"]') as HTMLInputElement;

    await act(async () => {
      setNativeInputValue(codeInput, 'PM-CHK-99');
      setNativeInputValue(nameInput, 'Quarterly Axis Calibration');
      setNativeInputValue(anchorInput, '2026-09-15');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();

    expect(createPlanSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        machineId: MACHINE_ID,
        planCode: 'PM-CHK-99',
        planName: 'Quarterly Axis Calibration',
        anchorDate: '2026-09-15',
      }),
    );
    expect(container.textContent).toContain('Plan Created OK');
  });

  it('displays original nominal date vs revised due date on PM Plan detail and enforces postponement validation', async () => {
    vi.spyOn(machinesService, 'listMachines').mockResolvedValue({
      data: [buildMachine()],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listOrders').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 25, total: 0, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'getPlanDetail').mockResolvedValue(
      buildPlanDetail({
        anchorDate: '2026-08-10',
        nextNominalDate: '2026-08-10',
        nextDueDate: '2026-08-15',
        postponements: [
          {
            id: 'pp-1',
            planId: PLAN_ID,
            maintenanceOrderId: null,
            nominalScheduledDate: '2026-08-10',
            occurrenceKey: `${PLAN_ID}:2026-08-10`,
            previousDueDate: '2026-08-10',
            revisedDueDate: '2026-08-15',
            reason: 'Initial batch extension',
            requestedByUserId: USER_PM_ID,
            approvedByUserId: USER_PM_ID,
            approvedAt: '2026-08-08T10:00:00.000Z',
            createdAt: '2026-08-08T10:00:00.000Z',
          },
        ],
      }),
    );
    const postponeSpy = vi
      .spyOn(maintenanceService, 'postponePlan')
      .mockResolvedValue(buildPlanDetail({ nextDueDate: '2026-08-22' }));

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MAINTENANCE_PLAN_DETAIL} element={<MaintenancePlanDetailPage />} />
      </Routes>,
      [ROUTES.maintenancePlanDetail(PLAN_ID)],
    );

    expect(container.textContent).toContain('2026-08-10');
    expect(container.textContent).toContain('2026-08-15');
    expect(container.textContent).toContain('Initial batch extension');

    await act(async () => {
      clickButtonByText('Postpone Due Date');
    });

    const dateInput = container.querySelector('input[name="revisedDueDate"]') as HTMLInputElement;
    const reasonInput = container.querySelector('#postpone-reason') as HTMLTextAreaElement;

    // Earlier date should fail client-side validation cleanly
    await act(async () => {
      setNativeInputValue(dateInput, '2026-08-14');
      setNativeInputValue(reasonInput, 'Priority order running');
    });
    await act(async () => {
      clickButtonByText('Approve Postponement');
    });
    expect(container.textContent).toContain('strictly after current due date');
    expect(postponeSpy).not.toHaveBeenCalled();

    // Valid revised date submits
    await act(async () => {
      setNativeInputValue(dateInput, '2026-08-22');
    });
    await act(async () => {
      clickButtonByText('Approve Postponement');
    });
    await flushPromises();

    expect(postponeSpy).toHaveBeenCalledWith(PLAN_ID, {
      revisedDueDate: '2026-08-22',
      reason: 'Priority order running',
    });
  });

  it('enforces checklist completion, self-verification/self-release segregation, separate RELEASED -> CLOSED workflow, and evidence authorization', async () => {
    // 1) Upload role hint rules
    expect(
      getPermittedUploadDocumentKinds(
        buildUser(['machines.maintenance.report'], USER_OP_ID, 'OPERATOR'),
        buildOrderDetail({ status: 'REPORTED', reportedByUserId: USER_OP_ID }),
      ),
    ).toEqual(['BREAKDOWN_PHOTO']);

    expect(
      getPermittedUploadDocumentKinds(
        buildUser(['machines.maintenance.verify'], USER_PM_ID, 'SUPER_ADMIN'),
        buildOrderDetail({ status: 'WORK_COMPLETED', completedByUserId: USER_PM_ID }),
      ),
    ).toEqual([]);

    // 2) Technician sees Start / Complete; missing required checklist blocks completion
    const inProgressOrder = buildOrderDetail({
      status: 'IN_PROGRESS',
      checklistExecutionJson: [
        { stepKey: 'seal_check', label: 'Inspect pump seal torque', isRequired: true, completed: false },
      ],
    });
    vi.spyOn(maintenanceService, 'getOrderDetail').mockResolvedValue(inProgressOrder);
    const completeSpy = vi
      .spyOn(maintenanceService, 'completeOrder')
      .mockResolvedValue(buildOrderDetail({ status: 'WORK_COMPLETED', completedByUserId: USER_TECH_ID }));

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(
        ['machines.master.read', 'machines.maintenance.read', 'machines.maintenance.manage'],
        USER_TECH_ID,
        'MAINTENANCE_TECHNICIAN',
      ),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MAINTENANCE_ORDER_DETAIL} element={<MaintenanceOrderWorkspacePage />} />
      </Routes>,
      [ROUTES.maintenanceOrderDetail(ORDER_1_ID)],
    );

    await act(async () => {
      clickButtonByText('Complete Work');
    });
    await act(async () => {
      clickButtonByText('Mark Work Complete');
    });
    expect(container.textContent).toContain('Required checklist step "Inspect pump seal torque"');
    expect(completeSpy).not.toHaveBeenCalled();

    const stepCheckbox = container.querySelector('form input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      stepCheckbox.click();
    });
    await act(async () => {
      clickButtonByText('Mark Work Complete');
    });
    await flushPromises();
    expect(completeSpy).toHaveBeenCalledTimes(1);

    // 3) SUPER_ADMIN completer sees segregation warning and cannot self-verify
    const completedOrder = buildOrderDetail({
      status: 'WORK_COMPLETED',
      completedByUserId: USER_PM_ID,
      completedAt: '2026-08-01T10:00:00.000Z',
    });
    vi.spyOn(maintenanceService, 'getOrderDetail').mockResolvedValue(completedOrder);
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_PM_PERMS, USER_PM_ID, 'SUPER_ADMIN'),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MAINTENANCE_ORDER_DETAIL} element={<MaintenanceOrderWorkspacePage />} />
      </Routes>,
      [ROUTES.maintenanceOrderDetail(ORDER_1_ID)],
    );

    expect(container.textContent).toContain('Segregation of duties active');
    await act(async () => {
      clickButtonByText('Verify Repair');
    });
    expect(container.textContent).toContain('cannot independently verify your own work');

    // 4) Independent release transitions to RELEASED, then distinct Close Ticket transitions RELEASED -> CLOSED
    const verifiedOrder = buildOrderDetail({
      status: 'VERIFIED',
      completedByUserId: USER_TECH_ID,
      verifiedByUserId: USER_QA_ID,
      documents: [
        {
          id: 'link-1',
          maintenanceOrderId: ORDER_1_ID,
          documentId: 'doc-1',
          documentKind: 'VERIFICATION_EVIDENCE',
          remarks: 'QA test log',
          uploadedByUserId: USER_QA_ID,
          uploadedAt: '2026-08-01T11:00:00.000Z',
          fileName: 'qa-check.pdf',
          mimeType: 'application/pdf',
          fileSizeBytes: 2048,
          sha256Checksum: 'a'.repeat(64),
          isActive: true,
        },
      ],
    });
    const releasedOrder = buildOrderDetail({
      ...verifiedOrder,
      status: 'RELEASED',
      blockingHoldActive: false,
      releasedByUserId: USER_PM_ID,
      releasedAt: '2026-08-01T12:00:00.000Z',
      releaseNotes: 'Hold cleared cleanly',
    });
    const getDetailSpy = vi
      .spyOn(maintenanceService, 'getOrderDetail')
      .mockResolvedValue(verifiedOrder);
    const releaseSpy = vi
      .spyOn(maintenanceService, 'releaseOrder')
      .mockImplementation(async () => {
        getDetailSpy.mockResolvedValue(releasedOrder);
        return releasedOrder;
      });
    const closeSpy = vi
      .spyOn(maintenanceService, 'closeOrder')
      .mockResolvedValue(
        buildOrderDetail({
          ...releasedOrder,
          status: 'CLOSED',
          closedByUserId: USER_PM_ID,
          closedAt: '2026-08-01T12:30:00.000Z',
        }),
      );
    const dlSpy = vi.spyOn(maintenanceService, 'downloadOrderDocument').mockResolvedValue();

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MAINTENANCE_ORDER_DETAIL} element={<MaintenanceOrderWorkspacePage />} />
      </Routes>,
      [ROUTES.maintenanceOrderDetail(ORDER_1_ID)],
    );

    // Check private document download
    await act(async () => {
      clickButtonByText('Evidence Vault (1)');
    });
    await act(async () => {
      clickButtonByText('Download');
    });
    expect(dlSpy).toHaveBeenCalledWith(ORDER_1_ID, 'doc-1', 'qa-check.pdf');

    await act(async () => {
      clickButtonByText('Release Hold');
    });
    const relNotesInput = container.querySelector('#release-notes') as HTMLTextAreaElement;
    await act(async () => {
      setNativeInputValue(relNotesInput, 'Cleared for production');
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(releaseSpy).toHaveBeenCalledWith(ORDER_1_ID, { releaseNotes: 'Cleared for production' });

    // Now Close Ticket is visible on RELEASED order
    await act(async () => {
      clickButtonByText('Close Ticket');
    });
    await act(async () => {
      clickButtonByText('Close Order');
    });
    await flushPromises();
    expect(closeSpy).toHaveBeenCalledWith(ORDER_1_ID, { closureNotes: null });
  });

  it('shows active blocking holds and conflict errors cleanly inside Machine Workspace integration', async () => {
    vi.spyOn(machinesService, 'getMachineDetail').mockResolvedValue(buildMachineDetail());
    vi.spyOn(maintenanceService, 'listOrders').mockResolvedValue({
      data: [
        buildOrderSummary({ id: ORDER_1_ID, ticketNumber: 'MNT-2026-000001' }),
        buildOrderSummary({
          id: ORDER_2_ID,
          ticketNumber: 'MNT-2026-000002',
          title: 'Safety interlock guard fault',
        }),
      ],
      meta: { page: 1, limit: 10, total: 2, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listPlans').mockResolvedValue({
      data: [buildPlanSummary()],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    vi.spyOn(machinesService, 'changeMachineStatus').mockRejectedValue(
      new NormalizedApiError(
        409,
        'CONFLICT',
        'Machine has 2 active blocking maintenance hold(s); complete and authorize return-to-service release before transitioning.',
      ),
    );

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_DETAIL} element={<MachineWorkspacePage />} />
      </Routes>,
      [ROUTES.machineDetail(MACHINE_ID)],
    );

    // Top banner shows why machine cannot transition to RUNNING
    expect(container.textContent).toContain('2 active blocking maintenance hold(s)');
    expect(container.textContent).toContain('MNT-2026-000001');
    expect(container.textContent).toContain('MNT-2026-000002');

    // Open Maintenance & Holds tab
    await act(async () => {
      clickButtonByText('Maintenance & Holds');
    });
    await flushPromises();
    expect(container.textContent).toContain('Open Maintenance Orders (2)');
    expect(container.textContent).toContain('Preventive Maintenance Plans (1)');

    // 409 Conflict from backend surfaces clearly inside status transition modal
    await act(async () => {
      clickButtonByText('Change Status');
    });
    const statusReason = container.querySelector('#machine-status-reason') as HTMLTextAreaElement;
    await act(async () => {
      setNativeInputValue(statusReason, 'Trying to force RUNNING');
    });
    await act(async () => {
      clickButtonByText('Confirm Status Change');
    });
    await flushPromises();
    expect(container.textContent).toContain('2 active blocking maintenance hold(s)');
  });

  it('uses OperationalEmployeeSelector instead of UUID fallback and surfaces backend 409 assignment errors inside Order Workspace', async () => {
    vi.spyOn(maintenanceService, 'getOrderDetail').mockResolvedValue(buildOrderDetail());
    const lookupSpy = vi.spyOn(peopleService, 'listOperationalEmployees').mockResolvedValue({
      data: [
        {
          id: EMP_TECH_ID,
          employeeCode: 'EMP-TECH-01',
          firstName: 'Ramesh',
          lastName: 'Nair',
          designation: 'Millwright',
          department: 'Maintenance',
          employmentStatus: 'ACTIVE',
          isActive: true,
        },
      ],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'assignOrder').mockRejectedValue(
      new NormalizedApiError(
        409,
        'CONFLICT',
        'Employee "EMP-TECH-01" is not active/eligible for assignment',
      ),
    );
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_PM_PERMS),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MAINTENANCE_ORDER_DETAIL} element={<MaintenanceOrderWorkspacePage />} />
      </Routes>,
      [ROUTES.maintenanceOrderDetail(ORDER_1_ID)],
    );

    await act(async () => {
      clickButtonByText('Assign Technician');
    });
    await flushPromises();
    expect(lookupSpy).toHaveBeenCalled();
    expect(container.querySelector('input[name="assignedEmployeeUuid"]')).toBeNull();
    expect(container.textContent).toContain('EMP-TECH-01');

    await act(async () => {
      const radioBtn = container.querySelector('[role="radio"]') as HTMLButtonElement;
      radioBtn.click();
    });
    await act(async () => {
      const form = container.querySelector('[role="dialog"] form')!;
      form.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true }));
    });
    await flushPromises();
    expect(container.textContent).toContain('not active/eligible');
  });

  it('shows operational directory permission notice when actor lacks people.operational_directory.read', async () => {
    vi.spyOn(maintenanceService, 'getOrderDetail').mockResolvedValue(buildOrderDetail());
    const lookupSpy = vi.spyOn(peopleService, 'listOperationalEmployees');
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['machines.master.read', 'machines.maintenance.read', 'machines.maintenance.assign']),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MAINTENANCE_ORDER_DETAIL} element={<MaintenanceOrderWorkspacePage />} />
      </Routes>,
      [ROUTES.maintenanceOrderDetail(ORDER_1_ID)],
    );

    await act(async () => {
      clickButtonByText('Assign Technician');
    });
    await flushPromises();
    expect(lookupSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('people.operational_directory.read');
  });

  it('passes server-side dueDate filter to maintenanceService.listOrders on Orders tab', async () => {
    vi.spyOn(machinesService, 'listCategories').mockResolvedValue([SAMPLE_CATEGORY]);
    vi.spyOn(machinesService, 'listMachines').mockResolvedValue({
      data: [buildMachine()],
      meta: { page: 1, limit: 100, total: 1, totalPages: 1 },
    });
    const listOrdersSpy = vi.spyOn(maintenanceService, 'listOrders').mockResolvedValue({
      data: [buildOrderSummary({ dueDate: '2026-08-05' })],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(maintenanceService, 'listPlans').mockResolvedValue({
      data: [buildPlanSummary()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_PM_PERMS),
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES_MAINTENANCE} element={<MaintenanceConsolePage />} />
      </Routes>,
      [ROUTES.machinesMaintenance({ tab: 'orders' })],
    );

    const dueInput = container.querySelector('input[name="orderDueDateFilter"]') as HTMLInputElement;
    expect(dueInput).toBeTruthy();
    await act(async () => {
      setNativeInputValue(dueInput, '2026-08-05');
    });
    await flushPromises();

    expect(listOrdersSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        page: 1,
        dueDate: '2026-08-05',
      }),
    );
  });
});
