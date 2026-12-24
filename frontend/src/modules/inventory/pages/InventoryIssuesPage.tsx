import { Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import {
  useInventoryIssuesQuery,
  useInventoryItemsQuery,
  useInventoryLookupsQuery,
  useInventoryMutation,
  useInventoryReservationsQuery,
} from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';

export function InventoryIssuesPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'inventory.issues.create');
  const canReverse = hasPermission(user, 'inventory.issues.reverse');
  const canViewVal = hasPermission(user, 'inventory.valuation.read');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [itemConfigId, setItemConfigId] = useState('');
  const [issueType, setIssueType] = useState<'FIFO_GENERAL' | 'WORK_ORDER_ISSUE' | 'RESERVATION_CONSUMPTION'>('FIFO_GENERAL');
  const [workOrderId, setWorkOrderId] = useState('');
  const [reservationId, setReservationId] = useState('');
  const [requestedUom, setRequestedUom] = useState('');
  const [requestedQty, setRequestedQty] = useState('1');
  const [allowPartial, setAllowPartial] = useState(false);
  const [reason, setReason] = useState('');

  const [revTarget, setRevTarget] = useState<{ id: string; issueNumber: string; maxQty: string } | null>(null);
  const [revQty, setRevQty] = useState('');
  const [revReason, setRevReason] = useState('');

  const { data, isLoading, isError, error, refetch } = useInventoryIssuesQuery({
    page,
    limit: 25,
    search: search || undefined,
    status: statusFilter || undefined,
  });
  const itemsQuery = useInventoryItemsQuery({ page: 1, limit: 100 });
  const resQuery = useInventoryReservationsQuery({ page: 1, limit: 100 });
  const lookupsQuery = useInventoryLookupsQuery();

  const createMut = useInventoryMutation((b: Record<string, unknown>) =>
    inventoryService.createIssue(b),
  );
  const revMut = useInventoryMutation((arg: { id: string; body: Record<string, unknown> }) =>
    inventoryService.reverseIssue(arg.id, arg.body),
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createMut.mutateAsync({
        itemConfigId,
        issueType,
        workOrderId: workOrderId || null,
        reservationId: reservationId || null,
        requestedUom: requestedUom.trim() || undefined,
        requestedQty,
        allowPartialFulfillment: allowPartial,
        reason: reason.trim(),
      });
      toast.success('FIFO issue posted');
      setCreateOpen(false);
      setReason('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Issue failed');
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revTarget) return;
    try {
      await revMut.mutateAsync({
        id: revTarget.id,
        body: { reason: revReason.trim(), reverseQty: revQty },
      });
      toast.success(`Reversed issue ${revTarget.issueNumber}`);
      setRevTarget(null);
      setRevReason('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Issue reversal failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="FIFO Stock Issues (ISS / IIR)"
        description="Deterministic FIFO lot consumption for shop-floor work orders, reservation drawdowns, and general stores issues."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Issues' }]}
        actions={
          canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Issue Stock (FIFO)
            </Button>
          ) : null
        }
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Search Issues"
              placeholder="Issue #, work order, reason..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            label="Issue Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'POSTED', label: 'Posted' },
              { value: 'PARTIALLY_REVERSED', label: 'Partially Reversed' },
              { value: 'REVERSED', label: 'Reversed' },
            ]}
          />
        </div>
      </Card>

      {isLoading && <LoadingState label="Loading inventory issues..." />}
      {isError && (
        <ErrorState
          title="Unable to load issues"
          message={error?.message ?? 'Failed to fetch issues'}
          onRetry={() => void refetch()}
        />
      )}
      {data && data.data.length === 0 && (
        <EmptyState title="No issues recorded" description="Issue available FIFO stock or consume an active reservation." />
      )}
      {data && data.data.length > 0 && (
        <div className="space-y-4">
          {data.data.map((iss) => {
            const allocs = (iss.allocations as Array<Record<string, unknown>>) ?? [];
            const elig = Number(iss.remainingEligibleQty ?? 0);
            return (
              <Card key={String(iss.id)} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2DA] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#1E1F22]">{String(iss.issueNumber)}</span>
                      <InventoryStatusBadge status={String(iss.issueType)} />
                      <InventoryStatusBadge status={String(iss.status)} />
                    </div>
                    <div className="mt-1 text-xs text-[#5C5F66]">
                      {String(iss.itemCode)} · Issued: <strong>{String(iss.issuedQty)} {String(iss.uom)}</strong> ·
                      Reversed: {String(iss.reversedQty)} · Returned: {String(iss.returnedQty)}
                      {iss.workOrderNumber ? ` · WO: ${String(iss.workOrderNumber)}` : ''}
                      {canViewVal && iss.totalCostInr !== null ? ` · Total Cost: ₹${Number(iss.totalCostInr).toFixed(2)}` : ''}
                    </div>
                  </div>
                  {canReverse && elig > 0 && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                        setRevTarget({
                          id: String(iss.id),
                          issueNumber: String(iss.issueNumber),
                          maxQty: String(iss.remainingEligibleQty),
                        });
                        setRevQty(String(iss.remainingEligibleQty));
                      }}
                    >
                      <RotateCcw className="h-3.5 w-3.5" /> Reverse Issue
                    </Button>
                  )}
                </div>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                        <th className="py-1">FIFO Seq</th>
                        <th className="py-1">Lot #</th>
                        <th className="py-1">Issued</th>
                        <th className="py-1">Reversed</th>
                        <th className="py-1">Returned</th>
                        {canViewVal && <th className="py-1">Lot Cost (INR)</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DA]">
                      {allocs.map((a) => (
                        <tr key={String(a.id)}>
                          <td className="py-1">#{String(a.fifoSequence)}</td>
                          <td className="py-1 font-semibold">{String(a.lotNumber)}</td>
                          <td className="py-1">{String(a.issuedQty)}</td>
                          <td className="py-1">{String(a.reversedQty)}</td>
                          <td className="py-1">{String(a.returnedQty)}</td>
                          {canViewVal && (
                            <td className="py-1">
                              {a.extendedCostInr !== null ? `₹${Number(a.extendedCostInr).toFixed(2)}` : '—'}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Card>
            );
          })}

          {data.meta.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#5C5F66]">
              <span>
                Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} issues)
              </span>
              <div className="flex gap-2">
                <Button size="sm" variant="secondary" disabled={page <= 1} onClick={() => setPage((p) => Math.max(1, p - 1))}>
                  Previous
                </Button>
                <Button size="sm" variant="secondary" disabled={page >= data.meta.totalPages} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">Issue Inventory (Strict FIFO)</h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-3">
              <Select
                label="Item Configuration *"
                value={itemConfigId}
                onChange={(e) => setItemConfigId(e.target.value)}
                options={[
                  { value: '', label: 'Select item...' },
                  ...(itemsQuery.data?.data ?? []).map((i) => ({
                    value: i.id,
                    label: `${i.itemCode} (Avail: ${i.availableQty} ${i.baseUom})`,
                  })),
                ]}
              />
              <Select
                label="Issue Type"
                value={issueType}
                onChange={(e) => setIssueType(e.target.value as typeof issueType)}
                options={[
                  { value: 'FIFO_GENERAL', label: 'General FIFO Issue' },
                  { value: 'WORK_ORDER_ISSUE', label: 'Work Order Material Issue' },
                  { value: 'RESERVATION_CONSUMPTION', label: 'Reservation Consumption' },
                ]}
              />
              {issueType === 'WORK_ORDER_ISSUE' && (
                <Select
                  label="Work Order *"
                  value={workOrderId}
                  onChange={(e) => setWorkOrderId(e.target.value)}
                  options={[
                    { value: '', label: 'Select work order...' },
                    ...(lookupsQuery.data?.workOrders ?? []).map((w) => ({
                      value: w.id,
                      label: `${w.workOrderNumber} — ${w.partNumberSnapshot}`,
                    })),
                  ]}
                />
              )}
              {issueType === 'RESERVATION_CONSUMPTION' && (
                <Select
                  label="Reservation *"
                  value={reservationId}
                  onChange={(e) => {
                    const id = e.target.value;
                    setReservationId(id);
                    const found = (resQuery.data?.data ?? []).find((r) => String(r.id) === id);
                    if (found?.itemConfigId) setItemConfigId(String(found.itemConfigId));
                  }}
                  options={[
                    { value: '', label: 'Select open reservation...' },
                    ...(resQuery.data?.data ?? [])
                      .filter((r) => Number(r.remainingQty ?? 0) > 0)
                      .map((r) => ({
                        value: String(r.id),
                        label: `${String(r.reservationNumber)} (Open ${String(r.remainingQty)} ${String(r.uom)})`,
                      })),
                  ]}
                />
              )}
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Requested Quantity *"
                  type="number"
                  step="0.0001"
                  value={requestedQty}
                  onChange={(e) => setRequestedQty(e.target.value)}
                />
                <Input
                  label="Requested UOM (optional)"
                  placeholder="Base UOM default"
                  value={requestedUom}
                  onChange={(e) => setRequestedUom(e.target.value)}
                />
              </div>
              <Input
                label="Issue Reason *"
                placeholder="Reason for material issue..."
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <label className="inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={allowPartial}
                  onChange={(e) => setAllowPartial(e.target.checked)}
                />
                Allow partial fulfillment if full quantity is unavailable
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMut.isPending}>
                  Post FIFO Issue
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {revTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Reverse Issue {revTarget.issueNumber}
            </h2>
            <p className="mt-1 text-xs text-[#5C5F66]">Max eligible: {revTarget.maxQty}</p>
            <form onSubmit={handleReverse} className="mt-4 space-y-3">
              <Input
                label="Reverse Quantity *"
                type="number"
                step="0.0001"
                value={revQty}
                onChange={(e) => setRevQty(e.target.value)}
              />
              <Input
                label="Reversal Reason *"
                value={revReason}
                onChange={(e) => setRevReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setRevTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={revMut.isPending}>
                  Confirm Reversal
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
