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
  useEligiblePurchaseOrderLines,
  useFinanceLookups,
  useFinanceMutations,
  usePurchaseInvoices,
} from '../hooks/useFinance';
import type { PurchaseInvoiceDto } from '../types/finance.types';

export function PurchaseInvoicesPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate =
    hasPermission(user, 'finance.purchase_invoices.create') ||
    hasPermission(user, 'finance.invoices.create');
  const canSubmit =
    hasPermission(user, 'finance.purchase_invoices.submit') ||
    hasPermission(user, 'finance.invoices.create');
  const canApprove =
    hasPermission(user, 'finance.purchase_invoices.approve') ||
    hasPermission(user, 'finance.invoices.approve');
  const canCancel =
    hasPermission(user, 'finance.purchase_invoices.cancel') ||
    hasPermission(user, 'finance.invoices.approve');

  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);
  const [vendorId, setVendorId] = useState('');
  const [purchaseOrderId, setPurchaseOrderId] = useState('');
  const [grnLineId, setGrnLineId] = useState('');
  const [vendorInvoiceNumber, setVendorInvoiceNumber] = useState('');
  const [vendorInvoiceDate, setVendorInvoiceDate] = useState(new Date().toISOString().slice(0, 10));
  const [quantity, setQuantity] = useState('');
  const [unitRate, setUnitRate] = useState('');
  const [gstRatePct, setGstRatePct] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const [varianceTarget, setVarianceTarget] = useState<PurchaseInvoiceDto | null>(null);
  const [varianceNotes, setVarianceNotes] = useState('');
  const [varianceError, setVarianceError] = useState<string | null>(null);

  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const listQuery = usePurchaseInvoices({
    status: statusFilter || undefined,
    search: search.trim() || undefined,
  });
  const lookupsQuery = useFinanceLookups();
  const eligiblePoQuery = useEligiblePurchaseOrderLines(purchaseOrderId);
  const mutations = useFinanceMutations();
  const rows = listQuery.data?.data ?? [];

  const vendorPos = (lookupsQuery.data?.purchaseOrders ?? []).filter(
    (po) => !vendorId || po.vendorId === vendorId,
  );
  const eligibleGrnLines = eligiblePoQuery.data?.lines ?? [];
  const selectedGrnLine = eligibleGrnLines.find((l) => l.grnLineId === grnLineId);

  const hasLiveMismatch =
    selectedGrnLine != null &&
    ((unitRate !== '' && Number(unitRate) !== Number(selectedGrnLine.poRate)) ||
      (gstRatePct !== '' && Number(gstRatePct) !== Number(selectedGrnLine.poTaxPct)));

  const handleVendorChange = (nextVendorId: string) => {
    setVendorId(nextVendorId);
    setPurchaseOrderId('');
    setGrnLineId('');
    setQuantity('');
    setUnitRate('');
    setGstRatePct('');
  };

  const handlePoChange = (nextPoId: string) => {
    setPurchaseOrderId(nextPoId);
    setGrnLineId('');
    setQuantity('');
    setUnitRate('');
    setGstRatePct('');
    const po = (lookupsQuery.data?.purchaseOrders ?? []).find((p) => p.id === nextPoId);
    if (po && !vendorId) {
      setVendorId(po.vendorId);
    }
  };

  const handleGrnLineChange = (nextGrnLineId: string) => {
    setGrnLineId(nextGrnLineId);
    const line = eligibleGrnLines.find((l) => l.grnLineId === nextGrnLineId);
    if (line) {
      setQuantity(line.eligibleQty);
      setUnitRate(line.poRate);
      setGstRatePct(line.poTaxPct);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!vendorId || !purchaseOrderId || !selectedGrnLine) {
      setFormError('Vendor, Purchase Order, and an eligible QC-accepted GRN line are required.');
      return;
    }
    if (!vendorInvoiceNumber.trim()) {
      setFormError('Vendor Invoice / Bill Number is required.');
      return;
    }
    if (!quantity || Number(quantity) <= 0 || Number(quantity) > Number(selectedGrnLine.eligibleQty)) {
      setFormError(`Quantity must be > 0 and <= eligible accepted GRN qty (${selectedGrnLine.eligibleQty}).`);
      return;
    }
    if (gstRatePct === '' || Number(gstRatePct) < 0) {
      setFormError('A valid GST rate (%) is required.');
      return;
    }

    try {
      await mutations.createPurchaseInvoice.mutateAsync({
        vendorId,
        purchaseOrderId,
        grnId: selectedGrnLine.grnId,
        vendorInvoiceNumber: vendorInvoiceNumber.trim(),
        vendorInvoiceDate,
        lines: [
          {
            purchaseOrderLineId: selectedGrnLine.purchaseOrderLineId,
            grnLineId: selectedGrnLine.grnLineId,
            quantity,
            unitRate,
            gstRatePct,
          },
        ],
      });
      setShowCreate(false);
      setVendorInvoiceNumber('');
      setGrnLineId('');
      setQuantity('');
      setUnitRate('');
      setGstRatePct('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create purchase invoice');
    }
  };

  const handleApproveClick = (inv: PurchaseInvoiceDto) => {
    if (inv.matchStatus === 'MISMATCH_BLOCKED') {
      setVarianceTarget(inv);
      setVarianceNotes('');
      setVarianceError(null);
      return;
    }
    void mutations.approvePurchaseInvoice.mutateAsync({ id: inv.id });
  };

  const handleConfirmVarianceApprove = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!varianceTarget) return;
    if (varianceNotes.trim().length < 5) {
      setVarianceError('Please enter a meaningful variance approval reason (min 5 characters).');
      return;
    }
    try {
      await mutations.approvePurchaseInvoice.mutateAsync({
        id: varianceTarget.id,
        overrideMismatch: true,
        notes: varianceNotes.trim(),
      });
      setVarianceTarget(null);
      setVarianceNotes('');
    } catch (err) {
      setVarianceError(err instanceof Error ? err.message : 'Variance approval failed');
    }
  };

  const handleConfirmCancel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!cancelTargetId || cancelReason.trim().length < 3) return;
    await mutations.cancelPurchaseInvoice.mutateAsync({
      id: cancelTargetId,
      reason: cancelReason.trim(),
    });
    setCancelTargetId(null);
    setCancelReason('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Purchase Invoices (Vendor Bills)"
        description="PO & QC-accepted GRN matched vendor bills, mismatch controls, and payables."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.HOME },
          { label: 'Finance', to: ROUTES.FINANCE },
          { label: 'Purchase Invoices' },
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
                {showCreate ? 'Close Form' : 'New Purchase Invoice'}
              </Button>
            )}
          </div>
        }
      />

      {showCreate && canCreate && (
        <Card>
          <form onSubmit={(e) => void handleCreate(e)} className="grid gap-3 md:grid-cols-3">
            <Select
              label="Vendor"
              value={vendorId}
              onChange={(e) => handleVendorChange(e.target.value)}
              options={[
                { value: '', label: 'Select Vendor...' },
                ...(lookupsQuery.data?.vendors ?? []).map((v) => ({
                  value: v.id,
                  label: `${v.vendorCode} — ${v.displayName}`,
                })),
              ]}
            />
            <Select
              label="Purchase Order"
              value={purchaseOrderId}
              onChange={(e) => handlePoChange(e.target.value)}
              options={[
                { value: '', label: 'Select Purchase Order...' },
                ...vendorPos.map((po) => ({
                  value: po.id,
                  label: `${po.poNumber} — ${po.vendorName} (${po.status})`,
                })),
              ]}
            />
            <Select
              label="QC-Accepted GRN Line"
              value={grnLineId}
              onChange={(e) => handleGrnLineChange(e.target.value)}
              options={[
                {
                  value: '',
                  label: !purchaseOrderId
                    ? 'Select a Purchase Order first...'
                    : eligiblePoQuery.isLoading
                      ? 'Loading GRN lines...'
                      : eligibleGrnLines.length === 0
                        ? 'No QC-accepted uninvoiced GRN lines'
                        : 'Select GRN line...',
                },
                ...eligibleGrnLines.map((l) => ({
                  value: l.grnLineId,
                  label: `${l.grnNumber} (${l.grnStatus}) · ${l.itemCode} — Elig: ${l.eligibleQty} ${l.uom} @ ${l.poRate}`,
                })),
              ]}
            />
            <Input
              label="Vendor Bill #"
              value={vendorInvoiceNumber}
              onChange={(e) => setVendorInvoiceNumber(e.target.value)}
              placeholder="Supplier invoice number"
            />
            <Input
              label="Vendor Bill Date"
              type="date"
              value={vendorInvoiceDate}
              onChange={(e) => setVendorInvoiceDate(e.target.value)}
            />
            <Input
              label="Billed Quantity"
              value={quantity}
              onChange={(e) => setQuantity(e.target.value)}
              placeholder="<= QC-accepted eligible qty"
            />
            <Input
              label="Billed Unit Rate"
              value={unitRate}
              onChange={(e) => setUnitRate(e.target.value)}
              placeholder="From PO rate"
            />
            <Input
              label="GST Rate (%)"
              value={gstRatePct}
              onChange={(e) => setGstRatePct(e.target.value)}
              placeholder="From PO tax %"
            />
            <div className="flex items-end">
              <Button type="submit" isLoading={mutations.createPurchaseInvoice.isPending}>
                Create Draft Vendor Bill
              </Button>
            </div>
            {selectedGrnLine && (
              <p className="col-span-full text-xs text-[#5C5F66]">
                GRN Accepted: {selectedGrnLine.acceptedQty} · Already Invoiced: {selectedGrnLine.alreadyInvoicedQty} · Eligible: {selectedGrnLine.eligibleQty} {selectedGrnLine.uom} · PO Rate: {selectedGrnLine.poRate} · PO Tax: {selectedGrnLine.poTaxPct}%
              </p>
            )}
            {hasLiveMismatch && (
              <p className="col-span-full rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                PO/GRN Mismatch Detected: Billed rate or GST differs from PO terms. This bill will be flagged <strong>MISMATCH_BLOCKED</strong> and will require explicit variance approval with notes.
              </p>
            )}
            {formError && <p className="col-span-full text-sm text-red-600">{formError}</p>}
          </form>
        </Card>
      )}

      {varianceTarget && (
        <Card>
          <form onSubmit={(e) => void handleConfirmVarianceApprove(e)} className="space-y-3">
            <div>
              <h3 className="text-sm font-semibold text-red-700">
                Explicit Variance Override Required — {varianceTarget.internalInvoiceNumber}
              </h3>
              <p className="text-xs text-[#5C5F66]">
                Detected Mismatches: {varianceTarget.mismatchNotes ?? 'PO rate or tax mismatch'}
              </p>
            </div>
            <Input
              label="Variance Approval Reason"
              value={varianceNotes}
              onChange={(e) => setVarianceNotes(e.target.value)}
              placeholder="Explain why this PO/GRN price or tax variance is approved..."
            />
            {varianceError && <p className="text-xs text-red-600">{varianceError}</p>}
            <div className="flex gap-2">
              <Button type="submit" isLoading={mutations.approvePurchaseInvoice.isPending}>
                Approve With Variance Override
              </Button>
              <Button type="button" variant="outline" onClick={() => setVarianceTarget(null)}>
                Cancel
              </Button>
            </div>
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
                placeholder="Reason for cancelling unpaid vendor bill..."
              />
            </div>
            <Button type="submit" isLoading={mutations.cancelPurchaseInvoice.isPending}>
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
            placeholder="Internal #, vendor bill #, vendor..."
          />
          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'DRAFT', label: 'Draft' },
              { value: 'SUBMITTED', label: 'Submitted' },
              { value: 'APPROVED', label: 'Approved' },
              { value: 'PARTIALLY_PAID', label: 'Partially Paid' },
              { value: 'PAID', label: 'Paid' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ]}
          />
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading purchase invoices..." />
        ) : listQuery.isError ? (
          <ErrorState message="Failed to load purchase invoices." onRetry={() => void listQuery.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title="No purchase invoices found" description="Vendor bills matched against POs and QC-accepted GRNs appear here." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-xs uppercase text-[#5C5F66]">
                  <th className="py-2 pr-3">Internal #</th>
                  <th className="py-2 pr-3">Vendor Bill #</th>
                  <th className="py-2 pr-3">Vendor</th>
                  <th className="py-2 pr-3">Match</th>
                  <th className="py-2 pr-3 text-right">Grand Total</th>
                  <th className="py-2 pr-3 text-right">Outstanding</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((inv) => (
                  <tr key={inv.id} className="border-b border-[#E5E2DA]/60">
                    <td className="py-2.5 pr-3 font-medium">{inv.internalInvoiceNumber}</td>
                    <td className="py-2.5 pr-3">{inv.vendorInvoiceNumber}</td>
                    <td className="py-2.5 pr-3">{inv.vendorNameSnapshot}</td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={inv.matchStatus === 'MISMATCH_BLOCKED' ? 'danger' : 'success'}>
                        {inv.matchStatus}
                      </Badge>
                    </td>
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
                          href={`/api/v1${API_ENDPOINTS.FINANCE.purchaseInvoicePdf(inv.id)}`}
                          target="_blank"
                          rel="noreferrer"
                          className="rounded border border-[#E5E2DA] px-2 py-1 text-xs font-medium hover:bg-[#F7F6F2]"
                        >
                          Record PDF
                        </a>
                        {inv.status === 'DRAFT' && canSubmit && (
                          <Button
                            size="sm"
                            onClick={() => void mutations.submitPurchaseInvoice.mutateAsync(inv.id)}
                          >
                            Submit
                          </Button>
                        )}
                        {inv.status === 'SUBMITTED' && canApprove && (
                          <Button
                            size="sm"
                            onClick={() => handleApproveClick(inv)}
                          >
                            {inv.matchStatus === 'MISMATCH_BLOCKED' ? 'Review Variance' : 'Approve'}
                          </Button>
                        )}
                        {['DRAFT', 'SUBMITTED', 'APPROVED'].includes(inv.status) &&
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
