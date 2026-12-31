import { useState } from 'react';
import { ClipboardCheck, RotateCcw } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { ProcurementStatusBadge } from '../components/ProcurementStatusBadge';
import { useGrnActionMutation, useGrnDetailQuery } from '../hooks/useProcurement';

export function GrnDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const canRecordQc = hasPermission(user, 'purchase.orders.receive');
  const canReverse = hasPermission(user, 'purchase.grn.reverse');

  const { data, isLoading, isError, error, refetch } = useGrnDetailQuery(id);
  const actions = useGrnActionMutation(id);

  const [actionError, setActionError] = useState<string | null>(null);
  const [showQc, setShowQc] = useState(false);
  const [showReverse, setShowReverse] = useState(false);
  const [reverseReason, setReverseReason] = useState('');
  const [qcMap, setQcMap] = useState<
    Record<string, { acceptedQty: string; rejectedQty: string; quarantinedQty: string }>
  >({});

  if (isLoading) return <LoadingState label="Loading GRN detail..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load GRN"
        message={error?.message ?? 'Failed to fetch GRN detail.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const { grn, lines, purchaseOrder } = data;
  const isBusy = actions.recordQc.isPending || actions.reverse.isPending;

  const openQcPanel = () => {
    const init: Record<string, { acceptedQty: string; rejectedQty: string; quarantinedQty: string }> = {};
    for (const l of lines) {
      init[l.id] = {
        acceptedQty: l.acceptedQty,
        rejectedQty: l.rejectedQty,
        quarantinedQty: l.quarantinedQty,
      };
    }
    setQcMap(init);
    setShowQc((v) => !v);
    setActionError(null);
  };

  const handleSaveQc = async () => {
    setActionError(null);
    try {
      await actions.recordQc.mutateAsync({
        lines: lines.map((l) => {
          const entry = qcMap[l.id] ?? { acceptedQty: '0', rejectedQty: '0', quarantinedQty: '0' };
          return {
            grnLineId: l.id,
            acceptedQty: entry.acceptedQty.trim() || '0',
            rejectedQty: entry.rejectedQty.trim() || '0',
            quarantinedQty: entry.quarantinedQty.trim() || '0',
          };
        }),
      });
      setShowQc(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed recording QC disposition.');
    }
  };

  const handleReverse = async () => {
    if (!reverseReason.trim()) {
      setActionError('Reversal reason is required.');
      return;
    }
    setActionError(null);
    try {
      await actions.reverse.mutateAsync(reverseReason.trim());
      setShowReverse(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'GRN reversal failed.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${grn.grnNumber} — ${grn.vendorNameSnapshot}`}
        description={`Received ${grn.receivedDate}${purchaseOrder ? ` · PO ${purchaseOrder.poNumber}` : ''}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Procurement & GRN', to: ROUTES.PROCUREMENT },
          { label: 'GRNs', to: ROUTES.PROCUREMENT_GRNS },
          { label: grn.grnNumber },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {canRecordQc && grn.status !== 'REVERSED' && (
              <Button variant="primary" size="sm" disabled={isBusy} onClick={openQcPanel}>
                <ClipboardCheck className="mr-1.5 h-3.5 w-3.5" />
                Record QC Result
              </Button>
            )}
            {canReverse && grn.status !== 'REVERSED' && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => setShowReverse((v) => !v)}
              >
                <RotateCcw className="mr-1.5 h-3.5 w-3.5" />
                Reverse GRN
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

      {showQc && (
        <Card title="Record Incoming QC Disposition">
          <p className="mb-3 text-xs text-[#5C5F66]">
            Authoritative lot release to usable stock remains controlled by Module 13 Inventory QC
            disposition (`inventory.qc.dispose`).
          </p>
          <div className="space-y-2 text-xs">
            {lines.map((l) => {
              const entry = qcMap[l.id] ?? { acceptedQty: '0', rejectedQty: '0', quarantinedQty: '0' };
              return (
                <div
                  key={l.id}
                  className="grid grid-cols-1 items-center gap-2 rounded border border-[#E5E2DA] p-2 md:grid-cols-4"
                >
                  <div className="font-semibold">
                    #{l.lineNumber} {l.itemCodeSnapshot} (Recv: {l.receivedQty} {l.uom})
                  </div>
                  <input
                    type="text"
                    aria-label={`Accepted qty line ${l.lineNumber}`}
                    placeholder="Accepted Qty"
                    value={entry.acceptedQty}
                    onChange={(e) =>
                      setQcMap((p) => ({ ...p, [l.id]: { ...entry, acceptedQty: e.target.value } }))
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  />
                  <input
                    type="text"
                    aria-label={`Rejected qty line ${l.lineNumber}`}
                    placeholder="Rejected Qty"
                    value={entry.rejectedQty}
                    onChange={(e) =>
                      setQcMap((p) => ({ ...p, [l.id]: { ...entry, rejectedQty: e.target.value } }))
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  />
                  <input
                    type="text"
                    aria-label={`Quarantined qty line ${l.lineNumber}`}
                    placeholder="Quarantined Qty"
                    value={entry.quarantinedQty}
                    onChange={(e) =>
                      setQcMap((p) => ({ ...p, [l.id]: { ...entry, quarantinedQty: e.target.value } }))
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  />
                </div>
              );
            })}
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowQc(false)}>
              Close
            </Button>
            <Button variant="primary" size="sm" disabled={isBusy} onClick={() => void handleSaveQc()}>
              Save QC Result
            </Button>
          </div>
        </Card>
      )}

      {showReverse && (
        <Card title="Reverse Goods Receipt Note">
          <input
            type="text"
            value={reverseReason}
            onChange={(e) => setReverseReason(e.target.value)}
            placeholder="Enter mandatory reversal reason..."
            className="w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
          />
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowReverse(false)}>
              Close
            </Button>
            <Button variant="primary" size="sm" disabled={isBusy} onClick={() => void handleReverse()}>
              Confirm Reversal
            </Button>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">GRN Status</div>
          <div className="mt-1">
            <ProcurementStatusBadge status={grn.status} />
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">QC Status</div>
          <div className="mt-1">
            <ProcurementStatusBadge status={grn.qcOverallStatus} />
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Purchase Order</div>
          <div className="mt-1 text-sm font-semibold">
            {purchaseOrder ? (
              <Link to={ROUTES.procurementPoDetail(purchaseOrder.id)} className="hover:underline">
                {purchaseOrder.poNumber}
              </Link>
            ) : (
              '—'
            )}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Inventory Receipt Ref</div>
          <div className="mt-1 text-xs font-mono">
            {grn.inventoryReceiptId ? grn.inventoryReceiptId.slice(0, 8) + '…' : 'Pending / Unconfigured'}
          </div>
        </Card>
      </div>

      <Card title={`GRN Lines (${lines.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
              <tr>
                <th className="px-3 py-2">#</th>
                <th className="px-3 py-2">Item</th>
                <th className="px-3 py-2">Received</th>
                <th className="px-3 py-2">Accepted</th>
                <th className="px-3 py-2">Rejected</th>
                <th className="px-3 py-2">Quarantined</th>
                <th className="px-3 py-2">QC Status</th>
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
                  <td className="px-3 py-2 font-semibold">{l.receivedQty} {l.uom}</td>
                  <td className="px-3 py-2 text-emerald-700">{l.acceptedQty}</td>
                  <td className="px-3 py-2 text-red-700">{l.rejectedQty}</td>
                  <td className="px-3 py-2 text-amber-700">{l.quarantinedQty}</td>
                  <td className="px-3 py-2">
                    <ProcurementStatusBadge status={l.qcStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
