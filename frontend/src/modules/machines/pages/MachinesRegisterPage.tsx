import { Plus, RefreshCw, Search, Wrench } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MachineActiveBadge, MachineStatusBadge } from '../components/MachineBadges';
import { useMachineCategoriesQuery, useMachinesListQuery } from '../hooks/useMachines';
import {
  MACHINE_OPERATIONAL_STATUSES,
  MACHINE_SORT_FIELDS,
  type MachineOperationalStatus,
  type MachineRecord,
  type MachineSortBy,
} from '../types/machines.types';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import { formatMachineStatusLabel } from '../utils/machineFormat';

type ActiveFilter = 'all' | 'active' | 'inactive';

const SORT_LABELS: Record<MachineSortBy, string> = {
  machineCode: 'Machine Code',
  machineName: 'Machine Name',
  status: 'Operational Status',
  createdAt: 'Created Date',
  updatedAt: 'Last Updated',
};

export function MachinesRegisterPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'machines.master.create');
  const canReadMaintenance = hasPermission(user, 'machines.maintenance.read');

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [categoryIdFilter, setCategoryIdFilter] = useState('');
  const [statusFilter, setStatusFilter] = useState<MachineOperationalStatus | ''>('');
  const [activeFilter, setActiveFilter] = useState<ActiveFilter>('all');
  const [sortBy, setSortBy] = useState<MachineSortBy>('machineCode');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('asc');

  const categoriesQuery = useMachineCategoriesQuery();
  const machinesQuery = useMachinesListQuery({
    page,
    limit: 20,
    search: searchInput.trim() || undefined,
    categoryId: categoryIdFilter || undefined,
    status: statusFilter || undefined,
    isActive: activeFilter === 'all' ? undefined : activeFilter === 'active',
    sortBy,
    sortOrder,
  });

  const categories = categoriesQuery.data ?? [];
  const machines = machinesQuery.data?.data ?? [];
  const pagination = machinesQuery.data?.meta;

  const statusCounts = {
    idle: machines.filter((m) => m.isActive && m.status === 'IDLE').length,
    running: machines.filter((m) => m.isActive && m.status === 'RUNNING').length,
    maintenance: machines.filter((m) => m.isActive && m.status === 'MAINTENANCE').length,
    breakdown: machines.filter((m) => m.isActive && m.status === 'BREAKDOWN').length,
  };

  const hasActiveFilters = Boolean(
    searchInput.trim() || categoryIdFilter || statusFilter || activeFilter !== 'all',
  );

  const handleResetFilters = () => {
    setPage(1);
    setSearchInput('');
    setCategoryIdFilter('');
    setStatusFilter('');
    setActiveFilter('all');
  };

  const columns: readonly TableColumn<MachineRecord>[] = [
    {
      key: 'machine',
      header: 'Machine',
      render: (row) => (
        <div className="min-w-0 space-y-0.5">
          <Link
            to={ROUTES.machineDetail(row.id)}
            className="block font-semibold text-[#1E1F22] hover:text-[#B45309] hover:underline"
          >
            {row.machineCode}
          </Link>
          <p className="text-xs text-[#5C5F66]">{row.machineName}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => <span className="text-xs font-medium">{row.category.name}</span>,
    },
    {
      key: 'equipment',
      header: 'Manufacturer / Model',
      render: (row) => {
        const parts = [row.manufacturer, row.model].filter((part) => Boolean(part?.trim()));
        return <span className="text-xs text-[#5C5F66]">{parts.length > 0 ? parts.join(' — ') : '—'}</span>;
      },
    },
    {
      key: 'location',
      header: 'Location',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {row.locationDescription?.trim() ? row.locationDescription : '—'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => <MachineStatusBadge status={row.status} />,
    },
    {
      key: 'isActive',
      header: 'Record State',
      render: (row) => <MachineActiveBadge isActive={row.isActive} />,
    },
    {
      key: 'actions',
      header: 'Action',
      className: 'text-right',
      render: (row) => (
        <Link to={ROUTES.machineDetail(row.id)}>
          <Button size="sm" variant="outline">
            Open
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Machine Master"
        description={
          pagination
            ? `${pagination.total} machine record${pagination.total === 1 ? '' : 's'} registered across shop-floor categories.`
            : 'Shop-floor machine register, engineering categories, structured technical specifications, and lifecycle state.'
        }
        breadcrumbs={[{ label: 'Dashboard', to: ROUTES.DASHBOARD }, { label: 'Machine Master' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                void machinesQuery.refetch();
                void categoriesQuery.refetch();
              }}
            >
              Refresh
            </Button>
            {canReadMaintenance && (
              <Link to={ROUTES.MACHINES_MAINTENANCE}>
                <Button size="sm" variant="outline" leftIcon={<Wrench className="h-3.5 w-3.5" />}>
                  Maintenance
                </Button>
              </Link>
            )}
            {canCreate && (
              <Link to={ROUTES.MACHINE_CREATE}>
                <Button size="sm" variant="primary" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  Create Machine
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-lg border border-[#E5E2DA] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Available (Idle)
          </p>
          <p className="mt-1 text-xl font-bold text-emerald-700">{statusCounts.idle}</p>
        </div>
        <div className="rounded-lg border border-[#E5E2DA] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Running Jobs
          </p>
          <p className="mt-1 text-xl font-bold text-sky-700">{statusCounts.running}</p>
        </div>
        <div className="rounded-lg border border-[#E5E2DA] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Maintenance Hold
          </p>
          <p className="mt-1 text-xl font-bold text-amber-700">{statusCounts.maintenance}</p>
        </div>
        <div className="rounded-lg border border-[#E5E2DA] bg-white px-4 py-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Breakdown
          </p>
          <p className="mt-1 text-xl font-bold text-rose-700">{statusCounts.breakdown}</p>
        </div>
      </div>

      <Card
        title="Filter Register"
        subtitle="Filter by machine code, engineering category, operational status, or active record state"
      >
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-6">
          <div className="sm:col-span-2 lg:col-span-2">
            <Input
              label="Search"
              placeholder="Code, name, manufacturer, model, serial, asset tag..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <Select
            label="Category"
            value={categoryIdFilter}
            onChange={(e) => {
              setCategoryIdFilter(e.target.value);
              setPage(1);
            }}
            disabled={categoriesQuery.isLoading}
            options={[
              {
                value: '',
                label: categoriesQuery.isLoading ? 'Loading categories...' : 'All Categories',
              },
              ...categories.map((cat) => ({
                value: cat.id,
                label: cat.name,
              })),
            ]}
          />

          <Select
            label="Operational Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as MachineOperationalStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              ...MACHINE_OPERATIONAL_STATUSES.map((status) => ({
                value: status,
                label: formatMachineStatusLabel(status),
              })),
            ]}
          />

          <Select
            label="Record State"
            value={activeFilter}
            onChange={(e) => {
              setActiveFilter(e.target.value as ActiveFilter);
              setPage(1);
            }}
            options={[
              { value: 'all', label: 'All Records' },
              { value: 'active', label: 'Active Only' },
              { value: 'inactive', label: 'Inactive Only' },
            ]}
          />

          <div className="grid grid-cols-2 gap-2">
            <Select
              label="Sort By"
              value={sortBy}
              onChange={(e) => {
                setSortBy(e.target.value as MachineSortBy);
                setPage(1);
              }}
              options={MACHINE_SORT_FIELDS.map((field) => ({
                value: field,
                label: SORT_LABELS[field],
              }))}
            />
            <Select
              label="Order"
              value={sortOrder}
              onChange={(e) => {
                setSortOrder(e.target.value as 'asc' | 'desc');
                setPage(1);
              }}
              options={[
                { value: 'asc', label: 'Asc' },
                { value: 'desc', label: 'Desc' },
              ]}
            />
          </div>
        </div>

        {(categoriesQuery.isError || hasActiveFilters) && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#E5E2DA] pt-3 text-xs">
            {categoriesQuery.isError ? (
              <span className="text-rose-600">
                Unable to load engineering categories: {getSafeMachineErrorMessage(categoriesQuery.error)}
              </span>
            ) : (
              <span className="text-[#5C5F66]">
                Active filters applied to machine register query.
              </span>
            )}
            {hasActiveFilters && (
              <Button size="sm" variant="ghost" onClick={handleResetFilters}>
                Reset Filters
              </Button>
            )}
          </div>
        )}
      </Card>

      {machinesQuery.isLoading ? (
        <LoadingState label="Loading machine master register..." />
      ) : machinesQuery.isError ? (
        <ErrorState
          title="Unable to load machine register"
          message={getSafeMachineErrorMessage(machinesQuery.error)}
          onRetry={() => {
            void machinesQuery.refetch();
          }}
        />
      ) : machines.length === 0 ? (
        <EmptyState
          title={hasActiveFilters ? 'No matching machines found' : 'No machines registered yet'}
          description={
            hasActiveFilters
              ? 'Try clearing or adjusting your search terms and filter selections.'
              : 'Create your first machine record to populate the shop-floor Machine Master register.'
          }
          action={
            hasActiveFilters ? (
              <Button size="sm" variant="outline" leftIcon={<Search className="h-3.5 w-3.5" />} onClick={handleResetFilters}>
                Clear Filters
              </Button>
            ) : canCreate ? (
              <Link to={ROUTES.MACHINE_CREATE}>
                <Button size="sm" variant="primary" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  Create Machine
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <Table
          columns={columns}
          data={machines}
          rowKey={(row) => row.id}
          pagination={pagination}
          onPageChange={setPage}
        />
      )}
    </div>
  );
}
