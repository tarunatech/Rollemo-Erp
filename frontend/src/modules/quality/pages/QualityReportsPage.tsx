import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Card } from '@/components/ui/Card';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import {
  useQualityDashboardQuery,
  useVendorQualityScorecardsQuery,
} from '../hooks/useQuality';

export function QualityReportsPage() {
  const dashQuery = useQualityDashboardQuery();
  const scorecardQuery = useVendorQualityScorecardsQuery();

  if (dashQuery.isLoading || scorecardQuery.isLoading) {
    return <LoadingState label="Loading Quality & Vendor Scorecards..." />;
  }
  if (dashQuery.isError || scorecardQuery.isError) {
    return <ErrorState message="Failed to load Quality analytics" />;
  }

  const scorecards = scorecardQuery.data ?? [];
  const breakdown = dashQuery.data?.checkpointBreakdown ?? [];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality Analytics & Vendor Rejection Scorecards"
        description="Verified incoming receipt rejections, subcontractor defects, checkpoint pass/fail volume, and First Pass Yield breakdown."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Reports & Scorecards' }]}
      />

      <QualityWorkspaceNav />

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Checkpoint Performance Breakdown">
          {breakdown.length === 0 ? (
            <EmptyState title="No checkpoint metrics yet" description="Metrics populate automatically from finalized quality inspections." />
          ) : (
            <div className="space-y-2.5 text-xs">
              {breakdown.map((b) => (
                <div key={b.checkpointType} className="flex items-center justify-between rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3">
                  <span className="font-semibold text-[#1E1F22]">{b.checkpointType.replace(/_/g, ' ')}</span>
                  <div className="flex gap-3 font-mono">
                    <span>Total: {b.totalCount}</span>
                    <span className="text-emerald-700">Pass: {b.passedCount}</span>
                    <span className="text-rose-700">Fail/Partial: {b.failedCount}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card title="Vendor Quality Scorecard Feed" subtitle="Computed strictly from vendor-linked incoming/casting/plating/subcontract rejections & NCRs">
          {scorecards.length === 0 ? (
            <EmptyState title="No vendor quality events recorded" description="Vendor inspections, receipt rejections, and NCRs automatically build scorecard metrics here." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                    <th className="py-2 pr-3 font-semibold">Vendor</th>
                    <th className="py-2 pr-3 font-semibold">Inspected / Rejected</th>
                    <th className="py-2 pr-3 font-semibold">Rej Rate</th>
                    <th className="py-2 font-semibold">Open / Total NCRs</th>
                  </tr>
                </thead>
                <tbody>
                  {scorecards.map((v) => (
                    <tr key={v.vendorId} className="border-b border-[#F1EFE9] last:border-none">
                      <td className="py-2.5 pr-3">
                        <span className="font-semibold text-[#1E1F22]">{v.vendorName}</span>
                        <span className="block text-[11px] text-[#5C5F66]">{v.vendorCode}</span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        {v.totalInspectedQty} / <span className="text-rose-700">{v.totalRejectedQty}</span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono">
                        {v.rejectionRatePct !== null ? `${v.rejectionRatePct}%` : '—'}
                      </td>
                      <td className="py-2.5 font-mono">
                        {v.openNcrsCount} / {v.totalNcrsCount}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
