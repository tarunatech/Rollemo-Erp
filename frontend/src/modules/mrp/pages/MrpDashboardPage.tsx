import { AlertTriangle, Calculator, CalendarClock, Layers, PlusCircle } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MrpNavTabs } from '../components/MrpNavTabs';
import { MrpStatusBadge } from '../components/MrpStatusBadge';
import { useMrpDashboardQuery } from '../hooks/useMrp';

export function MrpDashboardPage() {
  const user = useAuthStore((s) => s.user);
  const canRunPlan = hasPermission(user, 'mrp.plans.run');
  const { data, isLoading, isError, error, refetch } = useMrpDashboardQuery();

  if (isLoading) return <LoadingState label="Loading MRP planning cockpit..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load MRP dashboard"
        message={error?.message ?? 'Failed to retrieve MRP overview data.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Material Requirements Planning (MRP)"
        description="Deterministic gross-to-net planning, multi-level BOM explosion, read-only inventory netting, and shortage traceability."
        breadcrumbs={[{ label: 'Dashboard', to: ROUTES.DASHBOARD }, { label: 'MRP Planning' }]}
        actions={
          canRunPlan ? (
            <Link to={ROUTES.MRP_PLAN_CREATE}>
              <Button variant="primary" size="sm">
                <PlusCircle className="mr-1.5 h-4 w-4" />
                Run New Plan
              </Button>
            </Link>
          ) : undefined
        }
      />

      <MrpNavTabs />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>MRP Plans</span>
            <Calculator className="h-4 w-4 text-[#004B57]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#1E1F22]">{data.activePlansCount}</div>
          <div className="mt-1 text-xs text-[#5C5F66]">
            Latest status: <MrpStatusBadge status={data.latestRunStatus} />
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>Calculated Requirements</span>
            <Layers className="h-4 w-4 text-[#004B57]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#1E1F22]">{data.totalRequirementsCount}</div>
          <div className="mt-1 text-xs text-[#5C5F66]">Across latest plan runs</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>Open Shortage Items</span>
            <AlertTriangle className="h-4 w-4 text-red-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-red-700">{data.totalShortageItems}</div>
          <div className="mt-1 text-xs text-[#5C5F66]">Net shortfall requiring supply</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>Upcoming Required</span>
            <CalendarClock className="h-4 w-4 text-amber-600" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-800">{data.upcomingRequiredCount}</div>
          <div className="mt-1 text-xs text-[#5C5F66]">As of {data.todayIso} (IST)</div>
        </Card>
      </div>

      <Card title="Module Integration Status">
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {Object.entries(data.integrationStatus).map(([key, status]) => (
            <div
              key={key}
              className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-2.5 text-center"
            >
              <div className="text-[11px] font-medium capitalize text-[#5C5F66]">
                {key.replace(/([A-Z])/g, ' $1').trim()}
              </div>
              <div className="mt-1">
                <MrpStatusBadge status={status} />
              </div>
            </div>
          ))}
        </div>
        <p className="mt-3 text-xs text-[#5C5F66]">
          MRP operates strictly read-only toward Sales Orders, BOM, Work Orders, and Inventory. It
          never deducts stock or creates stock ledger entries. Material Requests and Purchase Orders
          are not yet implemented; shortage records remain traceable for future procurement handoff.
        </p>
      </Card>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card title="Recent MRP Plans">
          {data.recentPlans.length === 0 ? (
            <EmptyState
              title="No MRP plans yet"
              description="Run your first MRP plan to explode BOMs and compute net material requirements."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Plan</th>
                    <th className="py-2 pr-3 font-medium">Run</th>
                    <th className="py-2 pr-3 font-medium">Status</th>
                    <th className="py-2 font-medium">Updated</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {data.recentPlans.map((plan) => (
                    <tr key={plan.id} className="hover:bg-[#FAF9F5]">
                      <td className="py-2 pr-3">
                        <Link
                          to={ROUTES.mrpPlanDetail(plan.id)}
                          className="font-semibold text-[#004B57] hover:underline"
                        >
                          {plan.planNumber}
                        </Link>
                        <div className="text-[11px] text-[#5C5F66]">{plan.planName}</div>
                      </td>
                      <td className="py-2 pr-3">#{plan.currentRunNumber}</td>
                      <td className="py-2 pr-3">
                        <MrpStatusBadge status={plan.status} />
                      </td>
                      <td className="py-2 text-[#5C5F66]">
                        {new Date(plan.updatedAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>

        <Card title="Upcoming Material Shortages">
          {data.upcomingShortages.length === 0 ? (
            <EmptyState
              title="No active shortages"
              description="All planned requirements in the latest runs are covered by eligible supply."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <tr>
                    <th className="py-2 pr-3 font-medium">Item</th>
                    <th className="py-2 pr-3 font-medium">Shortage</th>
                    <th className="py-2 pr-3 font-medium">Required By</th>
                    <th className="py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {data.upcomingShortages.map((sh) => (
                    <tr key={sh.id} className="hover:bg-[#FAF9F5]">
                      <td className="py-2 pr-3">
                        <div className="font-semibold text-[#1E1F22]">{sh.itemCodeSnapshot}</div>
                        <div className="text-[11px] text-[#5C5F66]">{sh.itemNameSnapshot}</div>
                      </td>
                      <td className="py-2 pr-3 font-semibold text-red-700">
                        {sh.shortageQty} {sh.baseUom}
                      </td>
                      <td className="py-2 pr-3 text-[#5C5F66]">{sh.requiredByDate ?? 'TBD'}</td>
                      <td className="py-2">
                        <MrpStatusBadge status={sh.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="mt-3 text-right">
            <Link
              to={ROUTES.MRP_SHORTAGES}
              className="text-xs font-medium text-[#004B57] hover:underline"
            >
              View full shortage register →
            </Link>
          </div>
        </Card>
      </div>
    </div>
  );
}
