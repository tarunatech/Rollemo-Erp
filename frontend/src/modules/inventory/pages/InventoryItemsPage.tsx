import { Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import {
  useInventoryItemsQuery,
  useInventoryLookupsQuery,
  useInventoryMutation,
} from '../hooks/useInventory';
import { inventoryService } from '../services/inventory.service';
import type { InventoryItemConfig } from '../types/inventory.types';

export function InventoryItemsPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'inventory.items.create');
  const canUpdate = hasPermission(user, 'inventory.items.update');
  const canViewValuation = hasPermission(user, 'inventory.valuation.read');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [itemKind, setItemKind] = useState<string>('');
  const [isActiveFilter, setIsActiveFilter] = useState<string>('');
  const [lowStockOnly, setLowStockOnly] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<InventoryItemConfig | null>(null);

  const [formKind, setFormKind] = useState<'PART' | 'RAW_MATERIAL_SIZE'>('PART');
  const [formPartId, setFormPartId] = useState('');
  const [formRmPair, setFormRmPair] = useState('');
  const [formBaseUom, setFormBaseUom] = useState('');
  const [formFractional, setFormFractional] = useState(false);
  const [formManaged, setFormManaged] = useState(true);
  const [formRequiresQc, setFormRequiresQc] = useState(false);
  const [formReorder, setFormReorder] = useState('');
  const [formSafetyStock, setFormSafetyStock] = useState('');
  const [formBin, setFormBin] = useState('');

  // Edit modal state
  const [editBaseUom, setEditBaseUom] = useState('');
  const [editFractional, setEditFractional] = useState(false);
  const [editManaged, setEditManaged] = useState(true);
  const [editRequiresQc, setEditRequiresQc] = useState(false);
  const [editReorder, setEditReorder] = useState('');
  const [editSafetyStock, setEditSafetyStock] = useState('');
  const [editBin, setEditBin] = useState('');
  const [editActive, setEditActive] = useState(true);

  const debouncedSearch = useDebounce(search, 300);
  const { data, isLoading, isError, error, refetch } = useInventoryItemsQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    itemKind: itemKind || undefined,
    isActive: isActiveFilter || undefined,
    lowStockOnly: lowStockOnly ? 'true' : undefined,
  });
  const lookupsQuery = useInventoryLookupsQuery();

  const createMutation = useInventoryMutation((body: Record<string, unknown>) =>
    inventoryService.createItemConfig(body),
  );
  const updateMutation = useInventoryMutation(
    (arg: { id: string; body: Record<string, unknown> }) =>
      inventoryService.updateItemConfig(arg.id, arg.body),
  );

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const [rawMaterialId, rawMaterialSizeId] = formRmPair ? formRmPair.split('|') : ['', ''];
      await createMutation.mutateAsync({
        itemKind: formKind,
        partId: formKind === 'PART' ? formPartId : undefined,
        rawMaterialId: formKind === 'RAW_MATERIAL_SIZE' ? rawMaterialId : undefined,
        rawMaterialSizeId: formKind === 'RAW_MATERIAL_SIZE' ? rawMaterialSizeId : undefined,
        baseUom: formBaseUom.trim() || undefined,
        allowFractionalQty: formFractional,
        isInventoryManaged: formManaged,
        requiresQcOnReceipt: formRequiresQc,
        reorderPointQty: formReorder.trim() || null,
        safetyStockQty: formSafetyStock.trim() || null,
        defaultStorageBin: formBin.trim() || null,
      });
      toast.success('Inventory item configuration created');
      setModalOpen(false);
      setFormPartId('');
      setFormRmPair('');
      setFormBaseUom('');
      setFormReorder('');
      setFormSafetyStock('');
      setFormBin('');
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to create inventory item config');
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editTarget) return;
    try {
      await updateMutation.mutateAsync({
        id: editTarget.id,
        body: {
          ...(editTarget.activeLotCount === 0 && editBaseUom.trim() ? { baseUom: editBaseUom.trim() } : {}),
          allowFractionalQty: editFractional,
          isInventoryManaged: editManaged,
          requiresQcOnReceipt: editRequiresQc,
          reorderPointQty: editReorder.trim() || null,
          safetyStockQty: editSafetyStock.trim() || null,
          defaultStorageBin: editBin.trim() || null,
          isActive: editActive,
        },
      });
      toast.success(`Updated item ${editTarget.itemCode}`);
      setEditTarget(null);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Failed to update inventory item config');
    }
  };

  const columns: TableColumn<InventoryItemConfig>[] = [
    {
      key: 'itemCode',
      header: 'Item Identity',
      render: (row) => (
        <div>
          <Link
            to={ROUTES.inventoryItemDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:text-[#004B57] hover:underline"
          >
            {row.itemCode}
          </Link>
          <div className="text-[11px] text-[#5C5F66]">{row.itemName}</div>
        </div>
      ),
    },
    {
      key: 'itemKind',
      header: 'Classification',
      render: (row) => (
        <div className="text-xs">
          <InventoryStatusBadge status={row.itemKind} />
          <div className="mt-1 text-[11px] text-[#5C5F66]">UOM: {row.baseUom}</div>
        </div>
      ),
    },
    {
      key: 'buckets',
      header: 'Available / Reserved / Quarantined',
      render: (row) => (
        <div className="text-xs">
          <span className="font-semibold text-emerald-700">{row.availableQty}</span> ·{' '}
          <span className="text-sky-700">{row.reservedQty}</span> ·{' '}
          <span className="text-amber-700">{row.quarantinedQty}</span>
          <div className="text-[11px] text-[#5C5F66]">
            On hand: <strong>{row.physicalOnHandQty}</strong> {row.baseUom} ({row.activeLotCount} lots)
          </div>
        </div>
      ),
    },
    ...(canViewValuation
      ? [
          {
            key: 'valuation',
            header: 'Valuation (INR)',
            render: (row: InventoryItemConfig) => (
              <span className="text-xs font-medium text-[#1E1F22]">
                {row.totalValuationInr !== null ? `₹${Number(row.totalValuationInr).toFixed(2)}` : '—'}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'status',
      header: 'Policy & Alerts',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1">
          <InventoryStatusBadge status={row.isActive ? 'ACTIVE' : 'CANCELLED'} />
          {row.belowReorderPoint && <InventoryStatusBadge status="QUARANTINED" />}
        </div>
      ),
    },
    ...(canUpdate
      ? [
          {
            key: 'actions',
            header: 'Edit',
            render: (row: InventoryItemConfig) => (
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setEditTarget(row);
                  setEditBaseUom(row.baseUom);
                  setEditFractional(row.allowFractionalQty);
                  setEditManaged(row.isInventoryManaged);
                  setEditRequiresQc(row.requiresQcOnReceipt);
                  setEditReorder(row.reorderPointQty ?? '');
                  setEditSafetyStock(row.safetyStockQty ?? '');
                  setEditBin(row.defaultStorageBin ?? '');
                  setEditActive(row.isActive);
                }}
              >
                Edit
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Item Register"
        description="Configure stocked parts and raw-material sizes, UOM policies, and monitor FIFO availability."
        breadcrumbs={[
          { label: 'Inventory', to: ROUTES.INVENTORY },
          { label: 'Items & UOM' },
        ]}
        actions={
          canCreate ? (
            <Button onClick={() => setModalOpen(true)}>
              <Plus className="h-4 w-4" />
              Configure Inventory Item
            </Button>
          ) : null
        }
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[220px] flex-1">
            <Input
              label="Search Item"
              placeholder="Part #, grade, size, key..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="w-48">
            <Select
              label="Item Kind"
              value={itemKind}
              onChange={(e) => {
                setItemKind(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Kinds' },
                { value: 'PART', label: 'Part' },
                { value: 'RAW_MATERIAL_SIZE', label: 'Raw Material Size' },
              ]}
            />
          </div>
          <div className="w-40">
            <Select
              label="Status"
              value={isActiveFilter}
              onChange={(e) => {
                setIsActiveFilter(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All' },
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </div>
          <label className="inline-flex items-center gap-2 pb-2 text-xs font-medium text-[#1E1F22]">
            <input
              type="checkbox"
              checked={lowStockOnly}
              onChange={(e) => {
                setLowStockOnly(e.target.checked);
                setPage(1);
              }}
            />
            Low-stock alerts only
          </label>
        </div>
      </Card>

      {isLoading && <LoadingState label="Loading configured inventory items..." />}
      {isError && (
        <ErrorState
          title="Unable to load inventory items"
          message={error?.message ?? 'Request failed'}
          onRetry={() => void refetch()}
        />
      )}

      {data && data.data.length === 0 && (
        <EmptyState
          title="No inventory items configured"
          description="Configure a part or raw-material size to begin receiving FIFO stock lots."
        />
      )}

      {data && data.data.length > 0 && (
        <Card>
          <div className="overflow-x-auto">
            <Table
              columns={columns}
              data={data.data}
              rowKey={(r) => r.id}
              pagination={data.meta}
              onPageChange={setPage}
            />
          </div>
        </Card>
      )}

      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">Configure Inventory Item</h2>
            <form onSubmit={handleCreate} className="mt-4 space-y-4">
              <Select
                label="Item Classification"
                value={formKind}
                onChange={(e) => setFormKind(e.target.value as 'PART' | 'RAW_MATERIAL_SIZE')}
                options={[
                  { value: 'PART', label: 'Master Part' },
                  { value: 'RAW_MATERIAL_SIZE', label: 'Raw Material Grade & Size' },
                ]}
              />

              {formKind === 'PART' ? (
                <Select
                  label="Select Part *"
                  value={formPartId}
                  onChange={(e) => setFormPartId(e.target.value)}
                  options={[
                    { value: '', label: 'Select part...' },
                    ...(lookupsQuery.data?.parts ?? []).map((p) => ({
                      value: p.id,
                      label: `${p.partNumber} — ${p.partDescription} (${p.uom})`,
                    })),
                  ]}
                />
              ) : (
                <Select
                  label="Select Raw Material Size *"
                  value={formRmPair}
                  onChange={(e) => setFormRmPair(e.target.value)}
                  options={[
                    { value: '', label: 'Select grade & size...' },
                    ...(lookupsQuery.data?.rawMaterialSizes ?? []).map((s) => ({
                      value: `${s.rawMaterialId}|${s.sizeId}`,
                      label: `${s.materialGrade} — ${s.sizeLabel}`,
                    })),
                  ]}
                />
              )}

              <div className="grid grid-cols-3 gap-3">
                <Input
                  label="Base UOM (optional override)"
                  placeholder="e.g. KG, NOS, MTR"
                  value={formBaseUom}
                  onChange={(e) => setFormBaseUom(e.target.value)}
                />
                <Input
                  label="Reorder Point Qty"
                  type="number"
                  step="0.0001"
                  value={formReorder}
                  onChange={(e) => setFormReorder(e.target.value)}
                />
                <Input
                  label="Safety Stock Qty"
                  type="number"
                  step="0.0001"
                  value={formSafetyStock}
                  onChange={(e) => setFormSafetyStock(e.target.value)}
                />
              </div>

              <Input
                label="Default Storage Bin"
                placeholder="e.g. RACK-A1"
                value={formBin}
                onChange={(e) => setFormBin(e.target.value)}
              />

              <div className="flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={formFractional}
                    onChange={(e) => setFormFractional(e.target.checked)}
                  />
                  Allow fractional quantities
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={formManaged}
                    onChange={(e) => setFormManaged(e.target.checked)}
                  />
                  Inventory managed
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={formRequiresQc}
                    onChange={(e) => setFormRequiresQc(e.target.checked)}
                  />
                  Require QC on receipt
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={createMutation.isPending}>
                  Save Configuration
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}

      {editTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-lg rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h2 className="text-base font-bold text-[#1E1F22]">
              Edit Inventory Item — {editTarget.itemCode}
            </h2>
            <form onSubmit={handleUpdate} className="mt-4 space-y-4">
              <div className="grid grid-cols-3 gap-3">
                <Input
                  label="Base UOM"
                  value={editBaseUom}
                  disabled={editTarget.activeLotCount > 0}
                  onChange={(e) => setEditBaseUom(e.target.value)}
                />
                <Input
                  label="Reorder Point Qty"
                  type="number"
                  step="0.0001"
                  value={editReorder}
                  onChange={(e) => setEditReorder(e.target.value)}
                />
                <Input
                  label="Safety Stock Qty"
                  type="number"
                  step="0.0001"
                  value={editSafetyStock}
                  onChange={(e) => setEditSafetyStock(e.target.value)}
                />
              </div>
              <Input
                label="Default Storage Bin"
                value={editBin}
                onChange={(e) => setEditBin(e.target.value)}
              />
              <div className="flex flex-wrap gap-4 text-xs">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editFractional}
                    onChange={(e) => setEditFractional(e.target.checked)}
                  />
                  Allow fractional quantities
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editManaged}
                    onChange={(e) => setEditManaged(e.target.checked)}
                  />
                  Inventory managed
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editRequiresQc}
                    onChange={(e) => setEditRequiresQc(e.target.checked)}
                  />
                  Require QC on receipt
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={editActive}
                    onChange={(e) => setEditActive(e.target.checked)}
                  />
                  Active
                </label>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setEditTarget(null)}>
                  Cancel
                </Button>
                <Button type="submit" disabled={updateMutation.isPending}>
                  Save Changes
                </Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
