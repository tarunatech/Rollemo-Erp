import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Card } from '@/components/ui';
import { ProcurementStatusBadge } from '../components/ProcurementStatusBadge';
import { useGrnsListQuery } from '../hooks/useProcurement';

export function GrnsListPage() {
  const [statusFilter, setStatusFilter] = useState('');
  const [search, setSearch] = useState('');
  const list = useGrnsListQuery({
    page: 1,
    limit: 25,
    ...(statusFilter ? { status: statusFilter } : {}),
    ...(search.trim() ? { search: search.trim() } : {}),
  });

  if (list.isLoading) return <LoadingState label="Loading goods receipt notes..." />;
  if (list.isError) {
    return (
      <ErrorState
        title="Unable to load GRNs"
        message={list.error?.message ?? 'Failed to fetch GRNs.'}
        onRetry={() => void list.refetch()}
      />
    );
  }

  const items = list.data?.data ?? [];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Goods Receipt Notes (GRN)"
        description="Incoming material receipts linked to Purchase Orders, Incoming QC, and Module 13 Inventory quarantine lots."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Procurement & GRN', to: ROUTES.PROCUREMENT },
          { label: 'GRNs' },
        ]}
      />

      <Card title="GRN Register">
        <div className="mb-4 flex flex-wrap gap-2">
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search GRN, vendor, challan..."
            aria-label="Search GRNs"
            className="w-64 rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter GRN status"
            className="rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
          >
            <option value="">All Statuses</option>
            <option value="QC_PENDING">QC Pending</option>
            <option value="PARTIALLY_ACCEPTED">Partially Accepted</option>
            <option value="ACCEPTED">Accepted</option>
            <option value="REJECTED">Rejected</option>
            <option value="REVERSED">Reversed</option>
          </select>
        </div>

        {items.length === 0 ? (
          <EmptyState
            title="No goods receipt notes"
            description="Open an approved Purchase Order to receive goods and create a GRN."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                <tr>
                  <th className="px-3 py-2">GRN Number</th>
                  <th className="px-3 py-2">Vendor</th>
                  <th className="px-3 py-2">Received Date</th>
                  <th className="px-3 py-2">Challan / Vehicle</th>
                  <th className="px-3 py-2">QC Status</th>
                  <th className="px-3 py-2">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#EEECE6]">
                {items.map((g) => (
                  <tr key={g.id} className="hover:bg-[#FAF9F5]">
                    <td className="px-3 py-2 font-semibold">
                      <Link
                        to={ROUTES.procurementGrnDetail(g.id)}
                        className="text-[#1E1F22] hover:underline"
                      >
                        {g.grnNumber}
                      </Link>
                    </td>
                    <td className="px-3 py-2">{g.vendorNameSnapshot}</td>
                    <td className="px-3 py-2">{g.receivedDate}</td>
                    <td className="px-3 py-2">
                      {g.challanNumber ?? '—'} {g.vehicleNumber ? `/ ${g.vehicleNumber}` : ''}
                    </td>
                    <td className="px-3 py-2">
                      <ProcurementStatusBadge status={g.qcOverallStatus} />
                    </td>
                    <td className="px-3 py-2">
                      <ProcurementStatusBadge status={g.status} />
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
