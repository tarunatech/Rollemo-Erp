import { Edit2, Eye, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { CustomerStatusBadge, CustomerTypeBadge } from '../components/CustomerBadges';
import { useCustomersListQuery } from '../hooks/useCustomers';
import type {
  CustomerRecord,
  CustomerSortField,
  CustomerType,
  SortDirection,
} from '../types/customers.types';
import { getSafeCustomerErrorMessage } from '../utils/customerApiError';

type SortOptionValue = `${CustomerSortField}:${SortDirection}`;

const SORT_OPTIONS: ReadonlyArray<{ value: SortOptionValue; label: string }> = [
  { value: 'createdAt:desc', label: 'Newest Created' },
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'name:asc', label: 'Customer Name (A–Z)' },
  { value: 'name:desc', label: 'Customer Name (Z–A)' },
  { value: 'customerCode:asc', label: 'Customer Code (A–Z)' },
];

export function CustomersListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'crm.customers.create');
  const canUpdate = hasPermission(user, 'crm.customers.update');

  const [searchParams, setSearchParams] = useSearchParams();
  const rawPage = Number(searchParams.get('page') || '1');
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const customerTypeFilter = (searchParams.get('customerType') || '') as CustomerType | '';
  const isActiveParam = searchParams.get('isActive') || '';
  const sortValue = (searchParams.get('sort') || 'createdAt:desc') as SortOptionValue;
  const [sortBy, sortOrder] = sortValue.split(':') as [CustomerSortField, SortDirection];

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput.trim(), 300);

  const isActiveFilter =
    isActiveParam === 'true' ? true : isActiveParam === 'false' ? false : undefined;

  const { data, isLoading, isFetching, isError, error, refetch } = useCustomersListQuery({
    page,
    limit: 25,
    search: debouncedSearch || undefined,
    customerType: customerTypeFilter || undefined,
    isActive: isActiveFilter,
    sortBy,
    sortOrder,
  });

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set('page', '1');
    setSearchParams(next);
  };

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    if (page !== 1 || searchParams.has('search')) {
      const next = new URLSearchParams(searchParams);
      if (value.trim()) next.set('search', value.trim());
      else next.delete('search');
      next.set('page', '1');
      setSearchParams(next, { replace: true });
    }
  };

  const clearFilters = () => {
    setSearchInput('');
    setSearchParams({});
  };

  const hasActiveFilters = Boolean(debouncedSearch || customerTypeFilter || isActiveParam);

  const columns: TableColumn<CustomerRecord>[] = [
    {
      key: 'customerCode',
      header: 'Code',
      className: 'whitespace-nowrap',
      render: (row) => (
        <Link
          to={ROUTES.customerDetail(row.id)}
          className="font-mono text-xs font-semibold text-[#1E1F22] hover:underline"
        >
          {row.customerCode}
        </Link>
      ),
    },
    {
      key: 'name',
      header: 'Customer',
      render: (row) => (
        <div className="min-w-[160px]">
          <Link
            to={ROUTES.customerDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:underline"
          >
            {row.name}
          </Link>
          {row.legalName && row.legalName !== row.name && (
            <div className="text-xs text-[#5C5F66]">{row.legalName}</div>
          )}
        </div>
      ),
    },
    {
      key: 'customerType',
      header: 'Type',
      className: 'whitespace-nowrap',
      render: (row) => <CustomerTypeBadge customerType={row.customerType} />,
    },
    {
      key: 'location',
      header: 'City / State',
      render: (row) => {
        const parts = [row.billingCity, row.billingState].filter(Boolean);
        return (
          <span className="text-xs text-[#5C5F66]">
            {parts.length > 0 ? parts.join(', ') : row.billingCountry || '—'}
          </span>
        );
      },
    },
    {
      key: 'gstin',
      header: 'GSTIN',
      className: 'whitespace-nowrap',
      render: (row) => (
        <span className="font-mono text-xs text-[#5C5F66]">{row.gstin || row.pan || '—'}</span>
      ),
    },
    {
      key: 'commercial',
      header: 'Terms',
      className: 'whitespace-nowrap',
      render: (row) => (
        <div className="text-xs text-[#5C5F66]">
          <span className="font-semibold text-[#1E1F22]">{row.currency}</span>
          {row.paymentTerms
            ? ` • ${row.paymentTerms}`
            : row.creditDays !== null
              ? ` • ${row.creditDays}d`
              : ''}
        </div>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      className: 'whitespace-nowrap',
      render: (row) => <CustomerStatusBadge isActive={row.isActive} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right whitespace-nowrap',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          <Link to={ROUTES.customerDetail(row.id)}>
            <Button variant="outline" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />}>
              View
            </Button>
          </Link>
          {canUpdate && (
            <Link to={ROUTES.customerEdit(row.id)}>
              <Button variant="outline" size="sm" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                Edit
              </Button>
            </Link>
          )}
        </div>
      ),
    },
  ];

  const totalCount = data?.meta?.total;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Customer Master"
        description="Manage prospect and active customer accounts, contacts, tax identifiers, and billing details."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Commercial' },
          { label: 'Customers' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {totalCount !== undefined && (
              <Badge tone="neutral">{totalCount} Total</Badge>
            )}
            <Button
              variant="outline"
              size="sm"
              isLoading={isFetching && !isLoading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {canCreate && (
              <Link to={ROUTES.CUSTOMER_CREATE}>
                <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  Create Customer
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              aria-label="Search customers"
              placeholder="Search code, name, legal name, GSTIN, PAN, city..."
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-8 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
            {searchInput && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => handleSearchChange('')}
                className="absolute right-2.5 top-2.5 rounded text-[#8E929B] hover:text-[#1E1F22]"
              >
                <X className="h-4 w-4" />
              </button>
            )}
          </div>

          <Select
            aria-label="Filter by customer type"
            value={customerTypeFilter}
            onChange={(e) => updateFilter('customerType', e.target.value)}
            options={[
              { value: '', label: 'All Customer Types' },
              { value: 'PROSPECT', label: 'Prospect' },
              { value: 'ACTIVE_CUSTOMER', label: 'Active Customer' },
            ]}
          />

          <Select
            aria-label="Filter by account status"
            value={isActiveParam}
            onChange={(e) => updateFilter('isActive', e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              { value: 'true', label: 'Active' },
              { value: 'false', label: 'Inactive' },
            ]}
          />

          <Select
            aria-label="Sort customers"
            value={sortValue}
            onChange={(e) => updateFilter('sort', e.target.value)}
            options={SORT_OPTIONS}
          />
        </div>

        {hasActiveFilters && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
            <span>Showing filtered customer results</span>
            <button
              type="button"
              onClick={clearFilters}
              className="font-semibold text-[#1E1F22] underline hover:text-[#8A6600]"
            >
              Clear filters
            </button>
          </div>
        )}

        {isLoading ? (
          <LoadingState label="Loading customer directory..." />
        ) : isError ? (
          <ErrorState
            message={getSafeCustomerErrorMessage(error, 'Failed to load customers')}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? 'No matching customers found' : 'No customers registered yet'}
            description={
              hasActiveFilters
                ? 'Adjust your search term or clear filters to see all customer records.'
                : 'Create your first customer record to begin logging enquiries, RFQs, and quotations.'
            }
            action={
              hasActiveFilters ? (
                <Button size="sm" variant="outline" onClick={clearFilters}>
                  Reset Filters
                </Button>
              ) : canCreate ? (
                <Link to={ROUTES.CUSTOMER_CREATE}>
                  <Button size="sm" variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                    Create Customer
                  </Button>
                </Link>
              ) : undefined
            }
          />
        ) : (
          <Table
            columns={columns}
            data={data.data}
            rowKey={(row) => row.id}
            pagination={data.meta}
            onPageChange={(nextPage) => {
              const next = new URLSearchParams(searchParams);
              next.set('page', String(nextPage));
              setSearchParams(next);
            }}
          />
        )}
      </Card>
    </div>
  );
}
