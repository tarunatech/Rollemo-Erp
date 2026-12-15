import { Edit2, Eye, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { EnquiryPriorityBadge, EnquiryStatusBadge } from '../components/EnquiryBadges';
import {
  useEnquiriesListQuery,
  useEnquiryAssigneeUsersQuery,
  useEnquiryCustomerOptionsQuery,
} from '../hooks/useEnquiries';
import {
  ENQUIRY_PRIORITIES,
  ENQUIRY_SOURCES,
  ENQUIRY_STATUSES,
  isTerminalEnquiryStatus,
} from '../schemas/enquiry.schema';
import type {
  EnquiryDetailRecord,
  EnquiryPriority,
  EnquirySortField,
  EnquirySource,
  EnquiryStatus,
  SortOrder,
} from '../types/enquiries.types';
import { getSafeEnquiryErrorMessage } from '../utils/enquiryApiError';
import {
  formatEnquiryDate,
  formatEnquirySourceLabel,
  formatEnquiryStatusLabel,
} from '../utils/enquiryFormat';

type SortOptionValue = `${EnquirySortField}:${SortOrder}`;

const SORT_OPTIONS: ReadonlyArray<{ value: SortOptionValue; label: string }> = [
  { value: 'receivedAt:desc', label: 'Received Date (Newest)' },
  { value: 'receivedAt:asc', label: 'Received Date (Oldest)' },
  { value: 'targetQuoteDate:asc', label: 'Target Quote (Soonest)' },
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'priority:desc', label: 'Priority (High to Low)' },
  { value: 'enquiryNumber:desc', label: 'Enquiry No. (Z–A)' },
];

