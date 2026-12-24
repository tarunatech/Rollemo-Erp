// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { ProductionEntryModal } from '@/modules/production/components/ProductionEntryModal';
import { ProductionQueuePage } from '@/modules/production/pages/ProductionQueuePage';
import { ProductionWorkspacePage } from '@/modules/production/pages/ProductionWorkspacePage';
import type {
  ProductionLookups,
  ProductionWorkOrderDetail,
  ProductionWorkOrderListItem,
} from '@/modules/production/types/production.types';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const mockCreateWoMutate = vi.fn().mockResolvedValue({ workOrder: { id: 'wo-new' } });
const mockReleaseMutate = vi.fn().mockResolvedValue({});
const mockStartOpMutate = vi.fn().mockResolvedValue({});
const mockLogEntryMutate = vi.fn().mockResolvedValue({ detail: {} });
const mockSubmitQcMutate = vi.fn().mockResolvedValue({ detail: {} });

const SAMPLE_LOOKUPS: ProductionLookups = {
  salesOrders: [
    {
      id: 'so-1',
      salesOrderNumber: 'SO-2026-000101',
      customerNameSnapshot: 'Apex Automotive',
      status: 'CONFIRMED',
      orderDate: '2026-12-10',
      items: [
        {
          id: 'soi-1',
          salesOrderId: 'so-1',
          lineNumber: 1,
          customerPartNumber: 'ROL-FLANGE-50',
          partName: 'Precision Flange 50mm',
          orderedQuantity: '100.000',
          uom: 'NOS',
        },
      ],
    },
  ],
  parts: [
    {
      id: 'part-1',
      partNumber: 'ROL-FLANGE-50',
      partName: 'Precision Flange 50mm',
      uom: 'NOS',
      isActive: true,
    },
  ],
  routings: [
    {
      routingId: 'rtg-1',
      routingCode: 'RTG-2026-000001',
      routingName: 'Flange Standard CNC Process',
      partId: 'part-1',
      activeRevisionId: 'rev-1',
      eligibleRevisions: [
        {
          id: 'rev-1',
          routingId: 'rtg-1',
          revisionNumber: 1,
          status: 'ACTIVE',
          bomRevisionId: 'bom-rev-1',
        },
      ],
    },
  ],
  machines: [
    {
      id: 'mac-1',
      machineCode: 'CNC-T-01',
      machineName: 'Mazak Lathe 01',
      categoryId: 'cat-1',
      categoryName: 'CNC Turning',
      status: 'IDLE',
      isActive: true,
    },
  ],
  employees: [
    {
      id: 'emp-1',
      employeeCode: 'EMP-001',
      fullName: 'Ramesh Kumar',
      department: 'Production',
      designation: 'Senior CNC Setter',
      userId: 'u-op',
    },
  ],
};

const SAMPLE_LIST_ITEM: ProductionWorkOrderListItem = {
  id: 'wo-1',
  organizationId: 'org-1',
  workOrderNumber: 'WO-2026-000001',
  sourceType: 'SALES_ORDER',
  salesOrderId: 'so-1',
  salesOrderItemId: 'soi-1',
  partId: 'part-1',
  bomRevisionId: 'bom-rev-1',
  routingId: 'rtg-1',
  routingRevisionId: 'rev-1',
  routingCodeSnapshot: 'RTG-2026-000001',
  routingRevisionNumberSnapshot: 1,
  partNumberSnapshot: 'ROL-FLANGE-50',
  partNameSnapshot: 'Precision Flange 50mm',
  salesOrderNumberSnapshot: 'SO-2026-000101',
  customerNameSnapshot: 'Apex Automotive',
  uom: 'NOS',
  plannedQty: '100.000',
  releasedQty: '100.000',
  completedGoodQty: '0.000',
  reworkQty: '0.000',
  scrapQty: '5.000',
  priority: 'HIGH',
  status: 'IN_PROGRESS',
  lotNumber: 'LOT-DEC-01',
  plannedStartDate: '2026-12-15',
  plannedDueDate: '2026-12-25',
  releasedAt: '2026-12-15T08:00:00Z',
  startedAt: '2026-12-15T08:30:00Z',
  completedAt: null,
  holdReason: null,
  cancelReason: null,
  notes: null,
  qcWorkOrderId: 'qc-wo-1',
  routingSnapshotId: 'snap-1',
  createdAt: '2026-12-15T07:55:00Z',
  updatedAt: '2026-12-15T08:30:00Z',
  operationCount: 2,
  awaitingQcOperations: 1,
  releasedOperations: 0,
  heldOperations: 0,
};

