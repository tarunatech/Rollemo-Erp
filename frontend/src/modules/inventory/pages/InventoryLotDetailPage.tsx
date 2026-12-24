import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import {
  useInventoryLookupsQuery,
  useInventoryLotDetailQuery,
  useInventoryMutation,
} from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';

export function InventoryLotDetailPage() {
  const { lotId = '' } = useParams<{ lotId: string }>();
  const user = useAuthStore((s) => s.user);
  const canQcDispose = hasPermission(user, 'inventory.qc.dispose');
  const canExpiryHold = hasPermission(user, 'inventory.lots.expiry_manage');
  const canViewVal = hasPermission(user, 'inventory.valuation.read');

  const { data, isLoading, isError, error, refetch } = useInventoryLotDetailQuery(lotId);
  const lookupsQuery = useInventoryLookupsQuery();

  const [actionType, setActionType] = useState<
    | 'INITIAL_INSPECTION_DISPOSITION'
    | 'REINSPECTION_HOLD'
    | 'REINSPECTION_RELEASE'
    | 'FG_ELIGIBILITY_RECEIPT'
  >('INITIAL_INSPECTION_DISPOSITION');
  const [inspectionId, setInspectionId] = useState('');
  const [qcEligibilityId, setQcEligibilityId] = useState('');
  const [acceptedQty, setAcceptedQty] = useState('0');
  const [quarantinedQty, setQuarantinedQty] = useState('0');
  const [rejectedQty, setRejectedQty] = useState('0');
  const [reason, setReason] = useState('');
  const [expiryReason, setExpiryReason] = useState('Manual expiry quarantine hold applied');

  const qcMut = useInventoryMutation((body: Record<string, unknown>) =>
    inventoryService.applyLotQcDisposition(lotId, body),
  );
  const expiryMut = useInventoryMutation((r?: string) =>
    inventoryService.quarantineLotExpiry(lotId, r),
  );

  if (isLoading) return <LoadingState label="Loading lot detail..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load lot detail"
        message={error?.message ?? 'Lot lookup failed'}
        onRetry={() => void refetch()}
      />
    );
  }

  const { lot } = data;

  const handleQcSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await qcMut.mutateAsync({
        actionType,
        qualityInspectionId: inspectionId || undefined,
        qcEligibilityId: actionType === 'FG_ELIGIBILITY_RECEIPT' ? qcEligibilityId || undefined : undefined,
        acceptedQty: actionType === 'REINSPECTION_HOLD' ? '0' : acceptedQty,
        quarantinedQty: actionType === 'REINSPECTION_HOLD' ? quarantinedQty : '0',
        rejectedQty: actionType === 'REINSPECTION_HOLD' ? '0' : rejectedQty,
        reason: reason.trim() || undefined,
      });
      toast.success('Lot QC disposition recorded');
      setAcceptedQty('0');
      setQuarantinedQty('0');
      setRejectedQty('0');
      setReason('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'QC disposition failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Lot ${lot.lotNumber}`}
        description={`${lot.itemCode} — ${lot.itemName} · Stage: ${lot.stockStage}`}
        breadcrumbs={[
          { label: 'Inventory', to: ROUTES.INVENTORY },
          { label: 'Lots', to: ROUTES.INVENTORY_LOTS },
          { label: lot.lotNumber },
        ]}
        actions={
          canExpiryHold && !lot.hasExpiryHold ? (
            <div className="flex items-center gap-2">
              <input
                type="text"
                className="rounded-md border border-[#E5E2DA] px-2.5 py-1.5 text-xs"
                value={expiryReason}
                onChange={(e) => setExpiryReason(e.target.value)}
                placeholder="Expiry hold reason..."
              />
              <Button
                variant="secondary"
                disabled={expiryMut.isPending}
                onClick={async () => {
                  try {
                    await expiryMut.mutateAsync(expiryReason.trim() || 'Manual expiry quarantine hold applied');
                    toast.success('Lot placed under expiry quarantine');
                  } catch (err) {
                    toast.error(err instanceof Error ? err.message : 'Expiry hold failed');
                  }
                }}
              >
                Place Expiry Quarantine Hold
              </Button>
            </div>
          ) : null
        }
      />

      <InventoryNavTabs />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">QC Status</div>
          <div className="mt-1"><InventoryStatusBadge status={lot.qualityStatus} /></div>
          <div className="mt-1 text-[11px] text-[#5C5F66]">
            QC Hold: {lot.hasQcHold ? 'YES' : 'NO'} · Expiry Hold: {lot.hasExpiryHold ? 'YES' : 'NO'}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Available</div>
          <div className="mt-1 text-lg font-bold text-emerald-700">{lot.availableQty} {lot.uom}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Reserved</div>
          <div className="mt-1 text-lg font-bold text-sky-700">{lot.reservedQty} {lot.uom}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Quarantined</div>
          <div className="mt-1 text-lg font-bold text-amber-700">{lot.quarantinedQty} {lot.uom}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Consumed / Rejected</div>
          <div className="mt-1 text-sm font-bold text-[#1E1F22]">
            {lot.consumedQty} / {lot.rejectedQty} {lot.uom}
          </div>
          {canViewVal && lot.unitCostInr !== null && (
            <div className="text-[11px] text-[#5C5F66]">Unit Cost: ₹{lot.unitCostInr}</div>
          )}
        </Card>
      </div>

      <Card title="Full Conservation & Reversal Counters">
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <div><span className="text-[#5C5F66]">Received:</span> <strong>{lot.receivedQty}</strong></div>
          <div><span className="text-[#5C5F66]">Shop Returned:</span> <strong>{lot.returnedQty}</strong></div>
          <div><span className="text-[#5C5F66]">Adj Net:</span> <strong>{lot.adjustedNetQty}</strong></div>
          <div><span className="text-[#5C5F66]">Receipt Rev:</span> <strong>{lot.receiptReversedQty}</strong></div>
          <div><span className="text-[#5C5F66]">Return Rev:</span> <strong>{lot.returnReversedQty}</strong></div>
          <div><span className="text-[#5C5F66]">Supplier Ret:</span> <strong>{lot.supplierReturnedQty}</strong></div>
        </div>
      </Card>

      {canQcDispose && (
        <Card title="QC Inspection Disposition / Reinspection Action">
          <form onSubmit={handleQcSubmit} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label="QC Action"
              value={actionType}
              onChange={(e) => setActionType(e.target.value as typeof actionType)}
              options={[
                { value: 'INITIAL_INSPECTION_DISPOSITION', label: 'Initial Inspection Disposition' },
                { value: 'REINSPECTION_HOLD', label: 'Place Reinspection Hold' },
                { value: 'REINSPECTION_RELEASE', label: 'Release from QC Hold' },
                { value: 'FG_ELIGIBILITY_RECEIPT', label: 'Release FG Eligibility' },
              ]}
            />
            {actionType === 'FG_ELIGIBILITY_RECEIPT' ? (
              <Select
                label="QC Finished Goods Eligibility *"
                value={qcEligibilityId}
                onChange={(e) => setQcEligibilityId(e.target.value)}
                options={[
                  { value: '', label: 'Select FG eligibility...' },
                  ...(lookupsQuery.data?.fgEligibilities ?? []).map((f) => ({
                    value: f.id,
                    label: `${f.workOrderNumber} (Eligible ${f.eligibleQty})`,
                  })),
                ]}
              />
            ) : (
              <Select
                label="Linked Quality Inspection"
                value={inspectionId}
                onChange={(e) => setInspectionId(e.target.value)}
                options={[
                  { value: '', label: 'Select inspection (if applicable)...' },
                  ...(lookupsQuery.data?.qualityInspections ?? []).map((i) => ({
                    value: i.id,
                    label: `${i.inspectionNumber} (${i.status})`,
                  })),
                ]}
              />
            )}
            {actionType !== 'REINSPECTION_HOLD' && (
              <Input
                label="Accepted Qty"
                type="number"
                step="0.0001"
                value={acceptedQty}
                onChange={(e) => setAcceptedQty(e.target.value)}
              />
            )}
            {actionType === 'REINSPECTION_HOLD' && (
              <Input
                label="Hold / Quarantined Qty"
                type="number"
                step="0.0001"
                value={quarantinedQty}
                onChange={(e) => setQuarantinedQty(e.target.value)}
              />
            )}
            {actionType !== 'REINSPECTION_HOLD' && (
              <Input
                label="Rejected Qty"
                type="number"
                step="0.0001"
                value={rejectedQty}
                onChange={(e) => setRejectedQty(e.target.value)}
              />
            )}
            <Input
              label="Reason / Notes"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
            />
            <div className="sm:col-span-3 flex justify-end">
              <Button type="submit" disabled={qcMut.isPending}>
                Apply QC Action
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card title="QC Disposition History">
        {!data.qcApplications || data.qcApplications.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">No QC dispositions recorded for this lot.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-1.5">Action</th>
                  <th className="py-1.5">Accepted</th>
                  <th className="py-1.5">Quarantined</th>
                  <th className="py-1.5">Rejected</th>
                  <th className="py-1.5">Reason</th>
                  <th className="py-1.5">Applied At</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {data.qcApplications.map((q) => (
                  <tr key={String(q.id)}>
                    <td className="py-1.5"><InventoryStatusBadge status={String(q.actionType)} /></td>
                    <td className="py-1.5 text-emerald-700 font-medium">{String(q.acceptedQty)}</td>
                    <td className="py-1.5 text-amber-700">{String(q.quarantinedQty)}</td>
                    <td className="py-1.5 text-red-700">{String(q.rejectedQty)}</td>
                    <td className="py-1.5">{String(q.reason ?? '—')}</td>
                    <td className="py-1.5 text-[#5C5F66]">{String(q.appliedAt).slice(0, 19).replace('T', ' ')}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Immutable Lot Stock Ledger History">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                <th className="py-1.5">Ledger #</th>
                <th className="py-1.5">Movement</th>
                <th className="py-1.5">Bucket</th>
                <th className="py-1.5">Delta</th>
                <th className="py-1.5">Source Ref</th>
                <th className="py-1.5">Occurred At</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {data.ledger.map((row) => (
                <tr key={String(row.id)}>
                  <td className="py-1.5 font-semibold">{String(row.ledgerNumber)}</td>
                  <td className="py-1.5"><InventoryStatusBadge status={String(row.movementType)} /></td>
                  <td className="py-1.5">{String(row.bucketAffected)}</td>
                  <td className="py-1.5 font-medium">{String(row.qtyDelta)} {String(row.uom)}</td>
                  <td className="py-1.5">{String(row.sourceReference ?? '—')}</td>
                  <td className="py-1.5 text-[#5C5F66]">{String(row.occurredAt).slice(0, 19).replace('T', ' ')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
