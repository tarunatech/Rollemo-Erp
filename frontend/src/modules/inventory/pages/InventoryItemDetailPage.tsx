import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import { useInventoryItemDetailQuery, useInventoryMutation } from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';

export function InventoryItemDetailPage() {
  const { itemConfigId = '' } = useParams<{ itemConfigId: string }>();
  const user = useAuthStore((s) => s.user);
  const canUpdateItem = hasPermission(user, 'inventory.items.update');
  const canManageUom = hasPermission(user, 'inventory.uom.manage');
  const canViewVal = hasPermission(user, 'inventory.valuation.read');

  const [fromUom, setFromUom] = useState('');
  const [factor, setFactor] = useState('');
  const [editOpen, setEditOpen] = useState(false);
  const [editReorder, setEditReorder] = useState('');
  const [editSafetyStock, setEditSafetyStock] = useState('');
  const [editBin, setEditBin] = useState('');
  const [editFractional, setEditFractional] = useState(false);
  const [editManaged, setEditManaged] = useState(true);
  const [editRequiresQc, setEditRequiresQc] = useState(false);
  const [editActive, setEditActive] = useState(true);

  const { data, isLoading, isError, error, refetch } = useInventoryItemDetailQuery(itemConfigId);
  const updateItemMut = useInventoryMutation((body: Record<string, unknown>) =>
    inventoryService.updateItemConfig(itemConfigId, body),
  );
  const addConv = useInventoryMutation((body: { fromUom: string; toBaseFactor: string }) =>
    inventoryService.createUomConversion(itemConfigId, body),
  );
  const toggleConv = useInventoryMutation(
    (arg: { conversionId: string; isActive: boolean }) =>
      inventoryService.toggleUomConversion(itemConfigId, arg.conversionId, arg.isActive),
  );

  if (isLoading) return <LoadingState label="Loading item workspace..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Item configuration not found"
        message={error?.message ?? 'Failed to fetch inventory item'}
        onRetry={() => void refetch()}
      />
    );
  }

  const { item } = data;

  const handleAddConversion = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await addConv.mutateAsync({ fromUom: fromUom.trim(), toBaseFactor: factor.trim() });
      toast.success('UOM conversion added');
      setFromUom('');
      setFactor('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed adding conversion');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${item.itemCode} — ${item.itemName}`}
        description={`Base UOM: ${item.baseUom} · Key: ${item.itemKey}`}
        breadcrumbs={[
          { label: 'Inventory', to: ROUTES.INVENTORY },
          { label: 'Items', to: ROUTES.INVENTORY_ITEMS },
          { label: item.itemCode },
        ]}
        actions={
          canUpdateItem ? (
            <Button
              variant="secondary"
              onClick={() => {
                setEditReorder(item.reorderPointQty ?? '');
                setEditSafetyStock(item.safetyStockQty ?? '');
                setEditBin(item.defaultStorageBin ?? '');
                setEditFractional(item.allowFractionalQty);
                setEditManaged(item.isInventoryManaged);
                setEditRequiresQc(item.requiresQcOnReceipt);
                setEditActive(item.isActive);
                setEditOpen(true);
              }}
            >
              Edit Item Settings
            </Button>
          ) : null
        }
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-3 lg:grid-cols-6">
          <div><span className="text-[#5C5F66]">Storage Bin:</span> <strong>{item.defaultStorageBin ?? '—'}</strong></div>
          <div><span className="text-[#5C5F66]">Reorder Pt:</span> <strong>{item.reorderPointQty ?? '—'}</strong></div>
          <div><span className="text-[#5C5F66]">Safety Stock:</span> <strong>{item.safetyStockQty ?? '—'}</strong></div>
          <div><span className="text-[#5C5F66]">Expired On-Hand:</span> <strong>{item.expiredOnHandQty} {item.baseUom}</strong></div>
          <div><span className="text-[#5C5F66]">QC on Receipt:</span> <strong>{item.requiresQcOnReceipt ? 'Yes' : 'No'}</strong></div>
          <div><span className="text-[#5C5F66]">Fractional Qty:</span> <strong>{item.allowFractionalQty ? 'Allowed' : 'Integer'}</strong></div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="text-xs text-[#5C5F66]">Available</div>
          <div className="mt-1 text-xl font-bold text-emerald-700">{item.availableQty} {item.baseUom}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[#5C5F66]">Reserved</div>
          <div className="mt-1 text-xl font-bold text-sky-700">{item.reservedQty} {item.baseUom}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[#5C5F66]">Quarantined</div>
          <div className="mt-1 text-xl font-bold text-amber-700">{item.quarantinedQty} {item.baseUom}</div>
        </Card>
        <Card className="p-4">
          <div className="text-xs text-[#5C5F66]">
            {canViewVal ? 'FIFO Valuation (INR)' : 'Physical On-Hand'}
          </div>
          <div className="mt-1 text-xl font-bold text-[#1E1F22]">
            {canViewVal
              ? `₹${Number(item.totalValuationInr ?? '0').toFixed(2)}`
              : `${item.physicalOnHandQty} ${item.baseUom}`}
          </div>
        </Card>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Packaging & Purchasing UOM Conversions">
          {data.conversions.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No item-specific UOM conversions configured (base UOM {item.baseUom} + built-in SI conversions apply).</p>
          ) : (
            <ul className="divide-y divide-[#E5E2DA] text-xs">
              {data.conversions.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <strong>1 {c.fromUom}</strong> = <strong>{c.toBaseFactor} {item.baseUom}</strong>
                    {c.isUsedInReceipts && <span className="ml-2 text-[11px] text-[#5C5F66]">(Locked by receipts)</span>}
                  </div>
                  <div className="flex items-center gap-2">
                    <InventoryStatusBadge status={c.isActive ? 'ACTIVE' : 'CANCELLED'} />
                    {canManageUom && (
                      <Button
                        size="sm"
                        variant="secondary"
                        disabled={toggleConv.isPending}
                        onClick={async () => {
                          try {
                            await toggleConv.mutateAsync({ conversionId: c.id, isActive: !c.isActive });
                            toast.success(`UOM conversion ${c.fromUom} ${c.isActive ? 'disabled' : 'enabled'}`);
                          } catch (err) {
                            toast.error(err instanceof Error ? err.message : 'Failed to toggle UOM conversion');
                          }
                        }}
                      >
                        {c.isActive ? 'Disable' : 'Enable'}
                      </Button>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}

          {canManageUom && (
            <form onSubmit={handleAddConversion} className="mt-4 flex flex-wrap items-end gap-2 border-t border-[#E5E2DA] pt-3">
              <div className="w-32">
                <Input
                  label="From UOM"
                  placeholder="BAR"
                  value={fromUom}
                  onChange={(e) => setFromUom(e.target.value)}
                />
              </div>
              <div className="w-36">
                <Input
                  label={`To ${item.baseUom} Factor`}
                  type="number"
                  step="0.000001"
                  value={factor}
                  onChange={(e) => setFactor(e.target.value)}
                />
              </div>
              <Button type="submit" size="sm" disabled={addConv.isPending}>
                Add Conversion
              </Button>
            </form>
          )}
        </Card>

        <Card title="Lot Register for Item">
          {data.lots.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No lots received for this item yet.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                    <th className="py-1.5">Lot #</th>
                    <th className="py-1.5">Avail</th>
                    <th className="py-1.5">Res</th>
                    <th className="py-1.5">Quar</th>
                    <th className="py-1.5">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {data.lots.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1.5">
                        <Link
                          to={ROUTES.inventoryLotDetail(l.id)}
                          className="font-semibold text-[#004B57] hover:underline"
                        >
                          {l.lotNumber}
                        </Link>
                      </td>
                      <td className="py-1.5">{l.availableQty}</td>
                      <td className="py-1.5">{l.reservedQty}</td>
                      <td className="py-1.5">{l.quarantinedQty}</td>
                      <td className="py-1.5">
                        <InventoryStatusBadge status={l.qualityStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>

      <Card title="FIFO Allocation & Issue Traceability">
        {data.fifoAllocations.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">No FIFO allocations recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-1.5">Issue #</th>
                  <th className="py-1.5">Lot #</th>
                  <th className="py-1.5">Seq</th>
                  <th className="py-1.5">Issued</th>
                  <th className="py-1.5">Returned</th>
                  <th className="py-1.5">Reversed</th>
                  {canViewVal && <th className="py-1.5">Extended Cost (INR)</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {data.fifoAllocations.map((a) => (
                  <tr key={String(a.id)}>
                    <td className="py-1.5 font-semibold">{String(a.issueNumber)}</td>
                    <td className="py-1.5">{String(a.lotNumber)}</td>
                    <td className="py-1.5">#{String(a.fifoSequence)}</td>
                    <td className="py-1.5">{String(a.issuedQty)}</td>
                    <td className="py-1.5">{String(a.returnedQty)}</td>
                    <td className="py-1.5">{String(a.reversedQty)}</td>
                    {canViewVal && (
                      <td className="py-1.5">
                        {a.extendedCostInr ? `₹${Number(a.extendedCostInr).toFixed(2)}` : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Recent Stock Ledger Movements">
        {!data.recentLedger || data.recentLedger.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">No ledger movements recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-1.5">Ledger #</th>
                  <th className="py-1.5">Movement</th>
                  <th className="py-1.5">Bucket</th>
                  <th className="py-1.5">Delta</th>
                  <th className="py-1.5">Source Ref</th>
                  {canViewVal && <th className="py-1.5">Value (INR)</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {data.recentLedger.map((row) => (
                  <tr key={String(row.id)}>
                    <td className="py-1.5 font-semibold">{String(row.ledgerNumber)}</td>
                    <td className="py-1.5"><InventoryStatusBadge status={String(row.movementType)} /></td>
                    <td className="py-1.5">{String(row.bucketAffected)}</td>
                    <td className="py-1.5 font-medium">{String(row.qtyDelta)} {String(row.uom)}</td>
                    <td className="py-1.5">{String(row.sourceReference ?? '—')}</td>
                    {canViewVal && (
                      <td className="py-1.5">
                        {row.extendedCostInr !== null ? `₹${Number(row.extendedCostInr).toFixed(2)}` : '—'}
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      {editOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">Edit Item Settings — {item.itemCode}</h2>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  await updateItemMut.mutateAsync({
                    reorderPointQty: editReorder.trim() || null,
                    safetyStockQty: editSafetyStock.trim() || null,
                    defaultStorageBin: editBin.trim() || null,
                    allowFractionalQty: editFractional,
                    isInventoryManaged: editManaged,
                    requiresQcOnReceipt: editRequiresQc,
                    isActive: editActive,
                  });
                  toast.success('Item settings updated');
                  setEditOpen(false);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Update failed');
                }
              }}
              className="mt-4 space-y-3"
            >
              <div className="grid grid-cols-2 gap-3">
                <Input label="Reorder Point Qty" type="number" step="0.0001" value={editReorder} onChange={(e) => setEditReorder(e.target.value)} />
                <Input label="Safety Stock Qty" type="number" step="0.0001" value={editSafetyStock} onChange={(e) => setEditSafetyStock(e.target.value)} />
              </div>
              <Input label="Default Storage Bin" value={editBin} onChange={(e) => setEditBin(e.target.value)} />
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={editFractional} onChange={(e) => setEditFractional(e.target.checked)} /> Allow fractional</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={editManaged} onChange={(e) => setEditManaged(e.target.checked)} /> Inventory managed</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={editRequiresQc} onChange={(e) => setEditRequiresQc(e.target.checked)} /> Require QC</label>
                <label className="inline-flex items-center gap-2"><input type="checkbox" checked={editActive} onChange={(e) => setEditActive(e.target.checked)} /> Active</label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setEditOpen(false)}>Cancel</Button>
                <Button type="submit" disabled={updateItemMut.isPending}>Save Changes</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
