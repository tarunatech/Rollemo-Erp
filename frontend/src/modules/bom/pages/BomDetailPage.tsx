import {
  ArrowLeft,
  CheckCircle2,
  Layers,
  Pencil,
  Plus,
  Power,
  Trash2,
} from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Modal, Table, type TableColumn } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useAuthStore } from '@/store/auth.store';
import { BomExplosionView } from '../components/BomExplosionView';
import { BomHeaderEditModal } from '../components/BomHeaderEditModal';
import { BomLineFormModal } from '../components/BomLineFormModal';
import { BomRevisionActivateModal } from '../components/BomRevisionActivateModal';
import { BomRevisionCreateModal } from '../components/BomRevisionCreateModal';
import {
  BomActiveBadge,
  BomMakeBuyBadge,
  BomRevisionStatusBadge,
  PartItemTypeBadge,
} from '../components/BomStatusBadge';
import { BomStatusConfirmModal } from '../components/BomStatusConfirmModal';
import { BomTreeView } from '../components/BomTreeView';
import {
  useActivateBomRevision,
  useBom,
  useBomRevisionDetail,
  useRemoveBomLine,
  useSetBomActiveStatus,
} from '../hooks/useBoms';
import type { BomLineView, BomRevisionSummary } from '../types/bom.types';

function formatTimestamp(value: string | null): string {
  if (!value) return '—';
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? value : d.toLocaleString();
}

