import { useState } from 'react';
import { Link } from 'react-router-dom';
import { UserCheck } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { OperationalEmployeeSelector } from '@/modules/people/components/OperationalEmployeeSelector';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import { useQualityMutations, useQualityReworkOrdersQuery } from '../hooks/useQuality';
import type { QualityReworkRecord } from '../types/quality.types';

export function QualityReworkPage() {
  const user = useAuthStore((s) => s.user);
  const canManageRework = hasAnyPermission(user, ['quality.rework.manage', 'production.orders.update']);
  const canReadEmployees = hasPermission(user, 'people.operational_directory.read');
  const query = useQualityReworkOrdersQuery({ page: 1, limit: 30 });
  const mutations = useQualityMutations();

  const [errMsg, setErrMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [batchInputs, setBatchInputs] = useState<Record<string, { good: string; scrap: string }>>({});
  const [assignTarget, setAssignTarget] = useState<QualityReworkRecord | null>(null);
  const [selectedEmpId, setSelectedEmpId] = useState('');

  if (query.isLoading) return <LoadingState label="Loading Rework & Reinspection Queue..." />;
  if (query.isError) {
    return (
      <ErrorState
        message={(query.error as Error)?.message || 'Failed to load rework orders'}
        onRetry={() => void query.refetch()}
      />
    );
  }

  const items = query.data?.data ?? [];

  async function handleAssignAndStart(e: React.FormEvent) {
    e.preventDefault();
    if (!assignTarget) return;
    setErrMsg(null);
    setSuccessMsg(null);
    if (canReadEmployees && !selectedEmpId) {
      setErrMsg('Select an eligible employee before starting rework.');
      return;
    }
    try {
      await mutations.startRework.mutateAsync({
        reworkOrderId: assignTarget.id,
        assignedEmployeeId: selectedEmpId || null,
      });
      setSuccessMsg(`Rework order ${assignTarget.reworkNumber} started.`);
      setAssignTarget(null);
      setSelectedEmpId('');
    } catch (err) {
      setErrMsg((err as Error).message);
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Rework & Mandatory Reinspection"
        description="Failed quantities remain isolated in rework orders until reworked (full or partial batch) and verified by independent child reinspections."
        breadcrumbs={[{ label: 'Quality Control', to: ROUTES.QUALITY }, { label: 'Rework & Reinspection' }]}
      />

      <QualityWorkspaceNav />

      {errMsg && (
        <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-800">{errMsg}</div>
      )}
      {successMsg && (
        <div className="rounded-md border border-emerald-300 bg-emerald-50 px-4 py-3 text-xs text-emerald-800">
          {successMsg}
        </div>
      )}

      <Card title="Isolated Rework Orders">
        {items.length === 0 ? (
          <EmptyState
            title="No active rework orders"
            description="Quantities routed to rework during inspection disposition appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">Rework #</th>
                  <th className="py-2 pr-3 font-semibold">Work Order / Instructions</th>
                  <th className="py-2 pr-3 font-semibold">Assignee & Source</th>
                  <th className="py-2 pr-3 font-semibold">Qty (Done / Scrap / Outst)</th>
                  <th className="py-2 pr-3 font-semibold">Status</th>
                  <th className="py-2 font-semibold">Assignment / Batch Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((r) => {
                  const outstanding = Math.max(
                    0,
                    Number(r.reworkQty) - Number(r.completedReworkQty) - Number(r.scrapDuringReworkQty),
                  );
                  const batchVal = batchInputs[r.id] ?? { good: String(outstanding), scrap: '0' };
                  return (
                    <tr key={r.id} className="border-b border-[#F1EFE9] last:border-none">
                      <td className="py-2.5 pr-3 font-semibold text-[#1E1F22]">{r.reworkNumber}</td>
                      <td className="py-2.5 pr-3">
                        <span className="font-medium text-[#1E1F22]">
                          {r.workOrderNumber} {r.phaseNumber ? `(Phase ${r.phaseNumber})` : ''}
                        </span>
                        <span className="block text-[11px] text-[#5C5F66]">{r.instructions}</span>
                      </td>
                      <td className="py-2.5 pr-3">
                        <Link
                          to={ROUTES.qualityInspectionDetail(r.sourceInspectionId)}
                          className="underline decoration-[#F5B800]"
                        >
                          {r.sourceInspectionNumber}
                        </Link>
                        <span className="block text-[11px] text-[#5C5F66]">
                          {r.assignedEmployeeName
                            ? `${r.assignedEmployeeCode} — ${r.assignedEmployeeName}`
                            : 'Unassigned'}
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 font-mono text-[11px]">
                        {r.reworkQty} ({r.completedReworkQty} / {r.scrapDuringReworkQty} / <strong>{outstanding.toFixed(3)}</strong>)
                      </td>
                      <td className="py-2.5 pr-3">
                        <QualityStatusBadge status={r.status} />
                      </td>
                      <td className="py-2.5 space-y-1.5">
                        {r.reinspectionId && (
                          <div>
                            <Link to={ROUTES.qualityInspectionDetail(r.reinspectionId)}>
                              <Button size="sm" variant="primary">
                                Open {r.reinspectionNumber} ({r.reinspectionStatus})
                              </Button>
                            </Link>
                          </div>
                        )}
                        {canManageRework && r.status === 'OPEN' && (
                          <div>
                            <Button
                              size="sm"
                              variant="outline"
                              leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                              onClick={() => {
                                setErrMsg(null);
                                setAssignTarget(r);
                                setSelectedEmpId(r.assignedEmployeeId ?? '');
                              }}
                            >
                              Assign & Start Rework
                            </Button>
                          </div>
                        )}
                        {canManageRework && ['OPEN', 'IN_PROGRESS'].includes(r.status) && outstanding > 0 && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            <input
                              type="number"
                              min={0}
                              max={outstanding}
                              step="0.001"
                              aria-label={`Completed batch for ${r.reworkNumber}`}
                              value={batchVal.good}
                              onChange={(e) =>
                                setBatchInputs((prev) => ({
                                  ...prev,
                                  [r.id]: { ...batchVal, good: e.target.value },
                                }))
                              }
                              className="h-7 w-20 rounded border border-[#E5E2DA] px-1.5 text-xs"
                            />
                            <input
                              type="number"
                              min={0}
                              max={outstanding}
                              step="0.001"
                              aria-label={`Scrap batch for ${r.reworkNumber}`}
                              value={batchVal.scrap}
                              onChange={(e) =>
                                setBatchInputs((prev) => ({
                                  ...prev,
                                  [r.id]: { ...batchVal, scrap: e.target.value },
                                }))
                              }
                              className="h-7 w-20 rounded border border-[#E5E2DA] px-1.5 text-xs"
                            />
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={async () => {
                                setErrMsg(null);
                                try {
                                  await mutations.completeRework.mutateAsync({
                                    reworkOrderId: r.id,
                                    completedReworkQty: Number(batchVal.good || 0),
                                    scrapDuringReworkQty: Number(batchVal.scrap || 0),
                                    notes: 'Rework batch completed; opening child reinspection',
                                  });
                                } catch (err) {
                                  setErrMsg((err as Error).message);
                                }
                              }}
                            >
                              Complete Rework Batch
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(assignTarget)}
        onClose={() => setAssignTarget(null)}
        title={`Assign & Start Rework — ${assignTarget?.reworkNumber ?? ''}`}
      >
        {assignTarget && (
          <form onSubmit={(e) => void handleAssignAndStart(e)} className="space-y-4">
            {errMsg && (
              <div className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-800">{errMsg}</div>
            )}
            <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs space-y-1">
              <p className="font-bold text-[#1E1F22]">
                {assignTarget.workOrderNumber} • Qty: {assignTarget.reworkQty}
              </p>
              <p className="text-[#5C5F66]">{assignTarget.instructions}</p>
            </div>
            <OperationalEmployeeSelector
              enabled={canReadEmployees}
              selectedEmployeeId={selectedEmpId}
              onSelect={(emp) => setSelectedEmpId(emp.id)}
            />
            <div className="flex justify-end gap-2 pt-2">
              <Button type="button" variant="outline" onClick={() => setAssignTarget(null)}>
                Cancel
              </Button>
              <Button type="submit" variant="primary" isLoading={mutations.startRework.isPending}>
                Start Rework Order
              </Button>
            </div>
          </form>
        )}
      </Modal>
    </div>
  );
}
