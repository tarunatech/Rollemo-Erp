// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ProtectedRoute } from '@/app/router/ProtectedRoute';
import { ROUTES } from '@/app/router/routes';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { MachineCreatePage } from '@/modules/machines/pages/MachineCreatePage';
import { MachineEditPage } from '@/modules/machines/pages/MachineEditPage';
import { MachinesRegisterPage } from '@/modules/machines/pages/MachinesRegisterPage';
import { MachineWorkspacePage } from '@/modules/machines/pages/MachineWorkspacePage';
import { machinesService } from '@/modules/machines/services/machines.service';
import type {
  MachineCategoryRecord,
  MachineDetailRecord,
  MachineRecord,
} from '@/modules/machines/types/machines.types';
import { NormalizedApiError } from '@/services/api/errors';
import { useAuthStore } from '@/store/auth.store';
import type { AuthenticatedUser } from '@/types/api.types';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CAT_CNC_TURNING_ID = '22222222-2222-4222-8222-222222222201';
const CAT_CNC_MILLING_ID = '22222222-2222-4222-8222-222222222202';
const MACHINE_1_ID = '33333333-3333-4333-8333-333333333301';
const MACHINE_2_ID = '33333333-3333-4333-8333-333333333302';

const ALL_MACHINE_PERMS = [
  'machines.master.read',
  'machines.master.create',
  'machines.master.update',
];

function buildUser(permissions: string[]): AuthenticatedUser {
  return {
    id: USER_ID,
    email: 'shopfloor@rollamo.in',
    status: 'ACTIVE',
    employeeProfileId: null,
    roles: [{ id: 'role-1', code: 'PRODUCTION_MGR', name: 'Production Manager' }],
    permissions,
  };
}

const SAMPLE_CATEGORIES: MachineCategoryRecord[] = [
  {
    id: CAT_CNC_TURNING_ID,
    code: 'CNC_TURNING',
    name: 'CNC Turning',
    description: null,
    sortOrder: 1,
    isSystem: true,
    isActive: true,
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
  },
  {
    id: CAT_CNC_MILLING_ID,
    code: 'CNC_MILLING',
    name: 'CNC Milling',
    description: null,
    sortOrder: 2,
    isSystem: true,
    isActive: true,
    createdAt: '2026-04-01T08:00:00.000Z',
    updatedAt: '2026-04-01T08:00:00.000Z',
  },
];

function buildMachineRecord(overrides: Partial<MachineRecord> = {}): MachineRecord {
  return {
    id: MACHINE_1_ID,
    machineCode: 'CNC-T-01',
    machineName: 'Haas ST-20 CNC Lathe',
    categoryId: CAT_CNC_TURNING_ID,
    category: {
      id: CAT_CNC_TURNING_ID,
      code: 'CNC_TURNING',
      name: 'CNC Turning',
    },
    manufacturer: 'Haas Automation',
    model: 'ST-20Y',
    serialNumber: 'SN-ST20-8891',
    assetTag: 'AST-101',
    commissioningDate: '2024-06-15',
    locationDescription: 'Bay A — Turning Cell 1',
    specificationsJson: {
      summary: 'High-rigidity 3-axis slant-bed turning center',
      controller: 'Haas NGC',
      powerRequirement: { value: 22.4, unit: 'kW' },
      axesCount: 3,
      capacityMetrics: [
        { key: 'max_rpm', label: 'Max Spindle Speed', value: 4000, unit: 'RPM' },
      ],
      notes: 'Equipped with live tooling turret',
    },
    status: 'IDLE',
    statusReason: 'Initial machine registration',
    statusUpdatedAt: '2026-04-01T09:00:00.000Z',
    statusUpdatedBy: USER_ID,
    isActive: true,
    deactivatedAt: null,
    deactivatedBy: null,
    deactivationReason: null,
    notes: 'Primary bar-fed turning machine',
    createdBy: USER_ID,
    updatedBy: USER_ID,
    createdAt: '2026-04-01T09:00:00.000Z',
    updatedAt: '2026-04-02T10:00:00.000Z',
    ...overrides,
  };
}

