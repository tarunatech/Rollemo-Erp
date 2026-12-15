import { Edit2, Eye, Plus, RefreshCw, Search, X } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import {
  useEnquiryAssigneeUsersQuery,
  useEnquiryCustomerOptionsQuery,
} from '@/modules/enquiries/hooks/useEnquiries';
import { useAuthStore } from '@/store/auth.store';
import { RfqStatusBadge } from '../components/RfqBadges';
import { useRfqsListQuery } from '../hooks/useRfqs';
import { isEditableRfqStatus, RFQ_STATUSES } from '../schemas/rfq.schema';
import type {
  RfqListItemRecord,
  RfqSortField,
  RfqStatus,
  SortOrder,
} from '../types/rfqs.types';
import { getSafeRfqErrorMessage } from '../utils/rfqApiError';
import { formatRfqDate, formatRfqStatusLabel } from '../utils/rfqFormat';

type SortOptionValue = `${RfqSortField}:${SortOrder}`;

const SORT_OPTIONS: ReadonlyArray<{ value: SortOptionValue; label: string }> = [
  { value: 'rfqDate:desc', label: 'RFQ Date (Newest)' },
  { value: 'rfqDate:asc', label: 'RFQ Date (Oldest)' },
  { value: 'submissionDeadline:asc', label: 'Deadline (Soonest)' },
  { value: 'updatedAt:desc', label: 'Recently Updated' },
  { value: 'rfqNumber:desc', label: 'RFQ No. (Z–A)' },
  { value: 'status:asc', label: 'Status (A–Z)' },
];

