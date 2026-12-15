import { ArrowRight, FilterX, RefreshCw, Search } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { RfqItemStatusBadge, RfqStatusBadge } from '@/modules/rfqs/components/RfqBadges';
import { useAuthStore } from '@/store/auth.store';
import {
  DfmFeasibilityBadge,
  DfmReviewStatusBadge,
  DfmRiskBadge,
} from '../components/EngineeringBadges';
import { useEngineeringQueueQuery } from '../hooks/useEngineering';
import { DFM_REVIEW_STATUSES, DFM_RISK_LEVELS } from '../schemas/engineering.schema';
import type { DfmQueueFilters, DfmQueueSortBy } from '../types/engineering.types';
import { getSafeEngineeringErrorMessage } from '../utils/engineeringApiError';
import { formatEngineeringDate, formatEngineeringLabel } from '../utils/engineeringFormat';

const DEFAULT_FILTERS: DfmQueueFilters = {
  page: 1,
  limit: 20,
  search: '',
  reviewStatus: '',
  riskLevel: '',
  rfqStatus: '',
  itemStatus: '',
  unassignedOnly: false,
  sortBy: 'submissionDeadline',
  sortOrder: 'asc',
};

export function EngineeringQueuePage() {
  const user = useAuthStore((s) => s.user);
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');

  const [filters, setFilters] = useState<DfmQueueFilters>(DEFAULT_FILTERS);
  const [searchDraft, setSearchDraft] = useState('');

  const { data, isLoading, isFetching, isError, error, refetch } =
    useEngineeringQueueQuery(filters);

  const items = data?.data ?? [];
  const meta = data?.meta;

  const updateFilter = <K extends keyof DfmQueueFilters>(key: K, value: DfmQueueFilters[K]) => {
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
        title="Engineering & DFM Queue"
        description="Evaluate RFQ line items, manage controlled drawing revisions, log DFM findings, and approve manufacturing readiness."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Engineering & DFM Queue' },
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

      <Card>
        <div className="space-y-4">
          <form
            onSubmit={handleSearchSubmit}
            className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-6"
          >
            <div className="lg:col-span-2">
              <Input
                label="Search RFQ / Part / DFM"
                placeholder="Search RFQ #, part number, part name, DFM #..."
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
              />
            </div>

            <Select
              label="Review Status"
              value={filters.reviewStatus ?? ''}
              onChange={(e) =>
                updateFilter('reviewStatus', e.target.value as DfmQueueFilters['reviewStatus'])
              }
              options={[
                { value: '', label: 'All Review Statuses' },
                ...DFM_REVIEW_STATUSES.map((s) => ({
                  value: s,
                  label: formatEngineeringLabel(s),
                })),
              ]}
            />

            <Select
              label="Risk Level"
              value={filters.riskLevel ?? ''}
              onChange={(e) =>
                updateFilter('riskLevel', e.target.value as DfmQueueFilters['riskLevel'])
              }
              options={[
                { value: '', label: 'All Risk Levels' },
                ...DFM_RISK_LEVELS.map((r) => ({ value: r, label: r })),
              ]}
            />

            <Select
              label="Sort By"
              value={filters.sortBy ?? 'submissionDeadline'}
              onChange={(e) => updateFilter('sortBy', e.target.value as DfmQueueSortBy)}
              options={[
                { value: 'submissionDeadline', label: 'RFQ Deadline' },
                { value: 'rfqDate', label: 'RFQ Date' },
                { value: 'dfmCreatedAt', label: 'DFM Created At' },
                { value: 'rfqNumber', label: 'RFQ Number' },
                { value: 'lineNumber', label: 'Line Number' },
                { value: 'reviewStatus', label: 'Review Status' },
                { value: 'riskLevel', label: 'Risk Level' },
              ]}
            />

            <Select
              label="Order"
              value={filters.sortOrder ?? 'asc'}
              onChange={(e) => updateFilter('sortOrder', e.target.value as 'asc' | 'desc')}
              options={[
                { value: 'asc', label: 'Ascending' },
                { value: 'desc', label: 'Descending' },
              ]}
            />

            <div className="flex flex-wrap items-center justify-between gap-2 md:col-span-2 lg:col-span-6">
              <div className="flex flex-wrap items-center gap-4">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
                  <input
                    type="checkbox"
                    className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
                    checked={Boolean(filters.unassignedOnly)}
                    onChange={(e) => updateFilter('unassignedOnly', e.target.checked)}
                  />
                  Unassigned Reviews Only
                </label>

                <Select
                  label="Item Status"
                  value={filters.itemStatus ?? ''}
                  onChange={(e) =>
                    updateFilter('itemStatus', e.target.value as DfmQueueFilters['itemStatus'])
                  }
                  options={[
                    { value: '', label: 'All Active Item Statuses' },
                    { value: 'PENDING_REVIEW', label: 'Pending Review' },
                    { value: 'DFM_IN_PROGRESS', label: 'DFM In Progress' },
                    { value: 'DFM_APPROVED', label: 'DFM Approved' },
                  ]}
                />
              </div>

              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={resetFilters} leftIcon={<FilterX className="h-3.5 w-3.5" />}>
                  Clear
                </Button>
                <Button type="submit" variant="primary" size="sm" leftIcon={<Search className="h-3.5 w-3.5" />}>
                  Search
                </Button>
              </div>
            </div>
          </form>

          {isLoading ? (
            <LoadingState label="Loading Engineering / DFM queue..." />
          ) : isError ? (
            <ErrorState
              message={getSafeEngineeringErrorMessage(error, 'Failed to load Engineering queue')}
              onRetry={() => void refetch()}
            />
          ) : items.length === 0 ? (
            <EmptyState
              title="No RFQ items in engineering queue"
              description="Submit an RFQ with technical line items to FEASIBILITY PENDING or clear your active queue filters."
            />
          ) : (
            <>
              <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                      <th className="px-3 py-2.5">RFQ & Customer</th>
                      <th className="px-3 py-2.5">Line Item & Part</th>
                      <th className="px-3 py-2.5">Deadline / Revs</th>
                      <th className="px-3 py-2.5">Item Status</th>
                      <th className="px-3 py-2.5">Active DFM Review</th>
                      <th className="px-3 py-2.5">Risk & Outcome</th>
                      <th className="px-3 py-2.5">Engineer</th>
                      <th className="px-3 py-2.5 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DA]">
                    {items.map((row) => (
                      <tr key={row.rfqItemId} className="hover:bg-[#FAF9F5]">
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {canReadRfqs ? (
                              <Link
                                to={ROUTES.rfqDetail(row.rfqId)}
                                className="font-mono text-xs font-semibold text-[#1E1F22] underline-offset-2 hover:text-[#B58300] hover:underline"
                              >
                                {row.rfqNumber}
                              </Link>
                            ) : (
                              <span className="font-mono text-xs font-semibold text-[#1E1F22]">
                                {row.rfqNumber}
                              </span>
                            )}
                            <RfqStatusBadge status={row.rfqStatus} />
                          </div>
                          <div className="mt-0.5 text-xs text-[#5C5F66]">
                            {canReadCustomers ? (
                              <Link
                                to={ROUTES.customerDetail(row.customer.id)}
                                className="hover:underline"
                              >
                                {row.customer.name}
                              </Link>
                            ) : (
                              row.customer.name
                            )}
                          </div>
                        </td>

                        <td className="px-3 py-2.5">
                          <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                            #{row.lineNumber} {row.customerPartNumber}
                          </div>
                          <div className="text-xs text-[#5C5F66]">{row.partName}</div>
                          <div className="mt-0.5 font-mono text-[11px] text-[#8E929B]">
                            {row.quantity} {row.uom}
                            {row.materialSpec ? ` • ${row.materialSpec}` : ''}
                          </div>
                        </td>

                        <td className="px-3 py-2.5 text-xs">
                          <div className="text-[#1E1F22]">
                            {formatEngineeringDate(row.submissionDeadline)}
                          </div>
                          <div className="mt-0.5 text-[11px] text-[#5C5F66]">
                            {row.activeRevisionCount} active rev(s)
                          </div>
                        </td>

                        <td className="px-3 py-2.5">
                          <RfqItemStatusBadge status={row.itemStatus} />
                        </td>

                        <td className="px-3 py-2.5">
                          {row.activeReview ? (
                            <div className="space-y-1">
                              <div className="font-mono text-xs font-semibold text-[#1E1F22]">
                                {row.activeReview.dfmNumber} (Cycle #{row.activeReview.reviewCycleNumber})
                              </div>
                              <DfmReviewStatusBadge status={row.activeReview.status} />
                            </div>
                          ) : row.latestApprovedReview ? (
                            <div className="space-y-1">
                              <div className="font-mono text-xs font-semibold text-emerald-700">
                                {row.latestApprovedReview.dfmNumber}
                              </div>
                              <Badge tone="success">Approved</Badge>
                            </div>
                          ) : (
                            <span className="text-xs text-[#5C5F66]">Not Started</span>
                          )}
                        </td>

                        <td className="px-3 py-2.5">
                          {row.activeReview ? (
                            <div className="flex flex-col items-start gap-1">
                              <DfmRiskBadge risk={row.activeReview.riskLevel} />
                              <DfmFeasibilityBadge outcome={row.activeReview.feasibilityOutcome} />
                            </div>
                          ) : (
                            <span className="text-xs text-[#8E929B]">—</span>
                          )}
                        </td>

                        <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                          {row.activeReview?.assignedEngineer?.email ?? 'Unassigned'}
                        </td>

                        <td className="px-3 py-2.5 text-right whitespace-nowrap">
                          <Link to={ROUTES.engineeringItemDetail(row.rfqItemId)}>
                            <Button size="sm" variant="outline">
                              Open DFM
                              <ArrowRight className="ml-1.5 h-3.5 w-3.5" />
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              {meta && (
                <div className="flex flex-wrap items-center justify-between gap-2 pt-2 text-xs text-[#5C5F66]">
                  <span>
                    Showing page {meta.page} of {Math.max(meta.totalPages, 1)} ({meta.total} item
                    {meta.total === 1 ? '' : 's'})
                  </span>
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={meta.page <= 1}
                      onClick={() =>
                        setFilters((prev) => ({ ...prev, page: Math.max((prev.page ?? 1) - 1, 1) }))
                      }
                    >
                      Previous
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={meta.page >= meta.totalPages}
                      onClick={() =>
                        setFilters((prev) => ({ ...prev, page: (prev.page ?? 1) + 1 }))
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
    </div>
  );
}
