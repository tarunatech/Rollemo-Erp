import { ArrowRight, BarChart3, Clock, FileSpreadsheet, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import { ReportChartPanel } from '../components/ReportChartPanel';
import { ReportKpiCard } from '../components/ReportKpiCard';
import { ReportsWorkspaceNav } from '../components/ReportsWorkspaceNav';
import { useExecutiveOverviewQuery, useReportCatalogQuery } from '../hooks/useReports';

export function ReportsLandingPage() {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [comparePrevious, setComparePrevious] = useState(false);

  const catalogQuery = useReportCatalogQuery();
  const categories = catalogQuery.data?.categories ?? [];
  const hasExecutive = categories.some((c) => c.category === 'executive');

  const execQuery = useExecutiveOverviewQuery(
    {
      dateFrom: dateFrom || undefined,
      dateTo: dateTo || undefined,
      comparePreviousPeriod: comparePrevious,
    },
    { enabled: hasExecutive },
  );

  if (catalogQuery.isLoading) {
    return <LoadingState label="Loading authorized BI report catalog..." />;
  }

  if (catalogQuery.isError) {
    return (
      <ErrorState
        title="Unable to load Reports catalog"
        message={catalogQuery.error?.message || 'Failed to load reporting workspace.'}
        onRetry={() => void catalogQuery.refetch()}
      />
    );
  }

  const nonExecCategories = categories.filter((c) => c.category !== 'executive');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Business Intelligence"
        description="Permission-scoped operational and commercial intelligence across Rollamo ERP modules."
        breadcrumbs={[{ label: 'ERP', to: ROUTES.DASHBOARD }, { label: 'Reports & BI' }]}
        actions={
          catalogQuery.data?.exportAllowed ? (
            <Badge tone="gold">
              <FileSpreadsheet className="h-3.5 w-3.5" />
              Export Enabled (CSV / XLSX / PDF)
            </Badge>
          ) : (
            <Badge tone="neutral">Read-Only Analytics</Badge>
          )
        }
      />

      {categories.length > 0 && <ReportsWorkspaceNav categories={categories} />}

      {categories.length === 0 && (
        <EmptyState
          title="No report categories assigned"
          description="Your role does not currently hold module reporting permissions."
        />
      )}

      {hasExecutive && (
        <div className="space-y-6">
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
              <label className="inline-flex items-center gap-2 pb-2 text-xs font-medium text-[#1E1F22] cursor-pointer">
                <input
                  type="checkbox"
                  checked={comparePrevious}
                  onChange={(e) => setComparePrevious(e.target.checked)}
                  disabled={!dateFrom || !dateTo}
                  className="h-4 w-4 rounded border-[#E5E2DA]"
                />
                <span>Compare previous equal period</span>
              </label>
              {(dateFrom || dateTo || comparePrevious) && (
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setDateFrom('');
                    setDateTo('');
                    setComparePrevious(false);
                  }}
                >
                  Clear Filter
                </Button>
              )}
              {execQuery.data && (
                <div className="ml-auto flex items-center gap-1.5 text-xs text-[#5C5F66]">
                  <Clock className="h-3.5 w-3.5" />
                  <span>{execQuery.data.queryDurationMs} ms</span>
                </div>
              )}
            </div>
          </Card>

          {execQuery.isLoading && <LoadingState label="Calculating executive KPIs..." />}

          {execQuery.isError && (
            <ErrorState
              title="Executive overview unavailable"
              message={execQuery.error?.message || 'Could not compute executive KPIs.'}
              onRetry={() => void execQuery.refetch()}
            />
          )}

          {execQuery.data && (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {execQuery.data.headlineKpis.map((metric) => (
                  <ReportKpiCard key={metric.key} metric={metric} />
                ))}
              </div>

              <div className="grid gap-4 lg:grid-cols-2">
                <ReportChartPanel
                  title="Confirmed Sales Revenue Trend (INR)"
                  subtitle="Includes CONFIRMED / ON_HOLD / PARTIALLY_COMPLETED / COMPLETED orders (quotes excluded)"
                  chartType="trend"
                  series={execQuery.data.commercialMonthlyTrend}
                  valueMode="amountInr"
                />
                <ReportChartPanel
                  title="Recorded Maintenance Downtime Trend (Minutes)"
                  subtitle="Monthly sum of explicitly logged maintenance order downtime"
                  chartType="trend"
                  series={execQuery.data.maintenanceMonthlyTrend}
                  valueMode="secondaryCount"
                />
              </div>

              <div className="space-y-3">
                <h2 className="text-sm font-bold uppercase tracking-wide text-[#5C5F66]">
                  Module Coverage & Readiness Status
                </h2>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                  {execQuery.data.modules.map((mod) => (
                    <Card key={mod.moduleKey} className="p-4 flex flex-col justify-between gap-3">
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <h3 className="text-sm font-bold text-[#1E1F22]">{mod.title}</h3>
                          <Badge
                            tone={
                              mod.availabilityStatus === 'ACTIVE' ? 'success' : 'warning'
                            }
                          >
                            {mod.availabilityStatus === 'ACTIVE' ? 'Active Data' : 'Pending Source'}
                          </Badge>
                        </div>

                        {mod.availabilityStatus === 'SOURCE_MODULE_NOT_IMPLEMENTED' ? (
                          <div className="rounded border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-900 flex gap-2">
                            <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
                            <span>{mod.missingReason}</span>
                          </div>
                        ) : (
                          <dl className="grid grid-cols-2 gap-2 pt-1">
                            {mod.kpis.map((k) => (
                              <div key={k.key}>
                                <dt className="text-[11px] text-[#5C5F66] truncate">{k.label}</dt>
                                <dd className="text-base font-bold text-[#1E1F22]">
                                  {k.displayValue}
                                </dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>

                      {mod.drillDownRoute && (
                        <div className="pt-2 border-t border-[#E5E2DA]">
                          <Link
                            to={mod.drillDownRoute}
                            className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E1F22] hover:text-[#8A6600]"
                          >
                            <span>Open Workspace</span>
                            <ArrowRight className="h-3.5 w-3.5" />
                          </Link>
                        </div>
                      )}
                    </Card>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {nonExecCategories.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-sm font-bold uppercase tracking-wide text-[#5C5F66]">
            Permitted Report Categories & Registers
          </h2>
          <div className="grid gap-4 md:grid-cols-2">
            {nonExecCategories.map((cat) => (
              <Card key={cat.category} className="p-4 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2">
                      <BarChart3 className="h-4 w-4 text-[#8A6600]" />
                      <h3 className="text-sm font-bold text-[#1E1F22]">{cat.title}</h3>
                    </div>
                    <p className="mt-1 text-xs text-[#5C5F66]">{cat.description}</p>
                  </div>
                  <Badge
                    tone={cat.availabilityStatus === 'ACTIVE' ? 'success' : 'warning'}
                  >
                    {cat.availabilityStatus === 'ACTIVE'
                      ? `${cat.reports.length} Reports`
                      : 'Module Pending'}
                  </Badge>
                </div>

                {cat.availabilityStatus === 'SOURCE_MODULE_NOT_IMPLEMENTED' ? (
                  <p className="rounded bg-[#FAF9F5] border border-[#E5E2DA] p-2 text-xs text-[#5C5F66]">
                    {cat.missingSourceReason}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {cat.reports.map((rep) => (
                      <Link
                        key={rep.reportKey}
                        to={ROUTES.reportsView(rep.reportKey)}
                        className="rounded border border-[#E5E2DA] bg-[#FAF9F5] px-2.5 py-1 text-xs font-medium text-[#1E1F22] hover:border-[#F5B800] hover:bg-[#F5B800]/15"
                      >
                        {rep.title}
                      </Link>
                    ))}
                  </div>
                )}

                <div className="pt-1">
                  <Link
                    to={ROUTES.reportsCategory(cat.category)}
                    className="inline-flex items-center gap-1 text-xs font-semibold text-[#1E1F22] hover:text-[#8A6600]"
                  >
                    <span>View {cat.title}</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </Card>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
