import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  FinanceDashboardPage,
  FinancePaymentsPage,
  PurchaseInvoicesPage,
  SalesInvoicesPage,
} from '@/modules/finance';
import { financeService } from '@/modules/finance/services/finance.service';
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

describe('Module 22 — Finance, GST & Invoicing Frontend', () => {
  it('renders FinanceDashboardPage with receivables/payables KPIs and deferred M20/M24 notice', async () => {
    useAuthStore.setState({
      user: {
        id: 'u1',
        email: 'fin@rollamo.test',
        status: 'ACTIVE',
        roles: [{ id: 'r1', code: 'FINANCE_MANAGER', name: 'Finance Manager' }],
        permissions: ['finance.invoices.read', 'finance.receivables.read', 'finance.payables.read'],
      } as never,
    });
    vi.spyOn(financeService, 'getDashboard').mockResolvedValue({
      openReceivableInvoices: 2,
      totalReceivablesInr: '11800.0000',
      openPayableInvoices: 1,
      totalPayablesInr: '5900.0000',
      dispatchIntegrationStatus: 'DEFERRED_MODULE_20_NOT_IMPLEMENTED',
      customerPortalIntegrationStatus: 'DEFERRED_MODULE_24_NOT_IMPLEMENTED',
    });
    vi.spyOn(financeService, 'getReceivables').mockResolvedValue([]);
    vi.spyOn(financeService, 'getPayables').mockResolvedValue([]);

    const view = renderWithQuery(<FinanceDashboardPage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(view.container.textContent).toContain('Finance, GST & Invoicing');
    expect(view.container.textContent).toContain('Module 20 (Dispatch & Delivery Challan)');
    expect(view.container.textContent).toContain('11800.0000');
    view.unmount();
  });

  it('renders SalesInvoicesPage and hides New Sales Invoice button without create permission', async () => {
    useAuthStore.setState({
      user: {
        id: 'u2',
        email: 'viewer@rollamo.test',
        status: 'ACTIVE',
        roles: [],
        permissions: ['finance.sales_invoices.read'],
      } as never,
    });
    vi.spyOn(financeService, 'listSalesInvoices').mockResolvedValue({
      data: [
        {
          id: 'inv-1',
          invoiceNumber: 'INV-2026-000001',
          invoiceType: 'DOMESTIC_GST',
          exportTaxTreatment: null,
          status: 'SENT',
          customerId: 'c1',
          salesOrderId: 'so1',
          dispatchReference: null,
          invoiceDate: '2026-02-01',
          dueDate: '2026-02-15',
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          placeOfSupplyState: 'Maharashtra',
          gstSupplyType: 'INTER_STATE',
          customerNameSnapshot: 'Acme Motors Pvt Ltd',
          customerGstinSnapshot: '27AAACA1234A1Z5',
          subtotalAmount: '6000.0000',
          discountAmount: '0.0000',
          taxableAmount: '6000.0000',
          cgstAmount: '0.0000',
          sgstAmount: '0.0000',
          igstAmount: '1080.0000',
          taxAmount: '1080.0000',
          grandTotal: '7080.0000',
          paidAmount: '0.0000',
          outstandingAmount: '7080.0000',
          createdAt: '2026-02-01T00:00:00Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(financeService, 'getLookups').mockResolvedValue({
      salesOrders: [],
      purchaseOrders: [],
      grns: [],
      customers: [],
      vendors: [],
    });

    const view = renderWithQuery(<SalesInvoicesPage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(view.container.textContent).toContain('INV-2026-000001');
    expect(view.container.textContent).toContain('PDF');
    expect(view.container.textContent).not.toContain('New Sales Invoice');
    view.unmount();
  });

  it('renders PurchaseInvoicesPage and FinancePaymentsPage cleanly', async () => {
    useAuthStore.setState({
      user: {
        id: 'u3',
        email: 'fin@rollamo.test',
        status: 'ACTIVE',
        roles: [],
        permissions: [
          'finance.purchase_invoices.read',
          'finance.purchase_invoices.approve',
          'finance.sales_payments.read',
          'finance.sales_payments.create',
          'finance.sales_payments.reverse',
        ],
      } as never,
    });
    vi.spyOn(financeService, 'listPurchaseInvoices').mockResolvedValue({
      data: [
        {
          id: 'pi-1',
          internalInvoiceNumber: 'PINV-2026-000001',
          vendorInvoiceNumber: 'BILL-001',
          vendorInvoiceDate: '2026-02-01',
          dueDate: null,
          status: 'SUBMITTED',
          matchStatus: 'MISMATCH_BLOCKED',
          mismatchNotes: 'Rate mismatch',
          vendorId: 'v1',
          purchaseOrderId: 'po1',
          grnId: 'grn1',
          vendorCodeSnapshot: 'VND-00001',
          vendorNameSnapshot: 'Chaand International',
          vendorGstinSnapshot: '27AMYPS5707J1Z5',
          currencyCode: 'INR',
          exchangeRateToInr: '1.000000',
          gstSupplyType: 'INTRA_STATE',
          taxableAmount: '3120.0000',
          cgstAmount: '280.8000',
          sgstAmount: '280.8000',
          igstAmount: '0.0000',
          taxAmount: '561.6000',
          grandTotal: '3681.6000',
          paidAmount: '0.0000',
          outstandingAmount: '3681.6000',
          createdAt: '2026-02-01T00:00:00Z',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(financeService, 'listSalesPayments').mockResolvedValue({
      data: [
        {
          id: 'sp-1',
          paymentNumber: 'RCPT-2026-000001',
          paymentDate: '2026-02-01',
          currencyCode: 'INR',
          totalAmount: '5000.0000',
          allocatedAmount: '5000.0000',
          paymentMethod: 'RTGS',
          referenceNumber: 'UTR-001',
          status: 'ACTIVE',
          customerName: 'Acme Motors Pvt Ltd',
        },
      ],
      meta: { page: 1, limit: 20, total: 1, totalPages: 1 },
    });
    vi.spyOn(financeService, 'listVendorPayments').mockResolvedValue({
      data: [],
      meta: { page: 1, limit: 20, total: 0, totalPages: 1 },
    });
    vi.spyOn(financeService, 'getReceivables').mockResolvedValue([]);
    vi.spyOn(financeService, 'getPayables').mockResolvedValue([]);
    vi.spyOn(financeService, 'getLookups').mockResolvedValue({
      salesOrders: [],
      purchaseOrders: [],
      grns: [],
      customers: [],
      vendors: [],
    });

    const piView = renderWithQuery(<PurchaseInvoicesPage />);
    const payView = renderWithQuery(<FinancePaymentsPage />);
    await act(async () => {
      await new Promise((r) => setTimeout(r, 30));
    });

    expect(piView.container.textContent).toContain('PINV-2026-000001');
    expect(piView.container.textContent).toContain('MISMATCH_BLOCKED');
    expect(piView.container.textContent).toContain('Review Variance');
    expect(payView.container.textContent).toContain('Customer & Vendor Payments');
    expect(payView.container.textContent).toContain('Record Customer Receipt');
    expect(payView.container.textContent).toContain('Reverse');
    piView.unmount();
    payView.unmount();
  });
});