const SAMPLE_DETAIL: ProductionWorkOrderDetail = {
  workOrder: SAMPLE_LIST_ITEM,
  operations: [
    {
      id: 'op-1',
      workOrderId: 'wo-1',
      routingOperationId: 'r-op-1',
      qcPhaseId: 'qc-ph-1',
      operationSequence: 10,
      phaseNumber: 10,
      operationCode: 'CNC-ROUGH',
      operationName: 'CNC Rough Turning',
      workInstructions: 'Face and rough OD to tolerance',
      machineCategoryId: 'cat-1',
      assignedMachineId: 'mac-1',
      assignedEmployeeId: 'emp-1',
      setupTimeSnapshot: '15.00',
      cycleTimeSnapshot: '3.5000',
      timeUnitSnapshot: 'MINUTES',
      expectedOutputBasisSnapshot: 'PER_PIECE',
      expectedOutputQtySnapshot: '15.000',
      inputOutputRatioSnapshot: '1.0000',
      eligibleMachineIdsSnapshotJson: ['mac-1'],
      requiredSkillsSnapshotJson: [
        {
          skillId: 'sk-1',
          skillCode: 'SK-CNC',
          skillName: 'CNC Turning',
          minimumLevelId: null,
          minimumLevelRank: null,
          isMandatory: true,
        },
      ],
      checkpointType: 'IN_PROCESS_PHASE',
      qualityGateId: null,
      inspectionPlanId: null,
      isQcRequired: true,
      isFinalOperation: false,
      status: 'IN_PROGRESS',
      eligibleInputQty: '100.000',
      startedQty: '100.000',
      actualGoodQty: '95.000',
      actualScrapQty: '5.000',
      qcAcceptedQty: '0.000',
      qcReworkQty: '0.000',
      qcRejectedQty: '0.000',
      qcHeldQty: '0.000',
      actualSetupMinutes: 15,
      actualRunMinutes: 45,
      actualDowntimeMinutes: 0,
      startedAt: '2026-12-15T08:30:00Z',
      pausedAt: null,
      completedAt: null,
      assignedMachine: {
        id: 'mac-1',
        machineCode: 'CNC-T-01',
        machineName: 'Mazak Lathe 01',
        status: 'IDLE',
      },
      assignedEmployee: {
        id: 'emp-1',
        employeeCode: 'EMP-001',
        fullName: 'Ramesh Kumar',
      },
      eligibleMachines: [
        {
          id: 'mac-1',
          machineCode: 'CNC-T-01',
          machineName: 'Mazak Lathe 01',
          status: 'IDLE',
        },
      ],
      qcInspections: [],
      qcHandovers: [],
      qcReworkOrders: [],
    },
    {
      id: 'op-2',
      workOrderId: 'wo-1',
      routingOperationId: 'r-op-2',
      qcPhaseId: 'qc-ph-2',
      operationSequence: 20,
      phaseNumber: 20,
      operationCode: 'CMM-FINAL',
      operationName: 'Final CMM Inspection',
      workInstructions: null,
      machineCategoryId: 'cat-1',
      assignedMachineId: 'mac-1',
      assignedEmployeeId: null,
      setupTimeSnapshot: '10.00',
      cycleTimeSnapshot: '2.0000',
      timeUnitSnapshot: 'MINUTES',
      expectedOutputBasisSnapshot: 'PER_PIECE',
      expectedOutputQtySnapshot: '25.000',
      inputOutputRatioSnapshot: '1.0000',
      eligibleMachineIdsSnapshotJson: ['mac-1'],
      requiredSkillsSnapshotJson: [],
      checkpointType: 'FINAL_CMM',
      qualityGateId: null,
      inspectionPlanId: null,
      isQcRequired: true,
      isFinalOperation: true,
      status: 'LOCKED',
      eligibleInputQty: '0.000',
      startedQty: '0.000',
      actualGoodQty: '0.000',
      actualScrapQty: '0.000',
      qcAcceptedQty: '0.000',
      qcReworkQty: '0.000',
      qcRejectedQty: '0.000',
      qcHeldQty: '0.000',
      actualSetupMinutes: 0,
      actualRunMinutes: 0,
      actualDowntimeMinutes: 0,
      startedAt: null,
      pausedAt: null,
      completedAt: null,
      assignedMachine: null,
      assignedEmployee: null,
      eligibleMachines: [],
      qcInspections: [],
      qcHandovers: [],
      qcReworkOrders: [],
    },
  ],
  entries: [
    {
      id: 'ent-1',
      entryNumber: 'PE-2026-000001',
      operationId: 'op-1',
      operatorUserId: 'u-op',
      operatorName: 'op@rollamo.in',
      employeeId: 'emp-1',
      employeeCode: 'EMP-001',
      employeeName: 'Ramesh Kumar',
      machineId: 'mac-1',
      machineCode: 'CNC-T-01',
      machineName: 'Mazak Lathe 01',
      shiftCodeSnapshot: 'MORNING',
      shiftNameSnapshot: 'Morning Shift',
      productionDate: '2026-12-15',
      goodQty: '95.000',
      scrapQty: '5.000',
      reworkQty: '0.000',
      setupMinutes: 15,
      runMinutes: 45,
      downtimeMinutes: 0,
      downtimeReason: null,
      scrapReason: 'Tool tip chip',
      notes: 'First batch complete',
      recordedAt: '2026-12-15T09:30:00Z',
    },
  ],
  statusHistory: [
    {
      id: 'hist-1',
      operationId: null,
      eventType: 'WORK_ORDER_RELEASED',
      fromStatus: 'DRAFT',
      toStatus: 'RELEASED',
      reason: 'Released to CNC cell',
      changedByName: 'prodmgr@rollamo.in',
      changedAt: '2026-12-15T08:00:00Z',
    },
  ],
  documents: [],
  qcSummary: {
    qcWorkOrderId: 'qc-wo-1',
    inspections: [],
    handovers: [],
    reworkOrders: [],
  },
};

