import { ArrowRight, Clock, Info } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import { ReportChartPanel } from '../components/ReportChartPanel';
import { ReportKpiCard } from '../components/ReportKpiCard';
import { ReportsWorkspaceNav } from '../components/ReportsWorkspaceNav';
import { useReportCatalogQuery, useReportCategorySummaryQuery } from '../hooks/useReports';

export function ReportCategoryPage() {
  const { category = '' } = useParams<{ category: string }>();
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const catalogQuery = useReportCatalogQuery();
  const summaryQuery = useReportCategorySummaryQuery(category, {
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  if (summaryQuery.isLoading) {
    return <LoadingState label="Loading report category summary..." />;
  }

  if (summaryQuery.isError) {
    return (
      <ErrorState
        title="Unable to load category summary"
        message={summaryQuery.error?.message || 'Permission denied or category unavailable.'}
        onRetry={() => void summaryQuery.refetch()}
      />
    );
  }

  const data = summaryQuery.data;
  if (!data) {
    return <EmptyState title="Category not found" />;
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={data.category.title}
        description={data.category.description}
        breadcrumbs={[
          { label: 'ERP', to: ROUTES.DASHBOARD },
          { label: 'Reports & BI', to: ROUTES.REPORTS },
          { label: data.category.title },
        ]}
        actions={
          <Badge
            tone={data.category.availabilityStatus === 'ACTIVE' ? 'success' : 'warning'}
          >
            {data.category.availabilityStatus === 'ACTIVE'
              ? 'Active ERP Source'
              : 'Source Module Not Implemented'}
          </Badge>
        }
      />

      {catalogQuery.data?.categories && (
        <ReportsWorkspaceNav categories={catalogQuery.data.categories} />
      )}

      {data.category.availabilityStatus === 'SOURCE_MODULE_NOT_IMPLEMENTED' ? (
        <Card className="p-6 border-amber-200 bg-amber-50/70">
          <div className="flex items-start gap-3">
            <Info className="h-5 w-5 text-amber-700 shrink-0 mt-0.5" />
            <div className="space-y-2">
              <h2 className="text-base font-bold text-[#1E1F22]">
                Source Module Not Implemented Yet
              </h2>
              <p className="text-sm text-[#1E1F22]">
                {data.category.missingSourceReason}
              </p>
              <p className="text-xs text-[#5C5F66]">
                Rollamo Reports never fabricates placeholder figures when upstream operational tables do not exist.
              </p>
              <div className="pt-2">
                <Link
                  to={ROUTES.REPORTS}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E1F22] underline"
                >
                  Return to Executive Hub
                </Link>
              </div>
            </div>
          </div>
        </Card>
      ) : (
        <>
          <Card className="p-4">
            <div className="flex flex-wrap items-end gap-4">
              <div className="w-44">
                <Input
                  type="date"
                  label="Date From"
                  value={dateFrom}
                  onChange={(e) => setDateFrom(e.target.value)}
                />
              </div>
              <div className="w-44">
                <Input
                  type="date"
                  label="Date To"
                  value={dateTo}
                  onChange={(e) => setDateTo(e.target.value)}
                />
              </div>
              {(dateFrom || dateTo) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                  }}
                >
                  Reset Dates
                </Button>
              )}
              <div className="ml-auto flex items-center gap-1.5 text-xs text-[#5C5F66]">
                <Clock className="h-3.5 w-3.5" />
                <span>Query time: {data.queryDurationMs} ms</span>
              </div>
            </div>
          </Card>

          {data.kpis.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
              {data.kpis.map((metric) => (
                <ReportKpiCard key={metric.key} metric={metric} />
              ))}
            </div>
          )}

          {data.charts.length > 0 && (
            <div className="grid gap-4 lg:grid-cols-2">
              {data.charts.map((chart) => (
                <ReportChartPanel
                  key={chart.chartKey}
                  title={chart.title}
                  subtitle={chart.subtitle}
                  chartType={chart.chartType}
                  series={chart.series}
                />
              ))}
            </div>
          )}

          <div className="space-y-3">
            <h2 className="text-sm font-bold uppercase tracking-wide text-[#5C5F66]">
              Detailed Operational Registers ({data.availableReports.length})
            </h2>
            {data.availableReports.length === 0 ? (
              <EmptyState
                title="No sub-reports available for your permissions"
                description="Your role can view category summaries, but does not have read permission for the underlying register rows."
              />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {data.availableReports.map((rep) => (
                  <Card key={rep.reportKey} className="p-4 flex flex-col justify-between gap-3">
                    <div className="space-y-1.5">
                      <h3 className="text-sm font-bold text-[#1E1F22]">{rep.title}</h3>
                      <p className="text-xs text-[#5C5F66]">{rep.description}</p>
                    </div>
                    <div className="flex items-center justify-between pt-2 border-t border-[#E5E2DA]">
                      <span className="text-[11px] text-[#5C5F66]">
                        {rep.columns.length} columns
                      </span>
                      <Link
                        to={ROUTES.reportsView(rep.reportKey)}
                        className="inline-flex items-center gap-1 rounded bg-[#F5B800] px-2.5 py-1 text-xs font-semibold text-[#1E1F22] hover:bg-[#E0A800]"
                      >
                        <span>Open Report</span>
                        <ArrowRight className="h-3.5 w-3.5" />
                      </Link>
                    </div>
                  </Card>
                ))}
              </div>
            )}
          </div>
        </>
      )}
    </div>
  );
}
