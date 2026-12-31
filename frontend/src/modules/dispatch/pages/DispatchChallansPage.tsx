import { useState } from 'react';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import { useAuthStore } from '@/store/auth.store';
import {
  useDeliveryChallanDetail,
  useDeliveryChallans,
  useDispatchLookups,
  useDispatchMutations,
  useDispatchSalesOrderContext,
} from '../hooks/useDispatch';
import { dispatchService } from '../services/dispatch.service';
import type { DeliveryChallanStatus } from '../types/dispatch.types';

function statusBadgeTone(
  status: DeliveryChallanStatus,
): 'neutral' | 'success' | 'warning' | 'danger' | 'info' {
  switch (status) {
    case 'DELIVERED':
      return 'success';
    case 'DISPATCHED':
    case 'PARTIALLY_DELIVERED':
      return 'info';
    case 'CANCELLED':
      return 'danger';
    default:
      return 'warning';
  }
}

export function DispatchChallansPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'dispatch.notes.create');
  const canUpdate = hasPermission(user, 'dispatch.notes.update');

  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [showCreate, setShowCreate] = useState(false);

  const [salesOrderId, setSalesOrderId] = useState('');
  const [salesOrderItemId, setSalesOrderItemId] = useState('');
  const [itemConfigId, setItemConfigId] = useState('');
  const [requestedLotId, setRequestedLotId] = useState('');
  const [quantity, setQuantity] = useState('');
  const [dispatchDate, setDispatchDate] = useState(new Date().toISOString().slice(0, 10));
  const [vehicleNumber, setVehicleNumber] = useState('');
  const [driverName, setDriverName] = useState('');
  const [lrNumber, setLrNumber] = useState('');
  const [transporterName, setTransporterName] = useState('');
  const [ewayBillNumber, setEwayBillNumber] = useState('');
  const [remarks, setRemarks] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [cancelTargetId, setCancelTargetId] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');

  const listQuery = useDeliveryChallans({
    status: statusFilter || undefined,
    search: search.trim() || undefined,
  });
  const lookupsQuery = useDispatchLookups();
  const soContextQuery = useDispatchSalesOrderContext(salesOrderId);
  const detailQuery = useDeliveryChallanDetail(selectedId);
  const mutations = useDispatchMutations();

  const challans = listQuery.data?.data ?? [];
  const salesOrders = lookupsQuery.data?.salesOrders ?? [];
  const inventoryItems = lookupsQuery.data?.inventoryItems ?? [];
  const availableLots = lookupsQuery.data?.availableLots ?? [];
  const soItems = soContextQuery.data?.items ?? [];

  const filteredLots = itemConfigId
    ? availableLots.filter((lot) => lot.itemConfigId === itemConfigId)
    : availableLots;

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!salesOrderId || !salesOrderItemId || !itemConfigId || !quantity) {
      setFormError('Sales order, SO line item, inventory item, and quantity are required.');
      return;
    }
    try {
      const created = await mutations.createDraftChallan.mutateAsync({
        salesOrderId,
        challanDate: dispatchDate,
        vehicleNumber: vehicleNumber.trim() || null,
        lrNumber: lrNumber.trim() || null,
        transporterName: transporterName.trim() || null,
        notes: remarks.trim() || null,
        lines: [
          {
            salesOrderItemId,
            itemConfigId,
            requestedLotId: requestedLotId || null,
            quantity,
          },
        ],
      });
      setShowCreate(false);
      setSelectedId(created.header.id);
      setQuantity('');
      setRequestedLotId('');
      setVehicleNumber('');
      setDriverName('');
      setLrNumber('');
      setTransporterName('');
      setEwayBillNumber('');
      setRemarks('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create delivery challan');
    }
  };

  const handleFinalize = async (id: string) => {
    setActionError(null);
    try {
      await mutations.finalizeDispatch.mutateAsync(id);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to dispatch challan');
    }
  };

  const handleConfirmDelivery = async (id: string) => {
    setActionError(null);
    try {
      const detail = await dispatchService.getChallan(id);
      const pendingLines = detail.lines
        .map((line) => {
          const remaining = Number(line.dispatchedQty) - Number(line.deliveredQty);
          return remaining > 0
            ? { challanLineId: line.id, deliveredQtyDelta: remaining.toFixed(3) }
            : null;
        })
        .filter((l): l is { challanLineId: string; deliveredQtyDelta: string } => l !== null);
      if (pendingLines.length === 0) return;
      await mutations.confirmDelivery.mutateAsync({ id, body: { lines: pendingLines } });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to confirm delivery');
    }
  };

  const handleCancel = async (id: string) => {
    setActionError(null);
    if (cancelReason.trim().length < 3) {
      setActionError('Cancellation reason must be at least 3 characters.');
      return;
    }
    try {
      await mutations.cancelChallan.mutateAsync({ id, reason: cancelReason.trim() });
      setCancelTargetId(null);
      setCancelReason('');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed to cancel challan');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Dispatch & Delivery Challans"
        description="Create delivery challans, allocate FIFO finished-goods lots, confirm deliveries, and print GST delivery challans."
        actions={
          canCreate ? (
            <Button onClick={() => setShowCreate((v) => !v)}>
              {showCreate ? 'Close Form' : '+ New Delivery Challan'}
            </Button>
          ) : null
        }
      />

      {actionError && (
        <div className="rounded border border-red-300 bg-red-50 px-4 py-2 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {showCreate && canCreate && (
        <Card className="p-5">
          <h2 className="mb-4 text-base font-semibold">Create Draft Delivery Challan</h2>
          <form onSubmit={handleCreate} className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Sales Order *
              </label>
              <Select
                value={salesOrderId}
                onChange={(e) => {
                  setSalesOrderId(e.target.value);
                  setSalesOrderItemId('');
                }}
                options={[
                  { value: '', label: 'Select confirmed SO...' },
                  ...salesOrders.map((so) => ({
                    value: so.id,
                    label: `${so.salesOrderNumber} — ${so.customerNameSnapshot}`,
                  })),
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Sales Order Line *
              </label>
              <Select
                value={salesOrderItemId}
                onChange={(e) => setSalesOrderItemId(e.target.value)}
                options={[
                  { value: '', label: 'Select SO line...' },
                  ...soItems.map((item) => {
                    const remaining = Math.max(
                      0,
                      Number(item.orderedQuantity) - Number(item.dispatchedQuantity),
                    );
                    return {
                      value: item.id,
                      label: `#${item.lineNumber} ${item.partNumberSnapshot ?? item.partDescriptionSnapshot ?? 'Item'} (Rem: ${remaining} ${item.uom})`,
                    };
                  }),
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Inventory Item *
              </label>
              <Select
                value={itemConfigId}
                onChange={(e) => {
                  setItemConfigId(e.target.value);
                  setRequestedLotId('');
                }}
                options={[
                  { value: '', label: 'Select inventory item...' },
                  ...inventoryItems.map((item) => ({
                    value: item.id,
                    label: `${item.itemCodeSnapshot} — ${item.itemNameSnapshot} (${item.baseUom})`,
                  })),
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Specific Lot (Optional FIFO override)
              </label>
              <Select
                value={requestedLotId}
                onChange={(e) => setRequestedLotId(e.target.value)}
                options={[
                  { value: '', label: 'Auto FIFO allocation' },
                  ...filteredLots.map((lot) => ({
                    value: lot.id,
                    label: `${lot.lotNumber} (Avail: ${lot.availableQty})`,
                  })),
                ]}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Quantity *</label>
              <Input
                type="number"
                step="0.001"
                min="0.001"
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="e.g. 50"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Dispatch Date *
              </label>
              <Input
                type="date"
                value={dispatchDate}
                onChange={(e) => setDispatchDate(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Vehicle Number
              </label>
              <Input
                value={vehicleNumber}
                onChange={(e) => setVehicleNumber(e.target.value)}
                placeholder="GJ-05-AB-1234"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Driver Name</label>
              <Input
                value={driverName}
                onChange={(e) => setDriverName(e.target.value)}
                placeholder="Driver name"
              />
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Transporter / LR No.
              </label>
              <div className="flex gap-2">
                <Input
                  value={transporterName}
                  onChange={(e) => setTransporterName(e.target.value)}
                  placeholder="Transporter"
                />
                <Input
                  value={lrNumber}
                  onChange={(e) => setLrNumber(e.target.value)}
                  placeholder="LR No."
                />
              </div>
            </div>

            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                E-Way Bill Number
              </label>
              <Input
                value={ewayBillNumber}
                onChange={(e) => setEwayBillNumber(e.target.value)}
                placeholder="Optional E-Way bill"
              />
            </div>

            <div className="md:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Remarks</label>
              <Input
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Dispatch instructions or notes"
              />
            </div>

            {formError && (
              <div className="md:col-span-3 rounded border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-700">
                {formError}
              </div>
            )}

            <div className="md:col-span-3 flex justify-end gap-2">
              <Button variant="secondary" type="button" onClick={() => setShowCreate(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={mutations.createDraftChallan.isPending}>
                {mutations.createDraftChallan.isPending ? 'Saving...' : 'Save Draft Challan'}
              </Button>
            </div>
          </form>
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <Input
            className="w-64"
            placeholder="Search challan, SO, customer, vehicle..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <Select
            className="w-48"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'DRAFT', label: 'DRAFT' },
              { value: 'DISPATCHED', label: 'DISPATCHED' },
              { value: 'PARTIALLY_DELIVERED', label: 'PARTIALLY_DELIVERED' },
              { value: 'DELIVERED', label: 'DELIVERED' },
              { value: 'CANCELLED', label: 'CANCELLED' },
            ]}
          />
        </div>

        {listQuery.isLoading ? (
          <LoadingState label="Loading delivery challans..." />
        ) : listQuery.isError ? (
          <ErrorState message="Unable to load delivery challans" onRetry={() => listQuery.refetch()} />
        ) : challans.length === 0 ? (
          <EmptyState
            title="No delivery challans found"
            description="Create a draft delivery challan from a confirmed Sales Order to begin dispatch."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs uppercase text-slate-500">
                  <th className="py-2 pr-3">Challan #</th>
                  <th className="py-2 pr-3">Sales Order</th>
                  <th className="py-2 pr-3">Customer</th>
                  <th className="py-2 pr-3">Dispatch Date</th>
                  <th className="py-2 pr-3">Vehicle / LR</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {challans.map((dc) => (
                  <tr
                    key={dc.id}
                    className={`border-b last:border-0 hover:bg-slate-50 ${
                      selectedId === dc.id ? 'bg-slate-50' : ''
                    }`}
                  >
                    <td className="py-2.5 pr-3 font-medium">
                      <button
                        type="button"
                        className="text-blue-600 hover:underline"
                        onClick={() => setSelectedId(dc.id)}
                      >
                        {dc.challanNumber}
                      </button>
                    </td>
                    <td className="py-2.5 pr-3">{dc.salesOrderNumberSnapshot}</td>
                    <td className="py-2.5 pr-3">
                      {dc.customerNameSnapshot} ({dc.customerCodeSnapshot})
                    </td>
                    <td className="py-2.5 pr-3">{dc.dispatchDate}</td>
                    <td className="py-2.5 pr-3 text-xs text-slate-600">
                      {[dc.vehicleNumber, dc.lrNumber].filter(Boolean).join(' / ') || '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge tone={statusBadgeTone(dc.status)}>{dc.status}</Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="flex justify-end gap-2">
                        <Button variant="secondary" size="sm" onClick={() => setSelectedId(dc.id)}>
                          View
                        </Button>
                        {canUpdate && dc.status === 'DRAFT' && (
                          <Button
                            size="sm"
                            onClick={() => handleFinalize(dc.id)}
                            disabled={mutations.finalizeDispatch.isPending}
                          >
                            Dispatch
                          </Button>
                        )}
                        {canUpdate &&
                          (dc.status === 'DISPATCHED' || dc.status === 'PARTIALLY_DELIVERED') && (
                            <Button
                              size="sm"
                              onClick={() => handleConfirmDelivery(dc.id)}
                              disabled={mutations.confirmDelivery.isPending}
                            >
                              Mark Delivered
                            </Button>
                          )}
                        {canUpdate &&
                          (dc.status === 'DRAFT' || dc.status === 'DISPATCHED') && (
                            <Button
                              variant="danger"
                              size="sm"
                              onClick={() => {
                                setCancelTargetId(dc.id);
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

      {cancelTargetId && (
        <Card className="border-red-200 p-4">
          <h3 className="mb-2 text-sm font-semibold text-red-700">Cancel Delivery Challan</h3>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              className="w-96"
              placeholder="Reason for cancellation..."
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
            />
            <Button
              variant="danger"
              size="sm"
              onClick={() => handleCancel(cancelTargetId)}
              disabled={mutations.cancelChallan.isPending}
            >
              Confirm Cancel
            </Button>
            <Button variant="secondary" size="sm" onClick={() => setCancelTargetId(null)}>
              Close
            </Button>
          </div>
        </Card>
      )}

      {selectedId && (
        <Card className="p-5">
          {detailQuery.isLoading ? (
            <LoadingState label="Loading challan details..." />
          ) : detailQuery.isError || !detailQuery.data ? (
            <ErrorState message="Unable to load challan details" />
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b pb-3">
                <div>
                  <h2 className="text-lg font-semibold">
                    {detailQuery.data.header.challanNumber}
                  </h2>
                  <p className="text-xs text-slate-600">
                    SO: {detailQuery.data.header.salesOrderNumberSnapshot} · Customer:{' '}
                    {detailQuery.data.header.customerNameSnapshot}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <Badge tone={statusBadgeTone(detailQuery.data.header.status)}>
                    {detailQuery.data.header.status}
                  </Badge>
                  <a
                    href={API_ENDPOINTS.DISPATCH.challanPdf(detailQuery.data.header.id)}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded border px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50"
                  >
                    Download PDF
                  </a>
                </div>
              </div>

              <div>
                <h3 className="mb-2 text-sm font-semibold">Challan Lines</h3>
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b text-xs uppercase text-slate-500">
                      <th className="py-1.5">#</th>
                      <th className="py-1.5">Item</th>
                      <th className="py-1.5">UOM</th>
                      <th className="py-1.5 text-right">Dispatched</th>
                      <th className="py-1.5 text-right">Delivered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {detailQuery.data.lines.map((line) => (
                      <tr key={line.id} className="border-b last:border-0">
                        <td className="py-1.5">{line.lineNumber}</td>
                        <td className="py-1.5">{line.itemDescription}</td>
                        <td className="py-1.5">{line.uom}</td>
                        <td className="py-1.5 text-right">{line.dispatchedQty}</td>
                        <td className="py-1.5 text-right">{line.deliveredQty}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {detailQuery.data.lotAllocations.length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">FIFO Lot Allocations</h3>
                  <div className="flex flex-wrap gap-2">
                    {detailQuery.data.lotAllocations.map((alloc) => (
                      <span
                        key={alloc.id}
                        className="rounded border bg-slate-50 px-2.5 py-1 text-xs text-slate-700"
                      >
                        Lot {alloc.lotNumberSnapshot}: {alloc.allocatedQty}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {detailQuery.data.history.length > 0 && (
                <div>
                  <h3 className="mb-2 text-sm font-semibold">Audit History</h3>
                  <ul className="space-y-1 text-xs text-slate-600">
                    {detailQuery.data.history.map((h) => (
                      <li key={h.id}>
                        <span className="font-medium text-slate-800">{h.action}</span> →{' '}
                        {h.toStatus} {h.remarks ? `(${h.remarks})` : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
