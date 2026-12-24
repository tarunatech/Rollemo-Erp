// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { InventoryDashboardPage } from '@/modules/inventory/pages/InventoryDashboardPage';
import { InventoryIssuesPage } from '@/modules/inventory/pages/InventoryIssuesPage';
import { InventoryItemsPage } from '@/modules/inventory/pages/InventoryItemsPage';
import { InventoryLedgerPage } from '@/modules/inventory/pages/InventoryLedgerPage';
import { InventoryLotsPage } from '@/modules/inventory/pages/InventoryLotsPage';
import { InventoryReceiptsPage } from '@/modules/inventory/pages/InventoryReceiptsPage';
import { InventoryReportsPage } from '@/modules/inventory/pages/InventoryReportsPage';
import { InventoryReservationsPage } from '@/modules/inventory/pages/InventoryReservationsPage';
import { InventoryReturnsAdjustmentsPage } from '@/modules/inventory/pages/InventoryReturnsAdjustmentsPage';
import { WorkOrderMaterialsPanel } from '@/modules/production/components/WorkOrderMaterialsPanel';
import { reportsService } from '@/modules/reports/services/reports.service';
import { apiClient } from '@/services/api/apiClient';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/modules/inventory/hooks/useInventory', () => ({
  useInventoryDashboardQuery: vi.fn(),
  useInventoryItemsQuery: vi.fn(),
  useInventoryLookupsQuery: vi.fn(),
  useInventoryLotsQuery: vi.fn(),
  useInventoryReceiptsQuery: vi.fn(),
  useInventoryReservationsQuery: vi.fn(),
  useInventoryIssuesQuery: vi.fn(),
  useInventoryTransactionsSummaryQuery: vi.fn(),
  useInventoryLedgerQuery: vi.fn(),
  useWorkOrderMaterialsQuery: vi.fn(),
  useInventoryMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({}),
    isPending: false,
  })),
}));

vi.mock('@/modules/reports/hooks/useReports', () => ({
  useReportCategorySummaryQuery: vi.fn(() => ({
    isLoading: false,
    isError: false,
    data: {
      kpis: [{ key: 'available_qty', label: 'Available Stock Qty', displayValue: '50' }],
      availableReports: [
        {
          reportKey: 'inventory_stock_on_hand',
          title: 'Stock on Hand Summary',
          description: 'Physical available, reserved, and quarantined stock quantities.',
        },
        {
          reportKey: 'inventory_fifo_valuation',
          title: 'FIFO Stock Valuation (INR)',
          description: 'Lot-weighted INR valuation.',
        },
      ],
    },
    refetch: vi.fn(),
  })),
}));

import * as invHooks from '@/modules/inventory/hooks/useInventory';

function setUserWithPermissions(permissions: string[], roleCode = 'STORE_MANAGER') {
  useAuthStore.setState({
    status: 'authenticated',
    user: {
      id: 'user-1',
      email: 'store@rollamo.in',
      status: 'ACTIVE',
      employeeProfileId: null,
      roles: [{ id: 'role-1', code: roleCode, name: roleCode }],
      permissions,
    },
  });
}

