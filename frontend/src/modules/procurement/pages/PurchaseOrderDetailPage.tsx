import { useState } from 'react';
import { CheckCircle2, Edit3, Lock, PackagePlus, Send, XCircle } from 'lucide-react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { ProcurementStatusBadge } from '../components/ProcurementStatusBadge';
import {
  useCreateGrnMutation,
  usePurchaseOrderActionMutation,
  usePurchaseOrderDetailQuery,
} from '../hooks/useProcurement';

export function PurchaseOrderDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canUpdate = hasPermission(user, 'purchase.orders.update');
  const canSubmit = hasPermission(user, 'purchase.orders.submit');
  const canApprove = hasPermission(user, 'purchase.orders.approve');
  const canReject = hasPermission(user, 'purchase.orders.reject');
  const canCancel = hasPermission(user, 'purchase.orders.cancel');
  const canClose = hasPermission(user, 'purchase.orders.close');
  const canCreateGrn = hasPermission(user, 'purchase.grn.create');

  const { data, isLoading, isError, error, refetch } = usePurchaseOrderDetailQuery(id);
  const actions = usePurchaseOrderActionMutation(id);
  const createGrn = useCreateGrnMutation();

  const [actionError, setActionError] = useState<string | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [reasonMode, setReasonMode] = useState<'reject' | 'cancel' | 'close' | null>(null);
  const [showGrn, setShowGrn] = useState(false);
  const [showEdit, setShowEdit] = useState(false);
  const [editDeliveryDate, setEditDeliveryDate] = useState('');
  const [editDeliveryAddress, setEditDeliveryAddress] = useState('');
  const [editOtherCharges, setEditOtherCharges] = useState('0');
  const [editNotes, setEditNotes] = useState('');
  const [editRemarks, setEditRemarks] = useState('');
  const [grnDate, setGrnDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [challanNumber, setChallanNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [grnQtyMap, setGrnQtyMap] = useState<Record<string, string>>({});

  if (isLoading) return <LoadingState label="Loading purchase order..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load purchase order"
        message={error?.message ?? 'Failed to load PO detail.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const { purchaseOrder: po, lines, history, grns } = data;
  const isBusy =
    actions.updateDraft.isPending ||
    actions.submit.isPending ||
    actions.approve.isPending ||
    actions.reject.isPending ||
    actions.cancel.isPending ||
    actions.close.isPending ||
    createGrn.isPending;

  const canReceive =
    canCreateGrn && (po.status === 'APPROVED' || po.status === 'PARTIALLY_RECEIVED');

  const openEditPanel = () => {
    setEditDeliveryDate(po.expectedDeliveryDate ?? '');
    setEditDeliveryAddress(po.deliveryAddress ?? '');
    setEditOtherCharges(po.otherChargesAmount);
    setEditNotes(po.notes ?? '');
    setEditRemarks(po.remarks ?? '');
    setShowEdit((v) => !v);
    setActionError(null);
  };

  const handleSaveDraft = async () => {
    setActionError(null);
    if (!/^\d+(\.\d{1,4})?$/.test(editOtherCharges.trim())) {
      setActionError('Other charges must be a non-negative decimal with up to 4 decimals.');
      return;
    }
    try {
      await actions.updateDraft.mutateAsync({
        expectedDeliveryDate: editDeliveryDate || null,
        deliveryAddress: editDeliveryAddress.trim() || null,
        otherChargesAmount: editOtherCharges.trim(),
        notes: editNotes.trim() || null,
        remarks: editRemarks.trim() || null,
      });
      setShowEdit(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed updating draft PO.');
    }
  };

  const openGrnPanel = () => {
    const init: Record<string, string> = {};
    for (const l of lines) {
      const rem = Math.max(0, Number(l.orderedQty) - Number(l.receivedQty) - Number(l.cancelledQty));
      init[l.id] = rem > 0 ? rem.toFixed(4) : '';
    }
    setGrnQtyMap(init);
    setShowGrn((v) => !v);
    setActionError(null);
  };

  const handleConfirmReason = async () => {
    if (!reasonText.trim() || !reasonMode) {
      setActionError('A mandatory reason is required.');
      return;
    }
    setActionError(null);
    try {
      if (reasonMode === 'reject') await actions.reject.mutateAsync(reasonText.trim());
      if (reasonMode === 'cancel') await actions.cancel.mutateAsync(reasonText.trim());
      if (reasonMode === 'close') await actions.close.mutateAsync(reasonText.trim());
      setReasonMode(null);
      setReasonText('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Action failed.');
    }
  };

  const handleCreateGrn = async () => {
    setActionError(null);
    const entries = lines
      .map((l) => {
        const q = (grnQtyMap[l.id] ?? '').trim();
        if (!q || Number(q) <= 0) return null;
        return { purchaseOrderLineId: l.id, receivedQty: q };
      })
      .filter((x): x is { purchaseOrderLineId: string; receivedQty: string } => x !== null);
    if (entries.length === 0) {
      setActionError('Enter a positive receipt quantity for at least one PO line.');
      return;
    }
    try {
      const res = await createGrn.mutateAsync({
        purchaseOrderId: po.id,
        receivedDate: grnDate,
        challanNumber: challanNumber.trim() || null,
        vehicleNumber: vehicleNumber.trim() || null,
        lines: entries,
      });
      setShowGrn(false);
      navigate(ROUTES.procurementGrnDetail(res.grn.id));
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'GRN creation failed.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${po.poNumber} — ${po.vendorNameSnapshot}`}
        description={`Order Date: ${po.orderDate} · Vendor: ${po.vendorCodeSnapshot} · Currency: ${po.currencyCode}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Procurement & GRN', to: ROUTES.PROCUREMENT },
          { label: po.poNumber },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {canUpdate && po.status === 'DRAFT' && (
              <Button variant="secondary" size="sm" disabled={isBusy} onClick={openEditPanel}>
                <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                Edit Draft
              </Button>
            )}
            {canSubmit && po.status === 'DRAFT' && (
              <Button
                variant="primary"
                size="sm"
                disabled={isBusy}
                onClick={() => void actions.submit.mutateAsync('Submitted for approval')}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Submit PO
              </Button>
            )}
            {canApprove && po.status === 'SUBMITTED' && (
              <Button
                variant="primary"
                size="sm"
                disabled={isBusy}
                onClick={() => void actions.approve.mutateAsync('Approved')}
              >
                <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                Approve PO
              </Button>
            )}
            {canReject && po.status === 'SUBMITTED' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => setReasonMode('reject')}
              >
                <XCircle className="mr-1.5 h-3.5 w-3.5" />
                Reject PO
              </Button>
            )}
            {canReceive && (
              <Button variant="primary" size="sm" disabled={isBusy} onClick={openGrnPanel}>
                <PackagePlus className="mr-1.5 h-3.5 w-3.5" />
                Receive Goods (GRN)
              </Button>
            )}
            {canClose && ['APPROVED', 'PARTIALLY_RECEIVED', 'FULLY_RECEIVED'].includes(po.status) && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => setReasonMode('close')}
              >
                <Lock className="mr-1.5 h-3.5 w-3.5" />
                Close PO
              </Button>
            )}
            {canCancel && !['FULLY_RECEIVED', 'CLOSED', 'CANCELLED', 'REJECTED'].includes(po.status) && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => setReasonMode('cancel')}
              >
                Cancel PO
              </Button>
            )}
          </div>
        }
      />

      {actionError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {showEdit && (
        <Card title="Edit Draft Purchase Order">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="po-edit-delivery" className="block text-xs font-medium text-[#1E1F22]">
                Expected Delivery Date
              </label>
              <input
                id="po-edit-delivery"
                type="date"
                value={editDeliveryDate}
                onChange={(e) => setEditDeliveryDate(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="po-edit-charges" className="block text-xs font-medium text-[#1E1F22]">
                Other Charges ({po.currencyCode})
              </label>
              <input
                id="po-edit-charges"
                type="text"
                value={editOtherCharges}
                onChange={(e) => setEditOtherCharges(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="po-edit-address" className="block text-xs font-medium text-[#1E1F22]">
                Delivery Address
              </label>
              <input
                id="po-edit-address"
                type="text"
                value={editDeliveryAddress}
                onChange={(e) => setEditDeliveryAddress(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="po-edit-notes" className="block text-xs font-medium text-[#1E1F22]">
                Notes / Terms
              </label>
              <input
                id="po-edit-notes"
                type="text"
                value={editNotes}
                onChange={(e) => setEditNotes(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="po-edit-remarks" className="block text-xs font-medium text-[#1E1F22]">
                Internal Remarks
              </label>
              <input
                id="po-edit-remarks"
                type="text"
                value={editRemarks}
                onChange={(e) => setEditRemarks(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowEdit(false)}>
              Close
            </Button>
            <Button variant="primary" size="sm" disabled={isBusy} onClick={() => void handleSaveDraft()}>
              Save Changes
            </Button>
          </div>
        </Card>
      )}

      {reasonMode && (
        <Card title={`Confirm ${reasonMode.toUpperCase()} Action`}>
          <input
            type="text"
            value={reasonText}
            onChange={(e) => setReasonText(e.target.value)}
            placeholder="Enter mandatory reason..."
            className="w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
          />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setReasonMode(null)}>
              Cancel
            </Button>
            <Button variant="primary" size="sm" disabled={isBusy} onClick={() => void handleConfirmReason()}>
              Confirm
            </Button>
          </div>
        </Card>
      )}

      {showGrn && (
        <Card title="Create Goods Receipt Note (GRN)">
          <p className="mb-3 text-xs text-[#5C5F66]">
            Received stock enters Module 13 Inventory in <strong>PENDING_QC</strong> quarantine
            until Incoming QC releases accepted quantities.
          </p>
          <div className="mb-3 grid grid-cols-1 gap-3 md:grid-cols-3">
            <input
              type="date"
              value={grnDate}
              onChange={(e) => setGrnDate(e.target.value)}
              aria-label="GRN received date"
              className="rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              placeholder="Challan Number"
              value={challanNumber}
              onChange={(e) => setChallanNumber(e.target.value)}
              className="rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
            />
            <input
              type="text"
              placeholder="Vehicle Number"
              value={vehicleNumber}
              onChange={(e) => setVehicleNumber(e.target.value)}
              className="rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="space-y-2 text-xs">
            {lines.map((l) => {
              const rem = Math.max(0, Number(l.orderedQty) - Number(l.receivedQty) - Number(l.cancelledQty));
              if (rem <= 0) return null;
              return (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] p-2"
                >
                  <span>
                    <strong>#{l.lineNumber} {l.itemCodeSnapshot}</strong> (Remaining: {rem.toFixed(4)} {l.uom})
                  </span>
                  <input
                    type="text"
                    aria-label={`GRN qty line ${l.lineNumber}`}
                    value={grnQtyMap[l.id] ?? ''}
                    onChange={(e) => setGrnQtyMap((p) => ({ ...p, [l.id]: e.target.value }))}
                    className="w-32 rounded border border-[#E5E2DA] px-2 py-1"
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowGrn(false)}>
              Close
            </Button>
            <Button variant="primary" size="sm" disabled={isBusy} onClick={() => void handleCreateGrn()}>
              Post GRN
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Status</div>
          <div className="mt-1">
            <ProcurementStatusBadge status={po.status} />
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Taxable Amount</div>
          <div className="mt-1 text-sm font-semibold">{po.currencyCode} {po.taxableAmount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Tax + Other</div>
          <div className="mt-1 text-sm font-semibold">
            {po.taxAmount} + {po.otherChargesAmount}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Grand Total</div>
          <div className="mt-1 text-base font-bold">{po.currencyCode} {po.grandTotalAmount}</div>
        </Card>
      </div>

      <Card title={`Order Lines (${lines.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2">Ordered</th>
                <th className="px-3 py-2">Received</th>
                <th className="px-3 py-2">Unit Price</th>
                <th className="px-3 py-2">Line Total</th>
                <th className="px-3 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEECE6]">
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2">{l.lineNumber}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold">{l.itemCodeSnapshot}</div>
                    <div className="text-[11px] text-[#5C5F66]">{l.itemNameSnapshot}</div>
                  </td>
                  <td className="px-3 py-2">{l.orderedQty} {l.uom}</td>
                  <td className="px-3 py-2">{l.receivedQty}</td>
                  <td className="px-3 py-2">{l.unitPrice}</td>
                  <td className="px-3 py-2 font-semibold">{l.lineTotal}</td>
                  <td className="px-3 py-2">
                    <ProcurementStatusBadge status={l.lineStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {grns.length > 0 && (
        <Card title={`Linked GRNs (${grns.length})`}>
          <div className="space-y-2 text-xs">
            {grns.map((g) => (
              <div key={g.id} className="flex items-center justify-between rounded border border-[#E5E2DA] px-3 py-2">
                <Link to={ROUTES.procurementGrnDetail(g.id)} className="font-semibold hover:underline">
                  {g.grnNumber} — {g.receivedDate}
                </Link>
                <ProcurementStatusBadge status={g.status} />
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card title={`Purchase Order History (${history.length})`}>
        <ul className="space-y-2 text-xs">
          {history.map((h) => (
            <li key={h.id} className="flex flex-wrap justify-between rounded border border-[#EEECE6] bg-[#FAF9F5] px-3 py-2">
              <span>
                <strong>{h.action}</strong>{' '}
                {h.fromStatus ? `${h.fromStatus} → ${h.toStatus}` : h.toStatus}
                {h.notes ? ` — ${h.notes}` : ''}
              </span>
              <span className="text-[#5C5F66]">{new Date(h.createdAt).toLocaleString('en-IN')}</span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
