import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { RoutingRegisterPage } from '@/modules/routing/pages/RoutingRegisterPage';
import { RoutingWorkspacePage } from '@/modules/routing/pages/RoutingWorkspacePage';
import type {
  RoutingDetail,
  RoutingListItem,
  RoutingLookups,
} from '@/modules/routing/types/routing.types';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockCreateRoutingMutate = vi.fn().mockResolvedValue({
  routing: { id: 'rtg-new' },
});
const mockCreateRevisionMutate = vi.fn().mockResolvedValue({ id: 'rev-3', revisionNumber: 3 });
const mockLifecycleMutate = vi.fn().mockResolvedValue({});
const mockSaveOpMutate = vi.fn().mockResolvedValue({});
const mockDeleteOpMutate = vi.fn().mockResolvedValue({});
const mockReorderMutate = vi.fn().mockResolvedValue({});
const mockLaunchWoMutate = vi.fn().mockResolvedValue({
  workOrder: {
    id: 'wo-1',
    workOrderNumber: 'WO-2026-000010',
    status: 'RELEASED',
    plannedQty: '50.000',
    authoritativeRoutingId: 'rtg-1',
  },
  phases: [{ id: 'ph-1' }, { id: 'ph-2' }],
  routingSnapshot: {
    id: 'snap-1',
    workOrderId: 'wo-1',
    routingId: 'rtg-1',
    routingRevisionId: 'rev-1',
    routingCodeSnapshot: 'RTG-2026-000001',
    routingNameSnapshot: 'Flange Standard CNC Process',
    revisionNumberSnapshot: 1,
    capturedAt: '2026-12-19T08:00:00Z',
    workOrderNumber: 'WO-2026-000010',
    workOrderStatus: 'RELEASED',
    plannedQty: '50.000',
  },
});

const SAMPLE_LOOKUPS: RoutingLookups = {
  parts: [
    {
      id: 'part-1',
      partNumber: 'ROL-FLANGE-50',
      partDescription: 'Precision Flange 50mm',
      itemType: 'MANUFACTURED',
      uom: 'NOS',
    },
  ],
  boms: [
    {
      id: 'bom-1',
      bomNumber: 'BOM-FLANGE-50',
      parentPartId: 'part-1',
      activeRevisionId: 'bom-rev-1',
    },
  ],
  machineCategories: [{ id: 'cat-1', code: 'CNC_TURNING', name: 'CNC Turning' }],
  machines: [
    {
      id: 'mac-1',
      machineCode: 'CNC-T-01',
      machineName: 'Mazak Lathe 01',
      categoryId: 'cat-1',
      status: 'IDLE',
      isActive: true,
    },
  ],
  skills: [
    {
      id: 'sk-1',
      skillCode: 'SK-TURN',
      skillName: 'CNC Turning Setup',
      proficiencyScaleId: 'scale-1',
      isActive: true,
    },
  ],
  proficiencyLevels: [
    { id: 'lvl-1', scaleId: 'scale-1', levelRank: 2, levelCode: 'L2', levelName: 'Independent' },
  ],
  qualityGates: [
    {
      id: 'gate-1',
      gateCode: 'GATE-TURN',
      gateName: 'Turning Phase Gate',
      checkpointType: 'IN_PROCESS_PHASE',
      blocksNextPhase: true,
      requiresCocOnPass: false,
      isActive: true,
    },
  ],
  inspectionPlans: [
    {
      id: 'plan-1',
      planCode: 'PLAN-OD-50',
      title: 'Flange OD Tolerance Plan',
      checkpointType: 'IN_PROCESS_PHASE',
      revisionNumber: 1,
      isActive: true,
    },
  ],
};

