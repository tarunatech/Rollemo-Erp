import { useState } from 'react';
import { CheckCircle2, Search } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MrpNavTabs } from '../components/MrpNavTabs';
import { MrpStatusBadge } from '../components/MrpStatusBadge';
import { useAcknowledgeMrpShortageMutation, useMrpShortagesQuery } from '../hooks/useMrp';
import type { MrpShortage } from '../types/mrp.types';

export function MrpShortagesPage() {
  const user = useAuthStore((s) => s.user);
  const canAck = hasPermission(user, 'mrp.shortages.acknowledge');
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [ackTarget, setAckTarget] = useState<MrpShortage | null>(null);
  const [ackNotes, setAckNotes] = useState('');
  const [ackError, setAckError] = useState<string | null>(null);

  const { data, isLoading, isError, error, refetch } = useMrpShortagesQuery({
    page,
    limit: 20,
    search: search.trim() || undefined,
    status: status || undefined,
  });
  const ackMutation = useAcknowledgeMrpShortageMutation();

  const handleAcknowledge = async () => {
    if (!ackTarget) return;
    if (!ackNotes.trim()) {
      setAckError('Acknowledgement notes are required.');
      return;
    }
    setAckError(null);
    try {
      await ackMutation.mutateAsync({ shortageId: ackTarget.id, notes: ackNotes.trim() });
      setAckTarget(null);
      setAckNotes('');
    } catch (err) {
      setAckError(err instanceof Error ? err.message : 'Failed to acknowledge shortage.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Material Shortage Register"
        description="Traceable net shortages across latest MRP runs. Material Requests and Purchase Orders are not yet implemented."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'MRP Planning', to: ROUTES.MRP },
          { label: 'Shortages' },
        ]}
      />

      <MrpNavTabs />

      {ackTarget && (
        <Card title={`Acknowledge Shortage: ${ackTarget.itemCodeSnapshot}`}>
          <div className="space-y-3">
            {ackError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {ackError}
              </div>
            )}
            <p className="text-xs text-[#5C5F66]">
              Shortage quantity: <strong>{ackTarget.shortageQty} {ackTarget.baseUom}</strong> (read-only).
              Acknowledgement updates workflow status without altering calculated MRP quantities.
            </p>
            <textarea
              rows={2}
              value={ackNotes}
              onChange={(e) => setAckNotes(e.target.value)}
              placeholder="Enter planner acknowledgement notes or manual follow-up action..."
              aria-label="Acknowledgement notes"
              className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setAckTarget(null)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={ackMutation.isPending}
                onClick={() => void handleAcknowledge()}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" />
                {ackMutation.isPending ? 'Saving...' : 'Confirm Acknowledgement'}
              </Button>
            </div>
          </div>
        </Card>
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
              placeholder="Search item code, name, or plan..."
              aria-label="Search material shortages"
              className="w-full rounded-md border border-[#E5E2DA] bg-white py-2 pl-9 pr-3 text-sm focus:border-[#004B57] focus:outline-none"
            />
          </div>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
            aria-label="Filter by shortage status"
            className="rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
          >
            <option value="">All statuses</option>
            <option value="OPEN">Open</option>
            <option value="MATERIAL_REQUEST_PENDING">MR Pending</option>
            <option value="ACKNOWLEDGED">Acknowledged</option>
            <option value="RESOLVED">Resolved</option>
          </select>
        </div>

        {isLoading ? (
          <LoadingState label="Loading material shortages..." />
        ) : isError ? (
          <ErrorState
            title="Unable to load shortages"
            message={error?.message ?? 'Failed to fetch shortage register.'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No material shortages found"
            description="No shortage items match your current filters."
          />
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2.5 font-medium">Item</th>
                    <th className="px-3 py-2.5 font-medium">Plan</th>
                    <th className="px-3 py-2.5 font-medium">Required</th>
                    <th className="px-3 py-2.5 font-medium">Available</th>
                    <th className="px-3 py-2.5 font-medium">Shortage</th>
                    <th className="px-3 py-2.5 font-medium">Required By</th>
                    <th className="px-3 py-2.5 font-medium">Status</th>
                    <th className="px-3 py-2.5 font-medium">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {data.data.map((sh) => (
                    <tr key={sh.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2.5">
                        <div className="font-semibold text-[#1E1F22]">{sh.itemCodeSnapshot}</div>
                        <div className="text-[11px] text-[#5C5F66]">{sh.itemNameSnapshot}</div>
                      </td>
                      <td className="px-3 py-2.5">
                        <Link
                          to={ROUTES.mrpPlanDetail(sh.planId)}
                          className="font-medium text-[#004B57] hover:underline"
                        >
                          {sh.planNumber ?? sh.planId}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        {sh.requiredQty} {sh.baseUom}
                      </td>
                      <td className="px-3 py-2.5 text-emerald-700">{sh.eligibleAvailableQty}</td>
                      <td className="px-3 py-2.5 font-bold text-red-700">
                        {sh.shortageQty} {sh.baseUom}
                      </td>
                      <td className="px-3 py-2.5 text-[#5C5F66]">{sh.requiredByDate ?? 'TBD'}</td>
                      <td className="px-3 py-2.5">
                        <MrpStatusBadge status={sh.status} />
                      </td>
                      <td className="px-3 py-2.5">
                        {canAck && sh.status !== 'ACKNOWLEDGED' && sh.status !== 'RESOLVED' ? (
                          <Button
                            variant="secondary"
                            size="sm"
                            onClick={() => {
                              setAckTarget(sh);
                              setAckNotes('');
                              setAckError(null);
                            }}
                          >
                            Acknowledge
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#5C5F66]">
                            {sh.acknowledgementNotes ?? '—'}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {data.meta.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} shortages)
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
