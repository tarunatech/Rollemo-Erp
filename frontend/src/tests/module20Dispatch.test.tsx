import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DispatchChallansPage } from '@/modules/dispatch';
import { dispatchService } from '@/modules/dispatch/services/dispatch.service';
import { useAuthStore } from '@/store/auth.store';

function renderWithQuery(ui: React.ReactElement) {
  const qc = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  act(() => {
    root.render(
      <QueryClientProvider client={qc}>
        <MemoryRouter>{ui}</MemoryRouter>
      </QueryClientProvider>,
    );
  });
  return {
    container,
    unmount: () => {
      act(() => root.unmount());
      container.remove();
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
  useAuthStore.setState({ user: null });
});

describe('Module 20 — Dispatch & Delivery Challan Frontend', () => {
  it('renders DispatchChallansPage with challan list and create button for authorized user', async () => {
    useAuthStore.setState({
      user: {
        id: 'u1',
        email: 'store@rollamo.test',
        status: 'ACTIVE',
        roles: [{ id: 'r1', code: 'STORE_MANAGER', name: 'Store Manager' }],
        permissions: ['dispatch.notes.read', 'dispatch.notes.create', 'dispatch.notes.update'],
      } as never,
    });

    vi.spyOn(dispatchService, 'listChallans').mockResolvedValue({
      data: [
        {
          id: 'dc-1',
          organizationId: 'org-1',
          challanNumber: 'DC-2026-000001',
          salesOrderId: 'so-1',
          customerId: 'cust-1',
          customerNameSnapshot: 'Apex Engineering',
          customerCodeSnapshot: 'CUST-01',
          salesOrderNumberSnapshot: 'SO-2026-000001',
          status: 'DISPATCHED',
          dispatchDate: '2026-12-30',
          vehicleNumber: 'GJ-05-AB-1234',
          driverName: 'Ramesh',
          driverContact: null,
          lrNumber: 'LR-01',
          transporterName: 'SafeExpress',
          ewayBillNumber: null,
          remarks: null,
          dispatchedAt: '2026-12-30T10:00:00Z',
          deliveredAt: null,
          cancelledAt: null,
          cancellationReason: null,
          createdAt: '2026-12-30T09:00:00Z',
          updatedAt: '2026-12-30T10:00:00Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(dispatchService, 'getLookups').mockResolvedValue({
      salesOrders: [],
      inventoryItems: [],
      availableLots: [],
      qcEligibilities: [],
    });

    const view = renderWithQuery(<DispatchChallansPage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(view.container.textContent).toContain('Dispatch & Delivery Challans');
    expect(view.container.textContent).toContain('DC-2026-000001');
    expect(view.container.textContent).toContain('Apex Engineering');
    expect(view.container.textContent).toContain('+ New Delivery Challan');
    expect(view.container.textContent).toContain('Mark Delivered');
    view.unmount();
  });

  it('hides create and mutation actions for read-only user', async () => {
    useAuthStore.setState({
      user: {
        id: 'u2',
        email: 'viewer@rollamo.test',
        status: 'ACTIVE',
        roles: [{ id: 'r2', code: 'PRODUCTION_MANAGER', name: 'Production Manager' }],
        permissions: ['dispatch.notes.read'],
      } as never,
    });

    vi.spyOn(dispatchService, 'listChallans').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });
    vi.spyOn(dispatchService, 'getLookups').mockResolvedValue({
      salesOrders: [],
      inventoryItems: [],
      availableLots: [],
      qcEligibilities: [],
    });

    const view = renderWithQuery(<DispatchChallansPage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(view.container.textContent).toContain('No delivery challans found');
    expect(view.container.textContent).not.toContain('+ New Delivery Challan');
    view.unmount();
  });
});
