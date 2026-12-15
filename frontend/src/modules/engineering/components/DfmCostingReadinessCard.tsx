import { AlertTriangle, Calculator, CheckCircle2, Clock } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Badge, Button, Card } from '@/components/ui';
import type { RfqItemStatus, RfqStatus } from '@/modules/rfqs/types/rfqs.types';
import { useRfqItemCostingSheetsQuery } from '../hooks/useEngineering';
import type { DfmReviewDetailRecord } from '../types/engineering.types';
import { formatEngineeringLabel, formatEngineeringTimestamp } from '../utils/engineeringFormat';

interface DfmCostingReadinessCardProps {
  rfqItemId: string;
  rfqStatus: RfqStatus;
  itemStatus: RfqItemStatus;
  reviews: DfmReviewDetailRecord[];
  canReadCosting: boolean;
}

export function DfmCostingReadinessCard({
  rfqItemId,
  rfqStatus,
  itemStatus,
  reviews,
  canReadCosting,
}: DfmCostingReadinessCardProps) {
  const { data: costingSheets, isLoading, isError } = useRfqItemCostingSheetsQuery(
    rfqItemId,
    canReadCosting,
  );

  const approvedReviews = reviews.filter((r) => r.status === 'APPROVED');
  const latestApproved = approvedReviews[0] ?? null;
  const supersededCount = reviews.filter((r) => r.status === 'SUPERSEDED').length;

  const isDfmReadyForCosting = itemStatus === 'DFM_APPROVED' && latestApproved !== null;
  const staleSheets = (costingSheets ?? []).filter(
    (s) => !s.isEngineeringValid || s.hasUnacknowledgedInvalidation,
  );

  return (
    <Card
      title="Costing Readiness & Engineering Handoff (Read-Only)"
      subtitle="Engineering baseline status for Costing estimation and approval workflows"
      actions={
        canReadCosting && (isDfmReadyForCosting || (costingSheets ?? []).length > 0) ? (
          <Link to={ROUTES.costingItemWorkspace(rfqItemId)}>
            <Button size="sm" variant="primary" leftIcon={<Calculator className="h-3.5 w-3.5" />}>
              Open Costing Workspace
            </Button>
          </Link>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <div className="flex items-start gap-2.5">
            {isDfmReadyForCosting ? (
              <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
            ) : staleSheets.length > 0 || supersededCount > 0 ? (
              <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            ) : (
              <Clock className="mt-0.5 h-5 w-5 shrink-0 text-[#5C5F66]" />
            )}
            <div>
              <div className="text-sm font-semibold text-[#1E1F22]">
                {isDfmReadyForCosting
                  ? `Ready for Costing — Baseline ${latestApproved.dfmNumber}`
                  : itemStatus === 'CANCELLED'
                    ? 'Cancelled RFQ Item — Costing Blocked'
                    : supersededCount > 0
                      ? 'Engineering Reopened — Prior DFM Baseline Superseded'
                      : 'Awaiting Approved DFM Review'}
              </div>
              <div className="mt-0.5 text-xs text-[#5C5F66]">
                RFQ Status: <span className="font-semibold">{formatEngineeringLabel(rfqStatus)}</span>{' '}
                • Line Item Status:{' '}
                <span className="font-semibold">{formatEngineeringLabel(itemStatus)}</span>
                {latestApproved?.approvedAt
                  ? ` • Approved ${formatEngineeringTimestamp(latestApproved.approvedAt)}`
                  : ''}
              </div>
            </div>
          </div>

          <Badge tone={isDfmReadyForCosting ? 'success' : 'gold'}>
            {isDfmReadyForCosting ? 'Costing Eligible' : 'Pending Engineering'}
          </Badge>
        </div>

        {canReadCosting ? (
          isLoading ? (
            <p className="text-xs text-[#5C5F66]">Checking existing costing sheets for this item...</p>
          ) : isError ? (
            <p className="text-xs text-[#5C5F66]">
              Costing sheet readiness details are unavailable right now.
            </p>
          ) : (costingSheets ?? []).length === 0 ? (
            <p className="text-xs text-[#5C5F66]">
              No costing sheets have been created for this RFQ line item yet.
            </p>
          ) : (
            <div className="space-y-2">
              {staleSheets.length > 0 && (
                <div className="flex items-start gap-2 rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
                  <span>
                    {staleSheets.length} existing costing sheet(s) carry stale or invalidated
                    engineering baseline flags after a DFM reopen.
                  </span>
                </div>
              )}

              <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                      <th className="px-3 py-2">Costing Sheet</th>
                      <th className="px-3 py-2">DFM Baseline</th>
                      <th className="px-3 py-2">Sheet Status</th>
                      <th className="px-3 py-2">Engineering Validity</th>
                      <th className="px-3 py-2 text-right">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#E5E2DA]">
                    {(costingSheets ?? []).map((sheet) => (
                      <tr key={sheet.id}>
                        <td className="px-3 py-2 font-mono font-semibold text-[#1E1F22]">
                          {sheet.costingNumber} (v{sheet.versionNumber})
                        </td>
                        <td className="px-3 py-2 font-mono text-[#5C5F66]">{sheet.dfmNumber}</td>
                        <td className="px-3 py-2">
                          <Badge tone="neutral">{formatEngineeringLabel(sheet.status)}</Badge>
                        </td>
                        <td className="px-3 py-2">
                          {sheet.isEngineeringValid && !sheet.hasUnacknowledgedInvalidation ? (
                            <Badge tone="success">Engineering Valid</Badge>
                          ) : (
                            <Badge tone="danger">
                              Stale / Invalidated ({sheet.invalidationCount})
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right">
                          <Link to={ROUTES.costingItemWorkspace(rfqItemId, sheet.id)}>
                            <Button size="sm" variant="outline">
                              Open Sheet
                            </Button>
                          </Link>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )
        ) : (
          <p className="text-xs text-[#5C5F66]">
            Costing sheet records require <code className="font-mono">costing.sheets.read</code>{' '}
            permission.
          </p>
        )}
      </div>
    </Card>
  );
}