export function RfqsListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'rfqs.records.create');
  const canUpdate = hasPermission(user, 'rfqs.records.update');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadEnquiries = hasPermission(user, 'enquiries.records.read');
  const canReadUsers = hasAnyPermission(user, ['admin.users.view', 'settings.users.read']);

  const [searchParams, setSearchParams] = useSearchParams();
  const rawPage = Number(searchParams.get('page') || '1');
  const page = Number.isInteger(rawPage) && rawPage >= 1 ? rawPage : 1;
  const statusFilter = (searchParams.get('status') || '') as RfqStatus | '';
  const customerIdFilter = searchParams.get('customerId') || '';
  const enquiryIdFilter = searchParams.get('enquiryId') || '';
  const assignmentFilter = searchParams.get('assignment') || '';
  const rfqDateFrom = searchParams.get('rfqDateFrom') || '';
  const rfqDateTo = searchParams.get('rfqDateTo') || '';
  const deadlineFrom = searchParams.get('deadlineFrom') || '';
  const deadlineTo = searchParams.get('deadlineTo') || '';
  const sortValue = (searchParams.get('sort') || 'rfqDate:desc') as SortOptionValue;
  const [sortBy, sortOrder] = sortValue.split(':') as [RfqSortField, SortOrder];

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

  const { data, isLoading, isFetching, isError, error, refetch } = useRfqsListQuery({
    page,
    limit: 20,
    search: debouncedSearch || undefined,
    status: statusFilter || undefined,
    customerId: customerIdFilter || undefined,
    enquiryId: enquiryIdFilter || undefined,
    assignedToUserId,
    unassignedOnly,
    rfqDateFrom: rfqDateFrom ? `${rfqDateFrom}T00:00:00.000Z` : undefined,
    rfqDateTo: rfqDateTo ? `${rfqDateTo}T23:59:59.999Z` : undefined,
    deadlineFrom: deadlineFrom ? `${deadlineFrom}T00:00:00.000Z` : undefined,
    deadlineTo: deadlineTo ? `${deadlineTo}T23:59:59.999Z` : undefined,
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
      customerIdFilter ||
      enquiryIdFilter ||
      assignmentFilter ||
      rfqDateFrom ||
      rfqDateTo ||
      deadlineFrom ||
      deadlineTo,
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

  const columns: TableColumn<RfqListItemRecord>[] = [
    {
      key: 'rfqNumber',
      header: 'RFQ No.',
      className: 'whitespace-nowrap',
      render: (row) => (
        <Link
          to={ROUTES.rfqDetail(row.id)}
          className="font-mono text-xs font-semibold text-[#1E1F22] hover:underline"
        >
          {row.rfqNumber}
        </Link>
      ),
    },
    {
      key: 'customer',
      header: 'Customer & Ref',
      render: (row) => (
        <div>
          {row.customer ? (
            canReadCustomers ? (
              <Link
                to={ROUTES.customerDetail(row.customer.id)}
                className="text-xs font-semibold text-[#1E1F22] hover:underline"
              >
                {row.customer.name}
              </Link>
            ) : (
              <span className="text-xs font-semibold text-[#1E1F22]">{row.customer.name}</span>
            )
          ) : (
            <span className="font-mono text-xs text-[#5C5F66]">{row.customerId}</span>
          )}
          <div className="text-[11px] text-[#5C5F66]">
            {row.customer ? `${row.customer.customerCode}` : ''}
            {row.customerRfqRef ? ` • Ref: ${row.customerRfqRef}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'enquiry',
      header: 'Source Enquiry',
      render: (row) =>
        row.enquiry ? (
          <div>
            {canReadEnquiries ? (
              <Link
                to={ROUTES.enquiryDetail(row.enquiry.id)}
                className="font-mono text-xs font-semibold text-[#1E1F22] hover:underline"
              >
                {row.enquiry.enquiryNumber}
              </Link>
            ) : (
              <span className="font-mono text-xs font-semibold text-[#1E1F22]">
                {row.enquiry.enquiryNumber}
              </span>
            )}
            <div className="max-w-[200px] truncate text-[11px] text-[#5C5F66]">
              {row.enquiry.subject}
            </div>
          </div>
        ) : (
          <span className="text-xs text-[#5C5F66]">Standalone</span>
        ),
    },
    {
      key: 'dates',
      header: 'RFQ Date / Deadline',
      className: 'whitespace-nowrap',
      render: (row) => (
        <div className="text-xs">
          <div className="text-[#1E1F22]">{formatRfqDate(row.rfqDate)}</div>
          <div className="text-[#5C5F66]">
            {row.submissionDeadline
              ? `Due ${formatRfqDate(row.submissionDeadline)}`
              : 'No deadline'}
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
      key: 'currency',
      header: 'Currency',
      className: 'whitespace-nowrap',
      render: (row) => <span className="font-mono text-xs font-semibold">{row.currency}</span>,
    },
    {
      key: 'status',
      header: 'Status',
      className: 'whitespace-nowrap',
      render: (row) => <RfqStatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right whitespace-nowrap',
      render: (row) => (
        <div className="flex justify-end gap-1.5">
          <Link to={ROUTES.rfqDetail(row.id)}>
            <Button variant="outline" size="sm" leftIcon={<Eye className="h-3.5 w-3.5" />}>
              View
            </Button>
          </Link>
          {canUpdate && isEditableRfqStatus(row.status) && (
            <Link to={ROUTES.rfqEdit(row.id)}>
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
        title="RFQ Register"
        description="Manage standalone and enquiry-converted Requests for Quotation, line items, commercial terms, and engineering readiness."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Commercial' },
          { label: 'RFQs' },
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
              <Link to={ROUTES.RFQ_CREATE}>
                <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  Create RFQ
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
              aria-label="Search RFQs"
              placeholder="Search RFQ no., customer ref, customer, enquiry, or part number..."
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
            aria-label="Filter by RFQ status"
            value={statusFilter}
            onChange={(e) => updateFilter('status', e.target.value)}
            options={[
              { value: '', label: 'All Statuses' },
              ...RFQ_STATUSES.map((s) => ({ value: s, label: formatRfqStatusLabel(s) })),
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
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Input
            label="RFQ Date From"
            type="date"
            aria-label="RFQ date from"
            value={rfqDateFrom}
            onChange={(e) => updateFilter('rfqDateFrom', e.target.value)}
          />
          <Input
            label="RFQ Date To"
            type="date"
            aria-label="RFQ date to"
            value={rfqDateTo}
            onChange={(e) => updateFilter('rfqDateTo', e.target.value)}
          />
          <Input
            label="Deadline From"
            type="date"
            aria-label="Deadline from"
            value={deadlineFrom}
            onChange={(e) => updateFilter('deadlineFrom', e.target.value)}
          />
          <Input
            label="Deadline To"
            type="date"
            aria-label="Deadline to"
            value={deadlineTo}
            onChange={(e) => updateFilter('deadlineTo', e.target.value)}
          />
          <Select
            label="Sort By"
            aria-label="Sort RFQs"
            value={sortValue}
            onChange={(e) => updateFilter('sort', e.target.value)}
            options={SORT_OPTIONS}
          />
        </div>

        {hasActiveFilters && (
          <div className="mb-4 flex items-center justify-between rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
            <span>Showing filtered RFQ results</span>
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
          <LoadingState label="Loading RFQs..." />
        ) : isError ? (
          <ErrorState
            message={getSafeRfqErrorMessage(error, 'Failed to load RFQs')}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title={hasActiveFilters ? 'No matching RFQs found' : 'No RFQs registered yet'}
            description={
              hasActiveFilters
                ? 'Adjust your filters or clear search terms to see all RFQs.'
                : 'Create a standalone RFQ or convert an active commercial enquiry to start part costing.'
            }
            action={
              hasActiveFilters ? (
                <Button size="sm" variant="outline" onClick={clearFilters}>
                  Reset Filters
                </Button>
              ) : canCreate ? (
                <Link to={ROUTES.RFQ_CREATE}>
                  <Button size="sm" variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                    Create RFQ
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
