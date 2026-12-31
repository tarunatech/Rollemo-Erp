import { useState } from 'react';
import { Play, Plus, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { MrpNavTabs } from '../components/MrpNavTabs';
import { useCreateMrpPlanMutation, useMrpLookupsQuery } from '../hooks/useMrp';

interface ManualSupplyRow {
  sourceKey: string;
  sourceReference: string;
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  partId: string;
  rawMaterialSizeId: string;
  qty: string;
  uom: string;
  expectedDate: string;
  status: 'CONFIRMED' | 'EXPECTED' | 'DRAFT' | 'CANCELLED' | 'ON_HOLD';
}

interface ItemMappingRow {
  salesOrderItemId: string;
  partId: string;
}

export function MrpPlanCreatePage() {
  const navigate = useNavigate();
  const { data: lookups, isLoading, isError, error, refetch } = useMrpLookupsQuery(true);
  const createMutation = useCreateMrpPlanMutation();

  const [planName, setPlanName] = useState('');
  const [horizonStartDate, setHorizonStartDate] = useState('');
  const [horizonEndDate, setHorizonEndDate] = useState('');
  const [includeActiveWorkOrders, setIncludeActiveWorkOrders] = useState(true);
  const [includeSafetyStock, setIncludeSafetyStock] = useState(false);
  const [maxBomDepth, setMaxBomDepth] = useState(20);
  const [selectedSalesOrderIds, setSelectedSalesOrderIds] = useState<string[]>([]);
  const [selectedWorkOrderIds, setSelectedWorkOrderIds] = useState<string[]>([]);
  const [itemMappings, setItemMappings] = useState<ItemMappingRow[]>([]);
  const [manualSupplies, setManualSupplies] = useState<ManualSupplyRow[]>([]);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);

  const toggleId = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!planName.trim()) {
      setFormError('Plan name is required.');
      return;
    }
    if (horizonStartDate && horizonEndDate && horizonStartDate > horizonEndDate) {
      setFormError('Horizon start date cannot be after end date.');
      return;
    }

    try {
      const cleanedMappings = itemMappings
        .filter((m) => m.salesOrderItemId.trim() && m.partId)
        .map((m) => ({
          salesOrderItemId: m.salesOrderItemId.trim(),
          partId: m.partId,
        }));

      const cleanedSupplies = manualSupplies
        .filter((s) => s.sourceKey.trim() && s.sourceReference.trim() && s.qty.trim() && s.expectedDate)
        .map((s) => {
          const rm = lookups?.rawMaterialSizes.find((r) => r.sizeId === s.rawMaterialSizeId);
          return {
            sourceKey: s.sourceKey.trim(),
            sourceReference: s.sourceReference.trim(),
            itemKind: s.itemKind,
            partId: s.itemKind === 'PART' ? s.partId : null,
            rawMaterialId: s.itemKind === 'RAW_MATERIAL_SIZE' ? (rm?.rawMaterialId ?? null) : null,
            rawMaterialSizeId: s.itemKind === 'RAW_MATERIAL_SIZE' ? s.rawMaterialSizeId : null,
            qty: s.qty.trim(),
            uom: s.uom.trim().toUpperCase(),
            expectedDate: s.expectedDate,
            status: s.status,
          };
        });

      const result = await createMutation.mutateAsync({
        planName: planName.trim(),
        horizonStartDate: horizonStartDate || null,
        horizonEndDate: horizonEndDate || null,
        includeActiveWorkOrders,
        includeSafetyStock,
        maxBomDepth: Number(maxBomDepth) || 20,
        selectedSalesOrderIds:
          selectedSalesOrderIds.length > 0 ? selectedSalesOrderIds : undefined,
        selectedWorkOrderIds: selectedWorkOrderIds.length > 0 ? selectedWorkOrderIds : undefined,
        itemMappings: cleanedMappings.length > 0 ? cleanedMappings : undefined,
        manualIncomingSupplies: cleanedSupplies.length > 0 ? cleanedSupplies : undefined,
        notes: notes.trim() || null,
      });
      navigate(ROUTES.mrpPlanDetail(result.plan.id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to execute MRP plan.');
    }
  };

  if (isLoading) return <LoadingState label="Loading eligible Sales Orders and Work Orders..." />;
  if (isError || !lookups) {
    return (
      <ErrorState
        title="Unable to load MRP planning inputs"
        message={error?.message ?? 'Failed to fetch Sales Orders and Work Orders.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Run New MRP Plan"
        description="Configure planning horizon and demand scope to compute deterministic material requirements without modifying inventory."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'MRP Planning', to: ROUTES.MRP },
          { label: 'Run New Plan' },
        ]}
      />

      <MrpNavTabs />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        {formError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {formError}
          </div>
        )}

        <Card title="Plan Configuration">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="md:col-span-2">
              <label htmlFor="mrp-plan-name" className="block text-xs font-medium text-[#1E1F22]">
                Plan Name *
              </label>
              <input
                id="mrp-plan-name"
                type="text"
                value={planName}
                onChange={(e) => setPlanName(e.target.value)}
                placeholder="e.g. January 2027 Production Material Plan"
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
                required
              />
            </div>

            <div>
              <label htmlFor="mrp-horizon-start" className="block text-xs font-medium text-[#1E1F22]">
                Horizon Start Date
              </label>
              <input
                id="mrp-horizon-start"
                type="date"
                value={horizonStartDate}
                onChange={(e) => setHorizonStartDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="mrp-horizon-end" className="block text-xs font-medium text-[#1E1F22]">
                Horizon End Date
              </label>
              <input
                id="mrp-horizon-end"
                type="date"
                value={horizonEndDate}
                onChange={(e) => setHorizonEndDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="mrp-max-depth" className="block text-xs font-medium text-[#1E1F22]">
                Max BOM Explosion Depth
              </label>
              <input
                id="mrp-max-depth"
                type="number"
                min={1}
                max={30}
                value={maxBomDepth}
                onChange={(e) => setMaxBomDepth(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
              />
            </div>

            <div className="flex flex-col justify-center gap-2 pt-4">
              <label className="flex items-center gap-2 text-xs text-[#1E1F22]">
                <input
                  type="checkbox"
                  checked={includeActiveWorkOrders}
                  onChange={(e) => setIncludeActiveWorkOrders(e.target.checked)}
                  className="rounded border-[#E5E2DA]"
                />
                Include active Work Orders (prevents double-counting with linked Sales Orders)
              </label>
              <label className="flex items-center gap-2 text-xs text-[#1E1F22]">
                <input
                  type="checkbox"
                  checked={includeSafetyStock}
                  onChange={(e) => setIncludeSafetyStock(e.target.checked)}
                  className="rounded border-[#E5E2DA]"
                />
                Include Inventory Safety Stock in recommended procurement quantities
              </label>
            </div>

            <div className="md:col-span-2">
              <label htmlFor="mrp-notes" className="block text-xs font-medium text-[#1E1F22]">
                Planning Notes
              </label>
              <textarea
                id="mrp-notes"
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Optional planning assumptions or scope notes..."
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
              />
            </div>
          </div>
        </Card>

        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title="Eligible Firm Sales Orders (Optional filter)">
            <p className="mb-2 text-xs text-[#5C5F66]">
              Leave unchecked to include all CONFIRMED and PARTIALLY_COMPLETED Sales Orders within
              the horizon.
            </p>
            {lookups.eligibleSalesOrders.length === 0 ? (
              <p className="text-xs text-[#5C5F66]">No eligible confirmed Sales Orders found.</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {lookups.eligibleSalesOrders.map((so) => (
                  <label
                    key={so.id}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-[#E5E2DA] px-3 py-2 text-xs hover:bg-[#FAF9F5]"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedSalesOrderIds.includes(so.id)}
                        onChange={() =>
                          toggleId(selectedSalesOrderIds, so.id, setSelectedSalesOrderIds)
                        }
                      />
                      <span className="font-semibold text-[#1E1F22]">{so.salesOrderNumber}</span>
                      <span className="text-[#5C5F66]">{so.customerNameSnapshot}</span>
                    </span>
                    <span className="text-[#5C5F66]">
                      {so.committedDeliveryDate ?? so.requestedDeliveryDate ?? 'No date'}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Card>

          <Card title="Active Work Orders (Optional filter)">
            <p className="mb-2 text-xs text-[#5C5F66]">
              Leave unchecked to include all active Work Orders (DRAFT, RELEASED, IN_PROGRESS,
              ON_HOLD) when Work Orders are enabled.
            </p>
            {lookups.activeWorkOrders.length === 0 ? (
              <p className="text-xs text-[#5C5F66]">No active Work Orders found.</p>
            ) : (
              <div className="max-h-60 space-y-2 overflow-y-auto pr-1">
                {lookups.activeWorkOrders.map((wo) => (
                  <label
                    key={wo.id}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-[#E5E2DA] px-3 py-2 text-xs hover:bg-[#FAF9F5]"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedWorkOrderIds.includes(wo.id)}
                        onChange={() =>
                          toggleId(selectedWorkOrderIds, wo.id, setSelectedWorkOrderIds)
                        }
                      />
                      <span className="font-semibold text-[#1E1F22]">{wo.workOrderNumber}</span>
                      <span className="text-[#5C5F66]">{wo.partNumberSnapshot}</span>
                    </span>
                    <span className="text-[#5C5F66]">
                      Qty: {wo.plannedQty} ({wo.status})
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card
          title="Expected Incoming Supplies (Optional Manual Supply)"
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setManualSupplies((prev) => [
                  ...prev,
                  {
                    sourceKey: '',
                    sourceReference: '',
                    itemKind: 'RAW_MATERIAL_SIZE',
                    partId: '',
                    rawMaterialSizeId: '',
                    qty: '',
                    uom: 'KG',
                    expectedDate: '',
                    status: 'CONFIRMED',
                  },
                ])
              }
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add Incoming Supply
            </Button>
          }
        >
          {manualSupplies.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">
              Optional plan-scoped expected receipts (CONFIRMED/EXPECTED count as eligible supply;
              DRAFT/CANCELLED/ON_HOLD are excluded transparently).
            </p>
          ) : (
            <div className="space-y-2">
              {manualSupplies.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-md border border-[#E5E2DA] p-2 md:grid-cols-7"
                >
                  <input
                    type="text"
                    placeholder="Source key"
                    aria-label={`Incoming supply source key ${idx + 1}`}
                    value={row.sourceKey}
                    onChange={(e) =>
                      setManualSupplies((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, sourceKey: e.target.value } : r)),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="PO / Ref"
                    aria-label={`Incoming supply reference ${idx + 1}`}
                    value={row.sourceReference}
                    onChange={(e) =>
                      setManualSupplies((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, sourceReference: e.target.value } : r,
                        ),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  />
                  <select
                    aria-label={`Incoming supply item kind ${idx + 1}`}
                    value={row.itemKind}
                    onChange={(e) =>
                      setManualSupplies((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? { ...r, itemKind: e.target.value as 'PART' | 'RAW_MATERIAL_SIZE' }
                            : r,
                        ),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  >
                    <option value="RAW_MATERIAL_SIZE">Raw Material Size</option>
                    <option value="PART">Part</option>
                  </select>
                  {row.itemKind === 'PART' ? (
                    <select
                      aria-label={`Incoming supply part ${idx + 1}`}
                      value={row.partId}
                      onChange={(e) =>
                        setManualSupplies((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, partId: e.target.value } : r)),
                        )
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                    >
                      <option value="">Select part...</option>
                      {lookups.parts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.partNumber}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      aria-label={`Incoming supply material ${idx + 1}`}
                      value={row.rawMaterialSizeId}
                      onChange={(e) =>
                        setManualSupplies((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, rawMaterialSizeId: e.target.value } : r,
                          ),
                        )
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                    >
                      <option value="">Select material...</option>
                      {lookups.rawMaterialSizes.map((rm) => (
                        <option key={rm.sizeId} value={rm.sizeId}>
                          {rm.materialGrade} — {rm.sizeLabel}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    placeholder="Qty"
                    aria-label={`Incoming supply quantity ${idx + 1}`}
                    value={row.qty}
                    onChange={(e) =>
                      setManualSupplies((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, qty: e.target.value } : r)),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  />
                  <input
                    type="date"
                    aria-label={`Incoming supply date ${idx + 1}`}
                    value={row.expectedDate}
                    onChange={(e) =>
                      setManualSupplies((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, expectedDate: e.target.value } : r,
                        ),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  />
                  <div className="flex items-center gap-1">
                    <select
                      aria-label={`Incoming supply status ${idx + 1}`}
                      value={row.status}
                      onChange={(e) =>
                        setManualSupplies((prev) =>
                          prev.map((r, i) =>
                            i === idx
                              ? { ...r, status: e.target.value as ManualSupplyRow['status'] }
                              : r,
                          ),
                        )
                      }
                      className="w-full rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                    >
                      <option value="CONFIRMED">Confirmed</option>
                      <option value="EXPECTED">Expected</option>
                      <option value="DRAFT">Draft</option>
                      <option value="ON_HOLD">On Hold</option>
                      <option value="CANCELLED">Cancelled</option>
                    </select>
                    <button
                      type="button"
                      aria-label={`Remove incoming supply ${idx + 1}`}
                      onClick={() => setManualSupplies((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-red-600 hover:text-red-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title="Explicit Sales Order Item → Part Mappings (Optional)"
          actions={
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() =>
                setItemMappings((prev) => [...prev, { salesOrderItemId: '', partId: '' }])
              }
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add Mapping
            </Button>
          }
        >
          {itemMappings.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">
              Provide explicit mappings when a Sales Order line uses a customer part number that
              does not exactly match an internal Item Master part number.
            </p>
          ) : (
            <div className="space-y-2">
              {itemMappings.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-md border border-[#E5E2DA] p-2 md:grid-cols-3"
                >
                  <input
                    type="text"
                    placeholder="Sales Order Item UUID"
                    aria-label={`Mapping SO item ID ${idx + 1}`}
                    value={row.salesOrderItemId}
                    onChange={(e) =>
                      setItemMappings((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, salesOrderItemId: e.target.value } : r,
                        ),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  />
                  <select
                    aria-label={`Mapping part ${idx + 1}`}
                    value={row.partId}
                    onChange={(e) =>
                      setItemMappings((prev) =>
                        prev.map((r, i) => (i === idx ? { ...r, partId: e.target.value } : r)),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  >
                    <option value="">Select internal part...</option>
                    {lookups.parts.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.partNumber} — {p.partDescription}
                      </option>
                    ))}
                  </select>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      aria-label={`Remove mapping ${idx + 1}`}
                      onClick={() => setItemMappings((prev) => prev.filter((_, i) => i !== idx))}
                      className="p-1 text-red-600 hover:text-red-800"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate(ROUTES.MRP_PLANS)}
          >
            Cancel
          </Button>
          <Button type="submit" variant="primary" disabled={createMutation.isPending}>
            <Play className="mr-1.5 h-4 w-4" />
            {createMutation.isPending ? 'Running MRP Engine...' : 'Execute MRP Plan'}
          </Button>
        </div>
      </form>
    </div>
  );
}
