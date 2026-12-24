import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select } from '@/components/ui';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import {
  useInventoryIssuesQuery,
  useInventoryItemsQuery,
  useInventoryLookupsQuery,
  useInventoryLotsQuery,
  useInventoryMutation,
  useInventoryTransactionsSummaryQuery,
} from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';

export function InventoryReturnsAdjustmentsPage() {
  const user = useAuthStore((s) => s.user);
  const canReturn = hasPermission(user, 'inventory.returns.create');
  const canRevReturn = hasPermission(user, 'inventory.returns.reverse');
  const canSupReturn = hasPermission(user, 'inventory.supplier_returns.create');
  const canAdjust = hasAnyPermission(user, ['inventory.adjustments.create', 'inventory.stock.adjust']);
  const canApproveAdjust = hasPermission(user, 'inventory.adjustments.approve');
  const canRevAdjust = hasPermission(user, 'inventory.adjustments.reverse');
  const canViewVal = hasPermission(user, 'inventory.valuation.read');
  const isSuperAdmin = Boolean(user?.roles?.some((r) => r.code === 'SUPER_ADMIN'));

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');

  // Shop-floor return state
  const [retIssueId, setRetIssueId] = useState('');
  const [retQty, setRetQty] = useState('');
  const [retRequiresQc, setRetRequiresQc] = useState(false);
  const [retReason, setRetReason] = useState('');

  // Supplier return state
  const [srVendorId, setSrVendorId] = useState('');
  const [srLotId, setSrLotId] = useState('');
  const [srQualityRejectionId, setSrQualityRejectionId] = useState('');
  const [srBucket, setSrBucket] = useState<'QUARANTINED' | 'AVAILABLE'>('QUARANTINED');
  const [srQty, setSrQty] = useState('');
  const [srReason, setSrReason] = useState('');

  // Adjustment state
  const [adjItemId, setAdjItemId] = useState('');
  const [adjLotId, setAdjLotId] = useState('');
  const [adjType, setAdjType] = useState<'INCREASE' | 'DECREASE' | 'SCRAP_WRITE_OFF'>('INCREASE');
  const [adjBucket, setAdjBucket] = useState<'AVAILABLE' | 'QUARANTINED'>('AVAILABLE');
  const [adjQty, setAdjQty] = useState('');
  const [adjCode, setAdjCode] = useState('CYCLE_COUNT');
  const [adjNotes, setAdjNotes] = useState('');

  // Reversal modals
  const [revRetTarget, setRevRetTarget] = useState<{ id: string; returnNumber: string; maxQty: string } | null>(null);
  const [revRetQty, setRevRetQty] = useState('');
  const [revRetReason, setRevRetReason] = useState('');
  const [revAdjTarget, setRevAdjTarget] = useState<{ id: string; adjustmentNumber: string } | null>(null);
  const [revAdjReason, setRevAdjReason] = useState('');

  const summaryQuery = useInventoryTransactionsSummaryQuery({
    page,
    limit: 25,
    search: search || undefined,
  });
  const issuesQuery = useInventoryIssuesQuery({ page: 1, limit: 100 });
  const itemsQuery = useInventoryItemsQuery({ page: 1, limit: 100 });
  const lotsQuery = useInventoryLotsQuery({ page: 1, limit: 100 });
  const lookupsQuery = useInventoryLookupsQuery();

  const retMut = useInventoryMutation((b: Record<string, unknown>) => inventoryService.createReturn(b));
  const revRetMut = useInventoryMutation((arg: { id: string; body: Record<string, unknown> }) =>
    inventoryService.reverseReturn(arg.id, arg.body),
  );
  const srMut = useInventoryMutation((b: Record<string, unknown>) =>
    inventoryService.createSupplierReturn(b),
  );
  const adjMut = useInventoryMutation((b: Record<string, unknown>) =>
    inventoryService.createAdjustment(b),
  );
  const approveAdjMut = useInventoryMutation((id: string) =>
    inventoryService.approveAdjustment(id),
  );
  const revAdjMut = useInventoryMutation((arg: { id: string; body: Record<string, unknown> }) =>
    inventoryService.reverseAdjustment(arg.id, arg.body),
  );

  if (summaryQuery.isLoading) return <LoadingState label="Loading returns and adjustments..." />;
  if (summaryQuery.isError || !summaryQuery.data) {
    return (
      <ErrorState
        title="Unable to load returns & adjustments"
        message={summaryQuery.error?.message ?? 'Request failed'}
        onRetry={() => void summaryQuery.refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Returns, Supplier Returns & Adjustments"
        description="Record shop-floor material returns (IRT), return-to-vendor dispatches (ISR), and controlled cycle-count adjustments (IAD)."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Returns & Adjustments' }]}
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-[220px] flex-1">
            <Input
              label="Search Returns & Adjustments"
              placeholder="Return #, supplier return #, adjustment #, lot #..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
              Previous
            </Button>
            <Button size="sm" variant="secondary" onClick={() => setPage((p) => p + 1)}>
              Next
            </Button>
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        {canReturn && (
          <Card title="1. Shop-Floor Return (IRT)">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await retMut.mutateAsync({
                    issueId: retIssueId,
                    returnQty: retQty,
                    requiresQc: retRequiresQc,
                    reason: retReason.trim(),
                  });
                  toast.success('Shop-floor return posted');
                  setRetQty('');
                  setRetReason('');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Return failed');
                }
              }}
              className="space-y-3"
            >
              <Select
                label="Source Issue *"
                value={retIssueId}
                onChange={(e) => setRetIssueId(e.target.value)}
                options={[
                  { value: '', label: 'Select issue...' },
                  ...(issuesQuery.data?.data ?? [])
                    .filter((i) => Number(i.remainingEligibleQty ?? 0) > 0)
                    .map((i) => ({
                      value: String(i.id),
                      label: `${String(i.issueNumber)} (${String(i.remainingEligibleQty)} ${String(i.uom)} max)`,
                    })),
                ]}
              />
              <Input
                label="Return Qty *"
                type="number"
                step="0.0001"
                value={retQty}
                onChange={(e) => setRetQty(e.target.value)}
              />
              <Input
                label="Reason *"
                value={retReason}
                onChange={(e) => setRetReason(e.target.value)}
              />
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={retRequiresQc}
                  onChange={(e) => setRetRequiresQc(e.target.checked)}
                />
                Route returned material through QC Quarantine
              </label>
              <Button type="submit" disabled={retMut.isPending} className="w-full">
                Post Shop-Floor Return
              </Button>
            </form>
          </Card>
        )}

        {canSupReturn && (
          <Card title="2. Supplier Return (ISR)">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await srMut.mutateAsync({
                    vendorId: srVendorId,
                    qualityRejectionId: srQualityRejectionId || null,
                    reason: srReason.trim(),
                    lines: [{ lotId: srLotId, sourceBucket: srBucket, returnQty: srQty }],
                  });
                  toast.success('Supplier return posted');
                  setSrQty('');
                  setSrReason('');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Supplier return failed');
                }
              }}
              className="space-y-3"
            >
              <Select
                label="Vendor *"
                value={srVendorId}
                onChange={(e) => setSrVendorId(e.target.value)}
                options={[
                  { value: '', label: 'Select vendor...' },
                  ...(lookupsQuery.data?.vendors ?? []).map((v) => ({
                    value: v.id,
                    label: `${v.vendorCode} — ${v.vendorName}`,
                  })),
                ]}
              />
              <Select
                label="Lot *"
                value={srLotId}
                onChange={(e) => setSrLotId(e.target.value)}
                options={[
                  { value: '', label: 'Select lot...' },
                  ...(lotsQuery.data?.data ?? []).map((l) => ({
                    value: l.id,
                    label: `${l.lotNumber} (Avail ${l.availableQty} / Quar ${l.quarantinedQty})`,
                  })),
                ]}
              />
              <Select
                label="Quality Rejection (Optional)"
                value={srQualityRejectionId}
                onChange={(e) => setSrQualityRejectionId(e.target.value)}
                options={[
                  { value: '', label: 'None' },
                  ...(lookupsQuery.data?.qualityRejections ?? []).map((q) => ({
                    value: q.id,
                    label: `${q.reasonCode} (${q.rejectedQty} ${q.uom})`,
                  })),
                ]}
              />
              <div className="grid grid-cols-2 gap-2">
                <Select
                  label="Bucket"
                  value={srBucket}
                  onChange={(e) => setSrBucket(e.target.value as 'QUARANTINED' | 'AVAILABLE')}
                  options={[
                    { value: 'QUARANTINED', label: 'Quarantined' },
                    { value: 'AVAILABLE', label: 'Available' },
                  ]}
                />
                <Input
                  label="Return Qty *"
                  type="number"
                  step="0.0001"
                  value={srQty}
                  onChange={(e) => setSrQty(e.target.value)}
                />
              </div>
              <Input
                label="RTV Reason *"
                value={srReason}
                onChange={(e) => setSrReason(e.target.value)}
              />
              <Button type="submit" disabled={srMut.isPending} className="w-full">
                Post Supplier Return
              </Button>
            </form>
          </Card>
        )}

        {canAdjust && (
          <Card title="3. Stock Adjustment (IAD)">
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await adjMut.mutateAsync({
                    itemConfigId: adjItemId,
                    lotId: adjLotId,
                    adjustmentType: adjType,
                    sourceBucket: adjBucket,
                    qty: adjQty,
                    reasonCode: adjCode,
                    reasonNotes: adjNotes.trim(),
                  });
                  toast.success('Stock adjustment posted');
                  setAdjQty('');
                  setAdjNotes('');
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Adjustment failed');
                }
              }}
              className="space-y-3"
            >
              <Select
                label="Item *"
                value={adjItemId}
                onChange={(e) => setAdjItemId(e.target.value)}
                options={[
                  { value: '', label: 'Select item...' },
                  ...(itemsQuery.data?.data ?? []).map((i) => ({
                    value: i.id,
                    label: `${i.itemCode} — ${i.itemName}`,
                  })),
                ]}
              />
              <Select
                label="Lot *"
                value={adjLotId}
                onChange={(e) => setAdjLotId(e.target.value)}
                options={[
                  { value: '', label: 'Select lot...' },
                  ...(lotsQuery.data?.data ?? [])
                    .filter((l) => !adjItemId || l.itemConfigId === adjItemId)
                    .map((l) => ({
                      value: l.id,
                      label: `${l.lotNumber} (Avail ${l.availableQty} / Quar ${l.quarantinedQty})`,
                    })),
                ]}
              />
              <div className="grid grid-cols-2 gap-2">
                <Select
                  label="Type"
                  value={adjType}
                  onChange={(e) => setAdjType(e.target.value as typeof adjType)}
                  options={[
                    { value: 'INCREASE', label: 'Increase (+)' },
                    { value: 'DECREASE', label: 'Decrease (-)' },
                    { value: 'SCRAP_WRITE_OFF', label: 'Scrap Write-Off' },
                  ]}
                />
                <Select
                  label="Target Bucket"
                  value={adjBucket}
                  onChange={(e) => setAdjBucket(e.target.value as typeof adjBucket)}
                  options={[
                    { value: 'AVAILABLE', label: 'Available' },
                    { value: 'QUARANTINED', label: 'Quarantined' },
                  ]}
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Input
                  label="Qty *"
                  type="number"
                  step="0.0001"
                  value={adjQty}
                  onChange={(e) => setAdjQty(e.target.value)}
                />
                <Input
                  label="Reason Code *"
                  value={adjCode}
                  onChange={(e) => setAdjCode(e.target.value)}
                />
              </div>
              <Input
                label="Reason Notes (min 5 chars) *"
                value={adjNotes}
                onChange={(e) => setAdjNotes(e.target.value)}
              />
              <Button type="submit" disabled={adjMut.isPending} className="w-full">
                Post Adjustment
              </Button>
            </form>
          </Card>
        )}
      </div>

      <Card title="Recent Shop-Floor Returns & Return Reversals">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                <th className="py-1.5">Return #</th>
                <th className="py-1.5">Issue #</th>
                <th className="py-1.5">Item</th>
                <th className="py-1.5">Returned / Reversed</th>
                <th className="py-1.5">Status</th>
                {canRevReturn && <th className="py-1.5 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {summaryQuery.data.shopFloorReturns.map((r) => (
                <tr key={String(r.id)}>
                  <td className="py-1.5 font-semibold">{String(r.returnNumber)}</td>
                  <td className="py-1.5">{String(r.issueNumber)}</td>
                  <td className="py-1.5">{String(r.itemCode)}</td>
                  <td className="py-1.5">
                    {String(r.returnedQty)} / {String(r.reversedQty)} {String(r.uom)}
                  </td>
                  <td className="py-1.5"><InventoryStatusBadge status={String(r.status)} /></td>
                  {canRevReturn && (
                    <td className="py-1.5 text-right">
                      {Number(r.remainingReversibleQty ?? 0) > 0 && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => {
                            setRevRetTarget({
                              id: String(r.id),
                              returnNumber: String(r.returnNumber),
                              maxQty: String(r.remainingReversibleQty),
                            });
                            setRevRetQty(String(r.remainingReversibleQty));
                            setRevRetReason('');
                          }}
                        >
                          <RotateCcw className="h-3.5 w-3.5" /> Reverse Return
                        </Button>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title="Recent Supplier Returns (ISR)">
        {summaryQuery.data.supplierReturns.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">No supplier returns recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-1.5">Supplier Return #</th>
                  <th className="py-1.5">Vendor</th>
                  <th className="py-1.5">Receipt Ref</th>
                  <th className="py-1.5">Returned Qty</th>
                  {canViewVal && <th className="py-1.5">Total Cost (INR)</th>}
                  <th className="py-1.5">Reason</th>
                  <th className="py-1.5">Date</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {summaryQuery.data.supplierReturns.map((sr) => (
                  <tr key={String(sr.id)}>
                    <td className="py-1.5 font-semibold">{String(sr.supplierReturnNumber)}</td>
                    <td className="py-1.5">{String(sr.vendorName)}</td>
                    <td className="py-1.5">{String(sr.receiptNumber ?? '—')}</td>
                    <td className="py-1.5">{String(sr.totalReturnedQty)}</td>
                    {canViewVal && (
                      <td className="py-1.5">
                        {sr.totalCostInr !== null ? `₹${Number(sr.totalCostInr).toFixed(2)}` : '—'}
                      </td>
                    )}
                    <td className="py-1.5">{String(sr.reason)}</td>
                    <td className="py-1.5 text-[#5C5F66]">{String(sr.returnedAt).slice(0, 10)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent Stock Adjustments & Write-Offs">
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                <th className="py-1.5">Adjustment #</th>
                <th className="py-1.5">Lot #</th>
                <th className="py-1.5">Type</th>
                <th className="py-1.5">Qty</th>
                <th className="py-1.5">Reason</th>
                <th className="py-1.5">Status / Approval</th>
                {(canApproveAdjust || canRevAdjust) && <th className="py-1.5 text-right">Action</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {summaryQuery.data.adjustments.map((a) => (
                <tr key={String(a.id)}>
                  <td className="py-1.5 font-semibold">{String(a.adjustmentNumber)}</td>
                  <td className="py-1.5">{String(a.lotNumber)}</td>
                  <td className="py-1.5"><InventoryStatusBadge status={String(a.adjustmentType)} /></td>
                  <td className="py-1.5">{String(a.qty)} {String(a.uom)}</td>
                  <td className="py-1.5">{String(a.reasonCode)}</td>
                  <td className="py-1.5">
                    <div className="flex flex-wrap items-center gap-1">
                      <InventoryStatusBadge status={String(a.status)} />
                      {a.approvedAt ? (
                        <span className="text-[11px] text-emerald-700">Approved</span>
                      ) : (
                        <span className="text-[11px] text-[#5C5F66]">Unapproved</span>
                      )}
                    </div>
                  </td>
                  {(canApproveAdjust || canRevAdjust) && (
                    <td className="py-1.5 text-right">
                      <div className="flex justify-end gap-1.5">
                        {canApproveAdjust &&
                          a.status === 'POSTED' &&
                          !a.approvedByUserId &&
                          (isSuperAdmin || a.adjustedByUserId !== user?.id) && (
                            <Button
                              size="sm"
                              variant="secondary"
                              disabled={approveAdjMut.isPending}
                              onClick={() =>
                                void approveAdjMut
                                  .mutateAsync(String(a.id))
                                  .then(() => toast.success(`Approved adjustment ${String(a.adjustmentNumber)}`))
                                  .catch((e: Error) => toast.error(e.message))
                              }
                            >
                              Approve
                            </Button>
                          )}
                        {canRevAdjust && a.status === 'POSTED' && (
                          <Button
                            size="sm"
                            variant="secondary"
                            onClick={() => {
                              setRevAdjTarget({
                                id: String(a.id),
                                adjustmentNumber: String(a.adjustmentNumber),
                              });
                              setRevAdjReason('');
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Reverse
                          </Button>
                        )}
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      {revRetTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Reverse Return {revRetTarget.returnNumber}
            </h2>
            <p className="mt-1 text-xs text-[#5C5F66]">Max reversible: {revRetTarget.maxQty}</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await revRetMut.mutateAsync({
                    id: revRetTarget.id,
                    body: { reverseQty: revRetQty, reason: revRetReason.trim() },
                  });
                  toast.success(`Reversed return ${revRetTarget.returnNumber}`);
                  setRevRetTarget(null);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Return reversal failed');
                }
              }}
              className="mt-4 space-y-3"
            >
              <Input
                label="Reverse Quantity *"
                type="number"
                step="0.0001"
                value={revRetQty}
                onChange={(e) => setRevRetQty(e.target.value)}
              />
              <Input
                label="Reversal Reason *"
                placeholder="Min 3 characters..."
                value={revRetReason}
                onChange={(e) => setRevRetReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setRevRetTarget(null)}>Cancel</Button>
                <Button type="submit" disabled={revRetMut.isPending}>Confirm Return Reversal</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {revAdjTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Reverse Adjustment {revAdjTarget.adjustmentNumber}
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await revAdjMut.mutateAsync({
                    id: revAdjTarget.id,
                    body: { reason: revAdjReason.trim() },
                  });
                  toast.success(`Reversed adjustment ${revAdjTarget.adjustmentNumber}`);
                  setRevAdjTarget(null);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Adjustment reversal failed');
                }
              }}
              className="mt-4 space-y-3"
            >
              <Input
                label="Reversal Reason *"
                placeholder="Min 3 characters..."
                value={revAdjReason}
                onChange={(e) => setRevAdjReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setRevAdjTarget(null)}>Cancel</Button>
                <Button type="submit" disabled={revAdjMut.isPending}>Confirm Adjustment Reversal</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
