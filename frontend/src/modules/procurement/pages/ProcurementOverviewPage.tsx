import { useState } from 'react';
import { PackageCheck, Plus } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { ProcurementStatusBadge } from '../components/ProcurementStatusBadge';
import {
  useProcurementDashboardQuery,
  usePurchaseOrdersListQuery,
} from '../hooks/useProcurement';

export function ProcurementOverviewPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'purchase.orders.create');
  const canViewGrns = hasPermission(user, 'purchase.grn.read');

  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');

  const dash = useProcurementDashboardQuery();
  const list = usePurchaseOrdersListQuery({
    page: 1,
    limit: 25,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  });

  if (dash.isLoading || list.isLoading) {
    return <LoadingState label="Loading procurement workspace..." />;
  }
  if (dash.isError || list.isError) {
    return (
      <ErrorState
        title="Unable to load procurement data"
        message={dash.error?.message ?? list.error?.message ?? 'Failed to fetch purchase orders.'}
        onRetry={() => {
          void dash.refetch();
          void list.refetch();
        }}
      />
    );
  }

  const kpi = dash.data!;
  const items = list.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Procurement & GRN"
        description="Purchase orders, maker-checker approvals, incoming goods receipts, and QC-quarantined inventory linkage."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Procurement & GRN' },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {canViewGrns && (
              <Link to={ROUTES.PROCUREMENT_GRNS}>
                <Button variant="secondary" size="sm">
                  <PackageCheck className="mr-1.5 h-3.5 w-3.5" />
                  Goods Receipt Notes ({kpi.totalGrns})
                </Button>
              </Link>
            )}
            {canCreate && (
              <Link to={ROUTES.PROCUREMENT_PO_CREATE}>
                <Button variant="primary" size="sm">
                  <Plus className="mr-1.5 h-3.5 w-3.5" />
                  New Purchase Order
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Total POs</div>
          <div className="mt-1 text-xl font-semibold text-[#1E1F22]">{kpi.totalPurchaseOrders}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Draft</div>
          <div className="mt-1 text-xl font-semibold text-[#1E1F22]">{kpi.draftPoCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Awaiting Approval</div>
          <div className="mt-1 text-xl font-semibold text-amber-700">{kpi.submittedPoCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Approved</div>
          <div className="mt-1 text-xl font-semibold text-blue-700">{kpi.approvedPoCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Partially Received</div>
          <div className="mt-1 text-xl font-semibold text-indigo-700">
            {kpi.partiallyReceivedPoCount}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">QC Pending GRNs</div>
          <div className="mt-1 text-xl font-semibold text-amber-700">{kpi.qcPendingGrnCount}</div>
        </Card>
      </div>

      <Card title="Purchase Orders">
        <div className="mb-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search PO number or vendor..."
            aria-label="Search purchase orders"
            className="w-64 rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="DRAFT">Draft</option>
            <option value="SUBMITTED">Submitted</option>
            <option value="APPROVED">Approved</option>
            <option value="PARTIALLY_RECEIVED">Partially Received</option>
            <option value="FULLY_RECEIVED">Fully Received</option>
            <option value="CLOSED">Closed</option>
            <option value="REJECTED">Rejected</option>
            <option value="CANCELLED">Cancelled</option>
          </select>
        </div>

        {items.length === 0 ? (
          <EmptyState
            title="No purchase orders found"
            description="Create a purchase order manually or from an approved Material Request."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                <tr>
                  <th className="px-3 py-2 font-medium">PO Number</th>
                  <th className="px-3 py-2 font-medium">Vendor</th>
                  <th className="px-3 py-2 font-medium">Source</th>
                  <th className="px-3 py-2 font-medium">Order Date</th>
                  <th className="px-3 py-2 font-medium">Grand Total</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEECE6]">
                {items.map((po) => (
                  <tr key={po.id} className="hover:bg-[#FAF9F5]">
                    <td className="px-3 py-2 font-semibold">
                      <Link
                        to={ROUTES.procurementPoDetail(po.id)}
                        className="text-[#1E1F22] underline-offset-2 hover:underline"
                      >
                        {po.poNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2">
                      <div>{po.vendorNameSnapshot}</div>
                      <div className="text-[11px] text-[#5C5F66]">{po.vendorCodeSnapshot}</div>
                    </td>
                    <td className="px-3 py-2">{po.sourceType.replace(/_/g, ' ')}</td>
                    <td className="px-3 py-2">{po.orderDate}</td>
                    <td className="px-3 py-2 font-semibold">
                      {po.currencyCode} {po.grandTotalAmount}
                    </td>
                    <td className="px-3 py-2">
                      <ProcurementStatusBadge status={po.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
