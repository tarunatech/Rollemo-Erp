// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { MaterialRequestCreatePage } from '@/modules/material-requests/pages/MaterialRequestCreatePage';
import { MaterialRequestDetailPage } from '@/modules/material-requests/pages/MaterialRequestDetailPage';
import { MaterialRequestsListPage } from '@/modules/material-requests/pages/MaterialRequestsListPage';
import type {
  MaterialRequest,
  MaterialRequestDashboardData,
  MaterialRequestDetailResponse,
  MaterialRequestLookupsData,
} from '@/modules/material-requests/types/materialRequests.types';
import type { PaginatedResult } from '@/services/api/apiClient';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/modules/material-requests/hooks/useMaterialRequests', () => ({
  useMaterialRequestsDashboardQuery: vi.fn(),
  useMaterialRequestsLookupsQuery: vi.fn(),
  useMaterialRequestsListQuery: vi.fn(),
  useMaterialRequestDetailQuery: vi.fn(),
  useCreateMaterialRequestMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({ request: { id: 'mr-1' } }),
    isPending: false,
  })),
  useCreateMaterialRequestFromMrpMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({ request: { id: 'mr-1' } }),
    isPending: false,
  })),
  useMaterialRequestActionMutation: vi.fn(() => ({
    updateDraft: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    submit: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    review: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    cancel: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    fulfill: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
  })),
}));

import * as mrHooks from '@/modules/material-requests/hooks/useMaterialRequests';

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

describe('Module 14 Material Requests — Frontend Suite', () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    useAuthStore.setState({
      status: 'authenticated',
      user: {
        id: 'u1',
        email: 'mr@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r1', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
        permissions: [
          'material_requests.records.read',
          'material_requests.records.create',
          'material_requests.records.update',
          'material_requests.records.submit',
          'material_requests.records.approve',
          'material_requests.records.cancel',
          'material_requests.records.fulfill',
        ],
      },
    });
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
    vi.clearAllMocks();
  });

  function renderAt(path: string, element: React.ReactElement, routePath = path) {
    return act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[path]}>
            <Routes>
              <Route path={routePath} element={element} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
  }

  it('registers Material Requests in Supply Chain navigation', () => {
    const nav = MODULE_NAVIGATION.find((n) => n.id === 'material-requests');
    expect(nav).toBeDefined();
    expect(nav?.path).toBe(ROUTES.MATERIAL_REQUESTS);
    expect(nav?.permission).toBe('material_requests.records.read');
  });

  it('renders Material Requests list and dashboard KPIs', async () => {
    const dash: MaterialRequestDashboardData = {
      totalRequests: 2,
      draftCount: 1,
      submittedCount: 1,
      approvedCount: 0,
      partiallyFulfilledCount: 0,
      fulfilledCount: 0,
      rejectedCount: 0,
      cancelledCount: 0,
      recentRequests: [],
      procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
    };
    const list: PaginatedResult<MaterialRequest> = {
      data: [
        {
          id: 'mr-1',
          requestNumber: 'MR-2026-000001',
          sourceType: 'MRP_SHORTAGE',
          status: 'SUBMITTED',
          requestingDepartment: 'Tool Room',
          requestedByUserId: 'u2',
          workOrderId: null,
          mrpPlanId: 'p1',
          mrpPlanRunId: 'r1',
          requiredByDate: '2027-01-20',
          purpose: 'D2 steel replenishment',
          remarks: null,
          procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
          submittedAt: '2026-12-26T00:00:00Z',
          reviewedAt: null,
          reviewNotes: null,
          cancelledAt: null,
          cancellationReason: null,
          fulfilledAt: null,
          createdAt: '2026-12-26T00:00:00Z',
          updatedAt: '2026-12-26T00:00:00Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    };
    vi.mocked(mrHooks.useMaterialRequestsDashboardQuery).mockReturnValue(mockSuccess(dash));
    vi.mocked(mrHooks.useMaterialRequestsListQuery).mockReturnValue(mockSuccess(list));

    await renderAt(ROUTES.MATERIAL_REQUESTS, <MaterialRequestsListPage />);
    expect(container.textContent).toContain('MR-2026-000001');
    expect(container.textContent).toContain('Tool Room');
  });

  it('renders Material Request Create page with Manual and MRP Shortages toggle', async () => {
    const lookups: MaterialRequestLookupsData = {
      parts: [{ id: 'p1', partNumber: 'BLT-M10', partDescription: 'Bolt M10', uom: 'NOS' }],
      rawMaterialSizes: [],
      activeWorkOrders: [],
      eligibleMrpShortages: [
        {
          id: 'sh-1',
          planId: 'plan-1',
          planRunId: 'run-1',
          planNumber: 'MRP-2026-000001',
          itemKey: 'PART:p1',
          itemCodeSnapshot: 'BLT-M10',
          itemNameSnapshot: 'Bolt M10',
          baseUom: 'NOS',
          shortageQty: '10.0000',
          requiredByDate: '2027-01-15',
          status: 'OPEN',
        },
      ],
    };
    vi.mocked(mrHooks.useMaterialRequestsLookupsQuery).mockReturnValue(mockSuccess(lookups));

    await renderAt(ROUTES.MATERIAL_REQUEST_CREATE, <MaterialRequestCreatePage />);
    expect(container.textContent).toContain('New Material Request');
    expect(container.textContent).toContain('From MRP Shortages (1)');
  });

  it('renders Material Request Detail with approval buttons and procurement boundary', async () => {
    const detail: MaterialRequestDetailResponse = {
      request: {
        id: 'mr-1',
        requestNumber: 'MR-2026-000001',
        sourceType: 'MANUAL',
        status: 'SUBMITTED',
        requestingDepartment: 'Production',
        requestedByUserId: 'other-user',
        workOrderId: null,
        mrpPlanId: null,
        mrpPlanRunId: null,
        requiredByDate: '2027-01-20',
        purpose: 'Line restock',
        remarks: null,
        procurementIntegrationStatus: 'UNAVAILABLE_MODULE_NOT_IMPLEMENTED',
        submittedAt: '2026-12-26T00:00:00Z',
        reviewedAt: null,
        reviewNotes: null,
        cancelledAt: null,
        cancellationReason: null,
        fulfilledAt: null,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
      },
      lines: [
        {
          id: 'l1',
          lineNumber: 1,
          itemKind: 'PART',
          itemConfigId: null,
          partId: 'p1',
          rawMaterialId: null,
          rawMaterialSizeId: null,
          itemKey: 'PART:p1',
          itemCodeSnapshot: 'BLT-M10',
          itemNameSnapshot: 'Bolt M10',
          uom: 'NOS',
          requestedQty: '10.0000',
          approvedQty: '0.0000',
          fulfilledQty: '0.0000',
          availableQtySnapshot: '4.0000',
          mrpShortageId: null,
          mrpRequirementId: null,
          inventoryIssueId: null,
          inventoryReservationId: null,
          lineStatus: 'PENDING',
          requiredByDate: null,
          remarks: null,
        },
      ],
      history: [],
    };
    vi.mocked(mrHooks.useMaterialRequestDetailQuery).mockReturnValue(mockSuccess(detail));

    await renderAt(
      '/material-requests/mr-1',
      <MaterialRequestDetailPage />,
      ROUTES.MATERIAL_REQUEST_DETAIL,
    );
    expect(container.textContent).toContain('Review / Approve');
    expect(container.textContent).toContain('UNAVAILABLE_MODULE_NOT_IMPLEMENTED');
  });
});
