// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { MrpDashboardPage } from '@/modules/mrp/pages/MrpDashboardPage';
import { MrpPlanCreatePage } from '@/modules/mrp/pages/MrpPlanCreatePage';
import { MrpPlanDetailPage } from '@/modules/mrp/pages/MrpPlanDetailPage';
import { MrpPlansListPage } from '@/modules/mrp/pages/MrpPlansListPage';
import { MrpShortagesPage } from '@/modules/mrp/pages/MrpShortagesPage';
import type {
  MrpDashboardData,
  MrpLookupsData,
  MrpPlan,
  MrpPlanDetailResponse,
  MrpRunComparisonResult,
  MrpShortage,
} from '@/modules/mrp/types/mrp.types';
import type { PaginatedResult } from '@/services/api/apiClient';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/modules/mrp/hooks/useMrp', () => ({
  useMrpDashboardQuery: vi.fn(),
  useMrpLookupsQuery: vi.fn(),
  useMrpPlansQuery: vi.fn(),
  useMrpPlanDetailQuery: vi.fn(),
  useMrpCompareRunsQuery: vi.fn(),
  useMrpShortagesQuery: vi.fn(),
  useCreateMrpPlanMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({ plan: { id: 'plan-1' } }),
    isPending: false,
  })),
  useRecalculateMrpPlanMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({ run: { id: 'run-2' } }),
    isPending: false,
  })),
  useAcknowledgeMrpShortageMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  })),
}));

import * as mrpHooks from '@/modules/mrp/hooks/useMrp';

function mockSuccess<T>(data: T): UseQueryResult<T, Error> {
  return {
    data,
    error: null,
    isLoading: false,
    isError: false,
    isSuccess: true,
    refetch: vi.fn(),
  } as unknown as UseQueryResult<T, Error>;
}

function mockError<T>(error: Error): UseQueryResult<T, Error> {
  return {
    data: undefined,
    error,
    isLoading: false,
    isError: true,
    isSuccess: false,
    refetch: vi.fn(),
  } as unknown as UseQueryResult<T, Error>;
}

function setUser(permissions: string[]) {
  useAuthStore.setState({
    status: 'authenticated',
    user: {
      id: 'user-mrp-1',
      email: 'planner@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
      permissions,
    },
  });
}

