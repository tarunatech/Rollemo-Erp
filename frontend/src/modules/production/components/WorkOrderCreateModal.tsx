import { useMemo, useState, type FormEvent } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import { useCreateWorkOrderMutation, useProductionLookupsQuery } from '../hooks/useProduction';
import type { WorkOrderPriority, WorkOrderSourceType } from '../types/production.types';

function getErrorText(err: unknown): string {
  const axiosMsg = (err as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return axiosMsg || (err as Error)?.message || 'Unable to create work order';
}

export function WorkOrderCreateModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (workOrderId: string) => void;
}) {
  const { data: lookups, isLoading: lookupsLoading } = useProductionLookupsQuery(open);
  const createMut = useCreateWorkOrderMutation();

  const [sourceType, setSourceType] = useState<WorkOrderSourceType>('SALES_ORDER');
  const [salesOrderId, setSalesOrderId] = useState('');
  const [salesOrderItemId, setSalesOrderItemId] = useState('');
  const [partId, setPartId] = useState('');
  const [routingId, setRoutingId] = useState('');
  const [routingRevisionId, setRoutingRevisionId] = useState('');
  const [plannedQty, setPlannedQty] = useState('100');
  const [priority, setPriority] = useState<WorkOrderPriority>('NORMAL');
  const [lotNumber, setLotNumber] = useState('');
  const [plannedStartDate, setPlannedStartDate] = useState('');
  const [plannedDueDate, setPlannedDueDate] = useState('');
  const [releaseImmediately, setReleaseImmediately] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const selectedSo = useMemo(
    () => lookups?.salesOrders.find((s) => s.id === salesOrderId) ?? null,
    [lookups?.salesOrders, salesOrderId],
  );

  const partRoutings = useMemo(
    () =>
      (lookups?.routings ?? []).filter(
        (r) => !partId || r.partId === partId,
      ),
    [lookups?.routings, partId],
  );

  const selectedRouting = useMemo(
    () => partRoutings.find((r) => r.routingId === routingId) ?? null,
    [partRoutings, routingId],
  );

  const handleSoItemChange = (nextItemId: string) => {
    setSalesOrderItemId(nextItemId);
    const item = selectedSo?.items.find((i) => i.id === nextItemId);
    if (!item) return;
    setPlannedQty(String(Number(item.orderedQuantity) || 1));
    if (item.customerPartNumber && lookups?.parts) {
      const matchedPart = lookups.parts.find(
        (p) => p.partNumber.toLowerCase() === item.customerPartNumber!.toLowerCase(),
      );
      if (matchedPart) {
        setPartId(matchedPart.id);
        const matchingRouting = lookups.routings.find((r) => r.partId === matchedPart.id);
        setRoutingId(matchingRouting?.routingId ?? '');
        setRoutingRevisionId(matchingRouting?.activeRevisionId ?? matchingRouting?.eligibleRevisions[0]?.id ?? '');
      }
    }
  };

  const handlePartChange = (nextPartId: string) => {
    setPartId(nextPartId);
    const matching = (lookups?.routings ?? []).find((r) => r.partId === nextPartId);
    setRoutingId(matching?.routingId ?? '');
    setRoutingRevisionId(
      matching?.activeRevisionId ?? matching?.eligibleRevisions[0]?.id ?? '',
    );
  };

  const qtyNum = Number(plannedQty);
  const validationErrors = {
    salesOrder: sourceType === 'SALES_ORDER' && !salesOrderId ? 'Sales Order is required' : undefined,
    part: !partId ? 'Part is required' : undefined,
    routing: !routingId ? 'Approved/Active Routing Plan is required' : undefined,
    qty: !Number.isFinite(qtyNum) || qtyNum <= 0 ? 'Planned quantity must be greater than 0' : undefined,
    dates:
      plannedStartDate && plannedDueDate && plannedDueDate < plannedStartDate
        ? 'Due date cannot precede start date'
        : undefined,
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    setFormError(null);

    if (
      validationErrors.salesOrder ||
      validationErrors.part ||
      validationErrors.routing ||
      validationErrors.qty ||
      validationErrors.dates
    ) {
      setFormError('Please fill all required fields cleanly before creating the work order.');
      return;
    }

    try {
      const created = await createMut.mutateAsync({
        sourceType,
        salesOrderId: sourceType === 'SALES_ORDER' ? salesOrderId : null,
        salesOrderItemId: sourceType === 'SALES_ORDER' && salesOrderItemId ? salesOrderItemId : null,
        partId,
        routingId: routingId || null,
        routingRevisionId: routingRevisionId || null,
        plannedQty: qtyNum,
        priority,
        lotNumber: lotNumber.trim() || null,
        plannedStartDate: plannedStartDate || null,
        plannedDueDate: plannedDueDate || null,
        releaseImmediately,
        notes: notes.trim() || null,
      });
      if (created?.workOrder?.id) {
        onCreated(created.workOrder.id);
      } else {
        onClose();
      }
    } catch (err) {
      setFormError(getErrorText(err));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Create Production Work Order">
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        {formError && (
          <div className="rounded-md border border-red-200 bg-red-50 p-3 text-xs text-red-700">
            {formError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Work Order Source *"
            value={sourceType}
            onChange={(e) => {
              const val = e.target.value as WorkOrderSourceType;
              setSourceType(val);
              if (val !== 'SALES_ORDER') {
                setSalesOrderId('');
                setSalesOrderItemId('');
              }
            }}
            options={[
              { value: 'SALES_ORDER', label: 'Sales Order' },
              { value: 'STOCK_REPLENISHMENT', label: 'Stock Replenishment' },
              { value: 'REWORK', label: 'Internal Rework' },
              { value: 'TRIAL', label: 'Engineering Trial' },
            ]}
          />
          <Select
            label="Priority"
            value={priority}
            onChange={(e) => setPriority(e.target.value as WorkOrderPriority)}
            options={[
              { value: 'LOW', label: 'Low' },
              { value: 'NORMAL', label: 'Normal' },
              { value: 'HIGH', label: 'High' },
              { value: 'URGENT', label: 'Urgent' },
            ]}
          />
        </div>

        {sourceType === 'SALES_ORDER' && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Confirmed Sales Order *"
              value={salesOrderId}
              disabled={lookupsLoading}
              error={touched ? validationErrors.salesOrder : undefined}
              onChange={(e) => {
                setSalesOrderId(e.target.value);
                setSalesOrderItemId('');
              }}
              options={[
                { value: '', label: 'Select Sales Order...' },
                ...(lookups?.salesOrders ?? []).map((s) => ({
                  value: s.id,
                  label: `${s.salesOrderNumber} — ${s.customerNameSnapshot}`,
                })),
              ]}
            />
            <Select
              label="Sales Order Line Item"
              value={salesOrderItemId}
              disabled={!selectedSo}
              onChange={(e) => handleSoItemChange(e.target.value)}
              options={[
                { value: '', label: 'Optional line item...' },
                ...(selectedSo?.items ?? []).map((i) => ({
                  value: i.id,
                  label: `#${i.lineNumber} ${i.customerPartNumber || i.partName} (${i.orderedQuantity} ${i.uom})`,
                })),
              ]}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Select
            label="Part *"
            value={partId}
            disabled={lookupsLoading}
            error={touched ? validationErrors.part : undefined}
            onChange={(e) => handlePartChange(e.target.value)}
            options={[
              { value: '', label: 'Select Part...' },
              ...(lookups?.parts ?? []).map((p) => ({
                value: p.id,
                label: `${p.partNumber} — ${p.partName}`,
              })),
            ]}
          />
          <Select
            label="Manufacturing Routing *"
            value={routingId}
            disabled={lookupsLoading}
            error={touched ? validationErrors.routing : undefined}
            onChange={(e) => {
              const id = e.target.value;
              setRoutingId(id);
              const rt = partRoutings.find((r) => r.routingId === id);
              setRoutingRevisionId(
                rt?.activeRevisionId ?? rt?.eligibleRevisions[0]?.id ?? '',
              );
            }}
            options={[
              { value: '', label: 'Select Routing...' },
              ...partRoutings.map((r) => ({
                value: r.routingId,
                label: `${r.routingCode} — ${r.routingName}`,
              })),
            ]}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select
            label="Routing Revision"
            value={routingRevisionId}
            disabled={!selectedRouting}
            onChange={(e) => setRoutingRevisionId(e.target.value)}
            options={[
              { value: '', label: 'Active Default Revision' },
              ...(selectedRouting?.eligibleRevisions ?? []).map((rv) => ({
                value: rv.id,
                label: `Rev ${rv.revisionNumber} (${rv.status})`,
              })),
            ]}
          />
          <Input
            type="number"
            step="0.001"
            min="0.001"
            label="Planned Qty *"
            value={plannedQty}
            error={touched ? validationErrors.qty : undefined}
            onChange={(e) => setPlannedQty(e.target.value)}
          />
          <Input
            label="Lot / Heat Number"
            placeholder="e.g. LOT-2026-01"
            value={lotNumber}
            onChange={(e) => setLotNumber(e.target.value)}
          />
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            type="date"
            label="Planned Start Date"
            value={plannedStartDate}
            onChange={(e) => setPlannedStartDate(e.target.value)}
          />
          <Input
            type="date"
            label="Planned Due Date"
            value={plannedDueDate}
            error={touched ? validationErrors.dates : undefined}
            onChange={(e) => setPlannedDueDate(e.target.value)}
          />
        </div>

        <Input
          label="Shop Floor / Planning Notes"
          placeholder="Optional special manufacturing notes..."
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
        />

        <label className="flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs font-medium text-[#1E1F22]">
          <input
            type="checkbox"
            checked={releaseImmediately}
            onChange={(e) => setReleaseImmediately(e.target.checked)}
            className="h-4 w-4 accent-[#F5B800]"
          />
          <span>
            Release immediately to shop floor (unlocks Operation #1 while keeping downstream operations locked behind mandatory QC gates)
          </span>
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={createMut.isPending}>
            {createMut.isPending ? 'Creating Work Order...' : 'Create Work Order'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}
