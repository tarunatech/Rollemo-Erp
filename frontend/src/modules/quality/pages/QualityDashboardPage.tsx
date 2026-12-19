import { Link } from 'react-router-dom';
import { AlertTriangle, Award, CheckCircle2, ClipboardList, Gauge, ShieldAlert } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityDashboardQuery } from '../hooks/useQuality';

export function QualityDashboardPage() {
  const { data, isLoading, isError, error, refetch } = useQualityDashboardQuery();

  if (isLoading) return <LoadingState label="Loading Quality Management overview..." />;
  if (isError || !data) {
    return (
      <ErrorState
        message={(error as Error)?.message || 'Failed to load Quality dashboard'}
        onRetry={() => void refetch()}
      />
    );
  }

  const k = data.kpis;
  const kpiCards = [
    {
      label: 'Pending Phase Handovers',
      value: String(k.pendingHandoversCount),
      note: 'Locked awaiting QC release',
      icon: ClipboardList,
      accent: k.pendingHandoversCount > 0 ? 'text-amber-700' : 'text-[#1E1F22]',
    },
    {
      label: 'First Pass Yield (FPY)',
      value: k.firstPassYieldPct !== null ? `${k.firstPassYieldPct}%` : 'N/A',
      note: 'Initial inspections passed without rework',
      icon: CheckCircle2,
      accent: 'text-emerald-700',
    },
    {
      label: 'Scrap Rate',
      value: k.scrapRatePct !== null ? `${k.scrapRatePct}%` : 'N/A',
      note: `${k.totalRejectedQty} rejected of ${k.totalInspectedQty} inspected`,
      icon: AlertTriangle,
      accent: k.totalRejectedQty > 0 ? 'text-rose-700' : 'text-[#1E1F22]',
    },
    {
      label: 'Open NCRs / Overdue CAPAs',
      value: `${k.openNcrsCount} / ${k.overdueCapasCount}`,
      note: 'Non-conformance & corrective actions',
      icon: ShieldAlert,
      accent: k.openNcrsCount > 0 ? 'text-amber-700' : 'text-[#1E1F22]',
    },
    {
      label: 'Calibration Alerts',
      value: String(k.calibrationDueOrOverdueCount + k.outOfToleranceEquipmentCount),
      note: `${k.pendingImpactReviewsCount} impact review(s) pending`,
      icon: Gauge,
      accent: k.outOfToleranceEquipmentCount > 0 ? 'text-rose-700' : 'text-[#1E1F22]',
    },
    {
      label: 'Certificates Issued (COC)',
      value: String(k.issuedCertificatesCount),
      note: 'ISO 9001 lot conformance releases',
      icon: Award,
      accent: 'text-[#1E1F22]',
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title="Quality Management & Phase Gates"
        description="ISO 9001:2015 phase-by-phase production quality control, metrology calibration, NCR/CAPA, and COC certification."
        breadcrumbs={[{ label: 'Dashboard', to: ROUTES.DASHBOARD }, { label: 'Quality Control' }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Link to={ROUTES.QUALITY_HANDOVERS}>
              <Button size="sm" variant="primary">
                Phase Handover Queue
              </Button>
            </Link>
            <Link to={ROUTES.QUALITY_INSPECTIONS}>
              <Button size="sm" variant="outline">
                All Inspections
              </Button>
            </Link>
          </div>
        }
      />

      <QualityWorkspaceNav />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {kpiCards.map((card) => {
          const Icon = card.icon;
          return (
            <Card key={card.label}>
              <div className="flex items-start justify-between gap-3">
                <div className="space-y-1">
                  <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    {card.label}
                  </p>
                  <p className={`text-2xl font-bold ${card.accent}`}>{card.value}</p>
                  <p className="text-xs text-[#5C5F66]">{card.note}</p>
                </div>
                <div className="rounded-md bg-[#FAF9F5] p-2 text-[#1E1F22] border border-[#E5E2DA]">
                  <Icon className="h-5 w-5" />
                </div>
              </div>
            </Card>
          );
        })}
      </div>

      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Recent Quality Inspections" subtitle="Latest phase-gate, receipt, CMM, and reinspection lots">
          {data.recentInspections.length === 0 ? (
            <EmptyState
              title="No inspections recorded yet"
              description="Complete a production phase stage or create an incoming receipt inspection."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                    <th className="py-2 pr-3 font-semibold">Inspection #</th>
                    <th className="py-2 pr-3 font-semibold">Checkpoint</th>
                    <th className="py-2 pr-3 font-semibold">Qty (Acc/Rew/Rej)</th>
                    <th className="py-2 font-semibold">Status</th>
                  </tr>
                </thead>
                <tbody>
                  {data.recentInspections.map((item) => (
                    <tr key={item.id} className="border-b border-[#F1EFE9] last:border-none">
                      <td className="py-2.5 pr-3 font-semibold">
                        <Link
                          to={ROUTES.qualityInspectionDetail(item.id)}
                          className="text-[#1E1F22] underline decoration-[#F5B800] underline-offset-2"
                        >
                          {item.inspectionNumber}
                        </Link>
                      </td>
                      <td className="py-2.5 pr-3 text-[#5C5F66]">
                        {item.checkpointType.replace(/_/g, ' ')}
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px]">
                        {item.inspectedQty} ({item.acceptedQty}/{item.reworkQty}/{item.rejectedQty})
                      </td>
                      <td className="py-2.5">
                        <QualityStatusBadge status={item.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Metrology Calibration Watchlist" subtitle="Instruments due, overdue, or out of tolerance">
          {data.calibrationAlerts.length === 0 ? (
            <EmptyState
              title="All active measuring equipment within calibration"
              description="Bridge CMM, FARO Arm, Air/Bore gauges, and Micrometers are calibrated and valid."
            />
          ) : (
            <div className="space-y-2.5">
              {data.calibrationAlerts.map((eq) => (
                <div
                  key={eq.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#1E1F22]">
                      {eq.equipmentCode} — {eq.equipmentName}
                    </p>
                    <p className="text-[#5C5F66]">
                      {eq.category.replace(/_/g, ' ')} • Due: {eq.nextDueDate ?? 'Not set'}
                    </p>
                  </div>
                  <QualityStatusBadge status={eq.status} />
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