vi.mock('@/modules/production/hooks/useProduction', () => ({
  useProductionLookupsQuery: () => ({ data: SAMPLE_LOOKUPS, isLoading: false }),
  useWorkOrdersListQuery: () => ({
    data: {
      data: [SAMPLE_LIST_ITEM],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useWorkOrderDetailQuery: () => ({
    data: SAMPLE_DETAIL,
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useCreateWorkOrderMutation: () => ({
    mutateAsync: mockCreateWoMutate,
    isPending: false,
  }),
  useWorkOrderLifecycleMutation: () => ({
    release: { mutateAsync: mockReleaseMutate, isPending: false },
    hold: { mutateAsync: vi.fn(), isPending: false },
    resume: { mutateAsync: vi.fn(), isPending: false },
    cancel: { mutateAsync: vi.fn(), isPending: false },
    complete: { mutateAsync: vi.fn(), isPending: false },
    update: { mutateAsync: vi.fn(), isPending: false },
  }),
  useOperationExecutionMutation: () => ({
    assign: { mutateAsync: vi.fn(), isPending: false },
    start: { mutateAsync: mockStartOpMutate, isPending: false },
    pause: { mutateAsync: vi.fn(), isPending: false },
    logEntry: { mutateAsync: mockLogEntryMutate, isPending: false },
    submitToQc: { mutateAsync: mockSubmitQcMutate, isPending: false },
    uploadDoc: { mutateAsync: vi.fn(), isPending: false },
  }),
}));

describe('Module 11 — Work Orders & Shop Floor Frontend Tests', () => {
  let container: HTMLDivElement;
  let root: Root;
  let qc: QueryClient;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    vi.clearAllMocks();

    useAuthStore.setState({
      status: 'authenticated',
      user: {
        id: 'u-1',
        email: 'prodmgr@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r-1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
        permissions: [
          'production.orders.read',
          'production.orders.create',
          'production.orders.release',
          'production.orders.hold',
          'production.orders.cancel',
          'production.orders.complete',
          'production.operations.execute',
          'production.entries.create',
          'production.qc.submit',
          'production.documents.manage',
        ],
      },
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers /production navigation entry cleanly with RBAC permission', () => {
    const navItem = MODULE_NAVIGATION.find((n) => n.path === ROUTES.PRODUCTION);
    expect(navItem).toBeDefined();
    expect(navItem?.permission).toBe('production.orders.read');
  });

  it('renders Work Order Queue with frozen routing summary and mandatory QC gate banner', async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/production']}>
            <Routes>
              <Route path="/production" element={<ProductionQueuePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).toContain('Work Orders & Shop Floor Execution');
    expect(container.textContent).toContain('WO-2026-000001');
    expect(container.textContent).toContain('ROL-FLANGE-50');
    expect(container.textContent).toContain('SO-2026-000101');
    expect(container.textContent).toContain('Mandatory Phase Quality Gate Active');
    expect(container.textContent).toContain('New Work Order');
  });

  it('renders Work Order Workspace with locked downstream op, QC submission button, and tabs', async () => {
    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/production/wo-1']}>
            <Routes>
              <Route path="/production/:workOrderId" element={<ProductionWorkspacePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).toContain('WO-2026-000001 — ROL-FLANGE-50');
    expect(container.textContent).toContain('CNC Rough Turning');
    expect(container.textContent).toContain('Final CMM Inspection');
    expect(container.textContent).toContain('Operation locked until preceding operation clears Quality Control inspection');
    expect(container.textContent).toContain('Submit 95 NOS to QC');

    const submitBtn = Array.from(container.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Submit 95 NOS to QC'),
    );
    expect(submitBtn).toBeDefined();

    await act(async () => {
      submitBtn?.click();
    });
    expect(mockSubmitQcMutate).toHaveBeenCalledWith({
      operationId: 'op-1',
      batchQty: 95,
    });
  });

  it('hides manager-only create button when role is OPERATOR without create permission', async () => {
    useAuthStore.setState({
      user: {
        id: 'u-op',
        email: 'op@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: 'emp-1',
        roles: [{ id: 'r-op', code: 'OPERATOR', name: 'Operator' }],
        permissions: ['production.orders.read', 'production.operations.execute', 'production.entries.create'],
      },
    });

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter initialEntries={['/production']}>
            <Routes>
              <Route path="/production" element={<ProductionQueuePage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).not.toContain('New Work Order');
  });

  it('requires explicit good output entry instead of pre-filling remaining input, and shows modal validation', async () => {
    const partialOp = {
      ...SAMPLE_DETAIL.operations[0],
      actualGoodQty: '60.000',
      actualScrapQty: '0.000',
      status: 'QC_PARTIALLY_RELEASED' as const,
    };

    await act(async () => {
      root.render(
        <QueryClientProvider client={qc}>
          <MemoryRouter>
            <ProductionEntryModal
              open
              workOrderId="wo-1"
              operation={partialOp}
              lookups={SAMPLE_LOOKUPS}
              onClose={vi.fn()}
            />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    const goodInput = document.body.querySelector('input[type="number"]') as HTMLInputElement | null;
    expect(goodInput).not.toBeNull();
    expect(goodInput?.value).toBe('');

    const saveBtn = Array.from(document.body.querySelectorAll('button')).find((b) =>
      b.textContent?.includes('Save Production Entry'),
    );
    expect(saveBtn).toBeDefined();
    await act(async () => {
      saveBtn?.click();
    });

    expect(mockLogEntryMutate).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain('Actual good quantity is required');
  });
});