describe('Module 13 Inventory & FIFO — Frontend Suite', () => {
  let container: HTMLDivElement;
  let root: Root;
  let queryClient: QueryClient;

  beforeEach(() => {
    container = document.createElement('div');
    document.body.appendChild(container);
    root = createRoot(container);
    queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    vi.mocked(invHooks.useInventoryDashboardQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        totalConfiguredItems: 2,
        activeConfiguredItems: 2,
        availableStockQty: '120.0000',
        reservedStockQty: '25.0000',
        quarantinedStockQty: '10.0000',
        expiredOnHandQty: '5.0000',
        lowStockAlertCount: 1,
        totalValuationInr: '18500.0000',
        canViewValuation: true,
        lowStockItems: [
          {
            id: 'cfg-1',
            organizationId: 'org-1',
            itemKind: 'PART',
            partId: 'part-1',
            rawMaterialId: null,
            rawMaterialSizeId: null,
            itemKey: 'PART:part-1',
            itemCode: 'ROL-FLANGE-50',
            itemName: 'Precision Flange 50mm',
            partItemType: 'COMPONENT',
            baseUom: 'NOS',
            allowFractionalQty: false,
            isInventoryManaged: true,
            requiresQcOnReceipt: false,
            reorderPointQty: '150.0000',
            safetyStockQty: '20.0000',
            defaultStorageBin: 'A1',
            isActive: true,
            availableQty: '120.0000',
            reservedQty: '25.0000',
            quarantinedQty: '10.0000',
            physicalOnHandQty: '155.0000',
            expiredOnHandQty: '5.0000',
            activeLotCount: 2,
            belowReorderPoint: true,
            totalValuationInr: '18500.0000',
            createdAt: '2026-12-20T00:00:00Z',
            updatedAt: '2026-12-20T00:00:00Z',
          },
        ],
        recentReceipts: [],
        recentIssues: [],
        recentAdjustments: [],
      },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryDashboardQuery>);

    vi.mocked(invHooks.useInventoryItemsQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        data: [
          {
            id: 'cfg-1',
            organizationId: 'org-1',
            itemKind: 'PART',
            partId: 'part-1',
            rawMaterialId: null,
            rawMaterialSizeId: null,
            itemKey: 'PART:part-1',
            itemCode: 'ROL-FLANGE-50',
            itemName: 'Precision Flange 50mm',
            partItemType: 'COMPONENT',
            baseUom: 'NOS',
            allowFractionalQty: false,
            isInventoryManaged: true,
            requiresQcOnReceipt: false,
            reorderPointQty: '50.0000',
            safetyStockQty: null,
            defaultStorageBin: 'A1',
            isActive: true,
            availableQty: '120.0000',
            reservedQty: '25.0000',
            quarantinedQty: '10.0000',
            physicalOnHandQty: '155.0000',
            expiredOnHandQty: '0.0000',
            activeLotCount: 1,
            belowReorderPoint: false,
            totalValuationInr: '12000.0000',
            createdAt: '2026-12-20T00:00:00Z',
            updatedAt: '2026-12-20T00:00:00Z',
          },
        ],
        meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
      },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryItemsQuery>);

    vi.mocked(invHooks.useInventoryLookupsQuery).mockReturnValue({
      data: {
        parts: [],
        rawMaterialSizes: [],
        vendors: [],
        workOrders: [],
        salesOrders: [],
        qualityInspections: [],
        fgEligibilities: [],
        qualityRejections: [],
      },
    } as unknown as ReturnType<typeof invHooks.useInventoryLookupsQuery>);

    vi.mocked(invHooks.useInventoryLotsQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        data: [
          {
            id: 'lot-1',
            organizationId: 'org-1',
            itemConfigId: 'cfg-1',
            itemCode: 'ROL-FLANGE-50',
            itemName: 'Precision Flange 50mm',
            itemKind: 'PART',
            receiptId: 'rcpt-1',
            receiptNumber: 'IRN-2026-000001',
            lotNumber: 'LOT-2026-000001',
            stockStage: 'BOUGHT_OUT',
            vendorId: null,
            vendorName: null,
            supplierBatchNumber: null,
            heatNumber: 'H-998',
            millCertificateDocId: null,
            latestInspectionId: null,
            hasQcHold: false,
            hasExpiryHold: false,
            isExpiredByDate: false,
            qualityStatus: 'ACCEPTED',
            uom: 'NOS',
            unitCostInr: '100.0000',
            availableValuationInr: '12000.0000',
            onHandValuationInr: '12000.0000',
            receivedQty: '120.0000',
            availableQty: '120.0000',
            reservedQty: '0.0000',
            consumedQty: '0.0000',
            quarantinedQty: '0.0000',
            rejectedQty: '0.0000',
            supplierReturnedQty: '0.0000',
            receiptReversedQty: '0.0000',
            returnReversedQty: '0.0000',
            returnedQty: '0.0000',
            adjustedNetQty: '0.0000',
            physicalOnHandQty: '120.0000',
            storageBinRef: 'A1',
            receivedAt: '2026-12-20T00:00:00Z',
            expiryDate: null,
            notes: null,
          },
        ],
        meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
      },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryLotsQuery>);

    vi.mocked(invHooks.useInventoryReceiptsQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryReceiptsQuery>);

    vi.mocked(invHooks.useInventoryReservationsQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        data: [
          {
            id: 'res-1',
            reservationNumber: 'IRV-2026-000001',
            itemConfigId: 'cfg-1',
            itemCode: 'ROL-FLANGE-50',
            itemName: 'Precision Flange 50mm',
            sourceType: 'WORK_ORDER',
            workOrderId: 'wo-1',
            sourceReference: 'WO-2026-000001',
            uom: 'NOS',
            requestedQty: '4.0000',
            reservedQty: '4.0000',
            consumedQty: '0.0000',
            releasedQty: '0.0000',
            remainingQty: '4.0000',
            status: 'ACTIVE',
          },
        ],
        meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
      },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryReservationsQuery>);

    vi.mocked(invHooks.useInventoryIssuesQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { data: [], meta: { page: 1, limit: 25, total: 0, totalPages: 1 } },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryIssuesQuery>);

    vi.mocked(invHooks.useInventoryTransactionsSummaryQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        shopFloorReturns: [
          {
            id: 'ret-1',
            returnNumber: 'IRT-2026-000001',
            itemCode: 'ROL-FLANGE-50',
            lotNumber: 'LOT-2026-000001',
            issueNumber: 'ISS-2026-000001',
            returnedQty: '2.0000',
            reversedQty: '0.0000',
            remainingReversibleQty: '2.0000',
            uom: 'NOS',
            restoredBucket: 'AVAILABLE',
            status: 'POSTED',
            reason: 'Unused floor material',
          },
        ],
        supplierReturns: [
          {
            id: 'sr-1',
            supplierReturnNumber: 'ISR-2026-000001',
            vendorName: 'Apex Alloys',
            receiptNumber: 'IRN-2026-000001',
            lotNumber: 'LOT-2026-000001',
            sourceBucket: 'QUARANTINED',
            totalReturnedQty: '3.0000',
            returnedQty: '3.0000',
            uom: 'NOS',
            totalCostInr: '300.0000',
            status: 'POSTED',
            reason: 'Defective bush batch',
            returnedAt: '2026-12-22T00:00:00Z',
          },
        ],
        adjustments: [
          {
            id: 'adj-1',
            adjustmentNumber: 'IAD-2026-000001',
            itemCode: 'ROL-FLANGE-50',
            lotNumber: 'LOT-2026-000001',
            adjustmentType: 'INCREASE',
            bucketAffected: 'AVAILABLE',
            qty: '1.0000',
            uom: 'NOS',
            extendedCostInr: '100.0000',
            status: 'POSTED',
            reasonCode: 'RECOUNT',
            adjustedByUserId: 'user-other',
            approvedByUserId: null,
            approvedAt: null,
          },
        ],
        reversals: [],
      },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryTransactionsSummaryQuery>);

    vi.mocked(invHooks.useInventoryLedgerQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: { data: [], meta: { page: 1, limit: 50, total: 0, totalPages: 1 } },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryLedgerQuery>);

    vi.mocked(invHooks.useWorkOrderMaterialsQuery).mockReturnValue({
      isLoading: false,
      data: {
        workOrderId: 'wo-1',
        workOrderNumber: 'WO-2026-000001',
        plannedQty: '10.000',
        bomRevisionId: 'bom-rev-1',
        todayIso: '2026-12-22',
        warnings: [],
        requirements: [
          {
            componentType: 'PART',
            componentId: 'part-1',
            componentCode: 'ROL-FLANGE-50',
            componentName: 'Precision Flange 50mm',
            makeBuy: 'BUY',
            bomUom: 'NOS',
            requiredQty: '10.0000',
            itemConfigId: 'cfg-1',
            baseUom: 'NOS',
            storeAvailableQty: '120.0000',
            woReservedOpenQty: '0.0000',
            woNetIssuedQty: '0.0000',
            remainingToIssueQty: '10.0000',
            shortfallQty: '0.0000',
            isConfiguredInInventory: true,
          },
        ],
      },
    } as unknown as ReturnType<typeof invHooks.useWorkOrderMaterialsQuery>);
  });

  afterEach(async () => {
    await act(async () => {
      root.unmount();
    });
    container.remove();
  });

  it('registers Inventory & FIFO in navigation with official /inventory route', () => {
    const nav = MODULE_NAVIGATION.find((n) => n.id === 'inventory');
    expect(nav).toBeDefined();
    expect(nav?.path).toBe(ROUTES.INVENTORY);
  });

  it('renders Inventory Dashboard with valuation for authorized role and masks valuation for unauthorized role', async () => {
    setUserWithPermissions(['inventory.stock.read', 'inventory.valuation.read']);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.INVENTORY]}>
            <Routes>
              <Route path={ROUTES.INVENTORY} element={<InventoryDashboardPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).toContain('Inventory & FIFO Control');
    expect(container.textContent).toContain('On-Hand FIFO Valuation');
    expect(container.textContent).toContain('ROL-FLANGE-50');

    vi.mocked(invHooks.useInventoryDashboardQuery).mockReturnValue({
      isLoading: false,
      isError: false,
      data: {
        totalConfiguredItems: 2,
        activeConfiguredItems: 2,
        availableStockQty: '120.0000',
        reservedStockQty: '25.0000',
        quarantinedStockQty: '10.0000',
        expiredOnHandQty: '0.0000',
        lowStockAlertCount: 1,
        totalValuationInr: null,
        canViewValuation: false,
        lowStockItems: [],
        recentReceipts: [],
        recentIssues: [],
        recentAdjustments: [],
      },
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useInventoryDashboardQuery>);

    setUserWithPermissions(['inventory.stock.read'], 'OPERATOR');
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter initialEntries={[ROUTES.INVENTORY]}>
            <Routes>
              <Route path={ROUTES.INVENTORY} element={<InventoryDashboardPage />} />
            </Routes>
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).toContain('Valuation restricted to authorized roles');
    expect(container.textContent).not.toContain('On-Hand FIFO Valuation');
  });

  it('renders Item Register, Lot Register, Receipts, Reports & Work Order Materials integration', async () => {
    setUserWithPermissions([
      'inventory.items.read',
      'inventory.items.create',
      'inventory.lots.read',
      'inventory.receipts.read',
      'inventory.receipts.create',
      'inventory.reservations.create',
      'inventory.issues.create',
      'reports.inventory.read',
    ]);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <InventoryItemsPage />
            <InventoryLotsPage />
            <InventoryReceiptsPage />
            <InventoryReportsPage />
            <WorkOrderMaterialsPanel workOrderId="wo-1" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    expect(container.textContent).toContain('Configure Inventory Item');
    expect(container.textContent).toContain('LOT-2026-000001');
    expect(container.textContent).toContain('Post Receipt (IRN)');
    expect(container.textContent).toContain('Stock on Hand Summary');
    expect(container.textContent).toContain('WO-2026-000001');
    expect(container.textContent).toContain('FIFO Issue');
  });

  it('enforces limit <= 100 queries, Supplier Returns & Adjustment Approve UI, Edit Item UI, WorkOrder error/reserved UI, and Reports query params (M13-01..20)', async () => {
    setUserWithPermissions([
      'inventory.items.read',
      'inventory.items.update',
      'inventory.lots.read',
      'inventory.receipts.read',
      'inventory.reservations.read',
      'inventory.reservations.create',
      'inventory.issues.read',
      'inventory.issues.create',
      'inventory.returns.read',
      'inventory.supplier_returns.read',
      'inventory.adjustments.read',
      'inventory.adjustments.approve',
      'inventory.ledger.read',
      'inventory.valuation.read',
    ]);

    vi.mocked(invHooks.useWorkOrderMaterialsQuery).mockReturnValue({
      isLoading: false,
      data: {
        workOrderId: 'wo-1',
        workOrderNumber: 'WO-2026-000001',
        plannedQty: '10.000',
        bomRevisionId: 'bom-rev-1',
        todayIso: '2026-12-22',
        warnings: ['Converted BOM UOM G to base UOM KG'],
        requirements: [
          {
            componentType: 'PART',
            componentId: 'part-1',
            componentCode: 'ROL-FLANGE-50',
            componentName: 'Precision Flange 50mm',
            makeBuy: 'BUY',
            bomUom: 'NOS',
            requiredQty: '10.0000',
            itemConfigId: 'cfg-1',
            baseUom: 'NOS',
            storeAvailableQty: '120.0000',
            woReservedOpenQty: '4.0000',
            woNetIssuedQty: '0.0000',
            remainingToIssueQty: '10.0000',
            shortfallQty: '0.0000',
            isConfiguredInInventory: true,
          },
        ],
      },
    } as unknown as ReturnType<typeof invHooks.useWorkOrderMaterialsQuery>);

    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <InventoryItemsPage />
            <InventoryReceiptsPage />
            <InventoryReservationsPage />
            <InventoryIssuesPage />
            <InventoryReturnsAdjustmentsPage />
            <InventoryLedgerPage />
            <WorkOrderMaterialsPanel workOrderId="wo-1" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });

    // Verify all 5 previously over-capped pages query with limit <= 100
    for (const call of vi.mocked(invHooks.useInventoryItemsQuery).mock.calls) {
      if (call[0]?.limit !== undefined) expect(call[0].limit).toBeLessThanOrEqual(100);
    }
    for (const call of vi.mocked(invHooks.useInventoryLotsQuery).mock.calls) {
      if (call[0]?.limit !== undefined) expect(call[0].limit).toBeLessThanOrEqual(100);
    }
    for (const call of vi.mocked(invHooks.useInventoryReservationsQuery).mock.calls) {
      if (call[0]?.limit !== undefined) expect(call[0].limit).toBeLessThanOrEqual(100);
    }
    for (const call of vi.mocked(invHooks.useInventoryIssuesQuery).mock.calls) {
      if (call[0]?.limit !== undefined) expect(call[0].limit).toBeLessThanOrEqual(100);
    }

    // Supplier Returns register + Adjustment Approve UI + Item Edit button + Issue Reserved button
    expect(container.textContent).toContain('ISR-2026-000001');
    expect(container.textContent).toContain('Approve');
    expect(container.textContent).toContain('Edit');
    expect(container.textContent).toContain('Issue Reserved');

    // Reports service must wrap query filters inside `{ params }` (M13-02)
    const getSpy = vi.spyOn(apiClient, 'get').mockResolvedValue({ data: { data: {} } } as never);
    await reportsService.getReportDetail('inventory_stock_on_hand', { search: 'FLANGE', page: 2, limit: 25 });
    expect(getSpy).toHaveBeenCalledWith(
      expect.stringContaining('/inventory_stock_on_hand'),
      { params: { search: 'FLANGE', page: 2, limit: 25 } },
    );
    getSpy.mockRestore();

    // WorkOrderMaterialsPanel error boundary (M13-19)
    vi.mocked(invHooks.useWorkOrderMaterialsQuery).mockReturnValue({
      isLoading: false,
      isError: true,
      error: new Error('Network unavailable'),
      refetch: vi.fn(),
    } as unknown as ReturnType<typeof invHooks.useWorkOrderMaterialsQuery>);
    await act(async () => {
      root.render(
        <QueryClientProvider client={queryClient}>
          <MemoryRouter>
            <WorkOrderMaterialsPanel workOrderId="wo-1" />
          </MemoryRouter>
        </QueryClientProvider>,
      );
    });
    expect(container.textContent).toContain('Network unavailable');
  });
});
