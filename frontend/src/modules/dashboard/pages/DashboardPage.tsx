import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  Clock,
  Cog,
  Cpu,
  FolderKanban,
  Package,
  RefreshCw,
  ShieldAlert,
  TrendingUp,
  Users,
} from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal } from '@/components/ui';
import { ReportChartPanel } from '@/modules/reports/components/ReportChartPanel';
import { SystemStatusCard } from '../components/SystemStatusCard';
import { useDashboardCockpit } from '../hooks/useDashboardCockpit';
import type { DashboardKpiMetricItem } from '../types/dashboard.types';

function KpiLinkCard({ item }: { item: DashboardKpiMetricItem }) {
  const hasDelta =
    item.comparisonDeltaPct !== null && item.comparisonDeltaPct !== undefined;
  const deltaPositive = (item.comparisonDeltaPct ?? 0) >= 0;

  return (
    <Link
      to={item.drillDownRoute}
      className="group flex flex-col justify-between rounded-lg border border-[#E5E2DA] bg-white p-4 transition-all hover:border-[#F5B800] hover:shadow-sm"
      title={`${item.formula} (Sources: ${item.sourceTables.join(', ')})`}
    >
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-medium text-[#5C5F66]">{item.label}</span>
        <ArrowRight className="h-3.5 w-3.5 shrink-0 text-[#8E929B] transition-transform group-hover:translate-x-0.5 group-hover:text-[#1E1F22]" />
      </div>
      <div className="mt-2 flex items-baseline justify-between gap-2">
        <span className="text-xl font-bold text-[#1E1F22]">{item.displayValue}</span>
        {hasDelta && (
          <Badge tone={deltaPositive ? 'success' : 'danger'}>
            {deltaPositive ? '+' : ''}
            {item.comparisonDeltaPct}%
          </Badge>
        )}
      </div>
      <div className="mt-2 truncate text-[11px] text-[#8E929B]">
        Source: {item.sourceTables.join(', ')}
      </div>
    </Link>
  );
}

export default function DashboardPage() {
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');
  const [comparePrevious, setComparePrevious] = useState(false);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);

  const invalidDateRange = Boolean(dateFrom && dateTo && dateFrom > dateTo);

  const shouldComparePrevious = Boolean(
    !invalidDateRange && dateFrom && dateTo && comparePrevious,
  );

  const { data, isLoading, isError, error, refetch, isFetching } = useDashboardCockpit(
    {
      dateFrom: !invalidDateRange && dateFrom ? dateFrom : undefined,
      dateTo: !invalidDateRange && dateTo ? dateTo : undefined,
      ...(shouldComparePrevious ? { comparePreviousPeriod: true } : {}),
    },
    !invalidDateRange,
  );

  const applyLast30Days = () => {
    const end = new Date();
    const start = new Date(end.getTime() - 29 * 86_400_000);
    setDateTo(end.toISOString().slice(0, 10));
    setDateFrom(start.toISOString().slice(0, 10));
  };

  const resetDateFilter = () => {
    setDateFrom('');
    setDateTo('');
    setComparePrevious(false);
  };

  const hasAnyDomainBlock = Boolean(
    data &&
      (data.commercial ||
        data.engineering ||
        data.machinesAndMaintenance ||
        data.people ||
        data.procurement ||
        data.quality ||
        data.production ||
        data.unavailableModules.length > 0),
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={
          data?.isSuperAdmin
            ? 'Executive Cockpit — Rollamo Engineering ERP'
            : 'Operations & Role Dashboard'
        }
        description={
          data
            ? `${data.organizationName} · Timezone: ${data.timezone} · Currency: ${data.currency}`
            : 'Live commercial, engineering, shop-floor machine, and operational intelligence.'
        }
        breadcrumbs={[{ label: 'ERP' }, { label: 'Dashboard' }]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {data && (
              <span className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-xs text-[#5C5F66]">
                <Clock className="h-3.5 w-3.5" />
                Updated {new Date(data.generatedAt).toLocaleTimeString()} ({data.queryDurationMs} ms)
              </span>
            )}
            <Button
              size="sm"
              variant="outline"
              isLoading={isFetching}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {data?.diagnosticsAuthorized && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Activity className="h-3.5 w-3.5" />}
                onClick={() => setDiagnosticsOpen(true)}
              >
                System Health
              </Button>
            )}
          </div>
        }
      />

      {/* Date Range & Comparison Controls */}
      <Card>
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
          <label className="inline-flex cursor-pointer items-center gap-2 pb-2 text-xs font-medium text-[#1E1F22]">
            <input
              type="checkbox"
              checked={comparePrevious}
              disabled={!dateFrom || !dateTo || invalidDateRange}
              onChange={(e) => setComparePrevious(e.target.checked)}
              className="h-4 w-4 accent-[#F5B800]"
            />
            <span>Compare previous period</span>
          </label>
          <div className="flex gap-2 pb-1">
            <Button type="button" size="sm" variant="outline" onClick={applyLast30Days}>
              Last 30 Days
            </Button>
            {(dateFrom || dateTo) && (
              <Button type="button" size="sm" variant="outline" onClick={resetDateFilter}>
                All Time
              </Button>
            )}
          </div>
        </div>
        {invalidDateRange && (
          <p className="mt-2 text-xs font-medium text-red-600">
            Date From cannot be later than Date To.
          </p>
        )}
      </Card>

      {isLoading ? (
        <LoadingState label="Loading verified ERP KPIs and operational telemetry..." />
      ) : isError ? (
        <ErrorState
          title="Unable to load dashboard cockpit"
          message={error instanceof Error ? error.message : 'Failed to load /api/v1/dashboard/cockpit'}
          onRetry={() => void refetch()}
        />
      ) : !data ? null : (
        <>
          {/* Operational Alerts & Pending Actions */}
          {data.alerts.length > 0 && (
            <Card
              title={`Operational Alerts & Pending Actions (${data.alerts.length})`}
              subtitle="Live exception items requiring follow-up across authorized ERP workflows"
              actions={<AlertTriangle className="h-4 w-4 text-amber-600" />}
            >
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 lg:grid-cols-3">
                {data.alerts.map((alert) => (
                  <Link
                    key={alert.id}
                    to={alert.actionRoute}
                    className="flex flex-col justify-between rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 transition-colors hover:border-[#F5B800]"
                  >
                    <div>
                      <div className="flex items-center justify-between gap-2">
                        <Badge
                          tone={
                            alert.severity === 'critical'
                              ? 'danger'
                              : alert.severity === 'warning'
                                ? 'gold'
                                : 'neutral'
                          }
                        >
                          {alert.severity.toUpperCase()}
                        </Badge>
                        <span className="text-xs font-semibold text-[#1E1F22]">
                          {alert.count}
                        </span>
                      </div>
                      <div className="mt-2 text-sm font-semibold text-[#1E1F22]">
                        {alert.title}
                      </div>
                      <p className="mt-1 text-xs text-[#5C5F66]">{alert.detail}</p>
                    </div>
                  </Link>
                ))}
              </div>
            </Card>
          )}

          {/* Commercial Section */}
          {data.commercial && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <TrendingUp className="h-5 w-5 text-[#F5B800]" />
                  <h2 className="text-base font-bold text-[#1E1F22]">
                    Commercial & Confirmed Sales Performance
                  </h2>
                </div>
                <Link
                  to={data.commercial.drillDownRoute}
                  className="text-xs font-medium text-[#B7791F] hover:underline"
                >
                  Open Commercial Registers
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {data.commercial.kpis.map((kpi) => (
                  <KpiLinkCard key={kpi.key} item={kpi} />
                ))}
              </div>

              {data.commercial.pipelineStages.length > 0 && (
                <Card
                  title="Enquiry-to-Quotation-to-Order Pipeline"
                  subtitle="Authorized stage counts across commercial workflow tables"
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
                    {data.commercial.pipelineStages.map((stage) => (
                      <Link
                        key={stage.stageKey}
                        to={stage.drillDownRoute}
                        className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 hover:border-[#F5B800]"
                      >
                        <div className="text-xs font-medium text-[#5C5F66]">{stage.label}</div>
                        <div className="mt-1 text-lg font-bold text-[#1E1F22]">
                          {stage.count.toLocaleString('en-IN')}
                        </div>
                      </Link>
                    ))}
                  </div>
                </Card>
              )}

              {(data.commercial.monthlySalesTrend.length > 0 ||
                data.commercial.customerDistribution.length > 0) && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <ReportChartPanel
                    title="Confirmed Sales Monthly Trend (INR)"
                    subtitle="Derived strictly from confirmed/active Sales Orders (excludes quotations)"
                    chartType="trend"
                    series={data.commercial.monthlySalesTrend}
                    valueMode="amountInr"
                  />
                  <ReportChartPanel
                    title="Customer-Wise Confirmed Sales Distribution"
                    subtitle="Top customers ranked by confirmed Sales Order value (INR)"
                    chartType="distribution"
                    series={data.commercial.customerDistribution}
                    valueMode="amountInr"
                  />
                </div>
              )}
            </section>
          )}

          {/* Engineering & Costing Section */}
          {data.engineering && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cpu className="h-5 w-5 text-[#F5B800]" />
                  <h2 className="text-base font-bold text-[#1E1F22]">
                    Engineering DFM & Costing Control
                  </h2>
                </div>
                <Link
                  to={data.engineering.drillDownRoute}
                  className="text-xs font-medium text-[#B7791F] hover:underline"
                >
                  Open Engineering Queue
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {data.engineering.kpis.map((kpi) => (
                  <KpiLinkCard key={kpi.key} item={kpi} />
                ))}
              </div>

              {data.engineering.workload.length > 0 && (
                <Card
                  title="Engineering DFM Workload by Assignee"
                  subtitle="Active DFM queue vs completed approvals per assigned engineer"
                  actions={<FolderKanban className="h-4 w-4 text-[#5C5F66]" />}
                >
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                    {data.engineering.workload.map((row) => (
                      <div
                        key={row.engineerUserId ?? 'unassigned'}
                        className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs"
                      >
                        <div className="truncate font-semibold text-[#1E1F22]">
                          {row.engineerEmail}
                        </div>
                        <div className="mt-1 text-[#5C5F66]">
                          Active Queue: <strong>{row.activeQueueCount}</strong> · Approved:{' '}
                          <strong>{row.approvedCount}</strong>
                        </div>
                      </div>
                    ))}
                  </div>
                </Card>
              )}
            </section>
          )}

          {/* Machine Master & Maintenance Section */}
          {data.machinesAndMaintenance && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Cog className="h-5 w-5 text-[#F5B800]" />
                  <h2 className="text-base font-bold text-[#1E1F22]">
                    Machine Fleet & Maintenance Outcomes
                  </h2>
                </div>
                <Link
                  to={data.machinesAndMaintenance.drillDownRoute}
                  className="text-xs font-medium text-[#B7791F] hover:underline"
                >
                  Open Machines & Maintenance
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-5">
                {data.machinesAndMaintenance.kpis.map((kpi) => (
                  <KpiLinkCard key={kpi.key} item={kpi} />
                ))}
              </div>

              {(data.machinesAndMaintenance.statusDistribution.length > 0 ||
                data.machinesAndMaintenance.maintenanceMonthlyTrend.length > 0) && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  <ReportChartPanel
                    title="Machine Fleet Status Distribution"
                    subtitle="Live operational states across active non-retired machines"
                    chartType="distribution"
                    series={data.machinesAndMaintenance.statusDistribution}
                    valueMode="count"
                  />
                  <ReportChartPanel
                    title="Maintenance Downtime Trend (Minutes)"
                    subtitle="Recorded downtime across machine maintenance orders"
                    chartType="trend"
                    series={data.machinesAndMaintenance.maintenanceMonthlyTrend}
                    valueMode="secondaryCount"
                  />
                </div>
              )}
            </section>
          )}

          {/* Quality Control & Phase Gates Section */}
          {data.quality && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShieldAlert className="h-5 w-5 text-[#F5B800]" />
                  <h2 className="text-base font-bold text-[#1E1F22]">
                    Quality Control & Phase Gate Outcomes
                  </h2>
                </div>
                <Link
                  to={data.quality.drillDownRoute}
                  className="text-xs font-medium text-[#B7791F] hover:underline"
                >
                  Open Quality Management
                </Link>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {data.quality.kpis.map((kpi) => (
                  <KpiLinkCard key={kpi.key} item={kpi} />
                ))}
              </div>
            </section>
          )}

          {/* Production & Shop Floor (Module 11) */}
          {data.production && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#1E1F22]">
                  Production Work Orders & Shop Floor (Module 11)
                </h2>
                <Link
                  to={data.production.drillDownRoute}
                  className="text-xs font-medium text-[#004B57] hover:underline"
                >
                  Open Shop Floor Queue
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {data.production.kpis.map((kpi) => (
                  <KpiLinkCard key={kpi.key} item={kpi} />
                ))}
              </div>
            </section>
          )}

          {/* Inventory & FIFO (Module 13) */}
          {data.inventory && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-base font-bold text-[#1E1F22]">
                  Inventory & FIFO Control (Module 13)
                </h2>
                <Link
                  to={data.inventory.drillDownRoute}
                  className="text-xs font-medium text-[#004B57] hover:underline"
                >
                  Open Inventory Workspace
                </Link>
              </div>
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
                {data.inventory.kpis.map((kpi) => (
                  <KpiLinkCard key={kpi.key} item={kpi} />
                ))}
              </div>
            </section>
          )}

          {/* Workforce, Shifts & Procurement Row */}
          {(data.people || data.procurement) && (
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
              {data.people && (
                <Card
                  title={
                    data.people.scope === 'SELF_SERVICE'
                      ? 'My Shifts & Verified Skills'
                      : 'Workforce, Shifts & Competency Matrix'
                  }
                  actions={<Users className="h-4 w-4 text-[#5C5F66]" />}
                >
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {data.people.kpis.map((kpi) => (
                      <KpiLinkCard key={kpi.key} item={kpi} />
                    ))}
                  </div>
                </Card>
              )}

              {data.procurement && (
                <Card
                  title="Vendors & Supply Chain Readiness"
                  actions={<Package className="h-4 w-4 text-[#5C5F66]" />}
                >
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      {data.procurement.kpis.map((kpi) => (
                        <KpiLinkCard key={kpi.key} item={kpi} />
                      ))}
                    </div>
                    {data.procurement.unavailableIndicators.length > 0 && (
                      <div className="space-y-2 rounded-md border border-dashed border-[#D6D2C7] bg-[#FAF9F5] p-3">
                        {data.procurement.unavailableIndicators.map((ind) => (
                          <div key={ind.key} className="flex items-center justify-between gap-2 text-xs">
                            <span className="font-medium text-[#1E1F22]">{ind.label}</span>
                            <Badge tone="neutral">Module Not Yet Implemented</Badge>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </Card>
              )}
            </div>
          )}

          {/* Pending / Unimplemented Source Modules (Transparently labelled, zero fake zeros) */}
          {data.unavailableModules.length > 0 && (
            <section className="space-y-3">
              <div className="flex items-center gap-2">
                <BarChart3 className="h-5 w-5 text-[#5C5F66]" />
                <h2 className="text-base font-bold text-[#1E1F22]">
                  Pending ERP Domain Modules (Awaiting Source Module Implementation)
                </h2>
              </div>
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
                {data.unavailableModules.map((mod) => (
                  <Card key={mod.moduleKey} title={mod.title}>
                    <div className="space-y-2.5 text-xs">
                      <Badge tone="neutral">Source Module Pending</Badge>
                      <p className="text-[#5C5F66]">{mod.missingReason}</p>
                      <div className="pt-1">
                        <div className="font-semibold text-[#1E1F22]">Planned KPIs:</div>
                        <ul className="mt-1 list-disc pl-4 text-[#5C5F66]">
                          {mod.expectedMetrics.map((m) => (
                            <li key={m}>{m}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </Card>
                ))}
              </div>
            </section>
          )}

          {!hasAnyDomainBlock && (
            <EmptyState
              title="Welcome to Rollamo Engineering ERP"
              description="Your current role has baseline dashboard access. Contact an administrator if you require module-specific operational views."
              action={
                <Link to={ROUTES.SESSIONS}>
                  <Button variant="outline" size="sm">
                    View Active Sessions
                  </Button>
                </Link>
              }
            />
          )}
        </>
      )}

      {/* Permission-Protected Technical Health Modal */}
      <Modal
        open={diagnosticsOpen}
        onClose={() => setDiagnosticsOpen(false)}
        title="System & Infrastructure Health Diagnostics"
      >
        <div className="space-y-4">
          <div className="flex items-start gap-2 rounded-md bg-[#FAF9F5] p-3 text-xs text-[#5C5F66]">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" />
            <span>
              Technical diagnostics are restricted to authorized administrative roles. For runtime
              configuration and security posture, open System Settings.
            </span>
          </div>
          <SystemStatusCard />
          <div className="flex justify-end">
            <Link to={ROUTES.SETTINGS}>
              <Button variant="primary" size="sm">
                Open System Settings
              </Button>
            </Link>
          </div>
        </div>
      </Modal>
    </div>
  );
}