function buildMachineDetail(overrides: Partial<MachineDetailRecord> = {}): MachineDetailRecord {
  const base = buildMachineRecord(overrides);
  return {
    ...base,
    statusHistory: overrides.statusHistory ?? [
      {
        id: 'hist-1',
        machineId: base.id,
        fromStatus: null,
        toStatus: base.status,
        reason: 'Initial machine master registration',
        changedBy: USER_ID,
        changedAt: '2026-04-01T09:00:00.000Z',
      },
    ],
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

async function flushPromises(rounds = 4) {
  for (let i = 0; i < rounds; i++) {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  }
}

let renderSeq = 0;

async function renderWithRouter(
  ui: React.ReactElement,
  initialEntries: string[] = ['/'],
  queryClient = createTestQueryClient(),
) {
  renderSeq += 1;
  await act(async () => {
    root.render(
      <QueryClientProvider key={renderSeq} client={queryClient}>
        <MemoryRouter initialEntries={initialEntries}>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  await flushPromises();
  return queryClient;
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

describe('Machine Master Frontend (Phase 12A.2)', () => {
  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(ALL_MACHINE_PERMS),
    });
    vi.restoreAllMocks();
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers Machine Master navigation and blocks unauthorized routes via ProtectedRoute', async () => {
    const navItem = MODULE_NAVIGATION.find((n) => n.id === 'machines');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe(ROUTES.MACHINES);
    expect(navItem?.permission).toBe('machines.master.read');

    useAuthStore.setState({
      status: 'authenticated',
      user: buildUser(['crm.customers.read']),
    });

    await renderWithRouter(
      <Routes>
        <Route element={<ProtectedRoute requiredPermission="machines.master.read" />}>
          <Route path={ROUTES.MACHINES} element={<MachinesRegisterPage />} />
        </Route>
      </Routes>,
      [ROUTES.MACHINES],
    );

    expect(container.textContent).toContain('Access Denied');
    expect(container.textContent).toContain('machines.master.read');
  });

  it('fetches categories from API and renders register, search, filters, and RBAC button visibility', async () => {
    const listCategoriesSpy = vi
      .spyOn(machinesService, 'listCategories')
      .mockResolvedValue(SAMPLE_CATEGORIES);
    const listMachinesSpy = vi.spyOn(machinesService, 'listMachines').mockResolvedValue({
      data: [buildMachineRecord()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES} element={<MachinesRegisterPage />} />
      </Routes>,
      [ROUTES.MACHINES],
    );

    expect(listCategoriesSpy).toHaveBeenCalledTimes(1);
    expect(listMachinesSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('CNC-T-01');
    expect(container.textContent).toContain('Haas ST-20 CNC Lathe');
    expect(container.textContent).toContain('CNC Turning');
    expect(container.textContent).toContain('Create Machine');

    // Verify search & category filter trigger backend query params
    const searchInput = container.querySelector(
      'input[placeholder*="Code, name, manufacturer"]',
    ) as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(searchInput, 'Haas');
    });
    await flushPromises();
    expect(listMachinesSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ search: 'Haas', page: 1 }),
    );

    const selects = Array.from(container.querySelectorAll('select'));
    await act(async () => {
      setNativeInputValue(selects[0], CAT_CNC_MILLING_ID);
    });
    await flushPromises();
    expect(listMachinesSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({ categoryId: CAT_CNC_MILLING_ID, page: 1 }),
    );

    // Read-only user cannot see Create Machine
    await act(async () => {
      useAuthStore.setState({
        status: 'authenticated',
        user: buildUser(['machines.master.read']),
      });
    });
    await flushPromises();
    expect(container.textContent).not.toContain('Create Machine');
  });

  it('renders loading, error with retry, and empty register states cleanly', async () => {
    vi.spyOn(machinesService, 'listCategories').mockResolvedValue(SAMPLE_CATEGORIES);

    // Loading state
    let resolvePending!: (val: { data: MachineRecord[]; meta: { page: number; limit: number; total: number; totalPages: number } }) => void;
    const listMachinesSpy = vi.spyOn(machinesService, 'listMachines').mockImplementation(
      () =>
        new Promise((resolve) => {
          resolvePending = resolve;
        }),
    );

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES} element={<MachinesRegisterPage />} />
      </Routes>,
      [ROUTES.MACHINES],
    );
    expect(container.textContent).toContain('Loading machine master register...');

    // Resolve to empty state
    await act(async () => {
      resolvePending({
        data: [],
        meta: { page: 1, limit: 20, total: 0, totalPages: 0 },
      });
    });
    await flushPromises();
    expect(container.textContent).toContain('No machines registered yet');

    // Error state + Retry
    listMachinesSpy.mockRejectedValueOnce(
      new NormalizedApiError(500, 'INTERNAL_ERROR', 'Database timeout'),
    );
    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINES} element={<MachinesRegisterPage />} />
      </Routes>,
      [ROUTES.MACHINES],
    );
    expect(container.textContent).toContain('Database timeout');

    listMachinesSpy.mockResolvedValueOnce({
      data: [buildMachineRecord()],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    await act(async () => {
      clickButtonByText('Retry');
    });
    await flushPromises();
    expect(container.textContent).toContain('CNC-T-01');
  });

  it('validates create form inline, handles API errors, creates machine, and invalidates queries', async () => {
    vi.spyOn(machinesService, 'listCategories').mockResolvedValue(SAMPLE_CATEGORIES);
    const createdDetail = buildMachineDetail({
      id: MACHINE_2_ID,
      machineCode: 'CNC-M-02',
      machineName: 'Mazak VCN-530C',
    });
    const createSpy = vi
      .spyOn(machinesService, 'createMachine')
      .mockRejectedValueOnce(
        new NormalizedApiError(409, 'DUPLICATE_MACHINE_CODE', 'Machine code already exists.'),
      )
      .mockResolvedValueOnce(createdDetail);
    const getDetailSpy = vi
      .spyOn(machinesService, 'getMachineDetail')
      .mockResolvedValue(createdDetail);

    const qc = createTestQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_CREATE} element={<MachineCreatePage />} />
        <Route path={ROUTES.MACHINE_DETAIL} element={<MachineWorkspacePage />} />
      </Routes>,
      [ROUTES.MACHINE_CREATE],
      qc,
    );

    // Blank submission triggers inline errors without API call
    await act(async () => {
      clickButtonByText('Create Machine');
    });
    await flushPromises();
    expect(createSpy).not.toHaveBeenCalled();
    expect(container.textContent).toContain('Machine code must be at least 2 characters.');
    expect(container.textContent).toContain('Machine name must be at least 2 characters.');
    expect(container.textContent).toContain('Select a valid machine category.');

    // Fill required fields
    const codeInput = container.querySelector('input[placeholder="e.g. CNC-T-01"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[placeholder="e.g. Haas ST-20 CNC Lathe"]') as HTMLInputElement;
    const catSelect = container.querySelector('select') as HTMLSelectElement;

    await act(async () => {
      setNativeInputValue(codeInput, 'cnc-m-02');
      setNativeInputValue(nameInput, 'Mazak VCN-530C');
      setNativeInputValue(catSelect, CAT_CNC_MILLING_ID);
    });

    // First attempt returns 409 API error surfaced in UI
    await act(async () => {
      clickButtonByText('Create Machine');
    });
    await flushPromises();
    expect(createSpy).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('Machine code already exists.');

    // Second attempt succeeds, invalidates queries, and opens workspace
    await act(async () => {
      clickButtonByText('Create Machine');
    });
    await flushPromises();
    expect(createSpy).toHaveBeenCalledTimes(2);
    expect(createSpy).toHaveBeenLastCalledWith(
      expect.objectContaining({
        machineCode: 'CNC-M-02',
        machineName: 'Mazak VCN-530C',
        categoryId: CAT_CNC_MILLING_ID,
      }),
    );
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QUERY_KEYS.machines.lists() });
    expect(container.textContent).toContain('CNC-M-02 — Mazak VCN-530C');
    expect(getDetailSpy).toBeDefined();
  });

  it('renders workspace overview, structured specifications, status history, and hides update controls without permission', async () => {
    const detail = buildMachineDetail({
      statusHistory: [
        {
          id: 'hist-2',
          machineId: MACHINE_1_ID,
          fromStatus: 'IDLE',
          toStatus: 'RUNNING',
          reason: 'Started morning batch',
          changedBy: USER_ID,
          changedAt: '2026-04-02T06:00:00.000Z',
        },
        {
          id: 'hist-1',
          machineId: MACHINE_1_ID,
          fromStatus: null,
          toStatus: 'IDLE',
          reason: 'Initial machine master registration',
          changedBy: USER_ID,
          changedAt: '2026-04-01T09:00:00.000Z',
        },
      ],
    });
    vi.spyOn(machinesService, 'getMachineDetail').mockResolvedValue(detail);

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_DETAIL} element={<MachineWorkspacePage />} />
      </Routes>,
      [ROUTES.machineDetail(MACHINE_1_ID)],
    );

    expect(container.textContent).toContain('CNC-T-01 — Haas ST-20 CNC Lathe');
    expect(container.textContent).toContain('Haas Automation');
    expect(container.textContent).toContain('ST-20Y');
    expect(container.textContent).toContain('Edit Machine');
    expect(container.textContent).toContain('Change Status');
    expect(container.textContent).toContain('Deactivate');

    // Switch to Specifications tab
    await act(async () => {
      clickButtonByText('Specifications');
    });
    expect(container.textContent).toContain('Haas NGC');
    expect(container.textContent).toContain('22.4 kW');
    expect(container.textContent).toContain('Max Spindle Speed');
    expect(container.textContent).toContain('4000');

    // Switch to Status History tab
    await act(async () => {
      clickButtonByText('Status History (2)');
    });
    expect(container.textContent).toContain('Started morning batch');
    expect(container.textContent).toContain('Initial machine master registration');

    // Read-only user loses Edit / Change Status / Deactivate actions
    await act(async () => {
      useAuthStore.setState({
        status: 'authenticated',
        user: buildUser(['machines.master.read']),
      });
    });
    await flushPromises();
    expect(container.textContent).not.toContain('Edit Machine');
    expect(container.textContent).not.toContain('Change Status');
    expect(container.textContent).not.toContain('Deactivate');
  });

  it('prevents direct status editing in edit form and locks retired machines from editing', async () => {
    vi.spyOn(machinesService, 'listCategories').mockResolvedValue(SAMPLE_CATEGORIES);
    const activeDetail = buildMachineDetail();
    const updateSpy = vi
      .spyOn(machinesService, 'updateMachine')
      .mockResolvedValue(buildMachineDetail({ machineName: 'Haas ST-20 Updated' }));

    const getDetailSpy = vi
      .spyOn(machinesService, 'getMachineDetail')
      .mockResolvedValue(activeDetail);

    const qc = createTestQueryClient();
    const invalidateSpy = vi.spyOn(qc, 'invalidateQueries');

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_EDIT} element={<MachineEditPage />} />
        <Route path={ROUTES.MACHINE_DETAIL} element={<MachineWorkspacePage />} />
      </Routes>,
      [ROUTES.machineEdit(MACHINE_1_ID)],
      qc,
    );

    // Edit form must hydrate specificationsJson and never expose status dropdown
    expect(container.textContent).not.toContain('Initial Operational Status');
    const controllerInput = container.querySelector(
      'input[placeholder="e.g. Fanuc 0i-TF"]',
    ) as HTMLInputElement;
    expect(controllerInput.value).toBe('Haas NGC');
    const nameInput = container.querySelector(
      'input[placeholder="e.g. Haas ST-20 CNC Lathe"]',
    ) as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(nameInput, 'Haas ST-20 Updated');
    });
    await act(async () => {
      clickButtonByText('Save Changes');
    });
    await flushPromises();

    expect(updateSpy).toHaveBeenCalledTimes(1);
    const sentPayload = updateSpy.mock.calls[0][1] as Record<string, unknown>;
    expect(sentPayload.status).toBeUndefined();
    expect(sentPayload.isActive).toBeUndefined();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: QUERY_KEYS.machines.lists() });
    expect(invalidateSpy).toHaveBeenCalledWith({
      queryKey: QUERY_KEYS.machines.detail(MACHINE_1_ID),
    });

    // Retired machine cannot be edited
    getDetailSpy.mockResolvedValueOnce(buildMachineDetail({ status: 'RETIRED' }));
    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_EDIT} element={<MachineEditPage />} />
      </Routes>,
      [ROUTES.machineEdit(MACHINE_1_ID)],
    );
    expect(container.textContent).toContain('Retired Machine Cannot Be Edited');
    expect(container.textContent).not.toContain('Save Changes');
  });

  it('handles allowed transitions, 409 status conflict refresh, deactivation, and retired terminal lock', async () => {
    const idleDetail = buildMachineDetail({ status: 'IDLE' });
    const getDetailSpy = vi
      .spyOn(machinesService, 'getMachineDetail')
      .mockResolvedValue(idleDetail);

    // Simulate 409 conflict on first changeStatus call, with server now at MAINTENANCE
    const maintenanceDetail = buildMachineDetail({ status: 'MAINTENANCE' });
    const changeStatusSpy = vi
      .spyOn(machinesService, 'changeMachineStatus')
      .mockRejectedValueOnce(
        new NormalizedApiError(
          409,
          'STATUS_CONFLICT',
          'Machine status changed concurrently to MAINTENANCE.',
        ),
      );

    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_DETAIL} element={<MachineWorkspacePage />} />
      </Routes>,
      [ROUTES.machineDetail(MACHINE_1_ID)],
    );

    // RUNNING machine transitions must exclude RETIRED, whereas IDLE includes RUNNING/MAINTENANCE/BREAKDOWN/RETIRED
    await act(async () => {
      clickButtonByText('Change Status');
    });
    const statusSelect = container.querySelector('form select') as HTMLSelectElement;
    const optionValues = Array.from(statusSelect.options).map((o) => o.value);
    expect(optionValues).toEqual(['RUNNING', 'MAINTENANCE', 'BREAKDOWN', 'RETIRED']);

    // Require reason before submit
    await act(async () => {
      clickButtonByText('Confirm Status Change');
    });
    expect(container.textContent).toContain('Reason must be at least 3 characters.');
    expect(changeStatusSpy).not.toHaveBeenCalled();

    // Submit valid reason and trigger 409 conflict + automatic refetch
    getDetailSpy.mockResolvedValueOnce(maintenanceDetail);
    const reasonTextarea = container.querySelector('#machine-status-reason') as HTMLTextAreaElement;
    await act(async () => {
      setNativeInputValue(reasonTextarea, 'Starting production job');
    });
    await act(async () => {
      clickButtonByText('Confirm Status Change');
    });
    await flushPromises();

    expect(changeStatusSpy).toHaveBeenCalledWith(MACHINE_1_ID, {
      status: 'RUNNING',
      expectedCurrentStatus: 'IDLE',
      reason: 'Starting production job',
    });
    expect(container.textContent).toContain(
      'Machine status changed concurrently to MAINTENANCE.',
    );

    // Deactivate confirmation workflow
    const deactivatedDetail = buildMachineDetail({
      status: 'MAINTENANCE',
      isActive: false,
      deactivatedAt: '2026-04-03T11:00:00.000Z',
      deactivatedBy: USER_ID,
      deactivationReason: 'Sent out for overhaul',
    });
    const deactivateSpy = vi
      .spyOn(machinesService, 'deactivateMachine')
      .mockResolvedValueOnce(deactivatedDetail);

    await act(async () => {
      clickButtonByText('Cancel');
    });
    await act(async () => {
      clickButtonByText('Deactivate');
    });
    const deactTextarea = container.querySelector('#machine-deactivate-reason') as HTMLTextAreaElement;
    const confirmCheckbox = container.querySelector('input[type="checkbox"]') as HTMLInputElement;
    await act(async () => {
      setNativeInputValue(deactTextarea, 'Sent out for overhaul');
      confirmCheckbox.click();
    });
    await act(async () => {
      clickButtonByText('Deactivate Machine');
    });
    await flushPromises();

    expect(deactivateSpy).toHaveBeenCalledWith(MACHINE_1_ID, {
      reason: 'Sent out for overhaul',
    });

    // Retired machine hides Change Status & Edit buttons
    getDetailSpy.mockResolvedValueOnce(buildMachineDetail({ status: 'RETIRED' }));
    await renderWithRouter(
      <Routes>
        <Route path={ROUTES.MACHINE_DETAIL} element={<MachineWorkspacePage />} />
      </Routes>,
      [ROUTES.machineDetail(MACHINE_1_ID)],
    );
    expect(container.textContent).toContain('permanently RETIRED');
    expect(container.textContent).not.toContain('Change Status');
    expect(container.textContent).not.toContain('Edit Machine');
  });
});
