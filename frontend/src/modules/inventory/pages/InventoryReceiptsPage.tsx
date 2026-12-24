import { Plus, RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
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
  useInventoryItemsQuery,
  useInventoryLookupsQuery,
  useInventoryMutation,
  useInventoryReceiptsQuery,
} from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';

export function InventoryReceiptsPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'inventory.receipts.create');
  const canReverse = hasPermission(user, 'inventory.receipts.reverse');
  const canViewVal = hasPermission(user, 'inventory.valuation.read');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [reverseTarget, setReverseTarget] = useState<{
    receiptId: string;
    receiptNumber: string;
    lineId: string;
    lotNumber: string;
    maxQty: string;
  } | null>(null);
  const [reverseQty, setReverseQty] = useState('');
  const [reverseReason, setReverseReason] = useState('');

  // Form state
  const [receiptType, setReceiptType] = useState('MANUAL_RECEIPT');
  const [vendorId, setVendorId] = useState('');
  const [workOrderId, setWorkOrderId] = useState('');
  const [sourceReference, setSourceReference] = useState('');
  const [itemConfigId, setItemConfigId] = useState('');
  const [stockStage, setStockStage] = useState('RAW_MATERIAL');
  const [enteredUom, setEnteredUom] = useState('');
  const [enteredQty, setEnteredQty] = useState('1');
  const [unitCostInr, setUnitCostInr] = useState('0');
  const [requiresQc, setRequiresQc] = useState(false);
  const [heatNumber, setHeatNumber] = useState('');
  const [supplierBatchNumber, setSupplierBatchNumber] = useState('');
  const [storageBinRef, setStorageBinRef] = useState('');
  const [millCertificateDocId, setMillCertificateDocId] = useState('');
  const [expiryDate, setExpiryDate] = useState('');
  const [qcEligibilityId, setQcEligibilityId] = useState('');
  const [notes, setNotes] = useState('');

  const { data, isLoading, isError, error, refetch } = useInventoryReceiptsQuery({
    page,
    limit: 25,
    search: search || undefined,
    status: statusFilter || undefined,
  });
  const itemsQuery = useInventoryItemsQuery({ page: 1, limit: 100 });
  const lookupsQuery = useInventoryLookupsQuery();

  const createMut = useInventoryMutation((body: Record<string, unknown>) =>
    inventoryService.createReceipt(body),
  );
  const revMut = useInventoryMutation(
    (arg: { id: string; body: Record<string, unknown> }) =>
      inventoryService.reverseReceipt(arg.id, arg.body),
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await createMut.mutateAsync({
        receiptType,
        vendorId: vendorId || null,
        workOrderId: workOrderId || null,
        sourceReference: sourceReference.trim() || null,
        notes: notes.trim() || null,
        lines: [
          {
            itemConfigId,
            stockStage,
            enteredUom: enteredUom.trim() || undefined,
            enteredQty,
            ...(canViewVal ? { unitCostInr: unitCostInr || '0' } : {}),
            requiresQc,
            supplierBatchNumber: supplierBatchNumber.trim() || null,
            storageBinRef: storageBinRef.trim() || null,
            millCertificateDocId: millCertificateDocId || null,
            heatNumber: heatNumber.trim() || null,
            expiryDate: expiryDate || null,
            qcEligibilityId: qcEligibilityId || null,
          },
        ],
      });
      toast.success('Inventory receipt & FIFO lot created');
      setCreateOpen(false);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Receipt posting failed');
    }
  };

  const handleReverse = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reverseTarget) return;
    try {
      await revMut.mutateAsync({
        id: reverseTarget.receiptId,
        body: {
          reason: reverseReason.trim(),
          lines: [{ receiptLineId: reverseTarget.lineId, reverseQty }],
        },
      });
      toast.success(`Reversed receipt ${reverseTarget.receiptNumber}`);
      setReverseTarget(null);
      setReverseQty('');
      setReverseReason('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Receipt reversal failed');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Receipts & Lot Intake (IRN / IRR)"
        description="Post opening balances, vendor GRNs, subcontract returns, and QC-certified finished goods into FIFO lots."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Receipts' }]}
        actions={
          canCreate ? (
            <Button onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Post Receipt (IRN)
            </Button>
          ) : null
        }
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="sm:col-span-2">
            <Input
              label="Search Receipts"
              placeholder="Receipt #, source reference, vendor..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            label="Receipt Status"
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

      {isLoading && <LoadingState label="Loading inventory receipts..." />}
      {isError && (
        <ErrorState
          title="Unable to load receipts"
          message={error?.message ?? 'Failed to fetch receipts'}
          onRetry={() => void refetch()}
        />
      )}
      {data && data.data.length === 0 && (
        <EmptyState title="No receipts posted" description="Post an opening balance or GRN receipt to create FIFO lots." />
      )}

      {data && data.data.length > 0 && (
        <div className="space-y-4">
          {data.data.map((rcpt) => {
            const lines = (rcpt.lines as Array<Record<string, unknown>>) ?? [];
            return (
              <Card key={String(rcpt.id)} className="p-4">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E5E2DA] pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-[#1E1F22]">{String(rcpt.receiptNumber)}</span>
                      <InventoryStatusBadge status={String(rcpt.receiptType)} />
                      <InventoryStatusBadge status={String(rcpt.status)} />
                    </div>
                    <div className="mt-1 text-xs text-[#5C5F66]">
                      Received: {String(rcpt.receivedAt).slice(0, 10)}
                      {rcpt.vendorName ? ` • Vendor: ${String(rcpt.vendorName)}` : ''}
                      {rcpt.workOrderNumber ? ` • WO: ${String(rcpt.workOrderNumber)}` : ''}
                      {rcpt.sourceReference ? ` • Ref: ${String(rcpt.sourceReference)}` : ''}
                    </div>
                  </div>
                </div>

                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                        <th className="py-1.5">Line / Item</th>
                        <th className="py-1.5">Lot #</th>
                        <th className="py-1.5">Entered -&gt; Base</th>
                        <th className="py-1.5">Reversed</th>
                        {canViewVal && <th className="py-1.5">Unit / Ext Cost</th>}
                        <th className="py-1.5">Lot Status</th>
                        {canReverse && <th className="py-1.5 text-right">Action</th>}
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DA]">
                      {lines.map((ln) => {
                        const remRev = Number(ln.remainingReversibleQty ?? 0);
                        return (
                          <tr key={String(ln.id)}>
                            <td className="py-1.5">
                              #{String(ln.lineNumber)} · <strong>{String(ln.itemCode)}</strong>
                            </td>
                            <td className="py-1.5">
                              <Link
                                to={ROUTES.inventoryLotDetail(String(ln.lotId))}
                                className="font-semibold text-[#004B57] hover:underline"
                              >
                                {String(ln.lotNumber)}
                              </Link>
                            </td>
                            <td className="py-1.5">
                              {String(ln.enteredQty)} {String(ln.enteredUom)} -&gt;{' '}
                              <strong>{String(ln.baseQty)} {String(ln.baseUom)}</strong>
                            </td>
                            <td className="py-1.5">{String(ln.reversedQty)}</td>
                            {canViewVal && (
                              <td className="py-1.5">
                                ₹{Number(ln.unitCostInr ?? 0).toFixed(2)} (Tot ₹{Number(ln.extendedCostInr ?? 0).toFixed(2)})
                              </td>
                            )}
                            <td className="py-1.5">
                              <InventoryStatusBadge status={String(ln.lotQualityStatus)} />
                            </td>
                            {canReverse && (
                              <td className="py-1.5 text-right">
                                {remRev > 0 && (
                                  <Button
                                    size="sm"
                                    variant="secondary"
                                    onClick={() => {
                                      setReverseTarget({
                                        receiptId: String(rcpt.id),
                                        receiptNumber: String(rcpt.receiptNumber),
                                        lineId: String(ln.id),
                                        lotNumber: String(ln.lotNumber),
                                        maxQty: String(ln.remainingReversibleQty),
                                      });
                                      setReverseQty(String(ln.remainingReversibleQty));
                                    }}
                                  >
                                    <RotateCcw className="h-3.5 w-3.5" />
                                    Reverse
                                  </Button>
                                )}
                              </td>
                            )}
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>

                {Array.isArray(rcpt.reversals) && rcpt.reversals.length > 0 && (
                  <div className="mt-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-2.5 text-[11px] text-[#5C5F66]">
                    <strong className="text-[#1E1F22]">Receipt Reversals:</strong>{' '}
                    {(rcpt.reversals as Array<Record<string, unknown>>)
                      .map(
                        (rv) =>
                          `${String(rv.reversalNumber)} (-${String(rv.totalReversedQty)}): ${String(rv.reason)}`,
                      )
                      .join(' · ')}
                  </div>
                )}
              </Card>
            );
          })}

          {data.meta.totalPages > 1 && (
            <div className="flex items-center justify-between text-xs text-[#5C5F66]">
              <span>
                Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} receipts)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={page >= data.meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}

      {createOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">Post Inventory Receipt & Create FIFO Lot</h2>
            <form onSubmit={handleCreate} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <Select
                label="Receipt Type"
                value={receiptType}
                onChange={(e) => setReceiptType(e.target.value)}
                options={[
                  { value: 'OPENING_BALANCE', label: 'Opening Balance' },
                  { value: 'MANUAL_RECEIPT', label: 'Manual Receipt' },
                  { value: 'PURCHASE_GRN_REF', label: 'Purchase GRN Reference' },
                  { value: 'PRODUCTION_FG_RECEIPT', label: 'Production FG Receipt' },
                  { value: 'SUBCONTRACT_RETURN_REF', label: 'Subcontract Return' },
                ]}
              />
              <Select
                label="Item Configuration *"
                value={itemConfigId}
                onChange={(e) => setItemConfigId(e.target.value)}
                options={[
                  { value: '', label: 'Select configured item...' },
                  ...(itemsQuery.data?.data ?? []).map((i) => ({
                    value: i.id,
                    label: `${i.itemCode} — ${i.itemName} (${i.baseUom})`,
                  })),
                ]}
              />
              <Select
                label="Stock Stage"
                value={stockStage}
                onChange={(e) => setStockStage(e.target.value)}
                options={[
                  { value: 'RAW_MATERIAL', label: 'Raw Material' },
                  { value: 'BOUGHT_OUT', label: 'Bought Out' },
                  { value: 'WIP_COMPONENT', label: 'WIP Component' },
                  { value: 'FINISHED_GOOD', label: 'Finished Good' },
                  { value: 'TOOLING_SPARE', label: 'Tooling Spare' },
                ]}
              />
              <Select
                label="Vendor (Optional)"
                value={vendorId}
                onChange={(e) => setVendorId(e.target.value)}
                options={[
                  { value: '', label: 'None / Internal' },
                  ...(lookupsQuery.data?.vendors ?? []).map((v) => ({
                    value: v.id,
                    label: `${v.vendorCode} — ${v.vendorName}`,
                  })),
                ]}
              />
              <Select
                label="Work Order (for FG Receipt)"
                value={workOrderId}
                onChange={(e) => setWorkOrderId(e.target.value)}
                options={[
                  { value: '', label: 'None' },
                  ...(lookupsQuery.data?.workOrders ?? []).map((w) => ({
                    value: w.id,
                    label: `${w.workOrderNumber} — ${w.partNumberSnapshot}`,
                  })),
                ]}
              />
              <Select
                label="QC Finished Goods Eligibility"
                value={qcEligibilityId}
                onChange={(e) => {
                  const id = e.target.value;
                  setQcEligibilityId(id);
                  const found = lookupsQuery.data?.fgEligibilities.find((f) => f.id === id);
                  if (found?.workOrderId) setWorkOrderId(found.workOrderId);
                }}
                options={[
                  { value: '', label: 'None' },
                  ...(lookupsQuery.data?.fgEligibilities ?? []).map((f) => ({
                    value: f.id,
                    label: `${f.workOrderNumber} (Eligible ${f.eligibleQty})`,
                  })),
                ]}
              />
              <Input
                label="Entered Quantity *"
                type="number"
                step="0.0001"
                value={enteredQty}
                onChange={(e) => setEnteredQty(e.target.value)}
              />
              <Input
                label="Entered UOM (blank = Base UOM)"
                placeholder="e.g. BAR, KG, NOS"
                value={enteredUom}
                onChange={(e) => setEnteredUom(e.target.value)}
              />
              {canViewVal && (
                <Input
                  label="Unit Cost (INR)"
                  type="number"
                  step="0.0001"
                  value={unitCostInr}
                  onChange={(e) => setUnitCostInr(e.target.value)}
                />
              )}
              <Input
                label="Source Reference (GRN / Challan)"
                value={sourceReference}
                onChange={(e) => setSourceReference(e.target.value)}
              />
              <Input
                label="Heat / Melt #"
                value={heatNumber}
                onChange={(e) => setHeatNumber(e.target.value)}
              />
              <Input
                label="Supplier Batch #"
                value={supplierBatchNumber}
                onChange={(e) => setSupplierBatchNumber(e.target.value)}
              />
              <Input
                label="Storage Bin"
                value={storageBinRef}
                onChange={(e) => setStorageBinRef(e.target.value)}
              />
              <Select
                label="Mill / Test Certificate Document"
                value={millCertificateDocId}
                onChange={(e) => setMillCertificateDocId(e.target.value)}
                options={[
                  { value: '', label: 'None' },
                  ...(lookupsQuery.data?.documents ?? []).map((d) => ({
                    value: d.id,
                    label: d.originalFilename,
                  })),
                ]}
              />
              <Input
                label="Expiry Date"
                type="date"
                value={expiryDate}
                onChange={(e) => setExpiryDate(e.target.value)}
              />
              <div className="sm:col-span-2">
                <Input label="Notes" value={notes} onChange={(e) => setNotes(e.target.value)} />
              </div>
              <label className="sm:col-span-2 inline-flex items-center gap-2 text-xs">
                <input
                  type="checkbox"
                  checked={requiresQc}
                  onChange={(e) => setRequiresQc(e.target.checked)}
                />
                Route incoming lot to Pending QC quarantine
              </label>

              <div className="sm:col-span-2 flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setCreateOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMut.isPending}>
                  Post Receipt
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {reverseTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Reverse Receipt Line — Lot {reverseTarget.lotNumber}
            </h2>
            <p className="mt-1 text-xs text-[#5C5F66]">
              Max reversible quantity: {reverseTarget.maxQty}
            </p>
            <form onSubmit={handleReverse} className="mt-4 space-y-3">
              <Input
                label="Reverse Quantity *"
                type="number"
                step="0.0001"
                value={reverseQty}
                onChange={(e) => setReverseQty(e.target.value)}
              />
              <Input
                label="Reversal Reason *"
                placeholder="Reason (min 3 characters)..."
                value={reverseReason}
                onChange={(e) => setReverseReason(e.target.value)}
              />
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setReverseTarget(null)}>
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
