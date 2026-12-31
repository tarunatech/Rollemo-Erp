import { useState } from 'react';
import { PlusCircle, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MrpNavTabs } from '../components/MrpNavTabs';
import { MrpStatusBadge } from '../components/MrpStatusBadge';
import { useMrpPlansQuery } from '../hooks/useMrp';

export function MrpPlansListPage() {
  const user = useAuthStore((s) => s.user);
  const canRunPlan = hasPermission(user, 'mrp.plans.run');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');

  const { data, isLoading, isError, error, refetch } = useMrpPlansQuery({
    page,
    limit: 20,
    search: search.trim() || undefined,
    status: status || undefined,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="MRP Plans Register"
        description="Browse historical and active Material Requirements Planning runs."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'MRP Planning', to: ROUTES.MRP },
          { label: 'Plans' },
        ]}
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

      <Card>
        <div className="mb-4 flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#5C5F66]" />
            <input
              type="text"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
              placeholder="Search plan number or name..."
              aria-label="Search MRP plans"
              className="w-full rounded-md border border-[#E5E2DA] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#004B57] focus:outline-none"
            />
          </div>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by plan status"
            className="rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="COMPLETED">Completed</option>
            <option value="COMPLETED_WITH_WARNINGS">Completed with warnings</option>
            <option value="SUPERSEDED">Superseded</option>
            <option value="FAILED">Failed</option>
          </select>
        </div>

        {isLoading ? (
          <LoadingState label="Loading MRP plans..." />
        ) : isError ? (
          <ErrorState
            title="Unable to load MRP plans"
            message={error?.message ?? 'Failed to fetch MRP plan register.'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No MRP plans found"
            description="Adjust filters or run a new MRP plan to generate material requirements."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Plan Number</th>
                    <th className="px-3 py-2.5 font-medium">Plan Name</th>
                    <th className="px-3 py-2.5 font-medium">Latest Run</th>
                    <th className="px-3 py-2.5 font-medium">Horizon</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Shortages</th>
                    <th className="px-3 py-2.5 font-medium">Created</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {data.data.map((plan) => (
                    <tr key={plan.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2.5 font-semibold">
                        <Link
                          to={ROUTES.mrpPlanDetail(plan.id)}
                          className="text-[#004B57] hover:underline"
                        >
                          {plan.planNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-[#1E1F22]">{plan.planName}</td>
                      <td className="px-3 py-2.5">#{plan.currentRunNumber}</td>
                      <td className="px-3 py-2.5 text-[#5C5F66]">
                        {plan.horizonStartDate || plan.horizonEndDate
                          ? `${plan.horizonStartDate ?? 'Any'} → ${plan.horizonEndDate ?? 'Any'}`
                          : 'All firm demand'}
                      </td>
                      <td className="px-3 py-2.5">
                        <MrpStatusBadge status={plan.status} />
                      </td>
                      <td className="px-3 py-2.5 font-semibold text-red-700">
                        {plan.latestRun?.summaryJson?.shortageItemCount ?? '—'}
                      </td>
                      <td className="px-3 py-2.5 text-[#5C5F66]">
                        {new Date(plan.createdAt).toLocaleDateString('en-IN')}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {data.meta.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} plans)
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="secondary"
                    size="sm"
                    disabled={page >= data.meta.totalPages}
                    onClick={() => setPage((p) => p + 1)}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
