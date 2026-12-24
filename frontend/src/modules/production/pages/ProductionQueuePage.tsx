import { Eye, Plus, ShieldCheck } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { ProductionStatusBadge } from '../components/ProductionStatusBadge';
import { WorkOrderCreateModal } from '../components/WorkOrderCreateModal';
import { useWorkOrdersListQuery } from '../hooks/useProduction';
import type {
  ProductionWorkOrderListItem,
  WorkOrderPriority,
  WorkOrderStatus,
} from '../types/production.types';

const STATUS_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'RELEASED', label: 'Released' },
  { value: 'IN_PROGRESS', label: 'In Progress' },
  { value: 'ON_HOLD', label: 'On Hold' },
  { value: 'COMPLETED', label: 'Completed' },
  { value: 'CANCELLED', label: 'Cancelled' },
] as const;

const PRIORITY_OPTIONS = [
  { value: '', label: 'All Priorities' },
  { value: 'URGENT', label: 'Urgent' },
  { value: 'HIGH', label: 'High' },
  { value: 'NORMAL', label: 'Normal' },
  { value: 'LOW', label: 'Low' },
] as const;

export function ProductionQueuePage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'production.orders.create');

  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(
    Math.max(1, Number(searchParams.get('page') ?? '1') || 1),
  );
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [status, setStatus] = useState<WorkOrderStatus | ''>(
    (searchParams.get('status') ?? '') as WorkOrderStatus | '',
  );
  const [priority, setPriority] = useState<WorkOrderPriority | ''>(
    (searchParams.get('priority') ?? '') as WorkOrderPriority | '',
  );
  const [createOpen, setCreateOpen] = useState(false);

  const debouncedSearch = useDebounce(search, 300);

  const { data, isLoading, isError, error, refetch } = useWorkOrdersListQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    status: status || undefined,
    priority: priority || undefined,
  });

  const syncUrl = (next: Record<string, string>) => {
    const sp = new URLSearchParams();
    for (const [k, v] of Object.entries(next)) {
      if (v) sp.set(k, v);
    }
    setSearchParams(sp, { replace: true });
  };

  const columns: TableColumn<ProductionWorkOrderListItem>[] = [
    {
      key: 'workOrderNumber',
      header: 'Work Order #',
      render: (row) => (
        <div>
          <Link
            to={ROUTES.productionDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:text-[#004B57] hover:underline"
          >
            {row.workOrderNumber}
          </Link>
          {row.lotNumber && (
            <div className="text-[11px] text-[#5C5F66]">Lot: {row.lotNumber}</div>
          )}
        </div>
      ),
    },
    {
      key: 'part',
      header: 'Part & Routing Snapshot',
      render: (row) => (
        <div>
          <div className="font-medium text-[#1E1F22]">
            {row.partNumberSnapshot} — {row.partNameSnapshot}
          </div>
          <div className="text-[11px] text-[#5C5F66]">
            {row.routingCodeSnapshot} Rev {row.routingRevisionNumberSnapshot} • {row.operationCount} ops
          </div>
        </div>
      ),
    },
    {
      key: 'salesOrder',
      header: 'Source / Sales Order',
      render: (row) => (
        <div className="text-xs">
          <div className="font-medium text-[#1E1F22]">
            {row.salesOrderNumberSnapshot ?? row.sourceType.replace(/_/g, ' ')}
          </div>
          {row.customerNameSnapshot && (
            <div className="text-[11px] text-[#5C5F66]">{row.customerNameSnapshot}</div>
          )}
        </div>
      ),
    },
    {
      key: 'qty',
      header: 'Planned / QC Good / Scrap',
      render: (row) => (
        <div className="text-xs font-medium text-[#1E1F22]">
          <span>
            {Number(row.plannedQty)} {row.uom}
          </span>
          <div className="text-[11px] text-[#5C5F66]">
            Good: <strong className="text-emerald-700">{Number(row.completedGoodQty)}</strong> • Rework:{' '}
            <strong>{Number(row.reworkQty)}</strong> • Scrap:{' '}
            <strong className="text-red-700">{Number(row.scrapQty)}</strong>
          </div>
        </div>
      ),
    },
    {
      key: 'gates',
      header: 'QC Gate Status',
      render: (row) => (
        <div className="text-xs">
          {row.awaitingQcOperations > 0 ? (
            <span className="inline-flex items-center gap-1 rounded bg-amber-100 px-2 py-0.5 text-[11px] font-semibold text-amber-900">
              <ShieldCheck className="h-3.5 w-3.5" /> {row.awaitingQcOperations} Awaiting QC
            </span>
          ) : row.heldOperations > 0 ? (
            <span className="rounded bg-red-100 px-2 py-0.5 text-[11px] font-semibold text-red-800">
              {row.heldOperations} QC Held
            </span>
          ) : (
            <span className="text-[11px] text-[#5C5F66]">
              {row.releasedOperations}/{row.operationCount} QC Cleared
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      render: (row) => <ProductionStatusBadge status={row.priority} />,
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <ProductionStatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: '',
      render: (row) => (
        <Link
          to={ROUTES.productionDetail(row.id)}
          className="inline-flex items-center gap-1 rounded border border-[#E5E2DA] px-2.5 py-1 text-xs font-medium text-[#1E1F22] hover:border-[#F5B800]"
        >
          <Eye className="h-3.5 w-3.5" /> Open
        </Link>
      ),
    },
  ];

  const items = data?.data ?? [];
  const meta = data?.meta;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Work Orders & Shop Floor Execution"
        description="Authoritative production work orders synchronized with frozen Routing plans and mandatory Quality Control gates."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Work Orders & Shop Floor' },
        ]}
        actions={
          canCreate ? (
            <Button variant="primary" onClick={() => setCreateOpen(true)}>
              <Plus className="mr-1.5 h-4 w-4" /> New Work Order
            </Button>
          ) : undefined
        }
      />

      <div className="rounded-md border border-[#F5B800]/50 bg-[#FFF9E6] px-4 py-2.5 text-xs text-[#1E1F22]">
        <strong>Mandatory Phase Quality Gate Active:</strong> Downstream production operations remain
        locked until Quality Control completes inspection disposition and releases accepted quantities.
      </div>

      <Card>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          <Input
            label="Search Work Order, Part, Customer or Lot"
            placeholder="WO-2026-..., part number, SO..."
            value={search}
            onChange={(e) => {
              const v = e.target.value;
              setSearch(v);
              setPage(1);
              syncUrl({ page: '1', search: v, status, priority });
            }}
          />
          <Select
            label="Work Order Status"
            value={status}
            onChange={(e) => {
              const v = e.target.value as WorkOrderStatus | '';
              setStatus(v);
              setPage(1);
              syncUrl({ page: '1', search, status: v, priority });
            }}
            options={[...STATUS_OPTIONS]}
          />
          <Select
            label="Priority"
            value={priority}
            onChange={(e) => {
              const v = e.target.value as WorkOrderPriority | '';
              setPriority(v);
              setPage(1);
              syncUrl({ page: '1', search, status, priority: v });
            }}
            options={[...PRIORITY_OPTIONS]}
          />
        </div>
      </Card>

      {isLoading ? (
        <LoadingState label="Loading production work orders..." />
      ) : isError ? (
        <ErrorState
          title="Unable to load Work Orders"
          message={error instanceof Error ? error.message : 'Request failed'}
          onRetry={() => void refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Production Work Orders Found"
          description="Create a Work Order from a Confirmed Sales Order or an Active/Approved Manufacturing Routing plan."
          action={
            canCreate ? (
              <Button variant="primary" size="sm" onClick={() => setCreateOpen(true)}>
                Create First Work Order
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Card title={`Work Orders (${meta?.total ?? items.length})`}>
          <div className="overflow-x-auto">
            <Table
              columns={columns}
              data={items}
              rowKey={(r) => r.id}
            />
          </div>

          {meta && meta.totalPages > 1 && (
            <div className="mt-4 flex items-center justify-between border-t border-[#E5E2DA] pt-3 text-xs text-[#5C5F66]">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} total)
              </span>
              <div className="flex gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      <WorkOrderCreateModal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        onCreated={(woId) => {
          setCreateOpen(false);
          navigate(ROUTES.productionDetail(woId));
        }}
      />
    </div>
  );
}