const SAMPLE_LIST_ITEM: RoutingListItem = {
  id: 'rtg-1',
  organizationId: 'org-1',
  routingCode: 'RTG-2026-000001',
  routingName: 'Flange Standard CNC Process',
  partId: 'part-1',
  bomId: 'bom-1',
  activeRevisionId: 'rev-1',
  description: null,
  manufacturingInstructions: 'Verify bar diameter before turning',
  isDefaultForPart: true,
  isActive: true,
  partNumber: 'ROL-FLANGE-50',
  partDescription: 'Precision Flange 50mm',
  partUom: 'NOS',
  partItemType: 'MANUFACTURED',
  bomNumber: 'BOM-FLANGE-50',
  latestRevision: {
    id: 'rev-1',
    organizationId: 'org-1',
    routingId: 'rtg-1',
    revisionNumber: 1,
    bomRevisionId: 'bom-rev-1',
    status: 'DRAFT',
    effectiveFrom: '2026-01-01',
    effectiveTo: null,
    notes: null,
    changeSummary: 'Initial draft',
    submittedBy: null,
    submittedAt: null,
    approvedBy: null,
    approvedAt: null,
    activatedBy: null,
    activatedAt: null,
    createdBy: 'u-1',
    updatedBy: 'u-1',
    createdAt: '2026-12-19T08:00:00Z',
    updatedAt: '2026-12-19T08:00:00Z',
  },
  revisionCount: 1,
  operationCount: 2,
  qcOperationCount: 1,
  effectiveStatus: 'CURRENT',
  updatedAt: '2026-12-19T08:00:00Z',
};

let currentListState: {
  data?: { data: RoutingListItem[]; meta: { page: number; limit: number; total: number; totalPages: number } };
  isLoading: boolean;
  isError: boolean;
  error: Error | null;
  refetch: ReturnType<typeof vi.fn>;
} = {
  data: {
    data: [SAMPLE_LIST_ITEM],
    meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
  },
  isLoading: false,
  isError: false,
  error: null,
  refetch: vi.fn(),
};

