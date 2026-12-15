import { Edit2, Save, X } from 'lucide-react';
import { useState } from 'react';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import { isValidPositiveQuantityString, toQuantityMilliUnits } from '../schemas/salesOrder.schema';
import type {
  SalesOrderDetailRecord,
  UpdateDraftSalesOrderPayload,
} from '../types/salesOrders.types';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import { formatSalesOrderDate, formatSalesOrderMoney } from '../utils/salesOrderFormat';

interface SalesOrderItemsSectionProps {
  detail: SalesOrderDetailRecord;
  isDraft: boolean;
  canUpdate: boolean;
  isSaving: boolean;
  onUpdateDraft: (payload: UpdateDraftSalesOrderPayload) => Promise<void>;
}

interface EditableItemState {
  orderedQuantity: string;
  deliveryCommitmentDate: string;
  deliveryCommitmentRef: string;
  commercialNotes: string;
}

export function SalesOrderItemsSection({
  detail,
  isDraft,
  canUpdate,
  isSaving,
  onUpdateDraft,
}: SalesOrderItemsSectionProps) {
  const [editing, setEditing] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [draftItems, setDraftItems] = useState<Record<string, EditableItemState>>({});

  const currency = detail.header.currencyCode;

  const beginEdit = () => {
    const initial: Record<string, EditableItemState> = {};
    for (const item of detail.items) {
      initial[item.id] = {
        orderedQuantity: item.orderedQuantity,
        deliveryCommitmentDate: item.deliveryCommitmentDate ?? '',
        deliveryCommitmentRef: item.deliveryCommitmentRef ?? '',
        commercialNotes: item.commercialNotes ?? '',
      };
    }
    setDraftItems(initial);
    setFormError(null);
    setEditing(true);
  };

  const handleSave = async () => {
    setFormError(null);
    const itemsPayload: NonNullable<UpdateDraftSalesOrderPayload['items']> = [];

    for (const item of detail.items) {
      const row = draftItems[item.id];
      if (!row) continue;

      if (!isValidPositiveQuantityString(row.orderedQuantity)) {
        setFormError(
          `Line ${item.lineNumber} (${item.customerPartNumber}): ordered quantity must be a positive decimal with up to 3 decimal places.`,
        );
        return;
      }

      const orderedMilli = toQuantityMilliUnits(row.orderedQuantity);
      const sourceMilli = toQuantityMilliUnits(item.sourceQuotationQty);
      if (orderedMilli !== null && sourceMilli !== null && orderedMilli > sourceMilli) {
        setFormError(
          `Line ${item.lineNumber} (${item.customerPartNumber}): ordered quantity (${row.orderedQuantity}) exceeds source quotation quantity (${item.sourceQuotationQty}).`,
        );
        return;
      }

      itemsPayload.push({
        salesOrderItemId: item.id,
        orderedQuantity: row.orderedQuantity.trim(),
        deliveryCommitmentDate: row.deliveryCommitmentDate.trim() || null,
        deliveryCommitmentRef: row.deliveryCommitmentRef.trim() || null,
        commercialNotes: row.commercialNotes.trim() || null,
      });
    }

    try {
      await onUpdateDraft({ items: itemsPayload });
      setEditing(false);
    } catch (err) {
      setFormError(getSafeSalesOrderErrorMessage(err, 'Failed to save draft order item changes.'));
    }
  };

  return (
    <Card
      title={`Order Line Items & Frozen Charges (${detail.items.length})`}
      subtitle="Commercial prices and taxes remain locked to the accepted quotation snapshot. Draft lines may adjust ordered quantities within remaining quotation limits."
      actions={
        isDraft && canUpdate ? (
          editing ? (
            <div className="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                leftIcon={<X className="h-3.5 w-3.5" />}
                disabled={isSaving}
                onClick={() => {
                  setEditing(false);
                  setFormError(null);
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
                Save Draft Quantities
              </Button>
            </div>
          ) : (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Edit2 className="h-3.5 w-3.5" />}
              onClick={beginEdit}
            >
              Edit Draft Lines
            </Button>
          )
        ) : !isDraft ? (
          <Badge tone="neutral">Commercial Lines Locked ({detail.header.status})</Badge>
        ) : undefined
      }
    >
      {formError && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {formError}
        </div>
      )}

      {detail.items.length === 0 ? (
        <EmptyState
          title="No order items present"
          description="This sales order does not contain any converted quotation line items."
        />
      ) : (
        <div className="space-y-4">
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  <th className="px-3 py-2">#</th>
                  <th className="px-3 py-2">Part & Engineering Source</th>
                  <th className="px-3 py-2">Quoted / Ordered / Fulfilled</th>
                  <th className="px-3 py-2">Unit Price</th>
                  <th className="px-3 py-2">GST</th>
                  <th className="px-3 py-2">Commitment</th>
                  <th className="px-3 py-2 text-right">Line Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {detail.items.map((item) => {
                  const rowState = draftItems[item.id];
                  return (
                    <tr key={item.id} className="align-top">
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-[#5C5F66]">
                        {item.lineNumber}
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-xs font-bold text-[#1E1F22]">
                          {item.customerPartNumber}
                        </div>
                        <div className="font-medium text-[#1E1F22]">{item.partName}</div>
                        {item.frozenDescription && (
                          <div className="mt-0.5 text-xs text-[#5C5F66]">
                            {item.frozenDescription}
                          </div>
                        )}
                        <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-[#5C5F66]">
                          <Badge tone="neutral">{item.dfmNumber}</Badge>
                          <Badge tone="neutral">
                            {item.sourceCostingNumber} v{item.sourceCostingVersion}
                          </Badge>
                          {item.drawingReference && (
                            <span>
                              Drg: {item.drawingReference}
                              {item.drawingRevisionCode ? ` (${item.drawingRevisionCode})` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div>
                          Quoted:{' '}
                          <span className="font-mono font-semibold text-[#1E1F22]">
                            {item.sourceQuotationQty} {item.uom}
                          </span>
                        </div>
                        {editing && rowState ? (
                          <div className="mt-1.5 w-32">
                            <Input
                              label="Ordered Qty"
                              aria-label={`Ordered Qty Line ${item.lineNumber}`}
                              value={rowState.orderedQuantity}
                              onChange={(e) =>
                                setDraftItems((prev) => ({
                                  ...prev,
                                  [item.id]: { ...rowState, orderedQuantity: e.target.value },
                                }))
                              }
                            />
                          </div>
                        ) : (
                          <div className="mt-0.5">
                            Ordered:{' '}
                            <span className="font-mono font-bold text-[#1E1F22]">
                              {item.orderedQuantity} {item.uom}
                            </span>
                          </div>
                        )}
                        <div className="mt-0.5 text-[#5C5F66]">
                          Fulfilled:{' '}
                          <span className="font-mono">
                            {item.fulfilledQuantity} {item.uom}
                          </span>
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="font-mono font-semibold text-[#1E1F22]">
                          {formatSalesOrderMoney(item.unitSellingPrice, currency)}
                        </div>
                        <div className="text-[#5C5F66]">Disc: {item.lineDiscountPct}%</div>
                        {Number(item.allocatedHeaderDiscount) > 0 && (
                          <div className="text-[#5C5F66]">
                            Hdr Disc: {formatSalesOrderMoney(item.allocatedHeaderDiscount, currency)}
                          </div>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="font-mono text-[#1E1F22]">
                          {item.hsnSacCode || '—'} • {item.gstRatePct}%
                        </div>
                        <div className="text-[#5C5F66]">{item.taxTreatment}</div>
                        <div className="font-mono text-[#5C5F66]">
                          Tax: {formatSalesOrderMoney(item.taxAmount, currency)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        {editing && rowState ? (
                          <div className="space-y-1.5">
                            <Input
                              type="date"
                              label="Commit Date"
                              value={rowState.deliveryCommitmentDate}
                              onChange={(e) =>
                                setDraftItems((prev) => ({
                                  ...prev,
                                  [item.id]: {
                                    ...rowState,
                                    deliveryCommitmentDate: e.target.value,
                                  },
                                }))
                              }
                            />
                            <Input
                              label="Commit Ref"
                              placeholder="Ref / Lot"
                              value={rowState.deliveryCommitmentRef}
                              onChange={(e) =>
                                setDraftItems((prev) => ({
                                  ...prev,
                                  [item.id]: {
                                    ...rowState,
                                    deliveryCommitmentRef: e.target.value,
                                  },
                                }))
                              }
                            />
                            <Input
                              label="Notes"
                              value={rowState.commercialNotes}
                              onChange={(e) =>
                                setDraftItems((prev) => ({
                                  ...prev,
                                  [item.id]: { ...rowState, commercialNotes: e.target.value },
                                }))
                              }
                            />
                          </div>
                        ) : (
                          <>
                            <div className="text-[#1E1F22]">
                              {formatSalesOrderDate(item.deliveryCommitmentDate)}
                            </div>
                            {item.deliveryCommitmentRef && (
                              <div className="font-mono text-[#5C5F66]">
                                {item.deliveryCommitmentRef}
                              </div>
                            )}
                            {item.commercialNotes && (
                              <div className="mt-0.5 text-[#5C5F66]">{item.commercialNotes}</div>
                            )}
                          </>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-right font-mono text-xs font-bold text-[#1E1F22]">
                        <div>{formatSalesOrderMoney(item.lineTotal, currency)}</div>
                        <div className="mt-0.5 font-normal text-[#5C5F66]">
                          Taxable: {item.taxableAmount}
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {detail.items.some((item) => item.charges.length > 0) && (
            <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
              <h4 className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Included One-Time Tooling & NRE Charges
              </h4>
              <div className="mt-2 space-y-2">
                {detail.items.map((item) =>
                  item.charges.map((charge) => (
                    <div
                      key={charge.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-white px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-mono font-semibold text-[#1E1F22]">
                          Line {item.lineNumber} ({item.customerPartNumber})
                        </span>{' '}
                        • <Badge tone="gold">{charge.chargeCategory}</Badge>{' '}
                        <span className="font-medium text-[#1E1F22]">{charge.description}</span>
                        <span className="ml-2 text-[#5C5F66]">
                          HSN/SAC {charge.hsnSacCode || '—'} • GST {charge.gstRatePct}%
                        </span>
                      </div>
                      <div className="font-mono font-semibold text-[#1E1F22]">
                        {formatSalesOrderMoney(charge.chargeTotal, currency)} (Base: {charge.amount})
                      </div>
                    </div>
                  )),
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </Card>
  );
}
