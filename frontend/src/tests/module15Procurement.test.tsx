// @vitest-environment jsdom
import { QueryClient, QueryClientProvider, type UseQueryResult } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MODULE_NAVIGATION } from '@/app/config/navigation';
import { ROUTES } from '@/app/router/routes';
import { GrnDetailPage } from '@/modules/procurement/pages/GrnDetailPage';
import { ProcurementOverviewPage } from '@/modules/procurement/pages/ProcurementOverviewPage';
import { PurchaseOrderDetailPage } from '@/modules/procurement/pages/PurchaseOrderDetailPage';
import type {
  GrnDetailResponse,
  ProcurementDashboardData,
  PurchaseOrder,
  PurchaseOrderDetailResponse,
} from '@/modules/procurement/types/procurement.types';
import type { PaginatedResult } from '@/services/api/apiClient';
import { useAuthStore } from '@/store/auth.store';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@/modules/procurement/hooks/useProcurement', () => ({
  useProcurementDashboardQuery: vi.fn(),
  useProcurementLookupsQuery: vi.fn(),
  usePurchaseOrdersListQuery: vi.fn(),
  usePurchaseOrderDetailQuery: vi.fn(),
  useGrnsListQuery: vi.fn(),
  useGrnDetailQuery: vi.fn(),
  useCreatePurchaseOrderMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({ purchaseOrder: { id: 'po-1' } }),
    isPending: false,
  })),
  useCreateGrnMutation: vi.fn(() => ({
    mutateAsync: vi.fn().mockResolvedValue({ grn: { id: 'grn-1' } }),
    isPending: false,
  })),
  usePurchaseOrderActionMutation: vi.fn(() => ({
    updateDraft: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    submit: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    approve: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    reject: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    cancel: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    close: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
  })),
  useGrnActionMutation: vi.fn(() => ({
    recordQc: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
    reverse: { mutateAsync: vi.fn().mockResolvedValue({}), isPending: false },
  })),
}));

import * as procHooks from '@/modules/procurement/hooks/useProcurement';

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

