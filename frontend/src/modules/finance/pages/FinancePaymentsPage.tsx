import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import {
  useFinanceLookups,
  useFinanceMutations,
  usePayables,
  useReceivables,
  useSalesPayments,
  useVendorPayments,
} from '../hooks/useFinance';

type PaymentMode = 'CUSTOMER' | 'VENDOR';

export function FinancePaymentsPage() {
  const user = useAuthStore((s) => s.user);
  const canRecordSales =
    hasPermission(user, 'finance.sales_payments.create') ||
    hasPermission(user, 'finance.invoices.approve');
  const canReverseSales =
    hasPermission(user, 'finance.sales_payments.reverse') ||
    hasPermission(user, 'finance.invoices.approve');
  const canRecordVendor =
    hasPermission(user, 'finance.vendor_payments.create') ||
    hasPermission(user, 'finance.invoices.approve');
  const canReverseVendor =
    hasPermission(user, 'finance.vendor_payments.reverse') ||
    hasPermission(user, 'finance.invoices.approve');

  const salesPayments = useSalesPayments();
  const vendorPayments = useVendorPayments();
  const receivables = useReceivables();
  const payables = usePayables();
  const lookups = useFinanceLookups();
  const mutations = useFinanceMutations();

  const [formMode, setFormMode] = useState<PaymentMode | null>(null);
  const [partyId, setPartyId] = useState('');
  const [paymentDate, setPaymentDate] = useState(new Date().toISOString().slice(0, 10));
  const [paymentMethod, setPaymentMethod] = useState('RTGS');
  const [referenceNumber, setReferenceNumber] = useState('');
  const [totalAmount, setTotalAmount] = useState('');
  const [allocations, setAllocations] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [reverseTarget, setReverseTarget] = useState<{ mode: PaymentMode; id: string; num: string } | null>(null);
  const [reverseReason, setReverseReason] = useState('');

  const openPartyInvoices =
    formMode === 'CUSTOMER'
      ? (receivables.data ?? []).filter((inv) => inv.customerId === partyId)
      : formMode === 'VENDOR'
        ? (payables.data ?? []).filter((inv) => inv.vendorId === partyId)
        : [];

  const totalNum = Number(totalAmount || 0);
  const allocatedSum = openPartyInvoices.reduce(
    (sum, inv) => sum + Number(allocations[inv.id] || 0),
    0,
  );
  const unallocated = totalNum - allocatedSum;

  const openForm = (mode: PaymentMode) => {
    setFormMode(mode);
    setPartyId('');
    setReferenceNumber('');
    setTotalAmount('');
    setAllocations({});
    setFormError(null);
  };

  const handleRecordPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!formMode || !partyId) {
      setFormError('Please select a customer or vendor.');
      return;
    }
    if (!referenceNumber.trim()) {
      setFormError('Bank reference / UTR / Cheque number is required.');
      return;
    }
    if (!totalAmount || totalNum <= 0) {
      setFormError('Total payment amount must be greater than zero.');
      return;
    }

    const activeAllocs = openPartyInvoices
      .map((inv) => ({
        invoiceId: inv.id,
        allocatedAmount: (allocations[inv.id] ?? '').trim(),
        outstanding: Number(inv.outstandingAmount),
      }))
      .filter((a) => Number(a.allocatedAmount || 0) > 0);

    if (activeAllocs.length === 0) {
      setFormError('Allocate at least one invoice before recording the payment.');
      return;
    }
    if (allocatedSum > totalNum) {
      setFormError('Total allocated amount exceeds total payment amount.');
      return;
    }
    for (const a of activeAllocs) {
      if (Number(a.allocatedAmount) > a.outstanding) {
        setFormError('An allocation exceeds the invoice outstanding balance.');
        return;
      }
    }

    const payload = {
      partyId,
      paymentDate,
      currencyCode: 'INR',
      totalAmount,
      paymentMethod,
      referenceNumber: referenceNumber.trim(),
      allocations: activeAllocs.map(({ invoiceId, allocatedAmount }) => ({
        invoiceId,
        allocatedAmount,
      })),
    };

    try {
      if (formMode === 'CUSTOMER') {
        await mutations.recordSalesPayment.mutateAsync(payload);
      } else {
        await mutations.recordVendorPayment.mutateAsync(payload);
      }
      setFormMode(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to record payment');
    }
  };

  const handleConfirmReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget || reverseReason.trim().length < 3) return;
    if (reverseTarget.mode === 'CUSTOMER') {
      await mutations.reverseSalesPayment.mutateAsync({
        id: reverseTarget.id,
        reason: reverseReason.trim(),
      });
    } else {
      await mutations.reverseVendorPayment.mutateAsync({
        id: reverseTarget.id,
        reason: reverseReason.trim(),
      });
    }
    setReverseTarget(null);
    setReverseReason('');
  };

  return (
    <div className="space-y-5">
      <PageHeader
        title="Customer & Vendor Payments"
        description="Recorded receipts, RTGS/NEFT/UTR references, invoice allocations, and payment reversals."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.HOME },
          { label: 'Finance', to: ROUTES.FINANCE },
          { label: 'Payments' },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to={ROUTES.FINANCE}>
              <Button size="sm" variant="outline">
                Finance Overview
              </Button>
            </Link>
            {canRecordSales && (
              <Button size="sm" onClick={() => openForm('CUSTOMER')}>
                Record Customer Receipt
              </Button>
            )}
            {canRecordVendor && (
              <Button size="sm" variant="outline" onClick={() => openForm('VENDOR')}>
                Record Vendor Payment
              </Button>
            )}
          </div>
        }
      />

      {formMode && (
        <Card>
          <form onSubmit={(e) => void handleRecordPayment(e)} className="space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-[#1E1F22]">
                {formMode === 'CUSTOMER' ? 'Record Customer Receipt' : 'Record Vendor Payment'}
              </h2>
              <Button type="button" size="sm" variant="outline" onClick={() => setFormMode(null)}>
                Close
              </Button>
            </div>
            <div className="grid gap-3 md:grid-cols-3">
              <Select
                label={formMode === 'CUSTOMER' ? 'Customer' : 'Vendor'}
                value={partyId}
                onChange={(e) => {
                  setPartyId(e.target.value);
                  setAllocations({});
                }}
                options={[
                  { value: '', label: `Select ${formMode === 'CUSTOMER' ? 'Customer' : 'Vendor'}...` },
                  ...(formMode === 'CUSTOMER'
                    ? (lookups.data?.customers ?? []).map((c) => ({
                        value: c.id,
                        label: `${c.customerCode} — ${c.legalName}`,
                      }))
                    : (lookups.data?.vendors ?? []).map((v) => ({
                        value: v.id,
                        label: `${v.vendorCode} — ${v.displayName}`,
                      }))),
                ]}
              />
              <Input
                label="Payment Date"
                type="date"
                value={paymentDate}
                onChange={(e) => setPaymentDate(e.target.value)}
              />
              <Select
                label="Payment Method"
                value={paymentMethod}
                onChange={(e) => setPaymentMethod(e.target.value)}
                options={[
                  { value: 'RTGS', label: 'RTGS' },
                  { value: 'NEFT', label: 'NEFT' },
                  { value: 'IMPS', label: 'IMPS' },
                  { value: 'UPI', label: 'UPI' },
                  { value: 'CHEQUE', label: 'Cheque' },
                  { value: 'WIRE_TRANSFER', label: 'Wire Transfer' },
                  { value: 'OTHER', label: 'Other' },
                ]}
              />
              <Input
                label="Reference / UTR / Cheque #"
                value={referenceNumber}
                onChange={(e) => setReferenceNumber(e.target.value)}
                placeholder="Unique bank reference"
              />
              <Input
                label="Total Amount (INR)"
                value={totalAmount}
                onChange={(e) => setTotalAmount(e.target.value)}
                placeholder="e.g. 5000.0000"
              />
            </div>

            {partyId && (
              <div className="space-y-2 rounded border border-[#E5E2DA] p-3">
                <p className="text-xs font-semibold uppercase text-[#5C5F66]">
                  Eligible Open Invoices ({openPartyInvoices.length})
                </p>
                {openPartyInvoices.length === 0 ? (
                  <p className="text-xs text-[#5C5F66]">No open unpaid invoices for this party.</p>
                ) : (
                  openPartyInvoices.map((inv) => {
                    const label =
                      'invoiceNumber' in inv ? inv.invoiceNumber : inv.internalInvoiceNumber;
                    return (
                      <div key={inv.id} className="flex flex-wrap items-center justify-between gap-2 text-sm">
                        <div>
                          <span className="font-medium">{label}</span>
                          <span className="ml-2 text-xs text-[#5C5F66]">
                            Outstanding: {inv.currencyCode} {inv.outstandingAmount}
                          </span>
                        </div>
                        <div className="w-48">
                          <Input
                            label="Allocate"
                            value={allocations[inv.id] ?? ''}
                            onChange={(e) =>
                              setAllocations((prev) => ({ ...prev, [inv.id]: e.target.value }))
                            }
                            placeholder="0.0000"
                          />
                        </div>
                      </div>
                    );
                  })
                )}
                <p className="text-xs text-[#5C5F66]">
                  Allocated: <strong>{allocatedSum.toFixed(4)}</strong> · Unallocated:{' '}
                  <strong className={unallocated < 0 ? 'text-red-600' : ''}>
                    {unallocated.toFixed(4)}
                  </strong>
                </p>
              </div>
            )}

            {formError && <p className="text-sm text-red-600">{formError}</p>}
            <Button
              type="submit"
              isLoading={mutations.recordSalesPayment.isPending || mutations.recordVendorPayment.isPending}
            >
              Submit Payment & Allocations
            </Button>
          </form>
        </Card>
      )}

      {reverseTarget && (
        <Card>
          <form onSubmit={(e) => void handleConfirmReverse(e)} className="flex flex-wrap items-end gap-3">
            <div className="min-w-[280px] flex-1">
              <Input
                label={`Reversal Reason for ${reverseTarget.num} (min 3 chars)`}
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
                placeholder="Reason for reversing payment and restoring invoice balances..."
              />
            </div>
            <Button
              type="submit"
              isLoading={mutations.reverseSalesPayment.isPending || mutations.reverseVendorPayment.isPending}
            >
              Confirm Reverse
            </Button>
            <Button type="button" variant="outline" onClick={() => setReverseTarget(null)}>
              Dismiss
            </Button>
          </form>
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-semibold text-[#1E1F22]">Customer Receipts</h2>
          {salesPayments.isLoading ? (
            <LoadingState label="Loading customer payments..." />
          ) : (salesPayments.data?.data ?? []).length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No customer payments recorded.</p>
          ) : (
            <div className="space-y-2">
              {(salesPayments.data?.data ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between border-b border-[#E5E2DA] pb-2 text-sm">
                  <div>
                    <p className="font-medium text-[#1E1F22]">
                      {p.paymentNumber}{' '}
                      <Badge tone={p.status === 'REVERSED' ? 'danger' : 'success'}>
                        {p.status ?? 'ACTIVE'}
                      </Badge>
                    </p>
                    <p className="text-xs text-[#5C5F66]">
                      {p.customerName} · {p.paymentMethod} ({p.referenceNumber})
                    </p>
                    {p.reversalReason && (
                      <p className="text-xs text-red-700">Reversed: {p.reversalReason}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <div>
                      <p className="font-semibold">
                        {p.currencyCode} {p.totalAmount}
                      </p>
                      <Badge tone="neutral">Allocated: {p.allocatedAmount}</Badge>
                    </div>
                    {p.status !== 'REVERSED' && canReverseSales && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReverseTarget({ mode: 'CUSTOMER', id: p.id, num: p.paymentNumber });
                          setReverseReason('');
                        }}
                      >
                        Reverse
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-semibold text-[#1E1F22]">Vendor Payments</h2>
          {vendorPayments.isLoading ? (
            <LoadingState label="Loading vendor payments..." />
          ) : (vendorPayments.data?.data ?? []).length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No vendor payments recorded.</p>
          ) : (
            <div className="space-y-2">
              {(vendorPayments.data?.data ?? []).map((p) => (
                <div key={p.id} className="flex items-center justify-between border-b border-[#E5E2DA] pb-2 text-sm">
                  <div>
                    <p className="font-medium text-[#1E1F22]">
                      {p.paymentNumber}{' '}
                      <Badge tone={p.status === 'REVERSED' ? 'danger' : 'success'}>
                        {p.status ?? 'ACTIVE'}
                      </Badge>
                    </p>
                    <p className="text-xs text-[#5C5F66]">
                      {p.vendorName} · {p.paymentMethod} ({p.referenceNumber})
                    </p>
                    {p.reversalReason && (
                      <p className="text-xs text-red-700">Reversed: {p.reversalReason}</p>
                    )}
                  </div>
                  <div className="flex items-center gap-2 text-right">
                    <div>
                      <p className="font-semibold">
                        {p.currencyCode} {p.totalAmount}
                      </p>
                      <Badge tone="neutral">Allocated: {p.allocatedAmount}</Badge>
                    </div>
                    {p.status !== 'REVERSED' && canReverseVendor && (
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setReverseTarget({ mode: 'VENDOR', id: p.id, num: p.paymentNumber });
                          setReverseReason('');
                        }}
                      >
                        Reverse
                      </Button>
                    )}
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
