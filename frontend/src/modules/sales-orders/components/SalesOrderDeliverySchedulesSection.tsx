import { Plus, Save, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import {
  formatMilliUnitsToQty,
  isValidPositiveQuantityString,
  SALES_ORDER_EDITABLE_SCHEDULE_STATUSES,
  TERMINAL_SALES_ORDER_STATUSES,
  toQuantityMilliUnits,
} from '../schemas/salesOrder.schema';
import type {
  EditableScheduleStatus,
  SalesOrderDetailRecord,
  SalesOrderItemRecord,
  UpsertItemDeliverySchedulesPayload,
} from '../types/salesOrders.types';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import { formatSalesOrderDate } from '../utils/salesOrderFormat';
import { SalesOrderScheduleStatusBadge } from './SalesOrderBadges';

interface SalesOrderDeliverySchedulesSectionProps {
  detail: SalesOrderDetailRecord;
  canManageSchedules: boolean;
  isSaving: boolean;
  onSaveSchedules: (
    itemId: string,
    payload: UpsertItemDeliverySchedulesPayload,
  ) => Promise<unknown>;
}

interface DraftScheduleRow {
  scheduleId?: string;
  scheduleNumber: number;
  scheduledQuantity: string;
  dispatchedQuantity: string;
  requestedDeliveryDate: string;
  committedDeliveryDate: string;
  deliveryLocationName: string;
  status: EditableScheduleStatus | 'PARTIALLY_DISPATCHED' | 'DISPATCHED';
  remarks: string;
  isDispatchedLocked: boolean;
}

function buildRowsForItem(item: SalesOrderItemRecord): DraftScheduleRow[] {
  return [...item.deliverySchedules]
    .sort((a, b) => a.scheduleNumber - b.scheduleNumber)
    .map((s) => {
      const dispatchedMilli = toQuantityMilliUnits(s.dispatchedQuantity) ?? 0n;
      const isDispatchedLocked =
        dispatchedMilli > 0n ||
        s.status === 'PARTIALLY_DISPATCHED' ||
        s.status === 'DISPATCHED';
      return {
        scheduleId: s.id,
        scheduleNumber: s.scheduleNumber,
        scheduledQuantity: s.scheduledQuantity,
        dispatchedQuantity: s.dispatchedQuantity,
        requestedDeliveryDate: s.requestedDeliveryDate,
        committedDeliveryDate: s.committedDeliveryDate ?? '',
        deliveryLocationName: s.deliveryLocationName ?? '',
        status: s.status,
        remarks: s.remarks ?? '',
        isDispatchedLocked,
      };
    });
}

export function SalesOrderDeliverySchedulesSection({
  detail,
  canManageSchedules,
  isSaving,
  onSaveSchedules,
}: SalesOrderDeliverySchedulesSectionProps) {
  const firstItemId = detail.items[0]?.id ?? '';
  const [selectedItemId, setSelectedItemId] = useState<string>(firstItemId);
  const [editing, setEditing] = useState(false);
  const [rows, setRows] = useState<DraftScheduleRow[]>([]);
  const [sectionError, setSectionError] = useState<string | null>(null);

  const activeItem = detail.items.find((i) => i.id === selectedItemId) ?? detail.items[0] ?? null;
  const isTerminal = TERMINAL_SALES_ORDER_STATUSES.has(detail.header.status);
  const canEditSelectedItem = canManageSchedules && !isTerminal && Boolean(activeItem);

  if (!activeItem) {
    return (
      <Card title="Item Delivery Schedules">
        <EmptyState
          title="No order items available"
          description="Delivery schedules require at least one converted sales order item."
        />
      </Card>
    );
  }

  const displayRows = editing ? rows : buildRowsForItem(activeItem);
  const orderedMilli = toQuantityMilliUnits(activeItem.orderedQuantity) ?? 0n;
  const activeScheduledMilli = displayRows
    .filter((r) => r.status !== 'CANCELLED')
    .reduce((acc, r) => acc + (toQuantityMilliUnits(r.scheduledQuantity) ?? 0n), 0n);
  const remainingUnscheduledMilli = orderedMilli - activeScheduledMilli;
  const exceedsOrdered = activeScheduledMilli > orderedMilli;

  const startEditing = (item: SalesOrderItemRecord) => {
    setRows(buildRowsForItem(item));
    setSectionError(null);
    setEditing(true);
  };

  const addScheduleRow = () => {
    const maxNum = rows.reduce((max, r) => Math.max(max, r.scheduleNumber), 0);
    const defaultQty =
      remainingUnscheduledMilli > 0n ? formatMilliUnitsToQty(remainingUnscheduledMilli) : '1.000';
    setRows((prev) => [
      ...prev,
      {
        scheduleNumber: maxNum + 1,
        scheduledQuantity: defaultQty,
        dispatchedQuantity: '0.000',
        requestedDeliveryDate: detail.header.requestedDeliveryDate ?? detail.header.orderDate,
        committedDeliveryDate: detail.header.committedDeliveryDate ?? '',
        deliveryLocationName: '',
        status: 'PENDING',
        remarks: '',
        isDispatchedLocked: false,
      },
    ]);
  };

  const handleSave = async () => {
    setSectionError(null);
    const seenNumbers = new Set<number>();

    for (const row of rows) {
      if (!Number.isInteger(row.scheduleNumber) || row.scheduleNumber < 1) {
        setSectionError('Each schedule lot must have a positive integer schedule number.');
        return;
      }
      if (seenNumbers.has(row.scheduleNumber)) {
        setSectionError(`Duplicate schedule number #${row.scheduleNumber} is not allowed.`);
        return;
      }
      seenNumbers.add(row.scheduleNumber);

      if (!isValidPositiveQuantityString(row.scheduledQuantity)) {
        setSectionError(
          `Schedule #${row.scheduleNumber}: scheduled quantity must be a positive decimal with up to 3 decimal places.`,
        );
        return;
      }
      const schedMilli = toQuantityMilliUnits(row.scheduledQuantity) ?? 0n;
      const dispMilli = toQuantityMilliUnits(row.dispatchedQuantity) ?? 0n;
      if (schedMilli < dispMilli) {
        setSectionError(
          `Schedule #${row.scheduleNumber}: scheduled quantity cannot be less than dispatched quantity (${row.dispatchedQuantity}).`,
        );
        return;
      }
      if (!row.requestedDeliveryDate) {
        setSectionError(`Schedule #${row.scheduleNumber}: requested delivery date is required.`);
        return;
      }
    }

    if (exceedsOrdered) {
      setSectionError(
        `Non-cancelled scheduled quantity (${formatMilliUnitsToQty(activeScheduledMilli)}) exceeds ordered quantity (${activeItem.orderedQuantity}).`,
      );
      return;
    }

    const payload: UpsertItemDeliverySchedulesPayload = {
      schedules: rows.map((row) => ({
        scheduleId: row.scheduleId,
        scheduleNumber: row.scheduleNumber,
        scheduledQuantity: row.scheduledQuantity.trim(),
        requestedDeliveryDate: row.requestedDeliveryDate,
        committedDeliveryDate: row.committedDeliveryDate.trim() || null,
        deliveryLocationName: row.deliveryLocationName.trim() || null,
        status:
          row.status === 'PENDING' || row.status === 'COMMITTED' || row.status === 'CANCELLED'
            ? row.status
            : undefined,
        remarks: row.remarks.trim() || null,
      })),
    };

    try {
      await onSaveSchedules(activeItem.id, payload);
      setEditing(false);
    } catch (err) {
      setSectionError(
        getSafeSalesOrderErrorMessage(err, 'Failed to save item delivery schedules.'),
      );
    }
  };

  return (
    <Card
      title={`Item Delivery Schedules (${detail.deliverySchedules.length} total lots)`}
      subtitle="Split order line quantities into committed delivery lots without exceeding line ordered quantities."
      actions={
        canEditSelectedItem ? (
          editing ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" variant="outline" leftIcon={<Plus className="h-3.5 w-3.5" />} onClick={addScheduleRow}>
                Add Schedule Lot
              </Button>
              <Button
                size="sm"
                variant="outline"
                disabled={isSaving}
                onClick={() => {
                  setEditing(false);
                  setSectionError(null);
                }}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                leftIcon={<Save className="h-3.5 w-3.5" />}
                isLoading={isSaving}
                onClick={() => void handleSave()}
              >
                Save Schedules
              </Button>
            </div>
          ) : (
            <Button size="sm" variant="outline" onClick={() => startEditing(activeItem)}>
              Manage Schedules
            </Button>
          )
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="grid gap-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <Select
              label="Select Sales Order Line"
              value={activeItem.id}
              disabled={editing}
              onChange={(e) => {
                setSelectedItemId(e.target.value);
                setSectionError(null);
              }}
              options={detail.items.map((item) => ({
                value: item.id,
                label: `Line ${item.lineNumber} — ${item.customerPartNumber} (${item.partName})`,
              }))}
            />
          </div>
          <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs">
            <div className="text-[#5C5F66]">Line Ordered / Fulfilled</div>
            <div className="mt-0.5 font-mono font-bold text-[#1E1F22]">
              {activeItem.orderedQuantity} {activeItem.uom} / {activeItem.fulfilledQuantity}
            </div>
          </div>
          <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs">
            <div className="text-[#5C5F66]">Active Scheduled / Unscheduled</div>
            <div
              className={`mt-0.5 font-mono font-bold ${exceedsOrdered ? 'text-rose-700' : 'text-[#1E1F22]'}`}
            >
              {formatMilliUnitsToQty(activeScheduledMilli)} /{' '}
              {exceedsOrdered
                ? `-${formatMilliUnitsToQty(activeScheduledMilli - orderedMilli)}`
                : formatMilliUnitsToQty(remainingUnscheduledMilli)}
            </div>
          </div>
        </div>

        {sectionError && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {sectionError}
          </div>
        )}

        {displayRows.length === 0 ? (
          <EmptyState
            title="No delivery schedule lots defined for this item"
            description={
              canEditSelectedItem
                ? 'Click Manage Schedules to add requested and committed delivery schedule lots.'
                : 'No delivery schedule lots have been configured for this line item yet.'
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  <th className="px-3 py-2">Lot #</th>
                  <th className="px-3 py-2">Scheduled Qty ({activeItem.uom})</th>
                  <th className="px-3 py-2">Dispatched</th>
                  <th className="px-3 py-2">Requested Date</th>
                  <th className="px-3 py-2">Committed Date</th>
                  <th className="px-3 py-2">Location / Remarks</th>
                  <th className="px-3 py-2">Status</th>
                  {editing && <th className="px-3 py-2 text-right">Action</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {displayRows.map((row, idx) => (
                  <tr key={row.scheduleId ?? `new-${row.scheduleNumber}-${idx}`} className="align-top">
                    <td className="px-3 py-2.5 font-mono text-xs font-semibold">
                      #{row.scheduleNumber}
                    </td>
                    <td className="px-3 py-2.5">
                      {editing ? (
                        <Input
                          aria-label={`Schedule #${row.scheduleNumber} Quantity`}
                          value={row.scheduledQuantity}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, scheduledQuantity: e.target.value } : r,
                              ),
                            )
                          }
                        />
                      ) : (
                        <span className="font-mono font-semibold text-[#1E1F22]">
                          {row.scheduledQuantity}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-2.5 font-mono text-xs text-[#5C5F66]">
                      {row.dispatchedQuantity}
                      {row.isDispatchedLocked && (
                        <div className="mt-1">
                          <Badge tone="gold">Dispatched</Badge>
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {editing ? (
                        <Input
                          type="date"
                          aria-label={`Schedule #${row.scheduleNumber} Requested Date`}
                          value={row.requestedDeliveryDate}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, requestedDeliveryDate: e.target.value } : r,
                              ),
                            )
                          }
                        />
                      ) : (
                        formatSalesOrderDate(row.requestedDeliveryDate)
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {editing ? (
                        <Input
                          type="date"
                          aria-label={`Schedule #${row.scheduleNumber} Committed Date`}
                          value={row.committedDeliveryDate}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx ? { ...r, committedDeliveryDate: e.target.value } : r,
                              ),
                            )
                          }
                        />
                      ) : (
                        formatSalesOrderDate(row.committedDeliveryDate)
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-xs">
                      {editing ? (
                        <div className="space-y-1.5">
                          <Input
                            placeholder="Plant / Dock name"
                            value={row.deliveryLocationName}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, deliveryLocationName: e.target.value } : r,
                                ),
                              )
                            }
                          />
                          <Input
                            placeholder="Schedule remarks"
                            value={row.remarks}
                            onChange={(e) =>
                              setRows((prev) =>
                                prev.map((r, i) =>
                                  i === idx ? { ...r, remarks: e.target.value } : r,
                                ),
                              )
                            }
                          />
                        </div>
                      ) : (
                        <div>
                          <div className="font-medium text-[#1E1F22]">
                            {row.deliveryLocationName || 'Default Customer Shipping'}
                          </div>
                          {row.remarks && <div className="text-[#5C5F66]">{row.remarks}</div>}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2.5">
                      {editing && !row.isDispatchedLocked ? (
                        <Select
                          value={row.status}
                          aria-label={`Schedule #${row.scheduleNumber} Status`}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((r, i) =>
                                i === idx
                                  ? { ...r, status: e.target.value as EditableScheduleStatus }
                                  : r,
                              ),
                            )
                          }
                          options={SALES_ORDER_EDITABLE_SCHEDULE_STATUSES.map((st) => ({
                            value: st,
                            label: st,
                          }))}
                        />
                      ) : (
                        <SalesOrderScheduleStatusBadge status={row.status} />
                      )}
                    </td>
                    {editing && (
                      <td className="px-3 py-2.5 text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={row.isDispatchedLocked}
                          title={
                            row.isDispatchedLocked
                              ? 'Schedule lot with dispatch activity cannot be deleted'
                              : 'Remove schedule lot'
                          }
                          onClick={() =>
                            setRows((prev) => prev.filter((_, rowIdx) => rowIdx !== idx))
                          }
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </Button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Card>
  );
}
