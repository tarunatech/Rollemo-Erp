import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  CheckCircle2,
  CopyPlus,
  Download,
  FileDiff,
  Pencil,
  Play,
  Plus,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from 'lucide-react';
import { useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select, Table, type TableColumn } from '@/components/ui';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { RoutingOperationModal } from '../components/RoutingOperationModal';
import { RoutingSequenceVisualizer } from '../components/RoutingSequenceVisualizer';
import { RoutingStatusBadge } from '../components/RoutingStatusBadge';
import {
  useCreateRoutingRevisionMutation,
  useDeleteRoutingOperationMutation,
  useInstantiateProductionFromRoutingMutation,
  useReorderRoutingOperationsMutation,
  useRoutingCompareQuery,
  useRoutingDetailQuery,
  useRoutingLookupsQuery,
  useRoutingRevisionLifecycleMutation,
  useSaveRoutingOperationMutation,
} from '../hooks/useRouting';
import { routingService } from '../services/routing.service';
import type { RoutingOperationPayload, RoutingOperationRecord } from '../types/routing.types';

function getErrorText(err: unknown): string {
  const axiosMsg = (err as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return axiosMsg || (err as Error)?.message || 'Operation failed';
}

export function RoutingWorkspacePage() {
  const { routingId = '' } = useParams<{ routingId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const canManageRevisions = hasPermission(user, 'routing.revisions.manage');
  const canApproveRevisions = hasPermission(user, 'routing.revisions.approve');
  const canManageOperations = hasPermission(user, 'routing.operations.manage');
  const canReadDocuments = hasPermission(user, 'routing.documents.read');
  const canInstantiateWo = hasAnyPermission(user, [
    'production.orders.create',
    'quality.gates.manage',
  ]);
  const canViewQuality = hasAnyPermission(user, [
    'quality.gates.read',
    'quality.inspections.read',
    'quality.dashboard.read',
  ]);

  const [selectedRevisionId, setSelectedRevisionId] = useState<string | undefined>(undefined);
  const [actionError, setActionError] = useState<string | null>(null);
  const [actionBanner, setActionBanner] = useState<string | null>(null);

  const [opModalOpen, setOpModalOpen] = useState(false);
  const [editingOp, setEditingOp] = useState<RoutingOperationRecord | null>(null);
  const [compareOpen, setCompareOpen] = useState(false);
  const [compareBaseId, setCompareBaseId] = useState('');
  const [compareTargetId, setCompareTargetId] = useState('');

  const [launchWoOpen, setLaunchWoOpen] = useState(false);
  const [woPlannedQty, setWoPlannedQty] = useState('50');
  const [woLotNumber, setWoLotNumber] = useState('');
  const [woNotes, setWoNotes] = useState('');

  const { data, isLoading, isError, error, refetch } = useRoutingDetailQuery(
    routingId,
    selectedRevisionId,
  );
  const currentRev = data?.selectedRevision ?? null;
  const activeRevisionId = currentRev?.id ?? '';

  const { data: lookups } = useRoutingLookupsQuery(
    (canManageOperations && opModalOpen) || launchWoOpen,
  );
  const { data: compareResult, isLoading: comparing } = useRoutingCompareQuery(
    routingId,
    compareOpen ? compareBaseId : undefined,
    compareOpen ? compareTargetId : undefined,
  );

  const createRevisionMut = useCreateRoutingRevisionMutation(routingId);
  const lifecycleMut = useRoutingRevisionLifecycleMutation(routingId);
  const saveOpMut = useSaveRoutingOperationMutation(routingId, activeRevisionId);
  const deleteOpMut = useDeleteRoutingOperationMutation(routingId, activeRevisionId);
  const reorderMut = useReorderRoutingOperationsMutation(routingId, activeRevisionId);
  const launchWoMut = useInstantiateProductionFromRoutingMutation(routingId);

  const isDraft = currentRev?.status === 'DRAFT';
  const isApprovedOrActive =
    currentRev?.status === 'APPROVED' || currentRev?.status === 'ACTIVE';

  const compareOptions = useMemo(
    () =>
      (data?.revisions ?? []).map((r) => ({
        value: r.id,
        label: `Rev ${r.revisionNumber} (${r.status})`,
      })),
    [data?.revisions],
  );

  if (isLoading) return <LoadingState label="Loading manufacturing routing workspace..." />;
  if (isError || !data) {
    return (
      <ErrorState
        message={getErrorText(error)}
        onRetry={() => void refetch()}
      />
    );
  }

  const { routing, revisions, operations, documents, productionSnapshots } = data;

  const handleLifecycle = async (
    action: 'submit' | 'reject' | 'approve' | 'activate' | 'deactivate',
  ) => {
    if (!currentRev) return;
    setActionError(null);
    setActionBanner(null);
    try {
      await lifecycleMut.mutateAsync({
        revisionId: currentRev.id,
        action,
        activateImmediately: action === 'approve',
      });
      setActionBanner(`Revision ${currentRev.revisionNumber} updated (${action}).`);
    } catch (err) {
      setActionError(getErrorText(err));
    }
  };

  const handleCreateDraftRevision = async () => {
    setActionError(null);
    setActionBanner(null);
    try {
      const created = await createRevisionMut.mutateAsync({
        copyFromRevisionId: currentRev?.id ?? null,
      });
      setSelectedRevisionId(created.id);
      setActionBanner(`Created Draft Revision ${created.revisionNumber}.`);
    } catch (err) {
      setActionError(getErrorText(err));
    }
  };

  const handleSaveOperation = async (payload: RoutingOperationPayload) => {
    setActionError(null);
    try {
      await saveOpMut.mutateAsync({
        operationId: editingOp?.id,
        body: payload,
      });
      setOpModalOpen(false);
      setEditingOp(null);
    } catch (err) {
      setActionError(getErrorText(err));
    }
  };

  const handleMoveOperation = async (index: number, direction: -1 | 1) => {
    const targetIdx = index + direction;
    if (targetIdx < 0 || targetIdx >= operations.length) return;
    setActionError(null);
    const swapped = [...operations];
    const [moved] = swapped.splice(index, 1);
    swapped.splice(targetIdx, 0, moved);
    const oldSeqToNewSeq = new Map(
      swapped.map((op, idx) => [op.operationSequence, (idx + 1) * 10]),
    );
    try {
      await reorderMut.mutateAsync(
        swapped.map((op, idx) => {
          const newSeq = (idx + 1) * 10;
          const mappedDep =
            op.dependsOnOperationSequence !== null
              ? oldSeqToNewSeq.get(op.dependsOnOperationSequence)
              : undefined;
          return {
            operationId: op.id,
            operationSequence: newSeq,
            dependsOnOperationSequence:
              mappedDep !== undefined && mappedDep < newSeq ? mappedDep : null,
          };
        }),
      );
    } catch (err) {
      setActionError(getErrorText(err));
    }
  };

  const handleLaunchWorkOrder = async (e: FormEvent) => {
    e.preventDefault();
    setActionError(null);
    setActionBanner(null);
    const qty = Number(woPlannedQty);
    if (!Number.isFinite(qty) || qty <= 0) {
      setActionError('Planned quantity must be a positive number');
      return;
    }
    try {
      const launched = await launchWoMut.mutateAsync({
        routingRevisionId: currentRev?.id ?? null,
        plannedQty: qty,
        lotNumber: woLotNumber.trim() || null,
        notes: woNotes.trim() || null,
      });
      setLaunchWoOpen(false);
      setActionBanner(
        `Instantiated Work Order ${launched.workOrder.workOrderNumber} with frozen Rev ${launched.routingSnapshot.revisionNumberSnapshot} snapshot (${launched.phases.length} phases).`,
      );
    } catch (err) {
      setActionError(getErrorText(err));
    }
  };

  const opColumns: TableColumn<RoutingOperationRecord>[] = [
    {
      key: 'seq',
      header: 'Seq',
      render: (op) => (
        <span className="inline-flex h-6 min-w-6 items-center justify-center rounded bg-[#1E1F22] px-1.5 font-mono text-xs font-bold text-[#F5B800]">
          {op.operationSequence}
        </span>
      ),
    },
    {
      key: 'op',
      header: 'Operation',
      render: (op) => (
        <div>
          <span className="font-mono text-xs font-semibold text-[#004B57]">{op.operationCode}</span>
          <p className="text-xs font-medium text-[#1E1F22]">{op.operationName}</p>
          {op.dependsOnOperationSequence !== null && (
            <p className="text-[11px] text-[#5C5F66]">After Seq #{op.dependsOnOperationSequence}</p>
          )}
        </div>
      ),
    },
    {
      key: 'machines',
      header: 'Machine Category & Eligible Machines',
      render: (op) => (
        <div className="text-xs">
          <p className="font-medium text-[#1E1F22]">{op.machineCategoryName ?? 'Any Category'}</p>
          <p className="text-[#5C5F66]">
            {op.eligibleMachines.length > 0
              ? op.eligibleMachines
                  .map((m) => `${m.machineCode}${m.isPreferred ? '*' : ''}`)
                  .join(', ')
              : 'Category-level assignment'}
          </p>
        </div>
      ),
    },
    {
      key: 'skills',
      header: 'Required Skills',
      render: (op) => (
        <div className="text-xs text-[#5C5F66]">
          {op.requiredSkills.length > 0
            ? op.requiredSkills
                .map((s) => `${s.skillCode}${s.levelCode ? ` >= ${s.levelCode}` : ''}`)
                .join(', ')
            : 'None'}
        </div>
      ),
    },
    {
      key: 'timing',
      header: 'Timing & Basis',
      render: (op) => (
        <div className="text-xs">
          <p className="text-[#1E1F22]">
            Setup {op.setupTime ?? '—'} / Cycle {op.cycleTime ?? '—'} {op.timeUnit.toLowerCase()}
          </p>
          <p className="text-[11px] text-[#5C5F66]">
            {op.expectedOutputQty} {op.expectedOutputBasis.replace(/_/g, ' ').toLowerCase()}
          </p>
        </div>
      ),
    },
    {
      key: 'qc',
      header: 'QC Checkpoint',
      render: (op) => (
        <div className="text-xs">
          <Badge tone="gold">{op.isQcRequired ? 'Mandatory QC' : 'Enforced QC on WO'}</Badge>
          <p className="mt-1 text-[11px] text-[#5C5F66]">
            {op.qualityGateCode ?? op.checkpointType}
            {op.inspectionPlanCode ? ` · ${op.inspectionPlanCode}` : ''}
          </p>
        </div>
      ),
    },
    ...(isDraft && canManageOperations
      ? [
          {
            key: 'actions',
            header: 'Actions',
            render: (op: RoutingOperationRecord) => {
              const idx = operations.findIndex((item) => item.id === op.id);
              return (
                <div className="flex items-center gap-1">
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Move ${op.operationCode} up`}
                    disabled={idx <= 0 || reorderMut.isPending}
                    onClick={() => void handleMoveOperation(idx, -1)}
                  >
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Move ${op.operationCode} down`}
                    disabled={idx >= operations.length - 1 || reorderMut.isPending}
                    onClick={() => void handleMoveOperation(idx, 1)}
                  >
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Edit ${op.operationCode}`}
                    onClick={() => {
                      setEditingOp(op);
                      setOpModalOpen(true);
                    }}
                  >
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    aria-label={`Delete ${op.operationCode}`}
                    disabled={deleteOpMut.isPending}
                    onClick={() => void deleteOpMut.mutateAsync(op.id).catch((err) => setActionError(getErrorText(err)))}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </Button>
                </div>
              );
            },
          } satisfies TableColumn<RoutingOperationRecord>,
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${routing.routingCode} — ${routing.routingName}`}
        description={`Part ${routing.partNumber} (${routing.partDescription}) · Revision-controlled operations & mandatory QC sequence`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Manufacturing Routing', to: ROUTES.ROUTING },
          { label: routing.routingCode },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate(ROUTES.ROUTING)}>
              <ArrowLeft className="mr-1.5 h-3.5 w-3.5" />
              Register
            </Button>

            {revisions.length >= 2 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setCompareBaseId(revisions[1]?.id ?? revisions[0]?.id ?? '');
                  setCompareTargetId(revisions[0]?.id ?? '');
                  setCompareOpen(true);
                }}
              >
                <FileDiff className="mr-1.5 h-3.5 w-3.5" />
                Compare Revisions
              </Button>
            )}

            {canInstantiateWo && isApprovedOrActive && (
              <Button
                size="sm"
                onClick={() => {
                  setActionError(null);
                  setLaunchWoOpen(true);
                }}
              >
                <Play className="mr-1.5 h-3.5 w-3.5" />
                Instantiate Production Work Order
              </Button>
            )}
          </div>
        }
      />

      {actionError && (
        <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
          {actionError}
        </div>
      )}
      {actionBanner && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          {actionBanner}
        </div>
      )}

      {/* Header Metadata & Revision Lifecycle Bar */}
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-4">
            <div className="w-56">
              <Select
                label="Selected Revision"
                value={currentRev?.id ?? ''}
                onChange={(e) => setSelectedRevisionId(e.target.value)}
                options={revisions.map((r) => ({
                  value: r.id,
                  label: `Revision ${r.revisionNumber} — ${r.status}`,
                }))}
              />
            </div>

            {currentRev && (
              <div className="space-y-1 text-xs">
                <div className="flex items-center gap-2">
                  <RoutingStatusBadge status={currentRev.status} />
                  {routing.isDefaultForPart && <Badge tone="gold">Default For Part</Badge>}
                </div>
                <p className="text-[#5C5F66]">
                  Effective: {currentRev.effectiveFrom ?? 'Immediate'} →{' '}
                  {currentRev.effectiveTo ?? 'Open-ended'}
                </p>
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {currentRev?.status === 'DRAFT' && canManageRevisions && (
              <Button
                size="sm"
                disabled={lifecycleMut.isPending}
                onClick={() => void handleLifecycle('submit')}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Submit for Approval
              </Button>
            )}

            {currentRev?.status === 'PENDING_APPROVAL' && canApproveRevisions && (
              <>
                <Button
                  size="sm"
                  disabled={lifecycleMut.isPending}
                  onClick={() => void handleLifecycle('approve')}
                >
                  <ShieldCheck className="mr-1.5 h-3.5 w-3.5" />
                  Approve & Activate
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={lifecycleMut.isPending}
                  onClick={() => void handleLifecycle('reject')}
                >
                  <XCircle className="mr-1.5 h-3.5 w-3.5" />
                  Return to Draft
                </Button>
              </>
            )}

            {(currentRev?.status === 'APPROVED' || currentRev?.status === 'INACTIVE') &&
              canApproveRevisions && (
                <Button
                  size="sm"
                  disabled={lifecycleMut.isPending}
                  onClick={() => void handleLifecycle('activate')}
                >
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  Activate Revision
                </Button>
              )}

            {currentRev?.status === 'ACTIVE' && canApproveRevisions && (
              <Button
                size="sm"
                variant="outline"
                disabled={lifecycleMut.isPending}
                onClick={() => void handleLifecycle('deactivate')}
              >
                Deactivate
              </Button>
            )}

            {canManageRevisions && (
              <Button
                size="sm"
                variant="outline"
                disabled={createRevisionMut.isPending}
                onClick={() => void handleCreateDraftRevision()}
              >
                <CopyPlus className="mr-1.5 h-3.5 w-3.5" />
                New Draft Revision
              </Button>
            )}
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-3 border-t border-[#F0EDE6] pt-4 text-xs sm:grid-cols-4">
          <div>
            <span className="font-semibold uppercase text-[#5C5F66]">Manufactured Part</span>
            <div>
              <Link
                to={ROUTES.itemMasterPartDetail(routing.partId)}
                className="font-mono font-semibold text-[#004B57] hover:underline"
              >
                {routing.partNumber}
              </Link>
            </div>
          </div>
          <div>
            <span className="font-semibold uppercase text-[#5C5F66]">Linked BOM</span>
            <div>
              {routing.bomId && routing.bomNumber ? (
                <Link
                  to={ROUTES.bomDetail(routing.bomId)}
                  className="font-mono font-semibold text-[#004B57] hover:underline"
                >
                  {routing.bomNumber}
                </Link>
              ) : (
                <span className="text-[#5C5F66]">None linked</span>
              )}
            </div>
          </div>
          <div>
            <span className="font-semibold uppercase text-[#5C5F66]">Cross-Module Links</span>
            <div className="flex flex-wrap gap-2">
              <Link to={ROUTES.MACHINES} className="text-[#004B57] hover:underline">
                Machines
              </Link>
              <Link to={ROUTES.PEOPLE_SKILLS} className="text-[#004B57] hover:underline">
                Skill Matrix
              </Link>
              {canViewQuality && (
                <Link to={ROUTES.QUALITY_HANDOVERS} className="text-[#004B57] hover:underline">
                  QC Handovers
                </Link>
              )}
            </div>
          </div>
          <div>
            <span className="font-semibold uppercase text-[#5C5F66]">Instructions</span>
            <p className="truncate text-[#1E1F22]">
              {routing.manufacturingInstructions || 'Standard ISO shop-floor instructions'}
            </p>
          </div>
        </div>
      </Card>

      {/* Operation Flow Visualization */}
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-[#1E1F22]">
              Operation Sequence & QC Release Flow
            </h2>
            <p className="text-xs text-[#5C5F66]">
              Operations marked Mandatory QC enforce phase-by-phase Module 18 gate locks before the next step starts.
            </p>
          </div>
          {isDraft && canManageOperations && (
            <Button
              size="sm"
              onClick={() => {
                setEditingOp(null);
                setOpModalOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-3.5 w-3.5" />
              Add Operation
            </Button>
          )}
        </div>

        <RoutingSequenceVisualizer operations={operations} canLinkQuality={canViewQuality} />
      </Card>

      {/* Detailed Operations Register */}
      <Card>
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-base font-bold text-[#1E1F22]">
            Operations Specification ({operations.length})
          </h2>
          {!isDraft && (
            <span className="text-xs text-[#5C5F66]">
              Read-only ({currentRev?.status}): create a new draft revision to modify operations.
            </span>
          )}
        </div>

        <Table
          columns={opColumns}
          data={operations}
          rowKey={(op) => op.id}
          emptyMessage="No operations in this revision."
        />
      </Card>

      {/* Controlled Documents & Production Snapshots */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card>
          <h2 className="mb-3 text-base font-bold text-[#1E1F22]">
            Controlled Work Instructions & Drawings ({documents.length})
          </h2>
          {documents.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No controlled documents attached to this revision.</p>
          ) : (
            <div className="space-y-2">
              {documents.map((doc) => (
                <div
                  key={doc.id}
                  className="flex items-center justify-between gap-2 rounded border border-[#E5E2DA] px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[#1E1F22]">{doc.originalFilename}</p>
                    <p className="text-[#5C5F66]">
                      {doc.documentRole.replace(/_/g, ' ')}
                      {doc.drawingRevisionCode ? ` · Drawing Rev ${doc.drawingRevisionCode}` : ''}
                    </p>
                  </div>
                  {canReadDocuments && (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() =>
                        void routingService
                          .downloadDocumentBlob(
                            routingId,
                            activeRevisionId,
                            doc.id,
                            doc.originalFilename,
                          )
                          .catch((err) => setActionError(getErrorText(err)))
                      }
                    >
                      <Download className="mr-1 h-3.5 w-3.5" />
                      Download
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card>
          <h2 className="mb-3 text-base font-bold text-[#1E1F22]">
            Instantiated Work Order Snapshots ({productionSnapshots.length})
          </h2>
          {productionSnapshots.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">
              No production work orders have captured a frozen snapshot from this routing yet.
            </p>
          ) : (
            <div className="space-y-2">
              {productionSnapshots.map((snap) => (
                <div
                  key={snap.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-mono font-bold text-[#004B57]">
                      {snap.workOrderNumber}
                    </span>
                    <span className="mx-1.5 text-[#5C5F66]">•</span>
                    <span>
                      Rev {snap.revisionNumberSnapshot} · Qty {snap.plannedQty}
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <RoutingStatusBadge status={snap.workOrderStatus} />
                    {canViewQuality && (
                      <Link
                        to={ROUTES.QUALITY_HANDOVERS}
                        className="font-semibold text-[#004B57] hover:underline"
                      >
                        QC Queue
                      </Link>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      {/* Add/Edit Operation Modal */}
      <RoutingOperationModal
        open={opModalOpen}
        onClose={() => {
          setOpModalOpen(false);
          setEditingOp(null);
        }}
        lookups={lookups}
        existingOperations={operations}
        editingOperation={editingOp}
        submitting={saveOpMut.isPending}
        serverError={actionError}
        onSubmit={(payload) => void handleSaveOperation(payload)}
      />

      {/* Revision Comparison Modal */}
      <Modal
        open={compareOpen}
        onClose={() => setCompareOpen(false)}
        title="Compare Routing Revisions"
        footer={
          <Button variant="outline" onClick={() => setCompareOpen(false)}>
            Close
          </Button>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Base Revision"
              value={compareBaseId}
              onChange={(e) => setCompareBaseId(e.target.value)}
              options={compareOptions}
            />
            <Select
              label="Target Revision"
              value={compareTargetId}
              onChange={(e) => setCompareTargetId(e.target.value)}
              options={compareOptions}
            />
          </div>

          {compareBaseId === compareTargetId ? (
            <p className="text-xs text-[#5C5F66]">Select two different revisions to view changes.</p>
          ) : comparing ? (
            <p className="text-xs text-[#5C5F66]">Computing operation diff...</p>
          ) : compareResult ? (
            <div className="max-h-64 space-y-2 overflow-y-auto text-xs">
              <div>
                <p className="font-semibold text-emerald-700">
                  Added ({compareResult.added.length})
                </p>
                {compareResult.added.map((o) => (
                  <p key={o.id} className="font-mono text-[#1E1F22]">
                    + Seq {o.operationSequence} · {o.operationCode} ({o.operationName})
                  </p>
                ))}
              </div>
              <div>
                <p className="font-semibold text-rose-700">
                  Removed ({compareResult.removed.length})
                </p>
                {compareResult.removed.map((o) => (
                  <p key={o.id} className="font-mono text-[#1E1F22]">
                    - Seq {o.operationSequence} · {o.operationCode} ({o.operationName})
                  </p>
                ))}
              </div>
              <div>
                <p className="font-semibold text-amber-800">
                  Modified ({compareResult.modified.length})
                </p>
                {compareResult.modified.map((m) => (
                  <div key={m.operationCode} className="mt-1 rounded border border-[#E5E2DA] p-2">
                    <span className="font-mono font-semibold">{m.operationCode}</span>
                    <ul className="mt-1 list-disc pl-4 text-[#5C5F66]">
                      {m.changes.map((c) => (
                        <li key={c}>{c}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </Modal>

      {/* Instantiate Production Work Order Modal */}
      <Modal
        open={launchWoOpen}
        onClose={() => setLaunchWoOpen(false)}
        title="Instantiate Production Work Order"
        footer={
          <>
            <Button variant="outline" onClick={() => setLaunchWoOpen(false)} type="button">
              Cancel
            </Button>
            <Button type="submit" form="launch-wo-form" disabled={launchWoMut.isPending}>
              {launchWoMut.isPending ? 'Instantiating...' : 'Capture Snapshot & Create WO'}
            </Button>
          </>
        }
      >
        <form id="launch-wo-form" onSubmit={(e) => void handleLaunchWorkOrder(e)} className="space-y-3">
          <p className="text-xs text-[#5C5F66]">
            Creates a Module 18 QC-governed Production Work Order from Revision{' '}
            <span className="font-semibold text-[#1E1F22]">{currentRev?.revisionNumber}</span> and
            freezes an immutable routing snapshot so future routing edits never alter this batch.
          </p>
          <Input
            label="Planned Production Quantity *"
            type="number"
            min={0.001}
            step="0.001"
            value={woPlannedQty}
            onChange={(e) => setWoPlannedQty(e.target.value)}
            required
          />
          <Input
            label="Batch / Lot Number"
            value={woLotNumber}
            onChange={(e) => setWoLotNumber(e.target.value)}
            placeholder="LOT-2026-001"
          />
          <Input
            label="Release Notes"
            value={woNotes}
            onChange={(e) => setWoNotes(e.target.value)}
            placeholder="Optional shop-floor release notes..."
          />
        </form>
      </Modal>
    </div>
  );
}
