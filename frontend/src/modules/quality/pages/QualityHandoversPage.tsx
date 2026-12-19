import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, CheckCircle2, Lock, Play, Plus } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common/PageHeader';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { QualityStatusBadge } from '../components/QualityStatusBadge';
import { QualityWorkspaceNav } from '../components/QualityWorkspaceNav';
import {
  useQualityGatesQuery,
  useQualityHandoversQuery,
  useQualityMutations,
  useQualityWorkOrderDetailQuery,
  useQualityWorkOrdersQuery,
} from '../hooks/useQuality';

export function QualityHandoversPage() {
  const user = useAuthStore((s) => s.user);
  const canExecuteStage = hasAnyPermission(user, ['production.orders.update', 'production.orders.complete']);
  const canCreateWo = hasAnyPermission(user, ['production.orders.create', 'quality.gates.manage']);
  const canResolveHeld = hasAnyPermission(user, ['quality.inspections.approve', 'production.orders.create']);

  const [selectedWoId, setSelectedWoId] = useState<string>('');
  const [showCreateWo, setShowCreateWo] = useState(false);
  const [partNumber, setPartNumber] = useState('ROL-GEAR-100');
  const [partDesc, setPartDesc] = useState('Precision Spur Gear Shaft');
  const [plannedQty, setPlannedQty] = useState('20');
  const [gateId, setGateId] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [heldDrafts, setHeldDrafts] = useState<
    Record<
      string,
      {
        qty: string;
        type: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER' | 'RELEASE_TO_NEXT_PHASE' | 'SCRAP_HELD_QTY';
        reason: string;
      }
    >
  >({});

  const handoversQuery = useQualityHandoversQuery({ page: 1, limit: 25 });
  const workOrdersQuery = useQualityWorkOrdersQuery({ page: 1, limit: 25 });
  const gatesQuery = useQualityGatesQuery({ page: 1, limit: 50 });

  const activeWoId = selectedWoId || workOrdersQuery.data?.data[0]?.id || '';
  const woDetailQuery = useQualityWorkOrderDetailQuery(activeWoId);
  const mutations = useQualityMutations();

  if (handoversQuery.isLoading || workOrdersQuery.isLoading) {
    return <LoadingState label="Loading Phase Handovers & Production Progression..." />;
  }
  if (handoversQuery.isError) {
    return (
      <ErrorState
        message={(handoversQuery.error as Error)?.message || 'Failed to load QC handovers'}
        onRetry={() => void handoversQuery.refetch()}
      />
    );
  }

  const handovers = handoversQuery.data?.data ?? [];
  const workOrders = workOrdersQuery.data?.data ?? [];

  async function handleCreateSampleWo(e: React.FormEvent) {
    e.preventDefault();
    setActionError(null);
    try {
      const qtyNum = Number(plannedQty);
      const created = await mutations.createWorkOrder.mutateAsync({
        sourceType: 'MANUFACTURING',
        partNumberSnapshot: partNumber,
        partDescriptionSnapshot: partDesc,
        uom: 'NOS',
        plannedQty: qtyNum > 0 ? qtyNum : 10,
        phases: [
          {
            phaseNumber: 10,
            phaseCode: 'PHASE-10',
            phaseName: 'CNC Turning & Roughing',
            checkpointType: 'IN_PROCESS_PHASE',
            qualityGateId: gateId || null,
            isFinalPhase: false,
            stages: [
              { stageOrder: 1, stageCode: 'STG-1', stageName: 'CNC Rough Turn', isFinalStage: true },
            ],
          },
          {
            phaseNumber: 20,
            phaseCode: 'PHASE-20',
            phaseName: 'CNC Finish & CMM Final',
            checkpointType: 'FINAL_CMM',
            qualityGateId: gateId || null,
            isFinalPhase: true,
            stages: [
              { stageOrder: 1, stageCode: 'STG-1', stageName: 'Finish Grinding & CMM Prep', isFinalStage: true },
            ],
          },
        ],
      });
      setSelectedWoId(created.workOrder.id);
      setShowCreateWo(false);
    } catch (err) {
      setActionError((err as Error).message || 'Unable to create routed Work Order');
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        title="Phase-by-Phase Production Quality Gates"
        description="Production stages lock automatically at phase end (AWAITING_QC). Next phases remain blocked until QC approves and releases accepted quantities."
        breadcrumbs={[
          { label: 'Quality Control', to: ROUTES.QUALITY },
          { label: 'Phase Handover Queue' },
        ]}
        actions={
          canCreateWo && (
            <Button
              size="sm"
              leftIcon={<Plus className="h-4 w-4" />}
              onClick={() => setShowCreateWo(true)}
            >
              New Routed Work Order
            </Button>
          )
        }
      />

      <QualityWorkspaceNav />

      {actionError && (
        <div className="rounded-md border border-rose-300 bg-rose-50 px-4 py-3 text-xs font-medium text-rose-800">
          {actionError}
        </div>
      )}

      <Card title="Mandatory Phase Handover Queue" subtitle="Production handovers waiting on or completed by Quality Control">
        {handovers.length === 0 ? (
          <EmptyState
            title="No phase handovers waiting for QC"
            description="Complete the final stage of a production phase below to trigger a mandatory QC handover."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
                  <th className="py-2 pr-3 font-semibold">Handover #</th>
                  <th className="py-2 pr-3 font-semibold">Work Order / Part</th>
                  <th className="py-2 pr-3 font-semibold">Phase</th>
                  <th className="py-2 pr-3 font-semibold">Qty (Rel / Rew / Rej)</th>
                  <th className="py-2 pr-3 font-semibold">Handover Status</th>
                  <th className="py-2 font-semibold">Inspection</th>
                </tr>
              </thead>
              <tbody>
                {handovers.map((h) => (
                  <tr key={h.id} className="border-b border-[#F1EFE9] last:border-none">
                    <td className="py-2.5 pr-3 font-semibold text-[#1E1F22]">{h.handoverNumber}</td>
                    <td className="py-2.5 pr-3">
                      <span className="font-medium text-[#1E1F22]">{h.workOrderNumber}</span>
                      <span className="block text-[11px] text-[#5C5F66]">{h.partNumber}</span>
                    </td>
                    <td className="py-2.5 pr-3">
                      Phase {h.phaseNumber}: {h.phaseName}
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-[11px]">
                      {h.handoverQty} {h.uom} ({h.releasedQty}/{h.reworkQty}/{h.rejectedQty})
                    </td>
                    <td className="py-2.5 pr-3">
                      <QualityStatusBadge status={h.status} />
                    </td>
                    <td className="py-2.5">
                      {h.inspectionId ? (
                        <Link to={ROUTES.qualityInspectionDetail(h.inspectionId)}>
                          <Button size="sm" variant="primary">
                            {h.inspectionNumber} ({h.inspectionStatus})
                          </Button>
                        </Link>
                      ) : (
                        <span className="text-[#5C5F66]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title="Work Order Routing & Gate Progression"
        subtitle="Visual verification of Phase 10 → QC 10 → Phase 20 → QC 20 lock enforcement"
        actions={
          workOrders.length > 0 && (
            <select
              aria-label="Select Work Order"
              value={activeWoId}
              onChange={(e) => setSelectedWoId(e.target.value)}
              className="h-8 rounded border border-[#E5E2DA] bg-white px-2.5 text-xs font-medium text-[#1E1F22]"
            >
              {workOrders.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.workOrderNumber} — {w.partNumberSnapshot} ({w.plannedQty} {w.uom})
                </option>
              ))}
            </select>
          )
        }
      >
        {!activeWoId ? (
          <EmptyState
            title="No Work Orders in routing queue"
            description="Create a routed Work Order to test Phase 10 to Phase 20 QC gate progression."
          />
        ) : woDetailQuery.isLoading || !woDetailQuery.data ? (
          <LoadingState label="Loading work order phase progression..." />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              {woDetailQuery.data.phases.map((ph, idx) => (
                <div key={ph.id} className="flex flex-1 min-w-[260px] items-stretch gap-2">
                  <div className="flex-1 rounded-lg border border-[#E5E2DA] bg-[#FAF9F5] p-4 space-y-3">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-xs font-bold text-[#1E1F22]">
                          Phase {ph.phaseNumber}: {ph.phaseName}
                        </p>
                        <p className="text-[11px] text-[#5C5F66]">
                          Eligible Input: <strong>{ph.eligibleInputQty}</strong> • QC Released:{' '}
                          <strong className="text-emerald-700">{ph.qcReleasedQty}</strong> • Held:{' '}
                          <strong className="text-amber-700">{ph.qcHeldQty ?? '0.000'}</strong> • Rework:{' '}
                          <strong className="text-amber-700">{ph.qcReworkQty}</strong> • Scrap:{' '}
                          <strong className="text-rose-700">{ph.qcScrapQty}</strong>
                        </p>
                      </div>
                      <QualityStatusBadge status={ph.status} />
                    </div>

                    {ph.status === 'LOCKED' && (
                      <div className="flex items-center gap-1.5 rounded bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 border border-rose-200">
                        <Lock className="h-3.5 w-3.5" />
                        Blocked: Previous phase has not passed Quality Control yet.
                      </div>
                    )}
                    {ph.status === 'AWAITING_QC' && (
                      <div className="flex items-center gap-1.5 rounded bg-amber-50 px-2.5 py-1.5 text-[11px] font-medium text-amber-800 border border-amber-200">
                        <Lock className="h-3.5 w-3.5" />
                        Locked in AWAITING QC: Pending inspection disposition before next phase can open.
                      </div>
                    )}
                    {ph.status === 'QC_FAILED' && (
                      <div className="flex items-center gap-1.5 rounded bg-rose-50 px-2.5 py-1.5 text-[11px] font-medium text-rose-700 border border-rose-200">
                        <Lock className="h-3.5 w-3.5" />
                        Phase Failed QC: 0 units released forward.
                      </div>
                    )}

                    <div className="space-y-2">
                      {ph.stages.map((st) => (
                        <div
                          key={st.id}
                          className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-white px-3 py-2 text-xs"
                        >
                          <div>
                            <span className="font-semibold text-[#1E1F22]">
                              Stage {st.stageOrder}: {st.stageName}
                            </span>
                            {st.isFinalStage && (
                              <span className="ml-2 rounded bg-[#F5B800]/20 px-1.5 py-0.5 text-[10px] font-semibold text-[#8A6600]">
                                FINAL STAGE → TRIGGERS QC
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <QualityStatusBadge status={st.status} />
                            {canExecuteStage && st.status === 'PENDING' && ph.status !== 'LOCKED' && (
                              <Button
                                size="sm"
                                variant="secondary"
                                leftIcon={<Play className="h-3 w-3" />}
                                onClick={async () => {
                                  setActionError(null);
                                  try {
                                    await mutations.startStage.mutateAsync({
                                      workOrderId: woDetailQuery.data!.workOrder.id,
                                      phaseId: ph.id,
                                      stageId: st.id,
                                    });
                                  } catch (err) {
                                    setActionError((err as Error).message);
                                  }
                                }}
                              >
                                Start
                              </Button>
                            )}
                            {canExecuteStage && st.status === 'IN_PROGRESS' && (
                              <Button
                                size="sm"
                                variant="primary"
                                leftIcon={<CheckCircle2 className="h-3 w-3" />}
                                onClick={async () => {
                                  setActionError(null);
                                  try {
                                    await mutations.completeStage.mutateAsync({
                                      workOrderId: woDetailQuery.data!.workOrder.id,
                                      phaseId: ph.id,
                                      stageId: st.id,
                                      outputGoodQty: Number(ph.eligibleInputQty),
                                      operatorScrapQty: 0,
                                    });
                                  } catch (err) {
                                    setActionError((err as Error).message);
                                  }
                                }}
                              >
                                Complete ({ph.eligibleInputQty})
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>

                    {ph.handover && (
                      <div className="rounded border border-[#F5B800]/40 bg-[#F5B800]/10 px-3 py-2 text-[11px] text-[#1E1F22]">
                        Handover <strong>{ph.handover.handoverNumber}</strong> ({ph.handover.handoverQty}{' '}
                        {woDetailQuery.data.workOrder.uom}) • {ph.handover.status}
                      </div>
                    )}

                    {Number(ph.qcHeldQty ?? 0) > 0 && canResolveHeld && (
                      <div className="rounded border border-amber-300 bg-amber-50 p-2.5 text-[11px] space-y-2">
                        <p className="font-semibold text-amber-900">
                          Held Qty Pending Release: {ph.qcHeldQty} {woDetailQuery.data.workOrder.uom}
                        </p>
                        {(() => {
                          const draft = heldDrafts[ph.id] ?? {
                            qty: String(ph.qcHeldQty),
                            type: 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER' as const,
                            reason: 'Release accepted rework batch without mutating active downstream phase',
                          };
                          return (
                            <div className="flex flex-wrap items-center gap-1.5">
                              <select
                                aria-label={`Held resolution action for phase ${ph.phaseNumber}`}
                                value={draft.type}
                                onChange={(e) =>
                                  setHeldDrafts((prev) => ({
                                    ...prev,
                                    [ph.id]: {
                                      ...draft,
                                      type: e.target.value as
                                        | 'ALLOCATE_TO_FOLLOW_UP_WORK_ORDER'
                                        | 'RELEASE_TO_NEXT_PHASE'
                                        | 'SCRAP_HELD_QTY',
                                    },
                                  }))
                                }
                                className="h-7 rounded border border-[#E5E2DA] bg-white px-1.5 text-[11px]"
                              >
                                <option value="ALLOCATE_TO_FOLLOW_UP_WORK_ORDER">Follow-Up Work Order</option>
                                <option value="RELEASE_TO_NEXT_PHASE">Release to Next Phase</option>
                                <option value="SCRAP_HELD_QTY">Scrap Held Qty</option>
                              </select>
                              <input
                                type="number"
                                min={0.001}
                                max={Number(ph.qcHeldQty)}
                                step="0.001"
                                aria-label={`Held resolve qty for phase ${ph.phaseNumber}`}
                                value={draft.qty}
                                onChange={(e) =>
                                  setHeldDrafts((prev) => ({
                                    ...prev,
                                    [ph.id]: { ...draft, qty: e.target.value },
                                  }))
                                }
                                className="h-7 w-20 rounded border border-[#E5E2DA] bg-white px-1.5 text-[11px]"
                              />
                              <input
                                type="text"
                                aria-label={`Held resolve reason for phase ${ph.phaseNumber}`}
                                value={draft.reason}
                                onChange={(e) =>
                                  setHeldDrafts((prev) => ({
                                    ...prev,
                                    [ph.id]: { ...draft, reason: e.target.value },
                                  }))
                                }
                                className="h-7 min-w-[160px] flex-1 rounded border border-[#E5E2DA] bg-white px-1.5 text-[11px]"
                              />
                              <Button
                                size="sm"
                                variant="primary"
                                onClick={async () => {
                                  setActionError(null);
                                  try {
                                    await mutations.resolveHeldQty.mutateAsync({
                                      workOrderId: woDetailQuery.data!.workOrder.id,
                                      phaseId: ph.id,
                                      resolutionType: draft.type,
                                      resolvedQty: Number(draft.qty || 0),
                                      reason: draft.reason,
                                    });
                                  } catch (err) {
                                    setActionError((err as Error).message);
                                  }
                                }}
                              >
                                Resolve Held Qty
                              </Button>
                            </div>
                          );
                        })()}
                      </div>
                    )}
                  </div>
                  {idx < woDetailQuery.data.phases.length - 1 && (
                    <div className="hidden items-center text-[#5C5F66] md:flex">
                      <ArrowRight className="h-5 w-5" />
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </Card>

      <Modal
        open={showCreateWo}
        onClose={() => setShowCreateWo(false)}
        title="Create 2-Phase Routed Work Order"
      >
        <form onSubmit={(e) => void handleCreateSampleWo(e)} className="space-y-4">
          <Input
            label="Part Number"
            value={partNumber}
            onChange={(e) => setPartNumber(e.target.value)}
            required
          />
          <Input
            label="Part Description"
            value={partDesc}
            onChange={(e) => setPartDesc(e.target.value)}
            required
          />
          <Input
            label="Planned Quantity"
            type="number"
            min={1}
            value={plannedQty}
            onChange={(e) => setPlannedQty(e.target.value)}
            required
          />
          <div>
            <label className="mb-1 block text-xs font-semibold text-[#1E1F22]">
              Quality Gate (Optional)
            </label>
            <select
              value={gateId}
              onChange={(e) => setGateId(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white px-3 text-xs text-[#1E1F22]"
            >
              <option value="">Attribute Check (No Parametric Gate)</option>
              {(gatesQuery.data?.data ?? []).map((g) => (
                <option key={g.id} value={g.id}>
                  {g.gateCode} — {g.gateName}
                </option>
              ))}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={() => setShowCreateWo(false)}>
              Cancel
            </Button>
            <Button type="submit" variant="primary" isLoading={mutations.createWorkOrder.isPending}>
              Create Work Order
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
