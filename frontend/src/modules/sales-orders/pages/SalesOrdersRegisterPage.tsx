import { ChevronLeft, ChevronRight, Eye, Plus, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { SalesOrderStatusBadge } from '../components/SalesOrderBadges';
import { useSalesOrdersListQuery } from '../hooks/useSalesOrders';
import {
  SALES_ORDER_SORT_OPTIONS,
  SALES_ORDER_STATUSES,
} from '../schemas/salesOrder.schema';
import type { SalesOrderSortBy, SalesOrderStatus } from '../types/salesOrders.types';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import {
  formatSalesOrderDate,
  formatSalesOrderLabel,
  formatSalesOrderMoney,
} from '../utils/salesOrderFormat';

export function SalesOrdersRegisterPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'sales_orders.records.create');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadQuotations = hasPermission(user, 'quotations.records.read');

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [statusFilter, setStatusFilter] = useState<SalesOrderStatus | ''>('');
  const [orderDateFrom, setOrderDateFrom] = useState('');
  const [orderDateTo, setOrderDateTo] = useState('');
  const [sortBy, setSortBy] = useState<SalesOrderSortBy>('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');

  const { data, isLoading, isFetching, isError, error, refetch } = useSalesOrdersListQuery({
    page,
    limit: 20,
    search: searchInput.trim() || undefined,
    status: statusFilter || undefined,
    orderDateFrom: orderDateFrom || undefined,
    orderDateTo: orderDateTo || undefined,
    sortBy,
    sortOrder,
  });

  const rows = data?.data ?? [];
  const meta = data?.meta;
  const totalPages = meta?.totalPages ?? 1;
  const total = meta?.total ?? rows.length;
  const hasActiveFilters = Boolean(
    searchInput.trim() || statusFilter || orderDateFrom || orderDateTo,
  );

  return (
    <div className="space-y-5">
      <PageHeader
        title="Sales Orders"
        description="Manage accepted quotation conversions, Customer PO verification, internal approvals, delivery schedules, and formal revisions."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.HOME },
          { label: 'Commercial' },
          { label: 'Sales Orders' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Badge tone="neutral">{total} Total</Badge>
            <Button
              variant="outline"
              size="sm"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              isLoading={isFetching}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {canCreate && (
              <Link to={ROUTES.salesOrderCreate()}>
                <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  Create Sales Order
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <Card>
        <div className="mb-4 grid gap-3 md:grid-cols-6">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute top-9 left-3 h-4 w-4 -translate-y-1/2 text-[#5C5F66]" />
            <Input
              label="Search"
              className="pl-9"
              placeholder="SO number, PO number, quotation, customer..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as SalesOrderStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              ...SALES_ORDER_STATUSES.map((st) => ({
                value: st,
                label: formatSalesOrderLabel(st),
              })),
            ]}
          />

          <Input
            type="date"
            label="Order Date From"
            value={orderDateFrom}
            onChange={(e) => {
              setOrderDateFrom(e.target.value);
              setPage(1);
            }}
          />

          <Input
            type="date"
            label="Order Date To"
            value={orderDateTo}
            onChange={(e) => {
              setOrderDateTo(e.target.value);
              setPage(1);
            }}
          />

          <div className="flex gap-2">
            <div className="flex-1">
              <Select
                label="Sort By"
                value={sortBy}
                onChange={(e) => {
                  setSortBy(e.target.value as SalesOrderSortBy);
                  setPage(1);
                }}
                options={SALES_ORDER_SORT_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
              />
            </div>
            <div className="w-24">
              <Select
                label="Order"
                value={sortOrder}
                onChange={(e) => {
                  setSortOrder(e.target.value as 'asc' | 'desc');
                  setPage(1);
                }}
                options={[
                  { value: 'desc', label: 'Desc' },
                  { value: 'asc', label: 'Asc' },
                ]}
              />
            </div>
          </div>
        </div>

        {hasActiveFilters && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
            <span>Showing filtered sales order results.</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSearchInput('');
                setStatusFilter('');
                setOrderDateFrom('');
                setOrderDateTo('');
                setPage(1);
              }}
            >
              Clear Filters
            </Button>
          </div>
        )}

        {isLoading ? (
          <LoadingState label="Loading sales orders register..." />
        ) : isError ? (
          <ErrorState
            message={getSafeSalesOrderErrorMessage(error, 'Failed to load sales orders register')}
            onRetry={() => void refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? 'No matching sales orders found' : 'No sales orders created yet'}
            description={
              hasActiveFilters
                ? 'Adjust your search, status, or date filters to inspect more sales orders.'
                : 'Convert an accepted quotation into a customer sales order to start order confirmation and scheduling.'
            }
            action={
              hasActiveFilters ? (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setSearchInput('');
                    setStatusFilter('');
                    setOrderDateFrom('');
                    setOrderDateTo('');
                    setPage(1);
                  }}
                >
                  Clear Filters
                </Button>
              ) : canCreate ? (
                <Link to={ROUTES.salesOrderCreate()}>
                  <Button size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                    Convert Accepted Quotation
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2.5">SO Display No.</th>
                    <th className="px-3 py-2.5">Customer</th>
                    <th className="px-3 py-2.5">Source Quotation</th>
                    <th className="px-3 py-2.5">Customer PO</th>
                    <th className="px-3 py-2.5">Order / Committed Dates</th>
                    <th className="px-3 py-2.5">Grand Total</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {rows.map((so) => (
                    <tr key={so.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2.5">
                        <Link
                          to={ROUTES.salesOrderDetail(so.id)}
                          className="font-mono text-xs font-bold text-[#9A7400] hover:underline"
                        >
                          {so.displayNumber}
                        </Link>
                        <div className="text-[11px] text-[#5C5F66]">
                          Rev R{String(so.currentRevisionNumber).padStart(2, '0')}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        {canReadCustomers ? (
                          <Link
                            to={ROUTES.customerDetail(so.customerId)}
                            className="font-medium text-[#1E1F22] hover:text-[#9A7400] hover:underline"
                          >
                            {so.customerNameSnapshot}
                          </Link>
                        ) : (
                          <span className="font-medium text-[#1E1F22]">
                            {so.customerNameSnapshot}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs">
                        {canReadQuotations ? (
                          <Link
                            to={ROUTES.quotationDetail(so.quotationId)}
                            className="text-[#9A7400] hover:underline"
                          >
                            {so.quotationDisplayNumberSnapshot}
                          </Link>
                        ) : (
                          <span>{so.quotationDisplayNumberSnapshot}</span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="font-mono font-medium text-[#1E1F22]">
                          {so.customerPoNumber || 'Pending PO'}
                        </div>
                        <div className="text-[#5C5F66]">
                          {formatSalesOrderDate(so.customerPoDate)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-xs">
                        <div className="text-[#1E1F22]">{formatSalesOrderDate(so.orderDate)}</div>
                        <div className="text-[#5C5F66]">
                          Commit: {formatSalesOrderDate(so.committedDeliveryDate ?? so.requestedDeliveryDate)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs font-semibold text-[#1E1F22]">
                        {formatSalesOrderMoney(so.grandTotal, so.currencyCode)}
                      </td>
                      <td className="px-3 py-2.5">
                        <SalesOrderStatusBadge status={so.status} />
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link to={ROUTES.salesOrderDetail(so.id)}>
                          <Button size="sm" variant="outline" leftIcon={<Eye className="h-3.5 w-3.5" />}>
                            Open
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            <div className="flex items-center justify-between border-t border-[#E5E2DA] pt-3 text-xs text-[#5C5F66]">
              <span>
                Page {meta?.page ?? page} of {totalPages} ({total} records)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page <= 1 || isFetching}
                  leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={page >= totalPages || isFetching}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}
