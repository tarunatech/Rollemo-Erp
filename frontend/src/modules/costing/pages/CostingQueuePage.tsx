import { ArrowRight, FilterX, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useEngineeringQueueQuery } from '@/modules/engineering/hooks/useEngineering';
import { RfqItemStatusBadge, RfqStatusBadge } from '@/modules/rfqs/components/RfqBadges';
import { useAuthStore } from '@/store/auth.store';
import { CostingStatusBadge, CostingValidityBadge } from '../components/CostingBadges';
import { useCostingSheetsListQuery } from '../hooks/useCosting';
import { COSTING_STATUSES } from '../schemas/costing.schema';
import type { CostingSheetListFilters, CostingSheetSortBy } from '../types/costing.types';
import { getSafeCostingErrorMessage } from '../utils/costingApiError';
import {
  formatCostingLabel,
  formatCostingMoney,
  formatCostingPct,
  formatCostingTimestamp,
} from '../utils/costingFormat';

const DEFAULT_FILTERS: CostingSheetListFilters = {
  page: 1,
  limit: 20,
  search: '',
  status: '',
  onlyValidApproved: false,
  onlyInvalidated: false,
  sortBy: 'costingCreatedAt',
  sortOrder: 'desc',
};

type QueueMode = 'sheets' | 'ready';

