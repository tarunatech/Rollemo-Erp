import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import { useInventoryLotsQuery } from '../hooks/useInventory';
import type { InventoryLot } from '../types/inventory.types';

export function InventoryLotsPage() {
  const user = useAuthStore((s) => s.user);
  const canViewVal = hasPermission(user, 'inventory.valuation.read');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [qualityStatus, setQualityStatus] = useState('');
  const [stockStage, setStockStage] = useState('');
  const [expiredOnly, setExpiredOnly] = useState(false);
  const [onHandOnly, setOnHandOnly] = useState(false);

  const debouncedSearch = useDebounce(search, 300);
  const { data, isLoading, isError, error, refetch } = useInventoryLotsQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    qualityStatus: qualityStatus || undefined,
    stockStage: stockStage || undefined,
    expiredOnly: expiredOnly ? 'true' : undefined,
    onHandOnly: onHandOnly ? 'true' : undefined,
  });

  const columns: TableColumn<InventoryLot>[] = [
    {
      key: 'lotNumber',
      header: 'Lot # / Heat',
      render: (row) => (
        <div>
          <Link
            to={ROUTES.inventoryLotDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:text-[#004B57] hover:underline"
          >
            {row.lotNumber}
          </Link>
          <div className="text-[11px] text-[#5C5F66]">
            {row.itemCode} {row.heatNumber ? `• Heat: ${row.heatNumber}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'qc',
      header: 'QC & Holds',
      render: (row) => (
        <div className="space-y-1 text-xs">
          <InventoryStatusBadge status={row.qualityStatus} />
          <div className="text-[11px] text-[#5C5F66]">
            {row.hasQcHold ? 'QC Hold ' : ''}
            {row.hasExpiryHold || row.isExpiredByDate ? 'Expiry Hold' : ''}
            {!row.hasQcHold && !row.hasExpiryHold && !row.isExpiredByDate ? 'Clear' : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'buckets',
      header: 'Avail / Res / Quar / Cons',
      render: (row) => (
        <div className="text-xs">
          <strong className="text-emerald-700">{row.availableQty}</strong> /{' '}
          <span className="text-sky-700">{row.reservedQty}</span> /{' '}
          <span className="text-amber-700">{row.quarantinedQty}</span> / {row.consumedQty}{' '}
          {row.uom}
          <div className="text-[11px] text-[#5C5F66]">
            Rej: {row.rejectedQty} · RTV: {row.supplierReturnedQty}
          </div>
        </div>
      ),
    },
    ...(canViewVal
      ? [
          {
            key: 'cost',
            header: 'Unit Cost / On-Hand Value',
            render: (row: InventoryLot) => (
              <div className="text-xs">
                <div>₹{Number(row.unitCostInr ?? '0').toFixed(4)}</div>
                <div className="text-[11px] text-[#5C5F66]">
                  Val: ₹{Number(row.onHandValuationInr ?? '0').toFixed(2)}
                </div>
              </div>
            ),
          },
        ]
      : []),
    {
      key: 'dates',
      header: 'Received / Expiry',
      render: (row) => (
        <div className="text-xs text-[#5C5F66]">
          <div>Recv: {row.receivedAt.slice(0, 10)}</div>
          <div>Exp: {row.expiryDate ?? '—'}</div>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory Lots & Traceability"
        description="Strict FIFO lot balances, QC disposition states, expiry holds, and complete conservation buckets."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Lots' }]}
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-4">
          <div className="min-w-[220px] flex-1">
            <Input
              label="Search Lot / Heat / Item"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <div className="w-44">
            <Select
              label="QC Status"
              value={qualityStatus}
              onChange={(e) => {
                setQualityStatus(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Statuses' },
                { value: 'ACCEPTED', label: 'Accepted' },
                { value: 'PENDING_QC', label: 'Pending QC' },
                { value: 'PARTIALLY_ACCEPTED', label: 'Partially Accepted' },
                { value: 'QUARANTINED', label: 'Quarantined' },
                { value: 'REJECTED', label: 'Rejected' },
              ]}
            />
          </div>
          <div className="w-44">
            <Select
              label="Stock Stage"
              value={stockStage}
              onChange={(e) => {
                setStockStage(e.target.value);
                setPage(1);
              }}
              options={[
                { value: '', label: 'All Stages' },
                { value: 'RAW_MATERIAL', label: 'Raw Material' },
                { value: 'BOUGHT_OUT', label: 'Bought Out' },
                { value: 'WIP_COMPONENT', label: 'WIP Component' },
                { value: 'FINISHED_GOOD', label: 'Finished Good' },
                { value: 'TOOLING_SPARE', label: 'Tooling Spare' },
              ]}
            />
          </div>
          <label className="inline-flex items-center gap-2 pb-2 text-xs font-medium text-[#1E1F22]">
            <input
              type="checkbox"
              checked={onHandOnly}
              onChange={(e) => {
                setOnHandOnly(e.target.checked);
                setPage(1);
              }}
            />
            On-hand &gt; 0 only
          </label>
          <label className="inline-flex items-center gap-2 pb-2 text-xs font-medium text-[#1E1F22]">
            <input
              type="checkbox"
              checked={expiredOnly}
              onChange={(e) => {
                setExpiredOnly(e.target.checked);
                setPage(1);
              }}
            />
            Expired / expiry-held lots only
          </label>
        </div>
      </Card>

      {isLoading && <LoadingState label="Loading lots..." />}
      {isError && (
        <ErrorState
          title="Unable to load lots"
          message={error?.message ?? 'Failed to fetch lots'}
          onRetry={() => void refetch()}
        />
      )}
      {data && data.data.length === 0 && (
        <EmptyState title="No lots found" description="No inventory lots match your active filters." />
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
    </div>
  );
}
