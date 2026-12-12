import { Edit2, Eye, Plus, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useVendorCategoriesQuery, useVendorsListQuery } from '@/modules/vendors/hooks/useVendors';
import type { VendorListItem, VendorStatus } from '@/modules/vendors/types/vendors.types';
import { useAuthStore } from '@/store/auth.store';

export function VendorsListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasAnyPermission(user, ['vendors.vendor.create', 'purchase.vendors.create']);
  const canUpdate = hasAnyPermission(user, ['vendors.vendor.update', 'purchase.vendors.update']);

  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || '1');
  const categoryFilter = searchParams.get('categoryId') || '';
  const statusFilter = (searchParams.get('status') || '') as VendorStatus | '';
  const cityFilter = searchParams.get('city') || '';
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput, 300);

  const { data: categories } = useVendorCategoriesQuery();
  const { data, isLoading, isError, error, refetch } = useVendorsListQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    categoryId: categoryFilter || undefined,
    status: statusFilter || undefined,
    city: cityFilter || undefined,
  });

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set('page', '1');
    setSearchParams(next);
  };

  const columns: TableColumn<VendorListItem>[] = [
    {
      key: 'vendorCode',
      header: 'Vendor Code',
      render: (row) => (
        <span className="font-mono text-xs font-semibold text-[#1E1F22]">{row.vendorCode}</span>
      ),
    },
    {
      key: 'displayName',
      header: 'Vendor Name',
      render: (row) => (
        <div>
          <Link
            to={ROUTES.vendorDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:underline"
          >
            {row.displayName}
          </Link>
          <div className="text-xs text-[#5C5F66]">{row.legalName}</div>
        </div>
      ),
    },
    {
      key: 'categoryName',
      header: 'Category',
      render: (row) => <Badge tone="neutral">{row.categoryName}</Badge>,
    },
    {
      key: 'primaryContact',
      header: 'Primary Contact',
      render: (row) => (
        <div className="text-xs">
          <div className="font-medium text-[#1E1F22]">{row.primaryContactName || '—'}</div>
          <div className="text-[#5C5F66]">{row.primaryContactPhone || '—'}</div>
        </div>
      ),
    },
    {
      key: 'city',
      header: 'City',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {row.primaryCity ? `${row.primaryCity}, ${row.primaryState ?? ''}` : '—'}
        </span>
      ),
    },
    {
      key: 'gstin',
      header: 'GSTIN',
      render: (row) => (
        <span className="font-mono text-xs text-[#5C5F66]">{row.gstin || '—'}</span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge tone={row.status === 'ACTIVE' ? 'success' : 'danger'}>{row.status}</Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          <Link to={ROUTES.vendorDetail(row.id)}>
            <Button variant="outline" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />}>
              View
            </Button>
          </Link>
          {canUpdate && (
            <Link to={ROUTES.vendorEdit(row.id)}>
              <Button variant="outline" size="sm" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                Edit
              </Button>
            </Link>
          )}
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Vendor Directory"
        description="Centralized supplier, job-work, and subcontracting partner directory."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Supply Chain' },
          { label: 'Vendors' },
        ]}
        actions={
          canCreate && (
            <Link to={ROUTES.VENDOR_CREATE}>
              <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                Add Vendor
              </Button>
            </Link>
          )
        }
      />

      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              placeholder="Search code, name, or GSTIN..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
          </div>

          <Select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => updateFilter('categoryId', e.target.value)}
            options={[
              { value: '', label: 'All Categories' },
              ...(categories ?? []).map((c) => ({ value: c.id, label: c.name })),
            ]}
          />

          <Select
            aria-label="Filter by status"
            value={statusFilter}
            onChange={(e) => updateFilter('status', e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'ACTIVE', label: 'Active' },
              { value: 'INACTIVE', label: 'Inactive' },
            ]}
          />

          <input
            type="text"
            aria-label="Filter by city"
            placeholder="Filter by city..."
            value={cityFilter}
            onChange={(e) => updateFilter('city', e.target.value)}
            className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
        </div>

        {isLoading ? (
          <LoadingState label="Loading vendors..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load vendors'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No vendors found"
            description="Add a new vendor or adjust your search and filter criteria."
          />
        ) : (
          <>
            <Table columns={columns} data={data.data} rowKey={(r) => r.id} />
            {data.meta && data.meta.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => updateFilter('page', String(page - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= data.meta.totalPages}
                    onClick={() => updateFilter('page', String(page + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
