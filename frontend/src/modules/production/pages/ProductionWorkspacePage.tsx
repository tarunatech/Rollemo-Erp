import {
  ArrowLeft,
  CheckCircle2,
  ClipboardPlus,
  Download,
  FileUp,
  Lock,
  Pause,
  Play,
  Send,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { ProductionEntryModal } from '../components/ProductionEntryModal';
import { ProductionStatusBadge } from '../components/ProductionStatusBadge';
import { WorkOrderMaterialsPanel } from '../components/WorkOrderMaterialsPanel';
import {
  useOperationExecutionMutation,
  useProductionLookupsQuery,
  useWorkOrderDetailQuery,
  useWorkOrderLifecycleMutation,
} from '../hooks/useProduction';
import { productionService } from '../services/production.service';
import type { WorkOrderOperationRecord } from '../types/production.types';

function getErrorText(err: unknown): string {
  const axiosMsg = (err as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return axiosMsg || (err as Error)?.message || 'Action failed';
}

export function ProductionWorkspacePage() {
  const { workOrderId = '' } = useParams<{ workOrderId: string }>();
  const user = useAuthStore((s) => s.user);

  const canRelease = hasPermission(user, 'production.orders.release');
  const canHold = hasPermission(user, 'production.orders.hold');
  const canCancel = hasPermission(user, 'production.orders.cancel');
  const canComplete = hasPermission(user, 'production.orders.complete');
  const canExecuteOp = hasPermission(user, 'production.operations.execute');
  const canLogEntry = hasAnyPermission(user, ['production.entries.create', 'production.operations.execute']);
  const canSubmitQc = hasAnyPermission(user, ['production.qc.submit', 'production.operations.execute']);
  const canUploadDoc = hasPermission(user, 'production.documents.manage');

  const { data, isLoading, isError, error, refetch } = useWorkOrderDetailQuery(workOrderId);
  const { data: lookups } = useProductionLookupsQuery(Boolean(data));
  const lifecycle = useWorkOrderLifecycleMutation(workOrderId);
  const execMut = useOperationExecutionMutation(workOrderId);

  const [activeTab, setActiveTab] = useState<'operations' | 'materials' | 'entries' | 'documents' | 'history'>('operations');
  const [bannerError, setBannerError] = useState<string | null>(null);
  const [entryOp, setEntryOp] = useState<WorkOrderOperationRecord | null>(null);
  const [reasonModal, setReasonModal] = useState<'HOLD' | 'RESUME' | 'CANCEL' | null>(null);
  const [reasonText, setReasonText] = useState('');
  const [reasonError, setReasonError] = useState<string | null>(null);
  const [docCategory, setDocCategory] = useState('WORK_INSTRUCTION');
  const [docOpId, setDocOpId] = useState('');
  const [docFile, setDocFile] = useState<File | null>(null);

  if (isLoading) {
    return <LoadingState label="Loading Work Order execution workspace..." />;
  }
  if (isError || !data) {
    const httpStatus = (error as { response?: { status?: number } })?.response?.status;
    return (
      <ErrorState
        title={httpStatus === 403 ? 'Access Denied' : 'Unable to load Work Order'}
        message={
          httpStatus === 403
            ? 'You do not have permission to view this Work Order.'
            : error instanceof Error
              ? getErrorText(error)
              : 'Work Order not found'
        }
        onRetry={() => void refetch()}
      />
    );
  }

  const { workOrder: wo, operations, entries, statusHistory, documents } = data;
  const isTerminal = wo.status === 'COMPLETED' || wo.status === 'CANCELLED';

  const runAction = async (fn: () => Promise<unknown>) => {
    setBannerError(null);
    try {
      await fn();
    } catch (err) {
      setBannerError(getErrorText(err));
    }
  };

  const handleReasonSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (reasonText.trim().length < 5) {
      setReasonError('Reason must be at least 5 characters.');
      return;
    }
    setReasonError(null);
    const mode = reasonModal;
    setReasonModal(null);
    const reason = reasonText.trim();
    setReasonText('');
    if (mode === 'HOLD') await runAction(() => lifecycle.hold.mutateAsync(reason));
    if (mode === 'RESUME') await runAction(() => lifecycle.resume.mutateAsync(reason));
    if (mode === 'CANCEL') await runAction(() => lifecycle.cancel.mutateAsync(reason));
  };

  const handleUploadDoc = async (e: FormEvent) => {
    e.preventDefault();
    if (!docFile) {
      setBannerError('Select a file to upload.');
      return;
    }
    await runAction(async () => {
      await execMut.uploadDoc.mutateAsync({
        file: docFile,
        operationId: docOpId || null,
        documentCategory: docCategory,
      });
      setDocFile(null);
    });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${wo.workOrderNumber} — ${wo.partNumberSnapshot}`}
        description={`${wo.partNameSnapshot} • Frozen Routing ${wo.routingCodeSnapshot} (Rev ${wo.routingRevisionNumberSnapshot})`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Work Orders & Shop Floor', to: ROUTES.PRODUCTION },
          { label: wo.workOrderNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.PRODUCTION}>
              <Button variant="outline" size="sm">
                <ArrowLeft className="mr-1.5 h-4 w-4" /> Queue
              </Button>
            </Link>
            <Link to={ROUTES.routingDetail(wo.routingId)}>
              <Button variant="outline" size="sm">
                View Routing Plan
              </Button>
            </Link>
            {canRelease && wo.status === 'DRAFT' && (
              <Button
                variant="primary"
                size="sm"
                disabled={lifecycle.release.isPending}
                onClick={() => void runAction(() => lifecycle.release.mutateAsync())}
              >
                <Play className="mr-1.5 h-4 w-4" /> Release to Shop Floor
              </Button>
            )}
            {canHold && (wo.status === 'RELEASED' || wo.status === 'IN_PROGRESS') && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setReasonText('');
                  setReasonError(null);
                  setReasonModal('HOLD');
                }}
              >
                <Pause className="mr-1.5 h-4 w-4" /> Hold
              </Button>
            )}
            {canHold && wo.status === 'ON_HOLD' && (
              <Button
                variant="primary"
                size="sm"
                onClick={() => {
                  setReasonText('');
                  setReasonError(null);
                  setReasonModal('RESUME');
                }}
              >
                <Play className="mr-1.5 h-4 w-4" /> Resume
              </Button>
            )}
            {canComplete && (wo.status === 'RELEASED' || wo.status === 'IN_PROGRESS') && (
              <Button
                variant="outline"
                size="sm"
                disabled={lifecycle.complete.isPending}
                onClick={() => void runAction(() => lifecycle.complete.mutateAsync())}
              >
                <CheckCircle2 className="mr-1.5 h-4 w-4" /> Close / Complete WO
              </Button>
            )}
            {canCancel && !isTerminal && Number(wo.completedGoodQty) === 0 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setReasonText('');
                  setReasonError(null);
                  setReasonModal('CANCEL');
                }}
              >
                <XCircle className="mr-1.5 h-4 w-4 text-red-600" /> Cancel
              </Button>
            )}
          </div>
        }
      />

      {bannerError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-xs font-medium text-red-800">
          {bannerError}
        </div>
      )}

      {wo.status === 'ON_HOLD' && wo.holdReason && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950">
          <strong>Work Order On Hold:</strong> {wo.holdReason}
        </div>
      )}

      {wo.status === 'CANCELLED' && wo.cancelReason && (
        <div className="rounded-md border border-red-300 bg-red-50 px-4 py-3 text-xs text-red-950">
          <strong>Work Order Cancelled:</strong> {wo.cancelReason}
        </div>
      )}

      {/* Executive Summary Bar */}
      <div className="grid grid-cols-2 gap-4 md:grid-cols-6">
        <Card>
          <div className="text-[11px] font-medium uppercase text-[#5C5F66]">Lifecycle</div>
          <div className="mt-1 flex items-center gap-2">
            <ProductionStatusBadge status={wo.status} />
            <ProductionStatusBadge status={wo.priority} />
          </div>
        </Card>
        <Card>
          <div className="text-[11px] font-medium uppercase text-[#5C5F66]">Planned Qty</div>
          <div className="mt-1 text-lg font-bold text-[#1E1F22]">
            {Number(wo.plannedQty)} {wo.uom}
          </div>
        </Card>
        <Card>
          <div className="text-[11px] font-medium uppercase text-[#5C5F66]">Released Qty</div>
          <div className="mt-1 text-lg font-bold text-[#1E1F22]">
            {Number(wo.releasedQty)} {wo.uom}
          </div>
        </Card>
        <Card>
          <div className="text-[11px] font-medium uppercase text-[#5C5F66]">QC Accepted</div>
          <div className="mt-1 text-lg font-bold text-emerald-700">
            {Number(wo.completedGoodQty)} {wo.uom}
          </div>
        </Card>
        <Card>
          <div className="text-[11px] font-medium uppercase text-[#5C5F66]">In Rework</div>
          <div className="mt-1 text-lg font-bold text-amber-700">
            {Number(wo.reworkQty)} {wo.uom}
          </div>
        </Card>
        <Card>
          <div className="text-[11px] font-medium uppercase text-[#5C5F66]">Total Scrap</div>
          <div className="mt-1 text-lg font-bold text-red-700">
            {Number(wo.scrapQty)} {wo.uom}
          </div>
        </Card>
      </div>

      {/* Lineage Metadata */}
      <Card>
        <div className="grid grid-cols-1 gap-3 text-xs md:grid-cols-4">
          <div>
            <span className="text-[#5C5F66]">Source:</span>{' '}
            <strong className="text-[#1E1F22]">
              {wo.salesOrderNumberSnapshot || wo.sourceType.replace(/_/g, ' ')}
            </strong>
          </div>
          <div>
            <span className="text-[#5C5F66]">Customer:</span>{' '}
            <strong className="text-[#1E1F22]">{wo.customerNameSnapshot || 'Internal'}</strong>
          </div>
          <div>
            <span className="text-[#5C5F66]">Lot / Batch:</span>{' '}
            <strong className="text-[#1E1F22]">{wo.lotNumber || '—'}</strong>
          </div>
          <div>
            <span className="text-[#5C5F66]">Target Due Date:</span>{' '}
            <strong className="text-[#1E1F22]">{wo.plannedDueDate || 'Unscheduled'}</strong>
          </div>
        </div>
      </Card>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-2">
        {(
          [
            ['operations', `Operations & QC Gates (${operations.length})`],
            ['materials', 'Materials & FIFO'],
            ['entries', `Shop Floor Entries (${entries.length})`],
            ['documents', `Work Instructions & Docs (${documents.length})`],
            ['history', `Audit Timeline (${statusHistory.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setActiveTab(key)}
            className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
              activeTab === key
                ? 'bg-[#1E1F22] text-[#F5B800]'
                : 'bg-[#FAF9F5] text-[#5C5F66] hover:text-[#1E1F22]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'materials' && <WorkOrderMaterialsPanel workOrderId={wo.id} />}

      {activeTab === 'operations' && (
        <div className="space-y-4">
          {operations.map((op) => {
            const unsubmittedGood = Math.max(
              0,
              Number(op.actualGoodQty) -
                op.qcInspections
                  .filter((i) => i.inspectionType !== 'REINSPECTION')
                  .reduce((sum, i) => sum + Number(i.inspectedQty), 0),
            );
            const canWorkOp = !isTerminal && wo.status !== 'ON_HOLD' && wo.status !== 'DRAFT';
            const machineSelectOptions = (
              op.eligibleMachines.length > 0 ? op.eligibleMachines : lookups?.machines ?? []
            ).map((m) => ({
              value: m.id,
              label: `${m.machineCode} — ${m.machineName}`,
            }));

            return (
              <Card
                key={op.id}
                title={`#${op.operationSequence} • ${op.operationCode} — ${op.operationName}`}
                subtitle={`Phase ${op.phaseNumber} • Checkpoint: ${op.checkpointType.replace(/_/g, ' ')} • Mandatory QC Enforced`}
                actions={
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="gold">
                      <ShieldCheck className="mr-1 h-3 w-3" /> QC Gate Required
                    </Badge>
                    <ProductionStatusBadge status={op.status} />
                  </div>
                }
              >
                <div className="space-y-4">
                  {op.status === 'LOCKED' && (
                    <div className="flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-2.5 text-xs text-[#5C5F66]">
                      <Lock className="h-4 w-4 text-[#1E1F22]" />
                      <span>
                        Operation locked until {wo.status === 'DRAFT' ? 'Work Order is Released' : 'preceding operation clears Quality Control inspection'}.
                      </span>
                    </div>
                  )}

                  {/* Quantities Grid */}
                  <div className="grid grid-cols-2 gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs sm:grid-cols-4 md:grid-cols-7">
                    <div>
                      <div className="text-[#5C5F66]">Eligible Input</div>
                      <div className="font-bold text-[#1E1F22]">{Number(op.eligibleInputQty)}</div>
                    </div>
                    <div>
                      <div className="text-[#5C5F66]">Logged Good</div>
                      <div className="font-bold text-[#1E1F22]">{Number(op.actualGoodQty)}</div>
                    </div>
                    <div>
                      <div className="text-[#5C5F66]">Op Scrap</div>
                      <div className="font-bold text-red-700">{Number(op.actualScrapQty)}</div>
                    </div>
                    <div>
                      <div className="text-[#5C5F66]">QC Accepted</div>
                      <div className="font-bold text-emerald-700">{Number(op.qcAcceptedQty)}</div>
                    </div>
                    <div>
                      <div className="text-[#5C5F66]">QC Rework</div>
                      <div className="font-bold text-amber-700">{Number(op.qcReworkQty)}</div>
                    </div>
                    <div>
                      <div className="text-[#5C5F66]">QC Rejected</div>
                      <div className="font-bold text-red-700">{Number(op.qcRejectedQty)}</div>
                    </div>
                    <div>
                      <div className="text-[#5C5F66]">QC Held</div>
                      <div className="font-bold text-amber-800">{Number(op.qcHeldQty)}</div>
                    </div>
                  </div>

                  {/* Resource Assignment & Skills */}
                  <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                    <Select
                      label="Assigned Machine"
                      disabled={!canExecuteOp || isTerminal}
                      value={op.assignedMachineId ?? ''}
                      onChange={(e) =>
                        void runAction(() =>
                          execMut.assign.mutateAsync({
                            operationId: op.id,
                            machineId: e.target.value || null,
                          }),
                        )
                      }
                      options={[{ value: '', label: 'Unassigned machine...' }, ...machineSelectOptions]}
                    />
                    <Select
                      label="Assigned Operator / Employee"
                      disabled={!canExecuteOp || isTerminal}
                      value={op.assignedEmployeeId ?? ''}
                      onChange={(e) =>
                        void runAction(() =>
                          execMut.assign.mutateAsync({
                            operationId: op.id,
                            employeeId: e.target.value || null,
                          }),
                        )
                      }
                      options={[
                        { value: '', label: 'Unassigned operator...' },
                        ...(lookups?.employees ?? []).map((emp) => ({
                          value: emp.id,
                          label: `${emp.employeeCode} — ${emp.fullName}`,
                        })),
                      ]}
                    />
                  </div>

                  {op.requiredSkillsSnapshotJson.length > 0 && (
                    <div className="flex flex-wrap items-center gap-1.5 text-xs">
                      <span className="font-semibold text-[#5C5F66]">Required Skills:</span>
                      {op.requiredSkillsSnapshotJson.map((sk) => (
                        <Badge key={sk.skillId} tone={sk.isMandatory ? 'gold' : 'neutral'}>
                          {sk.skillCode} — {sk.skillName}
                          {sk.isMandatory ? ' (Mandatory)' : ''}
                        </Badge>
                      ))}
                    </div>
                  )}

                  {op.workInstructions && (
                    <p className="text-xs text-[#5C5F66]">
                      <strong className="text-[#1E1F22]">Instructions:</strong> {op.workInstructions}
                    </p>
                  )}

                  {/* Operation Controls */}
                  {canWorkOp && (
                    <div className="flex flex-wrap items-center gap-2 border-t border-[#E5E2DA] pt-3">
                      {canExecuteOp &&
                        (op.status === 'READY' || op.status === 'PAUSED' || op.status === 'QC_PARTIALLY_RELEASED') &&
                        Number(op.eligibleInputQty) - Number(op.actualGoodQty) - Number(op.actualScrapQty) > 0 && (
                          <Button
                            size="sm"
                            variant="primary"
                            disabled={execMut.start.isPending}
                            onClick={() =>
                              void runAction(() =>
                                execMut.start.mutateAsync({ operationId: op.id }),
                              )
                            }
                          >
                            <Play className="mr-1.5 h-3.5 w-3.5" />{' '}
                            {op.status === 'PAUSED' ? 'Resume Op' : 'Start Operation'}
                          </Button>
                        )}
                      {canExecuteOp && op.status === 'IN_PROGRESS' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={execMut.pause.isPending}
                          onClick={() =>
                            void runAction(() => execMut.pause.mutateAsync({ operationId: op.id }))
                          }
                        >
                          <Pause className="mr-1.5 h-3.5 w-3.5" /> Pause
                        </Button>
                      )}
                      {canLogEntry &&
                        (op.status === 'IN_PROGRESS' || op.status === 'READY' || op.status === 'QC_PARTIALLY_RELEASED') &&
                        Number(op.eligibleInputQty) - Number(op.actualGoodQty) - Number(op.actualScrapQty) > 0 && (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => setEntryOp(op)}
                          >
                            <ClipboardPlus className="mr-1.5 h-3.5 w-3.5" /> Log Production Output
                          </Button>
                        )}
                      {canSubmitQc && unsubmittedGood > 0 && (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={execMut.submitToQc.isPending}
                          onClick={() =>
                            void runAction(() =>
                              execMut.submitToQc.mutateAsync({
                                operationId: op.id,
                                batchQty: unsubmittedGood,
                              }),
                            )
                          }
                        >
                          <Send className="mr-1.5 h-3.5 w-3.5" /> Submit {unsubmittedGood} {wo.uom} to QC
                        </Button>
                      )}
                    </div>
                  )}

                  {/* Linked Module 18 QC Records */}
                  {(op.qcHandovers.length > 0 ||
                    op.qcInspections.length > 0 ||
                    op.qcReworkOrders.length > 0) && (
                    <div className="space-y-2 border-t border-[#E5E2DA] pt-3 text-xs">
                      <div className="font-semibold text-[#1E1F22]">
                        Quality Control Handovers & Inspections
                      </div>
                      <div className="flex flex-wrap gap-2">
                        {op.qcHandovers.map((ho) => (
                          <div
                            key={ho.id}
                            className="inline-flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-2.5 py-1.5"
                          >
                            <span className="font-semibold text-[#1E1F22]">
                              {ho.handoverNumber}
                            </span>
                            <ProductionStatusBadge status={ho.status} />
                            <span className="text-[#5C5F66]">
                              Handover: {Number(ho.handoverQty)} (Rel: {Number(ho.releasedQty)})
                            </span>
                          </div>
                        ))}
                        {op.qcInspections.map((insp) => (
                          <Link
                            key={insp.id}
                            to={ROUTES.qualityInspectionDetail(insp.id)}
                            className="inline-flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1.5 hover:border-[#F5B800]"
                          >
                            <span className="font-semibold text-[#004B57]">
                              {insp.inspectionNumber}
                            </span>
                            <ProductionStatusBadge status={insp.status} />
                            <span className="text-[#5C5F66]">
                              Qty: {Number(insp.inspectedQty)} (Acc: {Number(insp.acceptedQty)}, Rew:{' '}
                              {Number(insp.reworkQty)}, Rej: {Number(insp.rejectedQty)})
                            </span>
                          </Link>
                        ))}
                        {op.qcReworkOrders.map((rw) => (
                          <Link
                            key={rw.id}
                            to={ROUTES.QUALITY_REWORK}
                            className="inline-flex items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-2.5 py-1.5 hover:border-[#F5B800]"
                          >
                            <span className="font-semibold text-amber-900">{rw.reworkNumber}</span>
                            <ProductionStatusBadge status={rw.status} />
                            <span className="text-amber-800">Rework Qty: {Number(rw.reworkQty)}</span>
                          </Link>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {activeTab === 'entries' && (
        <Card title="Immutable Shop Floor & Shift Production Entries">
          {entries.length === 0 ? (
            <EmptyState
              title="No Production Entries Logged Yet"
              description="Start an unlocked operation and log good, scrap, setup, run, and downtime outcomes."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2">Entry #</th>
                    <th className="px-3 py-2">Date / Shift</th>
                    <th className="px-3 py-2">Machine / Operator</th>
                    <th className="px-3 py-2 text-right">Good</th>
                    <th className="px-3 py-2 text-right">Scrap</th>
                    <th className="px-3 py-2 text-right">Run (m)</th>
                    <th className="px-3 py-2 text-right">Downtime (m)</th>
                    <th className="px-3 py-2">Notes / Reasons</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {entries.map((e) => (
                    <tr key={e.id}>
                      <td className="px-3 py-2 font-semibold text-[#1E1F22]">{e.entryNumber}</td>
                      <td className="px-3 py-2">
                        <div>{e.productionDate}</div>
                        <div className="text-[11px] text-[#5C5F66]">
                          {e.shiftCodeSnapshot || 'Unscheduled'}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <div>{e.machineCode || '—'}</div>
                        <div className="text-[11px] text-[#5C5F66]">
                          {e.employeeName || e.operatorName}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                        {Number(e.goodQty)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-red-700">
                        {Number(e.scrapQty)}
                      </td>
                      <td className="px-3 py-2 text-right">{e.runMinutes}</td>
                      <td className="px-3 py-2 text-right">{e.downtimeMinutes}</td>
                      <td className="px-3 py-2 text-[#5C5F66]">
                        {[e.scrapReason, e.downtimeReason, e.notes].filter(Boolean).join(' • ') || '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'documents' && (
        <div className="space-y-4">
          {canUploadDoc && !isTerminal && (
            <Card title="Upload Traveler Packet, Setup Sheet or Work Instruction">
              <form
                onSubmit={(e) => void handleUploadDoc(e)}
                className="grid grid-cols-1 gap-3 md:grid-cols-4 md:items-end"
              >
                <Select
                  label="Category"
                  value={docCategory}
                  onChange={(e) => setDocCategory(e.target.value)}
                  options={[
                    { value: 'WORK_INSTRUCTION', label: 'Work Instruction' },
                    { value: 'SETUP_SHEET', label: 'Setup Sheet' },
                    { value: 'TRAVELER_PACKET', label: 'Traveler Packet' },
                    { value: 'INSPECTION_EVIDENCE', label: 'Inspection Evidence' },
                    { value: 'OTHER', label: 'Other' },
                  ]}
                />
                <Select
                  label="Operation Scope"
                  value={docOpId}
                  onChange={(e) => setDocOpId(e.target.value)}
                  options={[
                    { value: '', label: 'Work Order Level' },
                    ...operations.map((o) => ({
                      value: o.id,
                      label: `#${o.operationSequence} ${o.operationCode}`,
                    })),
                  ]}
                />
                <div>
                  <label className="mb-1 block text-xs font-medium text-[#1E1F22]">
                    File (PDF/Image/Office)
                  </label>
                  <input
                    type="file"
                    onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                    className="block w-full text-xs text-[#1E1F22]"
                  />
                </div>
                <Button type="submit" variant="primary" size="sm" disabled={execMut.uploadDoc.isPending}>
                  <FileUp className="mr-1.5 h-4 w-4" /> Upload Document
                </Button>
              </form>
            </Card>
          )}

          <Card title={`Attached Controlled Documents (${documents.length})`}>
            {documents.length === 0 ? (
              <EmptyState
                title="No Documents Attached"
                description="Upload shop-floor traveler sheets or work instructions for operators."
              />
            ) : (
              <div className="divide-y divide-[#E5E2DA] text-xs">
                {documents.map((doc) => (
                  <div key={doc.id} className="flex items-center justify-between gap-4 py-2.5">
                    <div>
                      <div className="font-semibold text-[#1E1F22]">{doc.originalFilename}</div>
                      <div className="text-[11px] text-[#5C5F66]">
                        {doc.documentCategory} • {(doc.fileSizeBytes / 1024).toFixed(1)} KB • Uploaded by{' '}
                        {doc.uploadedByName}
                      </div>
                    </div>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void productionService.downloadDocumentBlob(
                          wo.id,
                          doc.id,
                          doc.originalFilename,
                        )
                      }
                    >
                      <Download className="mr-1.5 h-3.5 w-3.5" /> Download
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {activeTab === 'history' && (
        <Card title="Immutable Lifecycle & Quality Sync Audit Timeline">
          {statusHistory.length === 0 ? (
            <EmptyState title="No Status Events" description="Lifecycle changes will appear here." />
          ) : (
            <div className="divide-y divide-[#E5E2DA] text-xs">
              {statusHistory.map((h) => (
                <div key={h.id} className="flex items-start justify-between gap-4 py-2.5">
                  <div>
                    <div className="font-semibold text-[#1E1F22]">
                      {h.eventType.replace(/_/g, ' ')}{' '}
                      {h.fromStatus ? `(${h.fromStatus} -> ${h.toStatus})` : `(${h.toStatus})`}
                    </div>
                    {h.reason && <div className="text-[#5C5F66]">{h.reason}</div>}
                    <div className="text-[11px] text-[#8E929B]">Actor: {h.changedByName}</div>
                  </div>
                  <div className="whitespace-nowrap text-[11px] text-[#5C5F66]">
                    {new Date(h.changedAt).toLocaleString()}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <ProductionEntryModal
        key={entryOp?.id ?? 'closed'}
        open={Boolean(entryOp)}
        workOrderId={wo.id}
        operation={entryOp}
        lookups={lookups}
        onClose={() => setEntryOp(null)}
      />

      <Modal
        open={Boolean(reasonModal)}
        onClose={() => {
          setReasonError(null);
          setReasonModal(null);
        }}
        title={
          reasonModal === 'HOLD'
            ? 'Place Work Order On Hold'
            : reasonModal === 'RESUME'
              ? 'Resume Work Order'
              : 'Cancel Work Order'
        }
      >
        <form onSubmit={(e) => void handleReasonSubmit(e)} className="space-y-4">
          <Input
            label="Mandatory Reason (min 5 characters) *"
            placeholder="Explain operational, material, or customer reason..."
            value={reasonText}
            error={reasonError ?? undefined}
            onChange={(e) => {
              setReasonText(e.target.value);
              if (reasonError) setReasonError(null);
            }}
          />
          <div className="flex justify-end gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                setReasonError(null);
                setReasonModal(null);
              }}
            >
              Back
            </Button>
            <Button type="submit" variant="primary">
              Confirm {reasonModal}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
