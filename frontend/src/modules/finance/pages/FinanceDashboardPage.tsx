import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { useFinanceDashboard, usePayables, useReceivables } from '../hooks/useFinance';

export function FinanceDashboardPage() {
  const dashboard = useFinanceDashboard();
  const receivables = useReceivables();
  const payables = usePayables();

  if (dashboard.isLoading) return <LoadingState label="Loading Finance & GST dashboard..." />;
  if (dashboard.isError || !dashboard.data) {
    return (
      <ErrorState
        message="Unable to load Finance dashboard."
        onRetry={() => void dashboard.refetch()}
      />
    );
  }

  const d = dashboard.data;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Finance, GST & Invoicing"
        description="Sales Tax Invoices, Export Commercial Invoices, Vendor Purchase Bills, Receivables & Payables."
        breadcrumbs={[{ label: 'Dashboard', to: ROUTES.HOME }, { label: 'Finance' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.FINANCE_SALES_INVOICES}>
              <Button size="sm" variant="outline">
                Sales Invoices
              </Button>
            </Link>
            <Link to={ROUTES.FINANCE_PURCHASE_INVOICES}>
              <Button size="sm" variant="outline">
                Purchase Invoices
              </Button>
            </Link>
            <Link to={ROUTES.FINANCE_PAYMENTS}>
              <Button size="sm">Payments & Allocations</Button>
            </Link>
          </div>
        }
      />

      <div className="rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900">
        <strong>Deferred Integration Notice:</strong> Module 20 (Dispatch & Delivery Challan) and Module 24 (Customer Portal) are not yet implemented. Sales Invoices currently validate against confirmed Sales Order quantities and are isolated behind an eligibility adapter.
      </div>

      <div className="grid gap-4 md:grid-cols-4">
        <Card>
          <p className="text-xs font-semibold uppercase text-[#5C5F66]">Open Receivables</p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{d.openReceivableInvoices}</p>
          <p className="mt-1 text-xs text-[#5C5F66]">INR {d.totalReceivablesInr}</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase text-[#5C5F66]">Open Payables</p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{d.openPayableInvoices}</p>
          <p className="mt-1 text-xs text-[#5C5F66]">INR {d.totalPayablesInr}</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase text-[#5C5F66]">Dispatch Adapter</p>
          <Badge tone="warning">SO-Scoped (M20 Pending)</Badge>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase text-[#5C5F66]">Customer Portal</p>
          <Badge tone="neutral">M24 Pending</Badge>
        </Card>
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1E1F22]">Outstanding Receivables</h2>
            <Link to={ROUTES.FINANCE_SALES_INVOICES} className="text-xs font-medium text-[#004B57]">
              View All
            </Link>
          </div>
          {!receivables.data || receivables.data.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No open customer receivables.</p>
          ) : (
            <div className="space-y-2">
              {receivables.data.slice(0, 6).map((inv) => (
                <div key={inv.id} className="flex items-center justify-between border-b border-[#E5E2DA] pb-2 text-sm">
                  <div>
                    <p className="font-medium text-[#1E1F22]">{inv.invoiceNumber}</p>
                    <p className="text-xs text-[#5C5F66]">
                      {inv.customerNameSnapshot}
                      {inv.currencyCode !== 'INR' ? ` · FX ${inv.exchangeRateToInr}` : ''}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-[#1E1F22]">
                      {inv.currencyCode} {inv.outstandingAmount}
                    </p>
                    <Badge tone="warning">{inv.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-semibold text-[#1E1F22]">Outstanding Payables</h2>
            <Link to={ROUTES.FINANCE_PURCHASE_INVOICES} className="text-xs font-medium text-[#004B57]">
              View All
            </Link>
          </div>
          {!payables.data || payables.data.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No open vendor payables.</p>
          ) : (
            <div className="space-y-2">
              {payables.data.slice(0, 6).map((inv) => (
                <div key={inv.id} className="flex items-center justify-between border-b border-[#E5E2DA] pb-2 text-sm">
                  <div>
                    <p className="font-medium text-[#1E1F22]">{inv.internalInvoiceNumber}</p>
                    <p className="text-xs text-[#5C5F66]">
                      {inv.vendorNameSnapshot} · Bill #{inv.vendorInvoiceNumber}
                    </p>
                  </div>
                  <div className="text-right">
                    <p className="font-semibold text-[#1E1F22]">
                      {inv.currencyCode} {inv.outstandingAmount}
                    </p>
                    <Badge tone="warning">{inv.status}</Badge>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