describe('Module 10 MRP — Frontend Suite', () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    setUser([
      'mrp.plans.read',
      'mrp.plans.run',
      'mrp.plans.recalculate',
      'mrp.shortages.read',
      'mrp.shortages.acknowledge',
    ]);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  function renderAt(initialPath: string, element: React.ReactElement, routePath = initialPath) {
    return act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[initialPath]}>
            <Routes>
              <Route path={routePath} element={element} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  it('registers MRP Planning navigation item with proper permissions', () => {
    const nav = MODULE_NAVIGATION.find((n) => n.id === 'mrp');
    expect(nav).toBeDefined();
    expect(nav?.path).toBe(ROUTES.MRP);
    expect(nav?.permissions).toContain('mrp.plans.read');
    expect(nav?.permissions).toContain('mrp.shortages.read');
  });

  it('renders MRP dashboard KPIs, integration status, and shortages', async () => {
    const dashboardData: MrpDashboardData = {
      todayIso: '2026-12-26',
      activePlansCount: 3,
      totalRequirementsCount: 14,
      totalShortageItems: 4,
      upcomingRequiredCount: 2,
      latestRunStatus: 'COMPLETED',
      recentPlans: [
        {
          id: 'plan-1',
          planNumber: 'MRP-2026-000001',
          planName: 'Dec Production Plan',
          status: 'COMPLETED',
          currentRunNumber: 2,
          latestRunId: 'run-2',
          horizonStartDate: null,
          horizonEndDate: null,
          includeActiveWorkOrders: true,
          includeSafetyStock: false,
          maxBomDepth: 20,
          notes: null,
          createdAt: '2026-12-20T00:00:00Z',
          updatedAt: '2026-12-25T00:00:00Z',
        },
      ],
      upcomingShortages: [
        {
          id: 'sh-1',
          planId: 'plan-1',
          planRunId: 'run-2',
          requirementId: 'req-1',
          itemKey: 'RMS:1',
          itemCodeSnapshot: 'RM-D2',
          itemNameSnapshot: 'D2 Tool Steel',
          baseUom: 'KG',
          requiredQty: '10.5000',
          eligibleAvailableQty: '4.0000',
          allocatedQty: '3.0000',
          expectedIncomingQty: '0.0000',
          shortageQty: '6.5000',
          requiredByDate: '2027-01-10',
          sourceSummaryJson: [],
          status: 'OPEN',
          materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
          materialRequestRef: null,
          acknowledgedBy: null,
          acknowledgedAt: null,
          acknowledgementNotes: null,
        },
      ],
      integrationStatus: {
        salesOrders: 'CONNECTED',
        itemMaster: 'CONNECTED',
        bom: 'CONNECTED',
        workOrders: 'CONNECTED',
        inventory: 'CONNECTED',
        materialRequests: 'NOT_IMPLEMENTED',
        purchaseOrders: 'NOT_IMPLEMENTED',
      },
    };
    vi.mocked(mrpHooks.useMrpDashboardQuery).mockReturnValue(mockSuccess(dashboardData));

    await renderAt(ROUTES.MRP, <MrpDashboardPage />);
    expect(container.textContent).toContain('Material Requirements Planning (MRP)');
    expect(container.textContent).toContain('MRP-2026-000001');
    expect(container.textContent).toContain('RM-D2');
    expect(container.textContent).toContain('NOT IMPLEMENTED');
  });

  it('renders MRP plans register using canonical shortageItemCount and handles error state', async () => {
    vi.mocked(mrpHooks.useMrpPlansQuery).mockReturnValue(
      mockError<PaginatedResult<MrpPlan>>(new Error('Network error')),
    );
    await renderAt(ROUTES.MRP_PLANS, <MrpPlansListPage />);
    expect(container.textContent).toContain('Unable to load MRP plans');
  });

  it('renders MRP plans register with real backend summaryJson shape (M10-01)', async () => {
    const plansPage: PaginatedResult<MrpPlan> = {
      data: [
        {
          id: 'plan-1',
          planNumber: 'MRP-2026-000001',
          planName: 'Canonical Shape Plan',
          status: 'COMPLETED_WITH_WARNINGS',
          currentRunNumber: 1,
          latestRunId: 'run-1',
          horizonStartDate: null,
          horizonEndDate: null,
          includeActiveWorkOrders: true,
          includeSafetyStock: false,
          maxBomDepth: 20,
          notes: null,
          createdAt: '2026-12-20T00:00:00Z',
          updatedAt: '2026-12-20T00:00:00Z',
          latestRun: {
            id: 'run-1',
            planId: 'plan-1',
            runNumber: 1,
            previousRunId: null,
            asOfDate: '2026-12-26',
            timezone: 'Asia/Kolkata',
            status: 'COMPLETED_WITH_WARNINGS',
            summaryJson: {
              demandLineCount: 3,
              salesOrderDemandCount: 2,
              workOrderDemandCount: 1,
              explosionLineCount: 7,
              requirementItemCount: 5,
              shortageItemCount: 4,
              warningCount: 1,
              totalGrossQtySum: '25.0000',
              totalShortageQtySum: '9.5000',
              unmappedDemandCount: 0,
              missingBomCount: 1,
              procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
              materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
            },
            warningsJson: [],
            recalculationReason: null,
            executedBy: 'user-1',
            executedAt: '2026-12-26T00:00:00Z',
          },
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
    vi.mocked(mrpHooks.useMrpPlansQuery).mockReturnValue(mockSuccess(plansPage));
    await renderAt(ROUTES.MRP_PLANS, <MrpPlansListPage />);
    expect(container.textContent).toContain('Canonical Shape Plan');
    expect(container.textContent).toContain('4');
  });

  it('renders Create MRP Plan form with lookups, incoming supply, and item mapping sections (M10-09)', async () => {
    const lookups: MrpLookupsData = {
      eligibleSalesOrders: [
        {
          id: 'so-1',
          salesOrderNumber: 'SO-2026-001',
          customerNameSnapshot: 'Apex Tooling',
          status: 'CONFIRMED',
          requestedDeliveryDate: '2027-01-15',
          committedDeliveryDate: '2027-01-15',
        },
      ],
      activeWorkOrders: [
        {
          id: 'wo-1',
          workOrderNumber: 'WO-2026-001',
          partId: 'p1',
          partNumberSnapshot: 'DIE-001',
          partNameSnapshot: 'Die Set',
          plannedQty: '4.0000',
          completedGoodQty: '0.0000',
          status: 'RELEASED',
          plannedDueDate: '2027-01-10',
        },
      ],
      parts: [{ id: 'p1', partNumber: 'DIE-001', partDescription: 'Die Set', uom: 'NOS' }],
      rawMaterialSizes: [
        { sizeId: 'rms-1', rawMaterialId: 'rm-1', materialGrade: 'D2', sizeLabel: '50x100 Flat' },
      ],
    };
    vi.mocked(mrpHooks.useMrpLookupsQuery).mockReturnValue(mockSuccess(lookups));

    await renderAt(ROUTES.MRP_PLAN_CREATE, <MrpPlanCreatePage />);
    expect(container.textContent).toContain('Run New MRP Plan');
    expect(container.textContent).toContain('SO-2026-001');
    expect(container.textContent).toContain('WO-2026-001');
    expect(container.textContent).toContain('Add Incoming Supply');
    expect(container.textContent).toContain('Add Mapping');
  });

  it('renders MRP Plan Detail KPIs using real backend summaryJson shape (M10-01)', async () => {
    const detail: MrpPlanDetailResponse = {
      plan: {
        id: 'plan-1',
        planNumber: 'MRP-2026-000001',
        planName: 'Q1 Die Plan',
        status: 'COMPLETED',
        currentRunNumber: 1,
        latestRunId: 'run-1',
        horizonStartDate: null,
        horizonEndDate: null,
        includeActiveWorkOrders: true,
        includeSafetyStock: false,
        maxBomDepth: 20,
        notes: null,
        createdAt: '2026-12-20T00:00:00Z',
        updatedAt: '2026-12-20T00:00:00Z',
      },
      runs: [],
      run: {
        id: 'run-1',
        planId: 'plan-1',
        runNumber: 1,
        previousRunId: null,
        asOfDate: '2026-12-26',
        timezone: 'Asia/Kolkata',
        status: 'COMPLETED',
        summaryJson: {
          demandLineCount: 3,
          salesOrderDemandCount: 2,
          workOrderDemandCount: 1,
          explosionLineCount: 7,
          requirementItemCount: 5,
          shortageItemCount: 2,
          warningCount: 0,
          totalGrossQtySum: '10.5000',
          totalShortageQtySum: '6.5000',
          unmappedDemandCount: 0,
          missingBomCount: 0,
          procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
          materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
        },
        warningsJson: [],
        recalculationReason: null,
        executedBy: 'user-1',
        executedAt: '2026-12-26T00:00:00Z',
      },
      demands: [],
      explosionLines: [],
      supplySnapshots: [],
      requirements: [],
      shortages: [],
    };
    vi.mocked(mrpHooks.useMrpPlanDetailQuery).mockReturnValue(mockSuccess(detail));
    vi.mocked(mrpHooks.useMrpCompareRunsQuery).mockReturnValue({
      data: undefined,
      isLoading: false,
      isError: false,
      error: null,
      refetch: vi.fn(),
    } as unknown as UseQueryResult<MrpRunComparisonResult, Error>);

    await renderAt('/mrp/plans/plan-1', <MrpPlanDetailPage />, ROUTES.MRP_PLAN_DETAIL);
    expect(container.textContent).toContain('MRP-2026-000001 — Q1 Die Plan');
    expect(container.textContent).toContain('Recalculate Plan');
    expect(container.textContent).toContain('7'); // explosionLineCount
    expect(container.textContent).toContain('5'); // requirementItemCount
  });

  it('renders Material Shortage Register with acknowledgement action', async () => {
    const shortages: PaginatedResult<MrpShortage> = {
      data: [
        {
          id: 'sh-1',
          planId: 'plan-1',
          planNumber: 'MRP-2026-000001',
          planRunId: 'run-1',
          requirementId: 'req-1',
          itemKey: 'RMS:1',
          itemCodeSnapshot: 'RM-D2',
          itemNameSnapshot: 'D2 Tool Steel',
          baseUom: 'KG',
          requiredQty: '10.5000',
          eligibleAvailableQty: '4.0000',
          allocatedQty: '3.0000',
          expectedIncomingQty: '0.0000',
          shortageQty: '6.5000',
          requiredByDate: '2027-01-10',
          sourceSummaryJson: [],
          status: 'OPEN',
          materialRequestIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
          materialRequestRef: null,
          acknowledgedBy: null,
          acknowledgedAt: null,
          acknowledgementNotes: null,
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
    vi.mocked(mrpHooks.useMrpShortagesQuery).mockReturnValue(mockSuccess(shortages));

    await renderAt(ROUTES.MRP_SHORTAGES, <MrpShortagesPage />);
    expect(container.textContent).toContain('Material Shortage Register');
    expect(container.textContent).toContain('Acknowledge');
  });
});