export function EnquiriesListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'enquiries.records.create');
  const canUpdate = hasPermission(user, 'enquiries.records.update');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadUsers = hasAnyPermission(user, ['admin.users.view', 'settings.users.read']);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawPage = Number(searchParams.get('page') || '1');
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const statusFilter = (searchParams.get('status') || '') as EnquiryStatus | '';
  const priorityFilter = (searchParams.get('priority') || '') as EnquiryPriority | '';
  const sourceFilter = (searchParams.get('source') || '') as EnquirySource | '';
  const customerIdFilter = searchParams.get('customerId') || '';
  const assignmentFilter = searchParams.get('assignment') || '';
  const receivedFrom = searchParams.get('receivedFrom') || '';
  const receivedTo = searchParams.get('receivedTo') || '';
  const sortValue = (searchParams.get('sort') || 'receivedAt:desc') as SortOptionValue;
  const [sortBy, sortOrder] = sortValue.split(':') as [EnquirySortField, SortOrder];

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput.trim(), 300);

  const unassignedOnly = assignmentFilter === 'UNASSIGNED' ? true : undefined;
  const assignedToUserId =
    assignmentFilter === 'ME'
      ? user?.id
      : assignmentFilter && assignmentFilter !== 'UNASSIGNED'
        ? assignmentFilter
        : undefined;

  const { data: customerOptionsPage } = useEnquiryCustomerOptionsQuery('', canReadCustomers);
  const { data: usersPage } = useEnquiryAssigneeUsersQuery(canReadUsers);

  const { data, isLoading, isFetching, isError, error, refetch } = useEnquiriesListQuery({
    page,
    limit: 20,
    search: debouncedSearch || undefined,
    status: statusFilter || undefined,
    priority: priorityFilter || undefined,
    source: sourceFilter || undefined,
    customerId: customerIdFilter || undefined,
    assignedToUserId,
    unassignedOnly,
    receivedFrom: receivedFrom ? `${receivedFrom}T00:00:00.000Z` : undefined,
    receivedTo: receivedTo ? `${receivedTo}T23:59:59.999Z` : undefined,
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

  const hasActiveFilters = Boolean(
    debouncedSearch ||
      statusFilter ||
      priorityFilter ||
      sourceFilter ||
      customerIdFilter ||
      assignmentFilter ||
      receivedFrom ||
      receivedTo,
  );

  const assignmentOptions: Array<{ value: string; label: string }> = [
    { value: '', label: 'All Owners' },
    { value: 'UNASSIGNED', label: 'Unassigned Only' },
    ...(user ? [{ value: 'ME', label: `Assigned to Me (${user.email})` }] : []),
    ...(usersPage?.data ?? [])
      .filter((u) => u.id !== user?.id)
      .map((u) => ({
        value: u.id,
        label: u.employeeProfile
          ? `${u.employeeProfile.firstName} ${u.employeeProfile.lastName}`.trim()
          : u.email,
      })),
  ];

  const columns: TableColumn<EnquiryDetailRecord>[] = [
    {
      key: 'enquiryNumber',
      header: 'Enquiry No.',
      className: 'whitespace-nowrap',
      render: (row) => (
        <Link
          to={ROUTES.enquiryDetail(row.id)}
          className="font-mono text-xs font-semibold text-[#1E1F22] hover:underline"
        >
          {row.enquiryNumber}
        </Link>
      ),
    },
    {
      key: 'subject',
      header: 'Subject & Source',
      render: (row) => (
        <div className="min-w-[180px]">
          <Link
            to={ROUTES.enquiryDetail(row.id)}
            className="font-semibold text-[#1E1F22] hover:underline"
          >
            {row.subject}
          </Link>
          <div className="text-xs text-[#5C5F66]">{formatEnquirySourceLabel(row.source)}</div>
        </div>
      ),
    },
    {
      key: 'customer',
      header: 'Customer',
      render: (row) =>
        row.customer ? (
          <div>
            {canReadCustomers ? (
              <Link
                to={ROUTES.customerDetail(row.customer.id)}
                className="text-xs font-semibold text-[#1E1F22] hover:underline"
              >
                {row.customer.name}
              </Link>
            ) : (
              <span className="text-xs font-semibold text-[#1E1F22]">{row.customer.name}</span>
            )}
            <div className="font-mono text-[11px] text-[#5C5F66]">{row.customer.customerCode}</div>
          </div>
        ) : (
          <span className="font-mono text-xs text-[#5C5F66]">{row.customerId}</span>
        ),
    },
    {
      key: 'dates',
      header: 'Received / Target',
      className: 'whitespace-nowrap',
      render: (row) => (
        <div className="text-xs">
          <div className="text-[#1E1F22]">{formatEnquiryDate(row.receivedAt)}</div>
          <div className="text-[#5C5F66]">
            {row.targetQuoteDate ? `Due ${formatEnquiryDate(row.targetQuoteDate)}` : 'No target'}
          </div>
        </div>
      ),
    },
    {
      key: 'assignedTo',
      header: 'Owner',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {row.assignedTo ? row.assignedTo.email : 'Unassigned'}
        </span>
      ),
    },
    {
      key: 'priority',
      header: 'Priority',
      className: 'whitespace-nowrap',
      render: (row) => <EnquiryPriorityBadge priority={row.priority} />,
    },
    {
      key: 'status',
      header: 'Status',
      className: 'whitespace-nowrap',
      render: (row) => <EnquiryStatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right whitespace-nowrap',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          <Link to={ROUTES.enquiryDetail(row.id)}>
            <Button variant="outline" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />}>
              View
            </Button>
          </Link>
          {canUpdate && !isTerminalEnquiryStatus(row.status) && (
            <Link to={ROUTES.enquiryEdit(row.id)}>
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
        title="Enquiry Register"
        description="Track inbound customer enquiries, assign commercial owners, review scope, and convert to RFQs."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Commercial' },
          { label: 'Enquiries' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {totalCount !== undefined && <Badge tone="neutral">{totalCount} Total</Badge>}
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
              <Link to={ROUTES.ENQUIRY_CREATE}>
                <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  Create Enquiry
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-4">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              aria-label="Search enquiries"
              placeholder="Search enquiry number, subject, customer code, or customer name..."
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
            aria-label="Filter by enquiry status"
            value={statusFilter}
            onChange={(e) => updateFilter('status', e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              ...ENQUIRY_STATUSES.map((s) => ({
                value: s,
                label: formatEnquiryStatusLabel(s),
              })),
            ]}
          />

          <Select
            aria-label="Filter by priority"
            value={priorityFilter}
            onChange={(e) => updateFilter('priority', e.target.value)}
            options={[
              { value: '', label: 'All Priorities' },
              ...ENQUIRY_PRIORITIES.map((p) => ({ value: p, label: p })),
            ]}
          />

          <Select
            aria-label="Filter by source"
            value={sourceFilter}
            onChange={(e) => updateFilter('source', e.target.value)}
            options={[
              { value: '', label: 'All Sources' },
              ...ENQUIRY_SOURCES.map((s) => ({
                value: s,
                label: formatEnquirySourceLabel(s),
              })),
            ]}
          />

          {canReadCustomers && (
            <Select
              aria-label="Filter by customer"
              value={customerIdFilter}
              onChange={(e) => updateFilter('customerId', e.target.value)}
              options={[
                { value: '', label: 'All Customers' },
                ...(customerOptionsPage?.data ?? []).map((c) => ({
                  value: c.id,
                  label: `${c.customerCode} — ${c.name}`,
                })),
              ]}
            />
          )}

          <Select
            aria-label="Filter by owner"
            value={assignmentFilter}
            onChange={(e) => updateFilter('assignment', e.target.value)}
            options={assignmentOptions}
          />

          <Select
            aria-label="Sort enquiries"
            value={sortValue}
            onChange={(e) => updateFilter('sort', e.target.value)}
            options={SORT_OPTIONS}
          />
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="Received From"
            type="date"
            aria-label="Received from date"
            value={receivedFrom}
            onChange={(e) => updateFilter('receivedFrom', e.target.value)}
          />
          <Input
            label="Received To"
            type="date"
            aria-label="Received to date"
            value={receivedTo}
            onChange={(e) => updateFilter('receivedTo', e.target.value)}
          />
        </div>

        {hasActiveFilters && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
            <span>Showing filtered enquiry results</span>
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
          <LoadingState label="Loading enquiries..." />
        ) : isError ? (
          <ErrorState
            message={getSafeEnquiryErrorMessage(error, 'Failed to load enquiries')}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? 'No matching enquiries found' : 'No enquiries logged yet'}
            description={
              hasActiveFilters
                ? 'Adjust your filters or clear search terms to see all enquiries.'
                : 'Log your first customer enquiry to initiate the commercial engineering workflow.'
            }
            action={
              hasActiveFilters ? (
                <Button size="sm" variant="outline" onClick={clearFilters}>
                  Reset Filters
                </Button>
              ) : canCreate ? (
                <Link to={ROUTES.ENQUIRY_CREATE}>
                  <Button size="sm" variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                    Create Enquiry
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
