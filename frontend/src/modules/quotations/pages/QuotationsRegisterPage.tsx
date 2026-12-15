import { ArrowRight, FilterX, Plus, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QuotationStatusBadge, QuotationTaxRegimeBadge } from '../components/QuotationBadges';
import { useQuotationsListQuery } from '../hooks/useQuotations';
import { QUOTATION_STATUSES } from '../schemas/quotation.schema';
import type {
  QuotationListFilters,
  QuotationSortField,
  QuotationStatus,
} from '../types/quotations.types';
import { getSafeQuotationErrorMessage } from '../utils/quotationApiError';
import {
  formatQuotationDate,
  formatQuotationLabel,
  formatQuotationMoney,
  formatQuotationTimestamp,
} from '../utils/quotationFormat';

function buildInitialFilters(searchParams: URLSearchParams): QuotationListFilters {
  return {
    page: 1,
    limit: 20,
    search: searchParams.get('search') ?? '',
    customerId: searchParams.get('customerId') ?? '',
    primaryRfqId: searchParams.get('primaryRfqId') ?? '',
    status: (searchParams.get('status') as QuotationStatus | null) ?? '',
    quotationNumber: '',
    currencyCode: '',
    createdFrom: '',
    createdTo: '',
    sortBy: 'createdAt',
    sortOrder: 'desc',
  };
}