export function BomDetailPage() {
  const { bomId } = useParams<{ bomId: string }>();
  const user = useAuthStore((s) => s.user);

  const canUpdate = hasPermission(user, 'bom.header.update');
  const canDeactivate = hasPermission(user, 'bom.header.deactivate');
  const canCreateRevision = hasPermission(user, 'bom.revision.create');
  const canActivateRevision = hasPermission(user, 'bom.revision.activate');

  const { data: bom, isLoading, isError, error, refetch } = useBom(bomId);

  const [selectedRevisionId, setSelectedRevisionId] = useState<string | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<'lines' | 'tree' | 'explosion'>('lines');

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);
  const [createRevModalOpen, setCreateRevModalOpen] = useState(false);
  const [activateRevModalOpen, setActivateRevModalOpen] = useState(false);
  const [activateError, setActivateError] = useState<string | null>(null);

  const [lineModalOpen, setLineModalOpen] = useState(false);
  const [editingLine, setEditingLine] = useState<BomLineView | null>(null);
  const [removingLine, setRemovingLine] = useState<BomLineView | null>(null);

  const effectiveRevisionId = useMemo(() => {
    if (!bom) return undefined;
    if (selectedRevisionId && bom.revisions.some((r) => r.id === selectedRevisionId)) {
      return selectedRevisionId;
    }
    return bom.activeRevision?.id ?? bom.revisions[0]?.id;
  }, [bom, selectedRevisionId]);

  const {
    data: revisionDetail,
    isLoading: revLoading,
    isError: revIsError,
    error: revError,
  } = useBomRevisionDetail(bomId, effectiveRevisionId);

  const statusMutation = useSetBomActiveStatus(bomId ?? '');
  const activateMutation = useActivateBomRevision(bomId ?? '', effectiveRevisionId ?? '');
  const removeLineMutation = useRemoveBomLine(bomId ?? '', effectiveRevisionId ?? '');

  const isDraftRevision = Boolean(
    bom?.isActive && revisionDetail?.status === 'DRAFT',
  );

  const nextLineNumber = useMemo(() => {
    const lines = revisionDetail?.lines ?? [];
    if (lines.length === 0) return 10;
    return Math.max(...lines.map((l) => l.lineNumber)) + 10;
  }, [revisionDetail]);

  const handleConfirmStatusToggle = async () => {
    if (!bom) return;
    setStatusError(null);
    try {
      await statusMutation.mutateAsync(!bom.isActive);
      setStatusModalOpen(false);
    } catch (err) {
      setStatusError(extractApiErrorMessage(err, 'Failed to change BOM status.'));
    }
  };

  const handleConfirmActivate = async () => {
    setActivateError(null);
    try {
      await activateMutation.mutateAsync();
      setActivateRevModalOpen(false);
    } catch (err) {
      setActivateError(extractApiErrorMessage(err, 'Failed to activate BOM revision.'));
    }
  };

  const handleConfirmRemoveLine = async () => {
    if (!removingLine) return;
    try {
      await removeLineMutation.mutateAsync(removingLine.id);
      setRemovingLine(null);
    } catch {
      // handled via mutation toast
    }
  };

  if (isLoading) {
    return <LoadingState label="Loading Bill of Materials..." />;
  }

  if (isError || !bom) {
    return (
      <ErrorState
        title="Unable to load BOM"
        message={extractApiErrorMessage(error, 'BOM not found or failed to load.')}
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  const revisionColumns: TableColumn<BomRevisionSummary>[] = [
    {
      key: 'rev',
      header: 'Revision',
      render: (rev) => (
        <span className="font-mono text-xs font-semibold text-[#1E1F22]">
          Rev {rev.revisionNumber}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (rev) => <BomRevisionStatusBadge status={rev.status} />,
    },
    {
      key: 'effectiveFrom',
      header: 'Effective From',
      render: (rev) => <span className="font-mono text-xs">{rev.effectiveFrom || '—'}</span>,
    },
    {
      key: 'lines',
      header: 'Lines',
      render: (rev) => <span className="font-mono text-xs">{rev.lineCount}</span>,
    },
    {
      key: 'notes',
      header: 'Notes',
      render: (rev) => <span className="text-xs text-[#5C5F66]">{rev.notes || '—'}</span>,
    },
    {
      key: 'action',
      header: 'Inspect',
      className: 'text-right',
      render: (rev) => (
        <Button
          size="sm"
          variant={rev.id === effectiveRevisionId ? 'primary' : 'secondary'}
          onClick={() => setSelectedRevisionId(rev.id)}
        >
          {rev.id === effectiveRevisionId ? 'Selected' : 'View'}
        </Button>
      ),
    },
  ];

  const lineColumns: TableColumn<BomLineView>[] = [
    {
      key: 'lineNumber',
      header: '#',
      render: (line) => (
        <span className="font-mono text-xs font-semibold">{line.lineNumber}</span>
      ),
    },
    {
      key: 'type',
      header: 'Type',
      render: (line) => (
        <Badge tone={line.componentType === 'PART' ? 'info' : 'neutral'}>
          {line.componentType === 'PART'
            ? (line.componentPart?.itemType ?? 'PART')
            : 'RAW MATERIAL'}
        </Badge>
      ),
    },
    {
      key: 'component',
      header: 'Component',
      render: (line) =>
        line.componentType === 'PART' && line.componentPart ? (
          <div>
            <Link
              to={ROUTES.itemMasterPartDetail(line.componentPart.id)}
              className="font-mono text-xs font-semibold text-[#004B57] hover:underline"
            >
              {line.componentPart.partNumber}
            </Link>
            <div className="text-xs text-[#5C5F66]">{line.componentPart.partDescription}</div>
          </div>
        ) : (
          <div>
            <div className="font-mono text-xs font-semibold text-[#1E1F22]">
              {line.rawMaterial?.materialGrade ?? '—'} ·{' '}
              {line.rawMaterialSize?.sizeLabel ?? '—'}
            </div>
            {line.rawMaterial?.materialNumber && (
              <div className="text-xs text-[#5C5F66]">
                Mat #: {line.rawMaterial.materialNumber}
              </div>
            )}
          </div>
        ),
    },
    {
      key: 'qty',
      header: 'Qty / Parent',
      className: 'text-right',
      render: (line) => <span className="font-mono text-xs">{line.quantityPerParent}</span>,
    },
    {
      key: 'uom',
      header: 'UOM',
      render: (line) => <span className="font-mono text-xs">{line.uom}</span>,
    },
    {
      key: 'scrap',
      header: 'Scrap %',
      className: 'text-right',
      render: (line) => <span className="font-mono text-xs">{line.scrapPct}%</span>,
    },
    {
      key: 'makeBuy',
      header: 'Make / Buy',
      render: (line) => <BomMakeBuyBadge makeBuy={line.makeBuy} />,
    },
    {
      key: 'notes',
      header: 'Notes',
      render: (line) => <span className="text-xs text-[#5C5F66]">{line.notes || '—'}</span>,
    },
    ...(isDraftRevision && canUpdate
      ? [
          {
            key: 'actions',
            header: 'Actions',
            className: 'text-right',
            render: (line: BomLineView) => (
              <div className="flex items-center justify-end gap-1.5">
                <Button
                  size="sm"
                  variant="secondary"
                  leftIcon={<Pencil className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setEditingLine(line);
                    setLineModalOpen(true);
                  }}
                >
                  Edit
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                  onClick={() => setRemovingLine(line)}
                >
                  Remove
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`BOM ${bom.bomNumber}`}
        description={`${bom.parentPart.partNumber} — ${bom.parentPart.partDescription}`}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.BOMS}>
              <Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
                Back
              </Button>
            </Link>
            <Link to={ROUTES.bomWhereUsed({ type: 'part', id: bom.parentPart.id })}>
              <Button variant="secondary" leftIcon={<Layers className="h-4 w-4" />}>
                Where Used
              </Button>
            </Link>
            {canUpdate && (
              <Button
                variant="secondary"
                leftIcon={<Pencil className="h-4 w-4" />}
                onClick={() => setEditModalOpen(true)}
              >
                Edit Header
              </Button>
            )}
            {canDeactivate && (
              <Button
                variant={bom.isActive ? 'danger' : 'primary'}
                leftIcon={<Power className="h-4 w-4" />}
                onClick={() => {
                  setStatusError(null);
                  setStatusModalOpen(true);
                }}
              >
                {bom.isActive ? 'Deactivate' : 'Reactivate'}
              </Button>
            )}
            {canCreateRevision && bom.isActive && (
              <Button
                variant="primary"
                leftIcon={<Plus className="h-4 w-4" />}
                onClick={() => setCreateRevModalOpen(true)}
              >
                New Revision
              </Button>
            )}
          </div>
        }
      />

      <Card>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Parent Part</dt>
            <dd className="mt-1 flex flex-wrap items-center gap-2">
              <Link
                to={ROUTES.itemMasterPartDetail(bom.parentPart.id)}
                className="font-mono text-sm font-semibold text-[#004B57] hover:underline"
              >
                {bom.parentPart.partNumber}
              </Link>
              <PartItemTypeBadge itemType={bom.parentPart.itemType} />
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">BOM Status</dt>
            <dd className="mt-1">
              <BomActiveBadge isActive={bom.isActive} />
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Active Revision</dt>
            <dd className="mt-1 flex items-center gap-2">
              {bom.activeRevision ? (
                <>
                  <span className="font-mono text-sm font-semibold">
                    Rev {bom.activeRevision.revisionNumber}
                  </span>
                  <BomRevisionStatusBadge status={bom.activeRevision.status} />
                </>
              ) : (
                <span className="text-sm text-[#5C5F66]">None</span>
              )}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Parent UOM</dt>
            <dd className="mt-1 font-mono text-sm text-[#1E1F22]">{bom.parentPart.uom}</dd>
          </div>

          <div className="sm:col-span-2">
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Description</dt>
            <dd className="mt-1 text-sm text-[#1E1F22]">{bom.description || '—'}</dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Created At</dt>
            <dd className="mt-1 text-xs text-[#1E1F22]">{formatTimestamp(bom.createdAt)}</dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase text-[#5C5F66]">Updated At</dt>
            <dd className="mt-1 text-xs text-[#1E1F22]">{formatTimestamp(bom.updatedAt)}</dd>
          </div>
        </div>
      </Card>

      <div className="space-y-3">
        <h2 className="text-sm font-bold uppercase tracking-wide text-[#5C5F66]">
          Revision History
        </h2>
        <Table columns={revisionColumns} data={bom.revisions} rowKey={(r) => r.id} />
      </div>

      {effectiveRevisionId && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E5E2DA] pb-2">
            <div className="flex items-center gap-2">
              {(
                [
                  { id: 'lines', label: 'Component Lines' },
                  { id: 'tree', label: 'Multi-Level Tree' },
                  { id: 'explosion', label: 'Material Explosion' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveTab(tab.id)}
                  className={`rounded-md px-3 py-1.5 text-xs font-semibold transition-colors ${
                    activeTab === tab.id
                      ? 'bg-[#004B57] text-white'
                      : 'text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22]'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {revisionDetail && (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs font-semibold text-[#1E1F22]">
                  Viewing Rev {revisionDetail.revisionNumber}
                </span>
                <BomRevisionStatusBadge status={revisionDetail.status} />
                {revisionDetail.status !== 'DRAFT' && (
                  <Badge tone="neutral">Read-Only</Badge>
                )}

                {isDraftRevision && canUpdate && activeTab === 'lines' && (
                  <Button
                    size="sm"
                    variant="secondary"
                    leftIcon={<Plus className="h-3.5 w-3.5" />}
                    onClick={() => {
                      setEditingLine(null);
                      setLineModalOpen(true);
                    }}
                  >
                    Add Line
                  </Button>
                )}

                {isDraftRevision && canActivateRevision && (
                  <Button
                    size="sm"
                    variant="primary"
                    leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                    disabled={revisionDetail.lines.length === 0}
                    onClick={() => {
                      setActivateError(null);
                      setActivateRevModalOpen(true);
                    }}
                  >
                    Activate Revision
                  </Button>
                )}
              </div>
            )}
          </div>

          {activeTab === 'lines' && (
            revLoading ? (
              <LoadingState label="Loading revision lines..." />
            ) : revIsError || !revisionDetail ? (
              <ErrorState
                title="Unable to load revision lines"
                message={extractApiErrorMessage(revError, 'Failed to fetch revision detail.')}
              />
            ) : revisionDetail.lines.length === 0 ? (
              <EmptyState
                title="No component lines in this revision"
                description={
                  isDraftRevision
                    ? 'Add PART or RAW_MATERIAL_SIZE component lines to build this BOM revision.'
                    : 'This revision has no component lines.'
                }
                action={
                  isDraftRevision && canUpdate ? (
                    <Button
                      variant="primary"
                      leftIcon={<Plus className="h-4 w-4" />}
                      onClick={() => {
                        setEditingLine(null);
                        setLineModalOpen(true);
                      }}
                    >
                      Add Component Line
                    </Button>
                  ) : undefined
                }
              />
            ) : (
              <Table columns={lineColumns} data={revisionDetail.lines} rowKey={(l) => l.id} />
            )
          )}

          {activeTab === 'tree' && (
            <BomTreeView bomId={bom.id} revisionId={effectiveRevisionId} />
          )}

          {activeTab === 'explosion' && (
            <BomExplosionView bomId={bom.id} revisionId={effectiveRevisionId} />
          )}
        </div>
      )}

      <BomHeaderEditModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        bomId={bom.id}
        bomNumber={bom.bomNumber}
        currentDescription={bom.description}
      />

      <BomStatusConfirmModal
        open={statusModalOpen}
        onClose={() => setStatusModalOpen(false)}
        onConfirm={() => {
          void handleConfirmStatusToggle();
        }}
        bomNumber={bom.bomNumber}
        targetActiveState={!bom.isActive}
        isPending={statusMutation.isPending}
        errorMessage={statusError}
      />

      <BomRevisionCreateModal
        open={createRevModalOpen}
        onClose={() => setCreateRevModalOpen(false)}
        bomId={bom.id}
        bomNumber={bom.bomNumber}
        onCreated={(newRevId) => setSelectedRevisionId(newRevId)}
      />

      {revisionDetail && (
        <BomRevisionActivateModal
          open={activateRevModalOpen}
          onClose={() => setActivateRevModalOpen(false)}
          onConfirm={() => {
            void handleConfirmActivate();
          }}
          bomNumber={bom.bomNumber}
          revisionNumber={revisionDetail.revisionNumber}
          isPending={activateMutation.isPending}
          errorMessage={activateError}
        />
      )}

      {effectiveRevisionId && (
        <BomLineFormModal
          open={lineModalOpen}
          onClose={() => {
            setLineModalOpen(false);
            setEditingLine(null);
          }}
          bomId={bom.id}
          revisionId={effectiveRevisionId}
          parentPartId={bom.parentPart.id}
          nextLineNumber={nextLineNumber}
          editingLine={editingLine}
        />
      )}

      <Modal
        open={Boolean(removingLine)}
        onClose={() => setRemovingLine(null)}
        title={`Remove Line #${removingLine?.lineNumber ?? ''}`}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRemovingLine(null)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              isLoading={removeLineMutation.isPending}
              onClick={() => {
                void handleConfirmRemoveLine();
              }}
            >
              Remove Line
            </Button>
          </>
        }
      >
        <p className="text-sm text-[#1E1F22]">
          Are you sure you want to remove line <strong>#{removingLine?.lineNumber}</strong> from
          this DRAFT revision?
        </p>
      </Modal>
    </div>
  );
}