export function CostingQueuePage() {
  const user = useAuthStore((s) => s.user);
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadDfm = hasPermission(user, 'engineering.dfm.read');

  const [mode, setMode] = useState<QueueMode>('sheets');
  const [filters, setFilters] = useState<CostingSheetListFilters>(DEFAULT_FILTERS);
  const [searchDraft, setSearchDraft] = useState('');

  const { data, isLoading, isFetching, isError, error, refetch } =
    useCostingSheetsListQuery(filters);

  const readyDfmQuery = useEngineeringQueueQuery(
    {
      page: 1,
      limit: 20,
      itemStatus: 'DFM_APPROVED',
      sortBy: 'submissionDeadline',
      sortOrder: 'asc',
    },
    canReadDfm,
  );

  const sheets = data?.items ?? [];
  const pagination = data?.pagination;
  const readyItems = canReadDfm ? (readyDfmQuery.data?.data ?? []) : [];

  const updateFilter = <K extends keyof CostingSheetListFilters>(
    key: K,
    value: CostingSheetListFilters[K],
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

  const resetFilters = () => {
    setSearchDraft('');
    setFilters(DEFAULT_FILTERS);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Costing Queue & Sheets"
        description="Prepare manufacturing cost estimates from approved DFM baselines, calculate fixed-point prices, and manage approval snapshots."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Costing Queue' },
        ]}
        actions={
          <Button
            variant="outline"
            size="sm"
            isLoading={isFetching && !isLoading}
            leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void refetch()}
          >
            Refresh
          </Button>
        }
      />

      {canReadDfm && (
        <div role="tablist" aria-label="Costing queue views" className="flex flex-wrap gap-2">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'sheets'}
            onClick={() => setMode('sheets')}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'sheets'
                ? 'bg-[#1E1F22] text-white'
                : 'bg-[#F5F4F0] text-[#5C5F66] hover:text-[#1E1F22]'
            }`}
          >
            Costing Sheets ({pagination?.total ?? sheets.length})
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'ready'}
            onClick={() => setMode('ready')}
            className={`cursor-pointer rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              mode === 'ready'
                ? 'bg-[#1E1F22] text-white'
                : 'bg-[#F5F4F0] text-[#5C5F66] hover:text-[#1E1F22]'
            }`}
          >
            DFM-Approved Ready Items ({readyItems.length})
          </button>
        </div>
      )}

      {mode === 'ready' && canReadDfm ? (
        <Card
          title="DFM-Approved RFQ Line Items Ready for Costing"
          subtitle="Items that passed engineering DFM approval and can open or initiate Costing sheets"
        >
          {readyDfmQuery.isLoading ? (
            <LoadingState label="Loading DFM-approved items..." />
          ) : readyDfmQuery.isError ? (
            <ErrorState
              message={getSafeCostingErrorMessage(
                readyDfmQuery.error,
                'Failed to load DFM-approved items',
              )}
              onRetry={() => void readyDfmQuery.refetch()}
            />
          ) : readyItems.length === 0 ? (
            <EmptyState
              title="No DFM-approved items waiting"
              description="Items move here automatically once an Engineering DFM review is approved."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2.5">RFQ & Customer</th>
                    <th className="px-3 py-2.5">Part Number & Quantity</th>
                    <th className="px-3 py-2.5">Item Status</th>
                    <th className="px-3 py-2.5">Approved DFM</th>
                    <th className="px-3 py-2.5 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {readyItems.map((row) => (
                    <tr key={row.rfqItemId} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="font-mono text-xs font-semibold text-[#1E1F22]">
                            {row.rfqNumber}
                          </span>
                          <RfqStatusBadge status={row.rfqStatus} />
                        </div>
                        <div className="text-xs text-[#5C5F66]">{row.customer.name}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                          #{row.lineNumber} {row.customerPartNumber}
                        </div>
                        <div className="text-xs text-[#5C5F66]">
                          {row.partName} ({row.quantity} {row.uom})
                        </div>
                      </td>
                      <td className="px-3 py-2.5">
                        <RfqItemStatusBadge status={row.itemStatus} />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-xs text-emerald-700">
                        {row.latestApprovedReview?.dfmNumber ?? 'DFM Approved'}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Link to={ROUTES.costingItemWorkspace(row.rfqItemId)}>
                          <Button size="sm" variant="primary">
                            Open Costing Workspace
                            <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                          </Button>
                        </Link>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      ) : (
        <Card>
          <div className="space-y-4">
            <form
              onSubmit={handleSearchSubmit}
              className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-5"
            >
              <div className="lg:col-span-2">
                <Input
                  label="Search Costing / RFQ / Part"
                  placeholder="Search costing #, RFQ #, part #, customer..."
                  value={searchDraft}
                  onChange={(e) => setSearchDraft(e.target.value)}
                />
              </div>

              <Select
                label="Sheet Status"
                value={filters.status ?? ''}
                onChange={(e) =>
                  updateFilter('status', e.target.value as CostingSheetListFilters['status'])
                }
                options={[
                  { value: '', label: 'All Costing Statuses' },
                  ...COSTING_STATUSES.map((s) => ({
                    value: s,
                    label: formatCostingLabel(s),
                  })),
                ]}
              />

              <Select
                label="Sort By"
                value={filters.sortBy ?? 'costingCreatedAt'}
                onChange={(e) => updateFilter('sortBy', e.target.value as CostingSheetSortBy)}
                options={[
                  { value: 'costingCreatedAt', label: 'Created Date' },
                  { value: 'costingUpdatedAt', label: 'Last Updated' },
                  { value: 'costingNumber', label: 'Costing Number' },
                  { value: 'versionNumber', label: 'Version' },
                  { value: 'status', label: 'Status' },
                  { value: 'recommendedSellingPricePerUnit', label: 'Unit Selling Price' },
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

              <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2 lg:col-span-5">
                <div className="flex flex-wrap items-center gap-4">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                      checked={Boolean(filters.onlyValidApproved)}
                      onChange={(e) => updateFilter('onlyValidApproved', e.target.checked)}
                    />
                    Only Valid Approved
                  </label>
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
                    <input
                      type="checkbox"
                      className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                      checked={Boolean(filters.onlyInvalidated)}
                      onChange={(e) => updateFilter('onlyInvalidated', e.target.checked)}
                    />
                    Only Stale / Invalidated
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={resetFilters}
                    leftIcon={<FilterX className="h-3.5 w-3.5" />}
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
              </div>
            </form>

            {isLoading ? (
              <LoadingState label="Loading costing queue..." />
            ) : isError ? (
              <ErrorState
                message={getSafeCostingErrorMessage(error, 'Failed to load costing sheets')}
                onRetry={() => void refetch()}
              />
            ) : sheets.length === 0 ? (
              <EmptyState
                title="No costing sheets found"
                description="Create an initial costing sheet from any DFM-approved RFQ line item or clear your active filters."
              />
            ) : (
              <>
                <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                        <th className="px-3 py-2.5">Costing Sheet</th>
                        <th className="px-3 py-2.5">RFQ & Customer</th>
                        <th className="px-3 py-2.5">Line Part & DFM</th>
                        <th className="px-3 py-2.5">Status & Validity</th>
                        <th className="px-3 py-2.5">Unit Price / Margin</th>
                        <th className="px-3 py-2.5">Engineer</th>
                        <th className="px-3 py-2.5 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DA]">
                      {sheets.map((row) => (
                        <tr key={row.id} className="hover:bg-[#FAF9F5]">
                          <td className="px-3 py-2.5">
                            <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                              {row.costingNumber} (v{row.versionNumber})
                            </div>
                            <div className="mt-0.5 text-[11px] text-[#5C5F66]">
                              Updated {formatCostingTimestamp(row.updatedAt)}
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="flex flex-wrap items-center gap-1.5">
                              {canReadRfqs ? (
                                <Link
                                  to={ROUTES.rfqDetail(row.rfqId)}
                                  className="font-mono text-xs font-semibold text-[#1E1F22] hover:text-[#B58300] hover:underline"
                                >
                                  {row.rfqNumber}
                                </Link>
                              ) : (
                                <span className="font-mono text-xs font-semibold text-[#1E1F22]">
                                  {row.rfqNumber}
                                </span>
                              )}
                              <Badge tone="neutral">{formatCostingLabel(row.rfqStatus)}</Badge>
                            </div>
                            <div className="mt-0.5 text-xs text-[#5C5F66]">
                              {canReadCustomers ? (
                                <Link
                                  to={ROUTES.customerDetail(row.customerId)}
                                  className="hover:underline"
                                >
                                  {row.customerName}
                                </Link>
                              ) : (
                                row.customerName
                              )}
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                              #{row.lineNumber} {row.customerPartNumber}
                            </div>
                            <div className="text-xs text-[#5C5F66]">
                              {row.partDescription || '—'}
                            </div>
                            <div className="mt-0.5 font-mono text-[11px] text-[#8E929B]">
                              Qty: {row.baseQuantity} {row.unitOfMeasure} • DFM: {row.dfmNumber}
                            </div>
                          </td>

                          <td className="px-3 py-2.5">
                            <div className="flex flex-col items-start gap-1">
                              <CostingStatusBadge status={row.status} />
                              <CostingValidityBadge
                                isEngineeringValid={row.isEngineeringValid}
                                hasUnacknowledgedInvalidation={row.hasUnacknowledgedInvalidation}
                              />
                            </div>
                          </td>

                          <td className="px-3 py-2.5 font-mono text-xs">
                            <div className="font-semibold text-[#1E1F22]">
                              {formatCostingMoney(
                                row.recommendedSellingPricePerUnit,
                                row.currencyCode,
                              )}
                            </div>
                            <div className="text-[11px] text-[#5C5F66]">
                              Margin: {formatCostingPct(row.effectiveMarginPct)}
                            </div>
                          </td>

                          <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                            {row.assignedToEmail ?? 'Unassigned'}
                          </td>

                          <td className="px-3 py-2.5 text-right whitespace-nowrap">
                            <Link to={ROUTES.costingItemWorkspace(row.rfqItemId, row.id)}>
                              <Button size="sm" variant="outline">
                                Open Sheet
                                <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {pagination && (
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[#5C5F66]">
                    <span>
                      Showing page {pagination.page} of {Math.max(pagination.totalPages, 1)} (
                      {pagination.total} sheet{pagination.total === 1 ? '' : 's'})
                    </span>
                    <div className="flex items-center gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pagination.page <= 1}
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            page: Math.max((prev.page ?? 1) - 1, 1),
                          }))
                        }
                      >
                        Previous
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={pagination.page >= pagination.totalPages}
                        onClick={() =>
                          setFilters((prev) => ({
                            ...prev,
                            page: (prev.page ?? 1) + 1,
                          }))
                        }
                      >
                        Next
                      </Button>
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        </Card>
      )}
    </div>
  );
}