let currentDetail: RoutingDetail = {
  routing: {
    id: 'rtg-1',
    organizationId: 'org-1',
    routingCode: 'RTG-2026-000001',
    routingName: 'Flange Standard CNC Process',
    partId: 'part-1',
    bomId: 'bom-1',
    activeRevisionId: 'rev-1',
    description: null,
    manufacturingInstructions: 'Check tolerance against Plan OD-50',
    isDefaultForPart: true,
    isActive: true,
    partNumber: 'ROL-FLANGE-50',
    partDescription: 'Precision Flange 50mm',
    partUom: 'NOS',
    partItemType: 'MANUFACTURED',
    bomNumber: 'BOM-FLANGE-50',
    createdAt: '2026-12-19T08:00:00Z',
    updatedAt: '2026-12-19T08:00:00Z',
  },
  revisions: [
    SAMPLE_LIST_ITEM.latestRevision!,
    {
      ...SAMPLE_LIST_ITEM.latestRevision!,
      id: 'rev-2',
      revisionNumber: 2,
      status: 'ACTIVE',
    },
  ],
  selectedRevision: SAMPLE_LIST_ITEM.latestRevision!,
  operations: [
    {
      id: 'op-1',
      routingRevisionId: 'rev-1',
      operationSequence: 10,
      operationCode: 'OP10-TURN',
      operationName: 'CNC Turning Rough & Finish',
      workInstructions: 'Set tool offset T01',
      machineCategoryId: 'cat-1',
      machineCategoryCode: 'CNC_TURNING',
      machineCategoryName: 'CNC Turning',
      setupTime: '20',
      cycleTime: '4.5',
      timeUnit: 'MINUTES',
      expectedOutputBasis: 'PER_PIECE',
      expectedOutputQty: '1',
      inputOutputRatio: '1',
      dependsOnOperationSequence: null,
      isQcRequired: true,
      checkpointType: 'IN_PROCESS_PHASE',
      qualityGateId: 'gate-1',
      qualityGateCode: 'GATE-TURN',
      qualityGateName: 'Turning Phase Gate',
      inspectionPlanId: 'plan-1',
      inspectionPlanCode: 'PLAN-OD-50',
      inspectionPlanTitle: 'Flange OD Tolerance Plan',
      operationNotes: null,
      isActive: true,
      eligibleMachines: [
        {
          id: 'em-1',
          routingOperationId: 'op-1',
          machineId: 'mac-1',
          isPreferred: true,
          notes: null,
          machineCode: 'CNC-T-01',
          machineName: 'Mazak Lathe 01',
          machineStatus: 'IDLE',
          machineCategoryId: 'cat-1',
          machineIsActive: true,
        },
      ],
      requiredSkills: [
        {
          id: 'rs-1',
          routingOperationId: 'op-1',
          skillId: 'sk-1',
          minimumLevelId: 'lvl-1',
          isMandatory: true,
          notes: null,
          skillCode: 'SK-TURN',
          skillName: 'CNC Turning Setup',
          levelCode: 'L2',
          levelName: 'Independent',
        },
      ],
      documents: [],
    },
    {
      id: 'op-2',
      routingRevisionId: 'rev-1',
      operationSequence: 20,
      operationCode: 'OP20-DEBURR',
      operationName: 'Manual Deburr Passthrough',
      workInstructions: null,
      machineCategoryId: 'cat-1',
      machineCategoryCode: 'CNC_TURNING',
      machineCategoryName: 'CNC Turning',
      setupTime: '5',
      cycleTime: '1',
      timeUnit: 'MINUTES',
      expectedOutputBasis: 'PER_PIECE',
      expectedOutputQty: '1',
      inputOutputRatio: '1',
      dependsOnOperationSequence: 10,
      isQcRequired: false,
      checkpointType: 'IN_PROCESS_PHASE',
      qualityGateId: null,
      qualityGateCode: null,
      qualityGateName: null,
      inspectionPlanId: null,
      inspectionPlanCode: null,
      inspectionPlanTitle: null,
      operationNotes: null,
      isActive: true,
      eligibleMachines: [],
      requiredSkills: [],
      documents: [],
    },
  ],
  documents: [
    {
      id: 'doc-link-1',
      routingRevisionId: 'rev-1',
      routingOperationId: 'op-1',
      documentId: 'doc-1',
      drawingRevisionId: null,
      documentRole: 'WORK_INSTRUCTION',
      notes: null,
      attachedAt: '2026-12-19T08:00:00Z',
      originalFilename: 'WI-OP10.pdf',
      mimeType: 'application/pdf',
      drawingRevisionCode: null,
    },
  ],
  productionSnapshots: [],
};

vi.mock('@/modules/routing/hooks/useRouting', async () => {
  const actual = await vi.importActual<typeof import('@/modules/routing/hooks/useRouting')>(
    '@/modules/routing/hooks/useRouting',
  );
  return {
    ...actual,
    useRoutingLookupsQuery: () => ({ data: SAMPLE_LOOKUPS, isLoading: false }),
    useRoutingsListQuery: () => currentListState,
    useRoutingDetailQuery: () => ({
      data: currentDetail,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    }),
    useRoutingCompareQuery: () => ({
      data: {
        baseRevision: { id: 'rev-1', revisionNumber: 1, status: 'DRAFT' },
        targetRevision: { id: 'rev-2', revisionNumber: 2, status: 'ACTIVE' },
        added: [],
        removed: [],
        modified: [{ operationCode: 'OP10-TURN', changes: ['Cycle Time: 4.5 -> 5.0'] }],
      },
      isLoading: false,
    }),
    useCreateRoutingMutation: () => ({ mutateAsync: mockCreateRoutingMutate, isPending: false }),
    useCreateRoutingRevisionMutation: () => ({ mutateAsync: mockCreateRevisionMutate, isPending: false }),
    useRoutingRevisionLifecycleMutation: () => ({ mutateAsync: mockLifecycleMutate, isPending: false }),
    useSaveRoutingOperationMutation: () => ({ mutateAsync: mockSaveOpMutate, isPending: false }),
    useDeleteRoutingOperationMutation: () => ({ mutateAsync: mockDeleteOpMutate, isPending: false }),
    useReorderRoutingOperationsMutation: () => ({ mutateAsync: mockReorderMutate, isPending: false }),
    useInstantiateProductionFromRoutingMutation: () => ({
      mutateAsync: mockLaunchWoMutate,
      isPending: false,
    }),
  };
});

