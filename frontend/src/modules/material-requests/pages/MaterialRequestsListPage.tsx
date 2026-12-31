import { useState } from 'react';
import { PlusCircle, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MrStatusBadge } from '../components/MrStatusBadge';
import {
  useMaterialRequestsDashboardQuery,
  useMaterialRequestsListQuery,
} from '../hooks/useMaterialRequests';

export function MaterialRequestsListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'material_requests.records.create');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [sourceType, setSourceType] = useState('');

  const dash = useMaterialRequestsDashboardQuery();
  const list = useMaterialRequestsListQuery({
    page,
    limit: 20,
    search: search.trim() || undefined,
    status: status || undefined,
    sourceType: sourceType || undefined,
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Material Requests"
        description="Operational requisition workflow linked to Work Orders, MRP shortages, and Inventory fulfilment. Procurement (Module 15) is not yet implemented."
        breadcrumbs={[{ label: 'Dashboard', to: ROUTES.DASHBOARD }, { label: 'Material Requests' }]}
        actions={
          canCreate ? (
            <Link to={ROUTES.MATERIAL_REQUEST_CREATE}>
              <Button variant="primary" size="sm">
                <PlusCircle className="mr-1.5 h-4 w-4" />
                New Material Request
              </Button>
            </Link>
          ) : undefined
        }
      />

      {dash.data && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Card className="p-3">
            <div className="text-[11px] text-[#5C5F66]">Total Requests</div>
            <div className="mt-1 text-xl font-bold text-[#1E1F22]">{dash.data.totalRequests}</div>
          </Card>
          <Card className="p-3">
            <div className="text-[11px] text-[#5C5F66]">Draft</div>
            <div className="mt-1 text-xl font-bold text-slate-700">{dash.data.draftCount}</div>
          </Card>
          <Card className="p-3">
            <div className="text-[11px] text-[#5C5F66]">Pending Approval</div>
            <div className="mt-1 text-xl font-bold text-sky-700">{dash.data.submittedCount}</div>
          </Card>
          <Card className="p-3">
            <div className="text-[11px] text-[#5C5F66]">Approved</div>
            <div className="mt-1 text-xl font-bold text-emerald-700">{dash.data.approvedCount}</div>
          </Card>
          <Card className="p-3">
            <div className="text-[11px] text-[#5C5F66]">Fulfilled</div>
            <div className="mt-1 text-xl font-bold text-emerald-800">{dash.data.fulfilledCount}</div>
          </Card>
        </div>
      )}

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
              placeholder="Search MR number, department, or purpose..."
              aria-label="Search material requests"
              className="w-full rounded-md border border-[#E5E2DA] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#004B57] focus:outline-none"
            />
          </div>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by status"
            className="rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
          >
            <option value="">All statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="PARTIALLY_APPROVED">Partially Approved</option>
            <option value="APPROVED">Approved</option>
            <option value="PARTIALLY_FULFILLED">Partially Fulfilled</option>
            <option value="FULFILLED">Fulfilled</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
          <select
            value={sourceType}
            onChange={(e) => {
              setSourceType(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by source"
            className="rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
          >
            <option value="">All sources</option>
            <option value="MANUAL">Manual</option>
            <option value="WORK_ORDER">Work Order</option>
            <option value="MRP_SHORTAGE">MRP Shortage</option>
          </select>
        </div>

        {list.isLoading ? (
          <LoadingState label="Loading material requests..." />
        ) : list.isError ? (
          <ErrorState
            title="Unable to load material requests"
            message={list.error?.message ?? 'Failed to fetch material requests.'}
            onRetry={() => void list.refetch()}
          />
        ) : !list.data || list.data.data.length === 0 ? (
          <EmptyState
            title="No material requests found"
            description="Create a manual request, link a Work Order, or generate from MRP shortages."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Request #</th>
                    <th className="px-3 py-2.5 font-medium">Source</th>
                    <th className="px-3 py-2.5 font-medium">Department</th>
                    <th className="px-3 py-2.5 font-medium">Purpose</th>
                    <th className="px-3 py-2.5 font-medium">Required By</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {list.data.data.map((mr) => (
                    <tr key={mr.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2.5 font-semibold">
                        <Link
                          to={ROUTES.materialRequestDetail(mr.id)}
                          className="text-[#004B57] hover:underline"
                        >
                          {mr.requestNumber}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5 text-[#5C5F66]">
                        {mr.sourceType.replace(/_/g, ' ')}
                      </td>
                      <td className="px-3 py-2.5">{mr.requestingDepartment}</td>
                      <td className="px-3 py-2.5 text-[#1E1F22]">{mr.purpose}</td>
                      <td className="px-3 py-2.5 text-[#5C5F66]">{mr.requiredByDate}</td>
                      <td className="px-3 py-2.5">
                        <MrStatusBadge status={mr.status} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {list.data.meta.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {list.data.meta.page} of {list.data.meta.totalPages} ({list.data.meta.total}{' '}
                  requests)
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
                    disabled={page >= list.data.meta.totalPages}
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