describe('Module 15 Procurement & GRN — Frontend Suite', () => {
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
        email: 'buyer@rollamo.in',
        status: 'ACTIVE',
        employeeProfileId: null,
        roles: [{ id: 'r1', code: 'PURCHASE_MANAGER', name: 'Purchase Manager' }],
        permissions: [
          'purchase.orders.read',
          'purchase.orders.create',
          'purchase.orders.update',
          'purchase.orders.submit',
          'purchase.orders.approve',
          'purchase.orders.reject',
          'purchase.orders.receive',
          'purchase.orders.cancel',
          'purchase.orders.close',
          'purchase.grn.read',
          'purchase.grn.create',
          'purchase.grn.reverse',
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

  it('registers Procurement & GRN in Supply Chain navigation', () => {
    const nav = MODULE_NAVIGATION.find((n) => n.id === 'procurement');
    expect(nav).toBeDefined();
    expect(nav?.path).toBe(ROUTES.PROCUREMENT);
    expect(nav?.permission).toBe('purchase.orders.read');
  });

  it('renders Procurement overview with PO KPIs and table', async () => {
    const dash: ProcurementDashboardData = {
      totalPurchaseOrders: 1,
      draftPoCount: 0,
      submittedPoCount: 1,
      approvedPoCount: 0,
      partiallyReceivedPoCount: 0,
      fullyReceivedPoCount: 0,
      totalGrns: 0,
      qcPendingGrnCount: 0,
      acceptedGrnCount: 0,
      recentPurchaseOrders: [],
      recentGrns: [],
      avlIntegrationStatus: 'UNAVAILABLE_USING_ACTIVE_VENDORS',
    };
    const list: PaginatedResult<PurchaseOrder> = {
      data: [
        {
          id: 'po-1',
          poNumber: 'PO-2026-000001',
          sourceType: 'MATERIAL_REQUEST',
          status: 'SUBMITTED',
          revisionNumber: 1,
          vendorId: 'v1',
          vendorCodeSnapshot: 'VND-00001',
          vendorNameSnapshot: 'Apex Precision Alloys',
          vendorGstinSnapshot: null,
          paymentTermsSnapshot: 'Net 30',
          creditPeriodDaysSnapshot: 30,
          currencyCode: 'INR',
          materialRequestId: 'mr-1',
          orderDate: '2026-12-26',
          expectedDeliveryDate: null,
          deliveryAddress: null,
          subtotalAmount: '3000.0000',
          discountAmount: '0.0000',
          taxableAmount: '3000.0000',
          taxAmount: '540.0000',
          otherChargesAmount: '0.0000',
          grandTotalAmount: '3540.0000',
          notes: null,
          remarks: null,
          submittedAt: null,
          approvedAt: null,
          approvalNotes: null,
          rejectedAt: null,
          rejectionReason: null,
          cancelledAt: null,
          cancellationReason: null,
          closedAt: null,
          closureReason: null,
          createdAt: '2026-12-26T00:00:00Z',
          updatedAt: '2026-12-26T00:00:00Z',
        },
      ],
      meta: { page: 1, limit: 25, total: 1, totalPages: 1 },
    };
    vi.mocked(procHooks.useProcurementDashboardQuery).mockReturnValue(mockSuccess(dash));
    vi.mocked(procHooks.usePurchaseOrdersListQuery).mockReturnValue(mockSuccess(list));

    await renderAt(ROUTES.PROCUREMENT, <ProcurementOverviewPage />);
    expect(container.textContent).toContain('PO-2026-000001');
    expect(container.textContent).toContain('Apex Precision Alloys');
  });

  it('renders Purchase Order detail with RBAC Approve/Reject actions', async () => {
    const detail: PurchaseOrderDetailResponse = {
      purchaseOrder: {
        id: 'po-1',
        poNumber: 'PO-2026-000001',
        sourceType: 'MANUAL',
        status: 'SUBMITTED',
        revisionNumber: 1,
        vendorId: 'v1',
        vendorCodeSnapshot: 'VND-00001',
        vendorNameSnapshot: 'Apex Precision Alloys',
        vendorGstinSnapshot: null,
        paymentTermsSnapshot: null,
        creditPeriodDaysSnapshot: 30,
        currencyCode: 'INR',
        materialRequestId: null,
        orderDate: '2026-12-26',
        expectedDeliveryDate: null,
        deliveryAddress: null,
        subtotalAmount: '1000.0000',
        discountAmount: '0.0000',
        taxableAmount: '1000.0000',
        taxAmount: '180.0000',
        otherChargesAmount: '0.0000',
        grandTotalAmount: '1180.0000',
        notes: null,
        remarks: null,
        submittedAt: null,
        approvedAt: null,
        approvalNotes: null,
        rejectedAt: null,
        rejectionReason: null,
        cancelledAt: null,
        cancellationReason: null,
        closedAt: null,
        closureReason: null,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
      },
      lines: [
        {
          id: 'pl-1',
          lineNumber: 1,
          itemKind: 'PART',
          itemConfigId: null,
          partId: 'p1',
          rawMaterialId: null,
          rawMaterialSizeId: null,
          itemKey: 'PART:p1',
          itemCodeSnapshot: 'PIN-01',
          itemNameSnapshot: 'Guide Pin',
          uom: 'NOS',
          materialRequestId: null,
          materialRequestLineId: null,
          orderedQty: '5.0000',
          receivedQty: '0.0000',
          cancelledQty: '0.0000',
          unitPrice: '200.0000',
          discountPct: '0.0000',
          taxPct: '18.0000',
          lineSubtotal: '1000.0000',
          lineDiscount: '0.0000',
          lineTaxable: '1000.0000',
          lineTax: '180.0000',
          lineTotal: '1180.0000',
          requiresIncomingQc: true,
          expectedDeliveryDate: null,
          lineStatus: 'OPEN',
          remarks: null,
        },
      ],
      history: [],
      grns: [],
    };
    vi.mocked(procHooks.usePurchaseOrderDetailQuery).mockReturnValue(mockSuccess(detail));

    await renderAt(
      '/procurement/purchase-orders/po-1',
      <PurchaseOrderDetailPage />,
      ROUTES.PROCUREMENT_PO_DETAIL,
    );
    expect(container.textContent).toContain('Approve PO');
    expect(container.textContent).toContain('Reject PO');
  });

  it('renders GRN detail with QC Result and Reverse actions', async () => {
    const grnDetail: GrnDetailResponse = {
      grn: {
        id: 'grn-1',
        grnNumber: 'GRN-2026-000001',
        purchaseOrderId: 'po-1',
        vendorId: 'v1',
        vendorCodeSnapshot: 'VND-00001',
        vendorNameSnapshot: 'Apex Precision Alloys',
        status: 'QC_PENDING',
        qcOverallStatus: 'PENDING_QC',
        receivedDate: '2026-12-27',
        challanNumber: 'CH-1001',
        challanDate: null,
        vehicleNumber: null,
        supplierInvoiceNumber: null,
        supplierInvoiceDate: null,
        inventoryReceiptId: 'inv-rcpt-1',
        notes: null,
        reversedAt: null,
        reversalReason: null,
        createdAt: '2026-12-27T00:00:00Z',
        updatedAt: '2026-12-27T00:00:00Z',
      },
      lines: [],
      purchaseOrder: {
        id: 'po-1',
        poNumber: 'PO-2026-000001',
        status: 'PARTIALLY_RECEIVED',
        vendorNameSnapshot: 'Apex Precision Alloys',
      },
    };
    vi.mocked(procHooks.useGrnDetailQuery).mockReturnValue(mockSuccess(grnDetail));

    await renderAt(
      '/procurement/grns/grn-1',
      <GrnDetailPage />,
      ROUTES.PROCUREMENT_GRN_DETAIL,
    );
    expect(container.textContent).toContain('GRN-2026-000001');
    expect(container.textContent).toContain('Record QC Result');
    expect(container.textContent).toContain('Reverse GRN');
  });

  it('renders Edit Draft action on DRAFT Purchase Order when user has update permission', async () => {
    const draftDetail: PurchaseOrderDetailResponse = {
      purchaseOrder: {
        id: 'po-draft',
        poNumber: 'PO-2026-000002',
        sourceType: 'MANUAL',
        status: 'DRAFT',
        revisionNumber: 1,
        vendorId: 'v1',
        vendorCodeSnapshot: 'VND-00001',
        vendorNameSnapshot: 'Apex Precision Alloys',
        vendorGstinSnapshot: null,
        paymentTermsSnapshot: null,
        creditPeriodDaysSnapshot: 30,
        currencyCode: 'INR',
        materialRequestId: null,
        orderDate: '2026-12-26',
        expectedDeliveryDate: '2027-01-15',
        deliveryAddress: 'Plant 1',
        subtotalAmount: '500.0000',
        discountAmount: '0.0000',
        taxableAmount: '500.0000',
        taxAmount: '90.0000',
        otherChargesAmount: '0.0000',
        grandTotalAmount: '590.0000',
        notes: 'Initial draft',
        remarks: null,
        submittedAt: null,
        approvedAt: null,
        approvalNotes: null,
        rejectedAt: null,
        rejectionReason: null,
        cancelledAt: null,
        cancellationReason: null,
        closedAt: null,
        closureReason: null,
        createdAt: '2026-12-26T00:00:00Z',
        updatedAt: '2026-12-26T00:00:00Z',
      },
      lines: [],
      history: [],
      grns: [],
    };
    vi.mocked(procHooks.usePurchaseOrderDetailQuery).mockReturnValue(mockSuccess(draftDetail));

    await renderAt(
      '/procurement/purchase-orders/po-draft',
      <PurchaseOrderDetailPage />,
      ROUTES.PROCUREMENT_PO_DETAIL,
    );
    expect(container.textContent).toContain('Edit Draft');
    expect(container.textContent).toContain('Submit PO');
  });
});