function setAuthPermissions(permissions: string[]) {
  useAuthStore.setState({
    status: 'authenticated',
    user: {
      id: 'user-m8',
      email: 'pm@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r-pm', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
      permissions,
    },
  });
}

describe('Module 8 Manufacturing Routing Frontend', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    vi.clearAllMocks();
    currentListState = {
      data: {
        data: [SAMPLE_LIST_ITEM],
        meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
      },
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    };
    currentDetail = {
      ...currentDetail,
      selectedRevision: SAMPLE_LIST_ITEM.latestRevision!,
    };
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('registers /routing route and Engineering navigation link', () => {
    expect(ROUTES.ROUTING).toBe('/routing');
    const navItem = MODULE_NAVIGATION.find((n) => n.id === 'routing');
    expect(navItem).toBeDefined();
    expect(navItem?.path).toBe('/routing');
    expect(navItem?.group).toBe('Engineering');
    expect(navItem?.permission).toBe('routing.plans.read');
  });

  it('renders Routing Register with RBAC gating and handles empty/error/loading states', async () => {
    setAuthPermissions(['routing.plans.read', 'routing.plans.create']);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/routing']}>
            <Routes>
              <Route path="/routing" element={<RoutingRegisterPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).toContain('RTG-2026-000001');
    expect(container.textContent).toContain('ROL-FLANGE-50');
    expect(container.textContent).toContain('New Routing Plan');

    // Read-only operator should NOT see New Routing Plan create CTA
    setAuthPermissions(['routing.plans.read']);
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/routing']}>
            <Routes>
              <Route path="/routing" element={<RoutingRegisterPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).not.toContain('New Routing Plan');

    // Error state retry
    currentListState = {
      data: undefined,
      isLoading: false,
      isError: true,
      error: new Error('Routing API unavailable'),
      refetch: vi.fn(),
    };
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/routing']}>
            <Routes>
              <Route path="/routing" element={<RoutingRegisterPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).toContain('Routing API unavailable');
    const retryBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.trim() === 'Retry',
    );
    expect(retryBtn).toBeDefined();
    await act(async () => {
      retryBtn?.click();
    });
    expect(currentListState.refetch).toHaveBeenCalledTimes(1);
  });

  it('renders Operation Sequence & QC Flow, supports reordering in DRAFT, and locks ACTIVE revision mutations', async () => {
    setAuthPermissions([
      'routing.plans.read',
      'routing.revisions.manage',
      'routing.revisions.approve',
      'routing.operations.manage',
      'routing.documents.read',
      'production.orders.create',
      'quality.gates.read',
    ]);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/routing/rtg-1']}>
            <Routes>
              <Route path="/routing/:routingId" element={<RoutingWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).toContain('Operation Sequence & QC Release Flow');
    expect(container.textContent).toContain('QC Gate Locked');
    expect(container.textContent).toContain('Legacy Op · Enforces QC on WO');
    expect(container.textContent).not.toContain('Direct Passthrough');
    expect(container.textContent).not.toContain('Auto-releases next op');
    expect(container.textContent).toContain('GATE-TURN');
    expect(container.textContent).toContain('SK-TURN (L2)');
    expect(container.textContent).toContain('Submit for Approval');
    expect(container.textContent).toContain('Add Operation');

    // Trigger Move Down on Op 10
    const moveDownBtn = container.querySelector('button[aria-label="Move OP10-TURN down"]');
    expect(moveDownBtn).not.toBeNull();
    await act(async () => {
      moveDownBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(mockReorderMutate).toHaveBeenCalledTimes(1);

    // Switch to ACTIVE revision -> Read-only operations + Instantiate Production Work Order button visible
    currentDetail = {
      ...currentDetail,
      selectedRevision: {
        ...SAMPLE_LIST_ITEM.latestRevision!,
        id: 'rev-2',
        revisionNumber: 2,
        status: 'ACTIVE',
      },
    };
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/routing/rtg-1']}>
            <Routes>
              <Route path="/routing/:routingId" element={<RoutingWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).toContain('Read-only (ACTIVE)');
    expect(container.textContent).not.toContain('Add Operation');
    expect(container.textContent).toContain('Instantiate Production Work Order');

    // Open Instantiate Production Work Order modal & submit
    const launchBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Instantiate Production Work Order'),
    );
    await act(async () => {
      launchBtn?.click();
    });
    const submitWoBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Capture Snapshot & Create WO'),
    );
    expect(submitWoBtn).toBeDefined();
    await act(async () => {
      submitWoBtn?.click();
    });
    expect(mockLaunchWoMutate).toHaveBeenCalledTimes(1);
    expect(container.textContent).toContain('WO-2026-000010');
  });

  it('exposes aligned backend checkpoint enums in RoutingOperationModal and preserves downstream dependencies on reorder', async () => {
    setAuthPermissions([
      'routing.plans.read',
      'routing.revisions.manage',
      'routing.operations.manage',
      'quality.gates.read',
    ]);
    mockReorderMutate.mockClear();

    const baseDraft = currentDetail.revisions[0];
    currentDetail = {
      ...currentDetail,
      selectedRevision: { ...baseDraft, status: 'DRAFT' },
      operations: [
        ...currentDetail.operations,
        {
          ...currentDetail.operations[1],
          id: 'op-3',
          operationSequence: 30,
          operationCode: 'OP30-FINAL',
          operationName: 'Final CMM Inspection',
          dependsOnOperationSequence: 10,
          isQcRequired: true,
          checkpointType: 'FINAL_CMM',
        },
      ],
    };

    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/routing/rtg-1']}>
            <Routes>
              <Route path="/routing/:routingId" element={<RoutingWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    // Moving OP10-TURN (Seq 10) down to Seq 20 should remap OP30-FINAL's dependsOnOperationSequence from 10 to 20!
    const moveDownBtn = container.querySelector('button[aria-label="Move OP10-TURN down"]');
    await act(async () => {
      moveDownBtn?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    expect(mockReorderMutate).toHaveBeenCalledWith([
      { operationId: 'op-2', operationSequence: 10, dependsOnOperationSequence: null },
      { operationId: 'op-1', operationSequence: 20, dependsOnOperationSequence: null },
      { operationId: 'op-3', operationSequence: 30, dependsOnOperationSequence: 20 },
    ]);

    // Open Add Operation modal and verify checkpoint options match backend qc_checkpoint_type enum
    const addOpBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Add Operation'),
    );
    expect(addOpBtn).toBeDefined();
    await act(async () => {
      addOpBtn?.click();
    });

    const optionValues = Array.from(container.querySelectorAll('select option')).map(
      (o) => (o as HTMLOptionElement).value,
    );
    expect(optionValues).toContain('SUBCONTRACT_RETURN');
    expect(optionValues).toContain('FINISHING_COMPLETION');
    expect(optionValues).toContain('CASTING_RECEIPT');
    expect(optionValues).toContain('PLATED_PART_RECEIPT');
    expect(optionValues).toContain('POLISHING_COMPLETION');
    expect(optionValues).not.toContain('SUBCONTRACT_RECEIPT');
    expect(optionValues).not.toContain('POST_FINISHING');
    expect(container.textContent).toContain('Enforced on every phase');
  });
});
