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
import { useInventoryItemsQuery, useInventoryLedgerQuery } from '../hooks/useInventory';

const MOVEMENT_TYPES = [
  '',
  'OPENING_RECEIPT',
  'MANUAL_RECEIPT',
  'PURCHASE_GRN_RECEIPT',
  'FG_RECEIPT',
  'SUBCONTRACT_RETURN_RECEIPT',
  'RECEIPT_REVERSAL',
  'QC_PARTIAL_ACCEPT',
  'QC_ACCEPT_RELEASE',
  'QC_QUARANTINE_HOLD',
  'QC_REJECT_SCRAP',
  'SUPPLIER_RETURN',
  'RESERVE',
  'RESERVATION_RELEASE',
  'RESERVATION_RELEASE_QUARANTINED',
  'FIFO_ISSUE',
  'WORK_ORDER_ISSUE',
  'RESERVATION_CONSUMPTION',
  'ISSUE_REVERSAL',
  'SHOP_FLOOR_RETURN',
  'SHOP_FLOOR_RETURN_REVERSAL',
  'ADJUSTMENT_IN',
  'ADJUSTMENT_OUT',
  'SCRAP_WRITE_OFF',
  'ADJUSTMENT_REVERSAL',
];

export function InventoryLedgerPage() {
  const user = useAuthStore((s) => s.user);
  const canViewVal = hasPermission(user, 'inventory.valuation.read');

  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [itemConfigId, setItemConfigId] = useState('');
  const [movementType, setMovementType] = useState('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const debouncedSearch = useDebounce(search, 300);
  const itemsQuery = useInventoryItemsQuery({ page: 1, limit: 100 });
  const { data, isLoading, isError, error, refetch } = useInventoryLedgerQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    itemConfigId: itemConfigId || undefined,
    movementType: movementType || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const columns: TableColumn<Record<string, unknown>>[] = [
    {
      key: 'ledgerNumber',
      header: 'Ledger #',
      render: (r) => (
        <div>
          <div className="font-semibold text-[#1E1F22]">{String(r.ledgerNumber)}</div>
          <div className="text-[11px] text-[#5C5F66]">
            {String(r.occurredAt).slice(0, 19).replace('T', ' ')}
          </div>
        </div>
      ),
    },
    {
      key: 'item',
      header: 'Item & Lot',
      render: (r) => (
        <div className="text-xs">
          <div className="font-medium text-[#1E1F22]">{String(r.itemCode)}</div>
          <Link
            to={ROUTES.inventoryLotDetail(String(r.lotId))}
            className="text-[11px] font-semibold text-[#004B57] hover:underline"
          >
            {String(r.lotNumber)}
          </Link>
        </div>
      ),
    },
    {
      key: 'movement',
      header: 'Movement & Bucket',
      render: (r) => (
        <div className="space-y-1 text-xs">
          <InventoryStatusBadge status={String(r.movementType)} />
          <div className="text-[11px] text-[#5C5F66]">Bucket: {String(r.bucketAffected)}</div>
        </div>
      ),
    },
    {
      key: 'qtyDelta',
      header: 'Qty Delta',
      render: (r) => {
        const delta = Number(r.qtyDelta ?? 0);
        return (
          <span className={`text-xs font-bold ${delta >= 0 ? 'text-emerald-700' : 'text-red-700'}`}>
            {delta > 0 ? `+${String(r.qtyDelta)}` : String(r.qtyDelta)} {String(r.uom)}
          </span>
        );
      },
    },
    ...(canViewVal
      ? [
          {
            key: 'cost',
            header: 'Value (INR)',
            render: (r: Record<string, unknown>) => (
              <span className="text-xs">
                {r.extendedCostInr !== null ? `₹${Number(r.extendedCostInr).toFixed(2)}` : '—'}
              </span>
            ),
          },
        ]
      : []),
    {
      key: 'sourceReference',
      header: 'Source Ref & Actor',
      render: (r) => (
        <div className="text-xs text-[#5C5F66]">
          <div className="font-medium text-[#1E1F22]">{String(r.sourceReference ?? '—')}</div>
          <div className="text-[11px]">{String(r.actorName ?? '')}</div>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Immutable Stock Ledger (ITX)"
        description="Append-only inventory transaction log capturing balance snapshots and source traceability."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Stock Ledger' }]}
      />

      <InventoryNavTabs />

      <Card className="p-4">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Input
            label="Search Ledger / Lot / Ref"
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
          />
          <Select
            label="Item"
            value={itemConfigId}
            onChange={(e) => {
              setItemConfigId(e.target.value);
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Items' },
              ...(itemsQuery.data?.data ?? []).map((i) => ({
                value: i.id,
                label: `${i.itemCode} — ${i.itemName}`,
              })),
            ]}
          />
          <Select
            label="Movement Type"
            value={movementType}
            onChange={(e) => {
              setMovementType(e.target.value);
              setPage(1);
            }}
            options={MOVEMENT_TYPES.map((m) => ({
              value: m,
              label: m ? m.replace(/_/g, ' ') : 'All Movement Types',
            }))}
          />
          <Input
            label="Date From"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="Date To"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
          />
        </div>
      </Card>

      {isLoading && <LoadingState label="Loading stock ledger..." />}
      {isError && (
        <ErrorState
          title="Unable to load stock ledger"
          message={error?.message ?? 'Failed to fetch ledger entries'}
          onRetry={() => void refetch()}
        />
      )}
      {data && data.data.length === 0 && (
        <EmptyState title="No ledger movements found" description="No transactions match the selected filters." />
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
    </div>
  );
}
