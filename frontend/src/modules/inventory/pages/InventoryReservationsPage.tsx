import { Plus, Unlock, XCircle } from 'lucide-react';
import { useState } from 'react';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import {
  useInventoryItemsQuery,
  useInventoryLookupsQuery,
  useInventoryMutation,
  useInventoryReservationsQuery,
} from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';

export function InventoryReservationsPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'inventory.reservations.create');
  const canRelease = hasPermission(user, 'inventory.reservations.release');
  const canCancel = hasPermission(user, 'inventory.reservations.cancel');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [itemConfigId, setItemConfigId] = useState('');
  const [sourceType, setSourceType] = useState<'WORK_ORDER' | 'SALES_ORDER' | 'MATERIAL_REQUEST' | 'MANUAL'>('WORK_ORDER');
  const [workOrderId, setWorkOrderId] = useState('');
  const [salesOrderId, setSalesOrderId] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [requestedUom, setRequestedUom] = useState('');
  const [requestedQty, setRequestedQty] = useState('1');
  const [expiresAt, setExpiresAt] = useState('');
  const [notes, setNotes] = useState('');

  const [releaseTarget, setReleaseTarget] = useState<{ id: string; reservationNumber: string; maxQty: string } | null>(null);
  const [releaseQty, setReleaseQty] = useState('');
  const [releaseReason, setReleaseReason] = useState('');
  const [cancelTarget, setCancelTarget] = useState<{ id: string; reservationNumber: string } | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const { data, isLoading, isError, error, refetch } = useInventoryReservationsQuery({
    page,
    limit: 25,
    search: search || undefined,
    status: statusFilter || undefined,
  });
  const itemsQuery = useInventoryItemsQuery({ page: 1, limit: 100 });
  const lookupsQuery = useInventoryLookupsQuery();

  const createMut = useInventoryMutation((b: Record<string, unknown>) =>
    inventoryService.createReservation(b),
  );
  const relMut = useInventoryMutation((arg: { id: string; body: Record<string, unknown> }) =>
    inventoryService.releaseReservation(arg.id, arg.body),
  );
  const cancelMut = useInventoryMutation((arg: { id: string; reason: string }) =>
    inventoryService.cancelReservation(arg.id, arg.reason),
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createMut.mutateAsync({
        itemConfigId,
        sourceType,
        workOrderId: workOrderId || null,
        salesOrderId: salesOrderId || null,
        sourceReference: sourceReference.trim() || null,
        requestedUom: requestedUom.trim() || undefined,
        requestedQty,
        expiresAt: expiresAt ? `${expiresAt}T23:59:59.000+05:30` : null,
        notes: notes.trim() || null,
      });
      toast.success('FIFO inventory reservation created');
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Reservation failed');
    }
  };

  const columns: TableColumn<Record<string, unknown>>[] = [
    {
      key: 'reservationNumber',
      header: 'Reservation #',
      render: (r) => (
        <div>
          <div className="font-semibold text-[#1E1F22]">{String(r.reservationNumber)}</div>
          <div className="text-[11px] text-[#5C5F66]">
            {String(r.sourceType).replace(/_/g, ' ')}
            {r.workOrderNumber ? ` · ${String(r.workOrderNumber)}` : ''}
            {r.salesOrderNumber ? ` · ${String(r.salesOrderNumber)}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'itemCode',
      header: 'Item',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-[#1E1F22]">{String(r.itemCode)}</div>
          <div className="text-[11px] text-[#5C5F66]">{String(r.itemName)}</div>
        </div>
      ),
    },
    {
      key: 'quantities',
      header: 'Reserved / Consumed / Open',
      render: (r) => (
        <div className="text-xs">
          <strong>{String(r.reservedQty)}</strong> / {String(r.consumedQty)} /{' '}
          <strong className="text-[#004B57]">{String(r.remainingQty)}</strong> {String(r.uom)}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (r) => <InventoryStatusBadge status={String(r.status)} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) => {
        const rem = Number(r.remainingQty ?? 0);
        const consumed = Number(r.consumedQty ?? 0);
        if (rem <= 0) return <span className="text-[11px] text-[#5C5F66]">Closed</span>;
        return (
          <div className="flex flex-wrap gap-1.5">
            {canRelease && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setReleaseTarget({
                    id: String(r.id),
                    reservationNumber: String(r.reservationNumber),
                    maxQty: String(r.remainingQty),
                  });
                  setReleaseQty(String(r.remainingQty));
                  setReleaseReason('');
                }}
              >
                <Unlock className="h-3.5 w-3.5" /> Release
              </Button>
            )}
            {canCancel && consumed === 0 && (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setCancelTarget({
                    id: String(r.id),
                    reservationNumber: String(r.reservationNumber),
                  });
                  setCancelReason('');
                }}
              >
                <XCircle className="h-3.5 w-3.5" /> Cancel
              </Button>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="FIFO Reservations (IRV)"
        description="Pin available FIFO lots to Work Orders, Sales Orders, or Material Requests without blocking unrelated healthy stock."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Reservations' }]}
        actions={
          canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" /> Create Reservation
            </Button>
          ) : null
        }
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Search Reservations"
              placeholder="Reservation #, source ref, work order..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            label="Reservation Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'PARTIALLY_CONSUMED', label: 'Partially Consumed' },
              { value: 'CONSUMED', label: 'Consumed' },
              { value: 'RELEASED', label: 'Released' },
              { value: 'CANCELLED', label: 'Cancelled' },
            ]}
          />
        </div>
      </Card>

      {isLoading && <LoadingState label="Loading reservations..." />}
      {isError && (
        <ErrorState
          title="Unable to load reservations"
          message={error?.message ?? 'Failed to fetch reservations'}
          onRetry={() => void refetch()}
        />
      )}
      {data && data.data.length === 0 && (
        <EmptyState title="No active reservations" description="Create a reservation against eligible FIFO stock." />
      )}
      {data && data.data.length > 0 && (
        <Card>
          <div className="overflow-x-auto">
            <Table
              columns={columns}
              data={data.data}
              rowKey={(r) => String(r.id)}
              pagination={data.meta}
              onPageChange={setPage}
            />
          </div>
        </Card>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">Reserve Available FIFO Stock</h2>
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
                label="Source Type"
                value={sourceType}
                onChange={(e) => setSourceType(e.target.value as typeof sourceType)}
                options={[
                  { value: 'WORK_ORDER', label: 'Production Work Order' },
                  { value: 'SALES_ORDER', label: 'Sales Order' },
                  { value: 'MATERIAL_REQUEST', label: 'Material Request' },
                  { value: 'MANUAL', label: 'Manual Hold' },
                ]}
              />
              {sourceType === 'WORK_ORDER' && (
                <Select
                  label="Work Order"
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
              {sourceType === 'SALES_ORDER' && (
                <Select
                  label="Sales Order"
                  value={salesOrderId}
                  onChange={(e) => setSalesOrderId(e.target.value)}
                  options={[
                    { value: '', label: 'Select sales order...' },
                    ...(lookupsQuery.data?.salesOrders ?? []).map((s) => ({
                      value: s.id,
                      label: `${s.salesOrderNumber} — ${s.customerNameSnapshot}`,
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
              <div className="grid grid-cols-2 gap-3">
                <Input
                  label="Source Reference"
                  value={sourceReference}
                  onChange={(e) => setSourceReference(e.target.value)}
                />
                <Input
                  label="Reservation Expiry"
                  type="date"
                  value={expiresAt}
                  onChange={(e) => setExpiresAt(e.target.value)}
                />
              </div>
              <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMut.isPending}>
                  Reserve FIFO Lots
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {releaseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Release Reservation {releaseTarget.reservationNumber}
            </h2>
            <p className="mt-1 text-xs text-[#5C5F66]">Open balance: {releaseTarget.maxQty}</p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await relMut.mutateAsync({
                    id: releaseTarget.id,
                    body: {
                      releaseQty: releaseQty.trim() || undefined,
                      reason: releaseReason.trim() || undefined,
                    },
                  });
                  toast.success(`Released reservation ${releaseTarget.reservationNumber}`);
                  setReleaseTarget(null);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Release failed');
                }
              }}
              className="mt-4 space-y-3"
            >
              <Input
                label="Release Qty *"
                type="number"
                step="0.0001"
                value={releaseQty}
                onChange={(e) => setReleaseQty(e.target.value)}
              />
              <Input
                label="Release Reason"
                placeholder="Reason (optional, min 3 chars if entered)"
                value={releaseReason}
                onChange={(e) => setReleaseReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setReleaseTarget(null)}>Cancel</Button>
                <Button type="submit" disabled={relMut.isPending}>Confirm Release</Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cancelTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Cancel Reservation {cancelTarget.reservationNumber}
            </h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await cancelMut.mutateAsync({
                    id: cancelTarget.id,
                    reason: cancelReason.trim(),
                  });
                  toast.success(`Cancelled reservation ${cancelTarget.reservationNumber}`);
                  setCancelTarget(null);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Cancel failed');
                }
              }}
              className="mt-4 space-y-3"
            >
              <Input
                label="Cancellation Reason *"
                placeholder="Min 3 characters..."
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setCancelTarget(null)}>Back</Button>
                <Button type="submit" disabled={cancelMut.isPending}>Confirm Cancel</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
