import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { useAuthStore } from '@/store/auth.store';
import {
  useEligibleSalesOrderLines,
  useFinanceLookups,
  useFinanceMutations,
  useSalesInvoices,
} from '../hooks/useFinance';

export function SalesInvoicesPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate =
    hasPermission(user, 'finance.sales_invoices.create') ||
    hasPermission(user, 'finance.invoices.create');
  const canSend =
    hasPermission(user, 'finance.sales_invoices.send') ||
    hasPermission(user, 'finance.invoices.approve');
  const canCancel =
    hasPermission(user, 'finance.sales_invoices.cancel') ||
    hasPermission(user, 'finance.invoices.approve');

  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [salesOrderId, setSalesOrderId] = useState('');
  const [salesOrderItemId, setSalesOrderItemId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [gstRatePct, setGstRatePct] = useState('');
  const [invoiceType, setInvoiceType] = useState<'DOMESTIC_GST' | 'EXPORT_COMMERCIAL'>('DOMESTIC_GST');
  const [exportTaxTreatment, setExportTaxTreatment] = useState<'LUT_ZERO_RATED' | 'IGST_PAID'>('LUT_ZERO_RATED');
  const [exchangeRateToInr, setExchangeRateToInr] = useState('');
  const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [formError, setFormError] = useState<string | null>(null);
  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const listQuery = useSalesInvoices({
    status: statusFilter || undefined,
    search: search.trim() || undefined,
  });
  const lookupsQuery = useFinanceLookups();
  const eligibleLinesQuery = useEligibleSalesOrderLines(salesOrderId);
  const mutations = useFinanceMutations();

  const rows = listQuery.data?.data ?? [];
  const eligibleItems = (eligibleLinesQuery.data?.items ?? []).filter(
    (i) => Number(i.remainingQuantity) > 0,
  );
  const selectedItem = eligibleItems.find((i) => i.id === salesOrderItemId);

  const handleSalesOrderChange = (nextSoId: string) => {
    setSalesOrderId(nextSoId);
    setSalesOrderItemId('');
    setQuantity('');
    setGstRatePct('');
  };

  const handleItemChange = (nextItemId: string) => {
    setSalesOrderItemId(nextItemId);
    const item = eligibleItems.find((i) => i.id === nextItemId);
    if (item) {
      setQuantity(item.remainingQuantity);
      setGstRatePct(item.gstRatePct);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!salesOrderId || !salesOrderItemId) {
      setFormError('Please select a Sales Order and an eligible line item.');
      return;
    }
    if (!quantity || Number(quantity) <= 0) {
      setFormError('Quantity must be greater than zero.');
      return;
    }
    if (selectedItem && Number(quantity) > Number(selectedItem.remainingQuantity)) {
      setFormError(`Quantity exceeds remaining uninvoiced quantity (${selectedItem.remainingQuantity}).`);
      return;
    }
    if (invoiceType === 'EXPORT_COMMERCIAL' && (!exchangeRateToInr || Number(exchangeRateToInr) <= 0)) {
      setFormError('An explicit exchange rate to INR is required for Export Commercial Invoices.');
      return;
    }

    try {
      await mutations.createSalesInvoice.mutateAsync({
        salesOrderId,
        invoiceType,
        exportTaxTreatment: invoiceType === 'EXPORT_COMMERCIAL' ? exportTaxTreatment : null,
        currencyCode: invoiceType === 'EXPORT_COMMERCIAL' ? 'USD' : undefined,
        exchangeRateToInr: invoiceType === 'EXPORT_COMMERCIAL' ? exchangeRateToInr : undefined,
        invoiceDate,
        lines: [
          {
            salesOrderItemId,
            quantity,
            gstRatePct: gstRatePct || selectedItem?.gstRatePct,
          },
        ],
      });
      setShowCreate(false);
      setSalesOrderId('');
      setSalesOrderItemId('');
      setQuantity('');
      setGstRatePct('');
      setExchangeRateToInr('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create sales invoice');
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetId || cancelReason.trim().length < 3) return;
    await mutations.cancelSalesInvoice.mutateAsync({ id: cancelTargetId, reason: cancelReason.trim() });
    setCancelTargetId(null);
    setCancelReason('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Invoices (GST & Export)"
        description="Manage Domestic GST Tax Invoices (INR) and Export Commercial Invoices (USD)."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.HOME },
          { label: 'Finance', to: ROUTES.FINANCE },
          { label: 'Sales Invoices' },
        ]}
        actions={
          <div className="flex gap-2">
            <Link to={ROUTES.FINANCE}>
              <Button size="sm" variant="outline">
                Finance Overview
              </Button>
            </Link>
            {canCreate && (
              <Button size="sm" onClick={() => setShowCreate((s) => !s)}>
                {showCreate ? 'Close Form' : 'New Sales Invoice'}
              </Button>
            )}
          </div>
        }
      />

      {showCreate && canCreate && (
        <Card>
          <form onSubmit={(e) => void handleCreate(e)} className="grid gap-3 md:grid-cols-3">
            <Select
              label="Confirmed Sales Order"
              value={salesOrderId}
              onChange={(e) => handleSalesOrderChange(e.target.value)}
              options={[
                { value: '', label: 'Select Sales Order...' },
                ...(lookupsQuery.data?.salesOrders ?? []).map((so) => ({
                  value: so.id,
                  label: `${so.salesOrderNumber} — ${so.customerName} (${so.currencyCode})`,
                })),
              ]}
            />
            <Select
              label="Eligible Sales Order Line Item"
              value={salesOrderItemId}
              onChange={(e) => handleItemChange(e.target.value)}
              options={[
                {
                  value: '',
                  label: !salesOrderId
                    ? 'Select a Sales Order first...'
                    : eligibleLinesQuery.isLoading
                      ? 'Loading lines...'
                      : eligibleItems.length === 0
                        ? 'No uninvoiced items remaining'
                        : 'Select line item...',
                },
                ...eligibleItems.map((item) => ({
                  value: item.id,
                  label: `#${item.lineNumber} ${item.customerPartNumber} (${item.partName}) — Rem: ${item.remainingQuantity} ${item.uom} @ ${item.unitSellingPrice} | GST ${item.gstRatePct}%`,
                })),
              ]}
            />
            <Input
              label="Quantity"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="e.g. 5.000"
            />
            <Input
              label="GST Rate (%)"
              value={gstRatePct}
              onChange={(e) => setGstRatePct(e.target.value)}
              placeholder="From Sales Order item"
            />
            <Select
              label="Invoice Type"
              value={invoiceType}
              onChange={(e) => setInvoiceType(e.target.value as 'DOMESTIC_GST' | 'EXPORT_COMMERCIAL')}
              options={[
                { value: 'DOMESTIC_GST', label: 'Domestic GST Tax Invoice (INR)' },
                { value: 'EXPORT_COMMERCIAL', label: 'Export Commercial Invoice (USD)' },
              ]}
            />
            <Input
              label="Invoice Date"
              type="date"
              value={invoiceDate}
              onChange={(e) => setInvoiceDate(e.target.value)}
            />
            {invoiceType === 'EXPORT_COMMERCIAL' && (
              <>
                <Select
                  label="Export Tax Treatment"
                  value={exportTaxTreatment}
                  onChange={(e) =>
                    setExportTaxTreatment(e.target.value as 'LUT_ZERO_RATED' | 'IGST_PAID')
                  }
                  options={[
                    { value: 'LUT_ZERO_RATED', label: 'LUT Zero Rated (0% Tax)' },
                    { value: 'IGST_PAID', label: 'IGST Paid' },
                  ]}
                />
                <Input
                  label="Exchange Rate (1 USD = ? INR)"
                  value={exchangeRateToInr}
                  onChange={(e) => setExchangeRateToInr(e.target.value)}
                  placeholder="e.g. 84.500000"
                />
              </>
            )}
            <div className="flex items-end">
              <Button type="submit" isLoading={mutations.createSalesInvoice.isPending}>
                Create Draft Invoice
              </Button>
            </div>
            {selectedItem && (
              <p className="col-span-full text-xs text-[#5C5F66]">
                Ordered: {selectedItem.orderedQuantity} · Already Invoiced: {selectedItem.alreadyInvoicedQuantity} · Remaining Eligible: {selectedItem.remainingQuantity} {selectedItem.uom} · Unit Price: {selectedItem.unitSellingPrice}
              </p>
            )}
            {formError && <p className="col-span-full text-sm text-red-600">{formError}</p>}
          </form>
        </Card>
      )}

      {cancelTargetId && (
        <Card>
          <form onSubmit={(e) => void handleConfirmCancel(e)} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[280px] flex-1">
              <Input
                label="Cancellation Reason (min 3 chars)"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
                placeholder="Reason for cancelling unpaid sales invoice..."
              />
            </div>
            <Button type="submit" isLoading={mutations.cancelSalesInvoice.isPending}>
              Confirm Cancel
            </Button>
            <Button type="button" variant="outline" onClick={() => setCancelTargetId(null)}>
              Dismiss
            </Button>
          </form>
        </Card>
      )}

      <Card>
        <div className="mb-4 flex flex-wrap gap-3">
          <Input
            label="Search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Invoice # or customer..."
          />
          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'DRAFT', label: 'Draft' },
              { value: 'SENT', label: 'Sent' },
              { value: 'PARTIALLY_PAID', label: 'Partially Paid' },
              { value: 'PAID', label: 'Paid' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ]}
          />
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading sales invoices..." />
        ) : listQuery.isError ? (
          <ErrorState message="Failed to load sales invoices." onRetry={() => void listQuery.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="No sales invoices found" description="Create a sales invoice from a confirmed Sales Order." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-xs uppercase text-[#5C5F66]">
                  <th className="py-2 pr-3">Invoice #</th>
                  <th className="py-2 pr-3">Type</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3 text-right">Grand Total</th>
                  <th className="py-2 pr-3 text-right">Outstanding</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((inv) => (
                  <tr key={inv.id} className="border-b border-[#E5E2DA]/60">
                    <td className="py-2.5 pr-3 font-medium">{inv.invoiceNumber}</td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={inv.invoiceType === 'EXPORT_COMMERCIAL' ? 'info' : 'neutral'}>
                        {inv.invoiceType === 'EXPORT_COMMERCIAL' ? 'Export' : 'GST'}
                      </Badge>
                    </td>
                    <td className="py-2.5 pr-3">{inv.customerNameSnapshot}</td>
                    <td className="py-2.5 pr-3">{inv.invoiceDate}</td>
                    <td className="py-2.5 pr-3 text-right font-medium">
                      {inv.currencyCode} {inv.grandTotal}
                    </td>
                    <td className="py-2.5 pr-3 text-right">
                      {inv.currencyCode} {inv.outstandingAmount}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={inv.status === 'PAID' ? 'success' : inv.status === 'CANCELLED' ? 'danger' : 'warning'}>
                        {inv.status}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="flex justify-end gap-2">
                        <a
                          href={`/api/v1${API_ENDPOINTS.FINANCE.salesInvoicePdf(inv.id)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded border border-[#E5E2DA] px-2 py-1 text-xs font-medium hover:bg-[#F7F6F2]"
                        >
                          PDF
                        </a>
                        {inv.status === 'DRAFT' && canSend && (
                          <Button
                            size="sm"
                            onClick={() => void mutations.sendSalesInvoice.mutateAsync(inv.id)}
                          >
                            Send
                          </Button>
                        )}
                        {(inv.status === 'DRAFT' || inv.status === 'SENT') &&
                          Number(inv.paidAmount) === 0 &&
                          canCancel && (
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setCancelTargetId(inv.id);
                                setCancelReason('');
                              }}
                            >
                              Cancel
                            </Button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
