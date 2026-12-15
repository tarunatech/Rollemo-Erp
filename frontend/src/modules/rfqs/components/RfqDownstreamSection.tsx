import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { useRfqDownstreamVisibilityQueries } from '../hooks/useRfqs';
import { getSafeRfqErrorMessage } from '../utils/rfqApiError';
import { RfqItemStatusBadge } from './RfqBadges';

interface RfqDownstreamSectionProps {
  rfqId: string;
  canReadDfm: boolean;
  canReadCosting: boolean;
  canReadQuotations: boolean;
}

export function RfqDownstreamSection({
  rfqId,
  canReadDfm,
  canReadCosting,
  canReadQuotations,
}: RfqDownstreamSectionProps) {
  const user = useAuthStore((s) => s.user);
  const canCreateQuotations = hasPermission(user, 'quotations.records.create');
  const hasAnyAccess = canReadDfm || canReadCosting || canReadQuotations;
  const { dfmQueueQuery, costingSummaryQuery, quotationsQuery } =
    useRfqDownstreamVisibilityQueries(rfqId, {
      canReadDfm,
      canReadCosting,
      canReadQuotations,
    });

  if (!hasAnyAccess) {
    return (
      <Card title="Downstream Engineering, Costing & Quotations">
        <EmptyState
          title="Downstream read permissions required"
          description="Assign engineering.dfm.read, costing.sheets.read, or quotations.records.read to view downstream workflow status for this RFQ."
        />
      </Card>
    );
  }

  return (
    <div className="space-y-5">
      {canReadDfm && (
        <Card
          title="Engineering / DFM Status (Read-Only)"
          subtitle="Active Design for Manufacturing review cycles per RFQ line item; open any item to manage DFM reviews."
        >
          {dfmQueueQuery.isLoading ? (
            <LoadingState label="Loading Engineering / DFM status..." />
          ) : dfmQueueQuery.isError ? (
            <ErrorState
              message={getSafeRfqErrorMessage(
                dfmQueueQuery.error,
                'Failed to load Engineering / DFM status',
              )}
              onRetry={() => void dfmQueueQuery.refetch()}
            />
          ) : (dfmQueueQuery.data?.data ?? []).length === 0 ? (
            <EmptyState
              title="No active DFM queue items"
              description="Submit this RFQ to FEASIBILITY PENDING and add line items to initiate Engineering DFM reviews."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2">Line / Part</th>
                    <th className="px-3 py-2">Item Status</th>
                    <th className="px-3 py-2">Active DFM Review</th>
                    <th className="px-3 py-2">Review Status</th>
                    <th className="px-3 py-2">Risk / Outcome</th>
                    <th className="px-3 py-2">Engineer</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {(dfmQueueQuery.data?.data ?? []).map((row) => (
                    <tr key={row.rfqItemId}>
                      <td className="px-3 py-2">
                        <span className="font-mono text-xs font-semibold">
                          #{row.lineNumber} {row.customerPartNumber}
                        </span>
                        <div className="text-xs text-[#5C5F66]">{row.partName}</div>
                      </td>
                      <td className="px-3 py-2">
                        <RfqItemStatusBadge status={row.itemStatus} />
                      </td>
                      <td className="px-3 py-2 font-mono text-xs text-[#1E1F22]">
                        {row.activeReview
                          ? `${row.activeReview.dfmNumber} (Cycle ${row.activeReview.reviewCycleNumber})`
                          : 'Not started'}
                      </td>
                      <td className="px-3 py-2">
                        {row.activeReview ? (
                          <Badge tone="info">{row.activeReview.status}</Badge>
                        ) : (
                          '—'
                        )}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {row.activeReview
                          ? [row.activeReview.riskLevel, row.activeReview.feasibilityOutcome]
                              .filter(Boolean)
                              .join(' • ') || 'Pending assessment'
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {row.activeReview?.assignedEngineer?.email ?? 'Unassigned'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link to={ROUTES.engineeringItemDetail(row.rfqItemId)}>
                          <Button size="sm" variant="outline">
                            Open DFM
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
      )}

      {canReadCosting && (
        <Card
          title="Costing Summary (Read-Only)"
          subtitle="Approved costing snapshots and quotation readiness; open an item to manage costing sheets."
        >
          {costingSummaryQuery.isLoading ? (
            <LoadingState label="Loading Costing summary..." />
          ) : costingSummaryQuery.isError ? (
            <ErrorState
              message={getSafeRfqErrorMessage(
                costingSummaryQuery.error,
                'Failed to load Costing summary',
              )}
              onRetry={() => void costingSummaryQuery.refetch()}
            />
          ) : costingSummaryQuery.data ? (
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
                <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                    Active Items
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#1E1F22]">
                    {costingSummaryQuery.data.totals.activeItemsCount}
                  </div>
                </div>
                <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                    DFM Approved
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#1E1F22]">
                    {costingSummaryQuery.data.totals.dfmApprovedItemsCount}
                  </div>
                </div>
                <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                    Costed Items
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#1E1F22]">
                    {costingSummaryQuery.data.totals.costedItemsCount}
                  </div>
                </div>
                <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                    Valid Costings
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#1E1F22]">
                    {costingSummaryQuery.data.totals.validApprovedCostingsCount}
                  </div>
                </div>
                <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                    Stale Costings
                  </div>
                  <div className="mt-1 text-lg font-bold text-[#1E1F22]">
                    {costingSummaryQuery.data.totals.staleApprovedCostingsCount}
                  </div>
                </div>
                <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <div className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                    Quote Ready
                  </div>
                  <div className="mt-1">
                    <Badge tone={costingSummaryQuery.data.totals.readyForQuotation ? 'success' : 'neutral'}>
                      {costingSummaryQuery.data.totals.readyForQuotation ? 'Yes' : 'No'}
                    </Badge>
                  </div>
                </div>
              </div>

              {costingSummaryQuery.data.items.length > 0 && (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-sm">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                        <th className="px-3 py-2">Line / Part</th>
                        <th className="px-3 py-2">Approved Costing</th>
                        <th className="px-3 py-2">Unit Selling Price</th>
                        <th className="px-3 py-2">Margin %</th>
                        <th className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DA]">
                      {costingSummaryQuery.data.items.map((item) => (
                        <tr key={item.rfqItemId}>
                          <td className="px-3 py-2 text-xs">
                            <span className="font-mono font-semibold">
                              #{item.lineNumber} {item.customerPartNumber}
                            </span>{' '}
                            — {item.partName}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span>
                                {item.approvedCosting
                                  ? `${item.approvedCosting.costingNumber} (v${item.approvedCosting.versionNumber})`
                                  : 'Pending approved costing'}
                              </span>
                              {item.itemStatus === 'CANCELLED' && (
                                <Badge tone="neutral">Cancelled</Badge>
                              )}
                              {item.approvedCosting?.isEngineeringValid === false && (
                                <Badge tone="danger">Stale / Invalidated</Badge>
                              )}
                            </div>
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">
                            {item.approvedCosting?.recommendedSellingPricePerUnit
                              ? `${item.approvedCosting.currencyCode} ${item.approvedCosting.recommendedSellingPricePerUnit}`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 font-mono text-xs">
                            {item.approvedCosting?.effectiveMarginPct
                              ? `${item.approvedCosting.effectiveMarginPct}%`
                              : '—'}
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Link
                              to={ROUTES.costingItemWorkspace(
                                item.rfqItemId,
                                item.approvedCosting?.id,
                              )}
                            >
                              <Button size="sm" variant="outline">
                                Open Costing
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          ) : null}
        </Card>
      )}

      {canReadQuotations && (
        <Card
          title={`Linked Quotations (${quotationsQuery.data?.meta?.total ?? quotationsQuery.data?.data.length ?? 0})`}
          subtitle="Customer quotations linked to this primary RFQ and approved Costing snapshots."
          actions={
            canCreateQuotations ? (
              <Link
                to={ROUTES.quotationCreate({
                  rfqId,
                  customerId: costingSummaryQuery.data?.rfq.customerId,
                })}
              >
                <Button size="sm" variant="primary">
                  Create Quotation
                </Button>
              </Link>
            ) : undefined
          }
        >
          {quotationsQuery.isLoading ? (
            <LoadingState label="Loading linked quotations..." />
          ) : quotationsQuery.isError ? (
            <ErrorState
              message={getSafeRfqErrorMessage(
                quotationsQuery.error,
                'Failed to load linked quotations',
              )}
              onRetry={() => void quotationsQuery.refetch()}
            />
          ) : (quotationsQuery.data?.data ?? []).length === 0 ? (
            <EmptyState
              title="No quotations prepared yet"
              description="Quotations generated from approved costing sheets linked to this RFQ appear here."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2">Quotation</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Grand Total</th>
                    <th className="px-3 py-2">Issue Date</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {(quotationsQuery.data?.data ?? []).map((q) => (
                    <tr key={q.id}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        <Link
                          to={ROUTES.quotationDetail(q.id)}
                          className="text-[#9A7400] hover:underline"
                        >
                          {q.displayNumber || q.quotationNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone="gold">{q.status}</Badge>
                      </td>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        {q.currencyCode} {q.grandTotal}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {q.issueDate || '—'}
                      </td>
                      <td className="px-3 py-2 text-right">
                        <Link to={ROUTES.quotationDetail(q.id)}>
                          <Button size="sm" variant="outline">
                            Open Quotation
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
      )}
    </div>
  );
}
