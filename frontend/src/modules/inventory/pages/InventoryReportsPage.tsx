import { ArrowRight } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Card } from '@/components/ui';
import { useReportCategorySummaryQuery } from '@/modules/reports/hooks/useReports';
import { InventoryNavTabs } from '../components/InventoryNavTabs';

export function InventoryReportsPage() {
  const { data, isLoading, isError, error, refetch } = useReportCategorySummaryQuery('inventory', {});

  if (isLoading) return <LoadingState label="Loading 16 inventory analytical reports..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load Inventory Reports"
        message={error?.message ?? 'Verify reports.inventory.read permission.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory & FIFO Reports (Module 25 Bridge)"
        description="Permission-scoped inventory stock, lot, valuation, movement, and reversal analytics with CSV/XLSX/PDF export."
        breadcrumbs={[{ label: 'Inventory', to: ROUTES.INVENTORY }, { label: 'Reports' }]}
      />

      <InventoryNavTabs />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {data.kpis.map((kpi) => (
          <Card key={kpi.key} className="p-4">
            <div className="text-xs font-medium text-[#5C5F66]">{kpi.label}</div>
            <div className="mt-1 text-2xl font-bold text-[#1E1F22]">{kpi.displayValue}</div>
          </Card>
        ))}
      </div>

      {data.charts && data.charts.length > 0 && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {data.charts.map((chart) => (
            <Card key={chart.chartKey} title={chart.title} subtitle={chart.subtitle ?? undefined}>
              {chart.series.length === 0 ? (
                <p className="text-xs text-[#5C5F66]">No chart observations yet.</p>
              ) : (
                <ul className="divide-y divide-[#E5E2DA] text-xs">
                  {chart.series.map((pt) => (
                    <li key={pt.key ?? pt.period ?? pt.label} className="flex items-center justify-between py-1.5">
                      <span className="font-medium text-[#1E1F22]">{pt.label}</span>
                      <span className="text-[#5C5F66]">
                        {pt.count}
                        {pt.percentage !== undefined ? ` (${pt.percentage}%)` : ''}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </Card>
          ))}
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.availableReports.map((rep) => (
          <Link
            key={rep.reportKey}
            to={ROUTES.reportsView(rep.reportKey)}
            className="group rounded-lg border border-[#E5E2DA] bg-white p-4 transition-colors hover:border-[#004B57]"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="text-sm font-bold text-[#1E1F22] group-hover:text-[#004B57]">
                {rep.title}
              </div>
              <ArrowRight className="h-4 w-4 text-[#5C5F66] group-hover:text-[#004B57]" />
            </div>
            <p className="mt-1 text-xs text-[#5C5F66]">{rep.description}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