export function QuotationsRegisterPage() {
  const [searchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'quotations.records.create');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');

  const [filters, setFilters] = useState<QuotationListFilters>(() =>
    buildInitialFilters(searchParams),
  );
  const [searchDraft, setSearchDraft] = useState(() => searchParams.get('search') ?? '');

  const { data, isLoading, isFetching, isError, error, refetch } =
    useQuotationsListQuery(filters);

  const items = data?.data ?? [];
  const meta = data?.meta;

  const updateFilter = <K extends keyof QuotationListFilters>(
    key: K,
    value: QuotationListFilters[K],
  ) => {
    setFilters((prev) => ({
      ...prev,
      [key]: value,
      page: 1,
    }));
  };

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    updateFilter('search', searchDraft.trim());
  };

  const handleResetFilters = () => {
    setSearchDraft('');
    setFilters({
      page: 1,
      limit: 20,
      search: '',
      customerId: '',
      primaryRfqId: '',
      status: '',
      quotationNumber: '',
      currencyCode: '',
      createdFrom: '',
      createdTo: '',
      sortBy: 'createdAt',
      sortOrder: 'desc',
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Quotations Register"
        description="Manage customer commercial quotations linked to approved Engineering/DFM & Costing snapshots, revisions, taxes, and official PDFs."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Quotations' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              isLoading={isFetching}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {canCreate && (
              <Link to={ROUTES.QUOTATION_CREATE}>
                <Button variant="primary" size="sm" leftIcon={<Plus className="h-4 w-4" />}>
                  Create Quotation
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <Card title="Filter & Search Quotations">
        <form onSubmit={handleSearchSubmit} className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6">
          <div className="lg:col-span-2">
            <Input
              label="Search"
              placeholder="Quotation number or customer name..."
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
            />
          </div>

          <Select
            label="Status"
            value={filters.status ?? ''}
            onChange={(e) => updateFilter('status', e.target.value as QuotationStatus | '')}
            options={[
              { value: '', label: 'All Statuses' },
              ...QUOTATION_STATUSES.map((s) => ({
                value: s,
                label: formatQuotationLabel(s),
              })),
            ]}
          />

          <Input
            label="Currency"
            placeholder="e.g. INR, USD"
            maxLength={3}
            value={filters.currencyCode ?? ''}
            onChange={(e) => updateFilter('currencyCode', e.target.value.toUpperCase())}
          />

          <Select
            label="Sort By"
            value={filters.sortBy ?? 'createdAt'}
            onChange={(e) => updateFilter('sortBy', e.target.value as QuotationSortField)}
            options={[
              { value: 'createdAt', label: 'Created Date' },
              { value: 'updatedAt', label: 'Last Updated' },
              { value: 'quotationNumber', label: 'Quotation Number' },
              { value: 'status', label: 'Status' },
              { value: 'grandTotal', label: 'Grand Total' },
              { value: 'issueDate', label: 'Issue Date' },
              { value: 'validUntil', label: 'Valid Until' },
            ]}
          />

          <Select
            label="Order"
            value={filters.sortOrder ?? 'desc'}
            onChange={(e) => updateFilter('sortOrder', e.target.value as 'asc' | 'desc')}
            options={[
              { value: 'desc', label: 'Descending' },
              { value: 'asc', label: 'Ascending' },
            ]}
          />

          <Input
            label="Created From"
            type="date"
            value={filters.createdFrom ?? ''}
            onChange={(e) => updateFilter('createdFrom', e.target.value)}
          />

          <Input
            label="Created To"
            type="date"
            value={filters.createdTo ?? ''}
            onChange={(e) => updateFilter('createdTo', e.target.value)}
          />

          <div className="flex items-end justify-end gap-2 lg:col-span-4">
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<FilterX className="h-3.5 w-3.5" />}
              onClick={handleResetFilters}
            >
              Clear
            </Button>
            <Button
              type="submit"
              variant="primary"
              size="sm"
              leftIcon={<Search className="h-3.5 w-3.5" />}
            >
              Search
            </Button>
          </div>
        </form>
      </Card>

      <Card
        title={`Quotation Register (${meta?.total ?? items.length})`}
        subtitle="Showing server-paginated quotation revisions and authoritative backend commercial totals."
      >
        {isLoading ? (
          <LoadingState label="Loading quotations register..." />
        ) : isError ? (
          <ErrorState
            message={getSafeQuotationErrorMessage(error, 'Failed to load quotations register')}
            onRetry={() => void refetch()}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title="No quotations match the selected filters"
            description={
              canCreate
                ? 'Create a quotation from an RFQ with valid approved Costing sheets or broaden your search criteria.'
                : 'Try adjusting your filters or contact an administrator if quotations are missing.'
            }
          />
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2.5">Quotation</th>
                    <th className="px-3 py-2.5">Customer & RFQ</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Tax Regime</th>
                    <th className="px-3 py-2.5 text-right">Taxable / Grand Total</th>
                    <th className="px-3 py-2.5">Issue / Valid Until</th>
                    <th className="px-3 py-2.5 text-right">Workspace</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {items.map((row) => (
                    <tr key={row.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2.5">
                        <Link
                          to={ROUTES.quotationDetail(row.id)}
                          className="font-mono text-xs font-bold text-[#9A7400] hover:underline"
                        >
                          {row.displayNumber || row.quotationNumber}
                        </Link>
                        <div className="mt-0.5 text-[11px] text-[#8E929B]">
                          Updated {formatQuotationTimestamp(row.updatedAt)}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 text-xs">
                        {canReadCustomers ? (
                          <Link
                            to={ROUTES.customerDetail(row.customerId)}
                            className="font-medium text-[#1E1F22] hover:text-[#9A7400] hover:underline"
                          >
                            {row.customerNameSnapshot}
                          </Link>
                        ) : (
                          <span className="font-medium text-[#1E1F22]">
                            {row.customerNameSnapshot}
                          </span>
                        )}
                        {row.primaryRfqId && (
                          <div className="mt-0.5 text-[11px] text-[#5C5F66]">
                            {canReadRfqs ? (
                              <Link
                                to={ROUTES.rfqDetail(row.primaryRfqId)}
                                className="hover:text-[#9A7400] hover:underline"
                              >
                                Primary RFQ Linked
                              </Link>
                            ) : (
                              'Primary RFQ Linked'
                            )}
                          </div>
                        )}
                      </td>

                      <td className="px-3 py-2.5">
                        <QuotationStatusBadge status={row.status} />
                      </td>

                      <td className="px-3 py-2.5">
                        <QuotationTaxRegimeBadge
                          taxRegime={row.taxRegime}
                          gstSupplyType={null}
                        />
                      </td>

                      <td className="px-3 py-2.5 text-right font-mono text-xs">
                        <div className="font-bold text-[#1E1F22]">
                          {formatQuotationMoney(row.grandTotal, row.currencyCode)}
                        </div>
                        <div className="text-[11px] text-[#5C5F66]">
                          Taxable: {formatQuotationMoney(row.taxableSubtotal, row.currencyCode)}
                        </div>
                      </td>

                      <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                        <div>Issue: {formatQuotationDate(row.issueDate)}</div>
                        <div className="text-[11px]">Valid: {formatQuotationDate(row.validUntil)}</div>
                      </td>

                      <td className="px-3 py-2.5 text-right whitespace-nowrap">
                        <Link to={ROUTES.quotationDetail(row.id)}>
                          <Button size="sm" variant="outline">
                            Open
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {meta && meta.totalPages > 1 && (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E5E2DA] pt-3 text-xs text-[#5C5F66]">
                <div>
                  Page {meta.page} of {meta.totalPages} • Total {meta.total} quotations
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={meta.page <= 1}
                    onClick={() =>
                      setFilters((prev) => ({ ...prev, page: Math.max(1, (prev.page ?? 1) - 1) }))
                    }
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={meta.page >= meta.totalPages}
                    onClick={() =>
                      setFilters((prev) => ({
                        ...prev,
                        page: Math.min(meta.totalPages, (prev.page ?? 1) + 1),
                      }))
                    }
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
