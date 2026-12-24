import { ArrowLeft, Pencil, Power } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { DeactivatePartModal } from '../components/DeactivatePartModal';
import { PartFormModal } from '../components/PartFormModal';
import { usePart, useUpdatePart } from '../hooks/useParts';
import { extractApiErrorMessage } from '../hooks/useRawMaterials';
import { formatIsoDateDisplay } from '../schemas/part.schema';

function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return date.toLocaleString();
}

export function PartDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const canUpdate = hasPermission(user, 'item_master.parts.update');

  const { data: part, isLoading, isError, refetch } = usePart(id);
  const updateMutation = useUpdatePart(id);

  const [editModalOpen, setEditModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const handleOpenStatusModal = () => {
    setStatusError(null);
    setStatusModalOpen(true);
  };

  const handleConfirmStatusToggle = async () => {
    if (!part || updateMutation.isPending) {
      return;
    }

    setStatusError(null);
    const targetActive = !part.isActive;

    try {
      await updateMutation.mutateAsync({ isActive: targetActive });
      setStatusModalOpen(false);
    } catch (error) {
      setStatusError(
        extractApiErrorMessage(
          error,
          targetActive ? 'Failed to activate part.' : 'Failed to deactivate part.',
        ),
      );
    }
  };

  if (isLoading) {
    return <LoadingState label="Loading part details..." />;
  }

  if (isError || !part) {
    return (
      <ErrorState
        message="Unable to load part details."
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={part.partNumber}
        description={part.partDescription}
        breadcrumbs={[
          { label: 'Item Master' },
          { label: 'Parts', to: ROUTES.ITEM_MASTER_PARTS },
          { label: part.partNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={ROUTES.ITEM_MASTER_PARTS}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#E5E2DA] bg-white px-3 text-sm font-medium text-[#1E1F22] hover:bg-[#F7F6F2]"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Parts
            </Link>
            {canUpdate && (
              <>
                <Button type="button" variant="secondary" onClick={() => setEditModalOpen(true)}>
                  <Pencil className="mr-1.5 h-4 w-4" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant={part.isActive ? 'danger' : 'primary'}
                  onClick={handleOpenStatusModal}
                >
                  <Power className="mr-1.5 h-4 w-4" />
                  {part.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </>
            )}
          </div>
        }
      />

      <Card>
        <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Part Number
            </dt>
            <dd className="mt-1 font-mono text-sm font-medium text-[#1E1F22]">
              {part.partNumber}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Serial Number
            </dt>
            <dd className="mt-1 font-mono text-sm text-[#1E1F22]">
              {part.serialNumber || '—'}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Code Number
            </dt>
            <dd className="mt-1 font-mono text-sm text-[#1E1F22]">
              {part.codeNumber || '—'}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Drawing Revision
            </dt>
            <dd className="mt-1 font-mono text-sm text-[#1E1F22]">
              {part.drawingRevision || '—'}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Drawing Revision Date
            </dt>
            <dd className="mt-1 text-sm text-[#1E1F22]">
              {formatIsoDateDisplay(part.drawingRevisionDate)}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Weight per Piece (kg)
            </dt>
            <dd className="mt-1 font-mono text-sm font-medium text-[#1E1F22]">
              {part.weightPerPieceKg ? `${part.weightPerPieceKg} kg` : '—'}
            </dd>
          </div>

          <div className="sm:col-span-2 lg:col-span-3">
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Part Description
            </dt>
            <dd className="mt-1 text-sm text-[#1E1F22]">{part.partDescription}</dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Raw Material Grade
            </dt>
            <dd className="mt-1 text-sm font-medium">
              {part.rawMaterial ? (
                <Link
                  to={ROUTES.itemMasterRawMaterialDetail(part.rawMaterial.id)}
                  className="text-[#004B57] hover:underline"
                >
                  {part.rawMaterial.materialGrade}
                </Link>
              ) : (
                <span className="text-[#5C5F66]">—</span>
              )}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Raw Material Number
            </dt>
            <dd className="mt-1 font-mono text-sm text-[#1E1F22]">
              {part.rawMaterial?.materialNumber || '—'}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Raw Material Size
            </dt>
            <dd className="mt-1 font-mono text-sm text-[#1E1F22]">
              {part.rawMaterialSize?.sizeLabel ?? '—'}
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Status
            </dt>
            <dd className="mt-1">
              <Badge tone={part.isActive ? 'success' : 'neutral'}>
                {part.isActive ? 'Active' : 'Inactive'}
              </Badge>
            </dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Created At
            </dt>
            <dd className="mt-1 text-sm text-[#1E1F22]">{formatTimestamp(part.createdAt)}</dd>
          </div>

          <div>
            <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Updated At
            </dt>
            <dd className="mt-1 text-sm text-[#1E1F22]">{formatTimestamp(part.updatedAt)}</dd>
          </div>
        </div>
      </Card>

      <PartFormModal open={editModalOpen} onClose={() => setEditModalOpen(false)} part={part} />

      <DeactivatePartModal
        open={statusModalOpen}
        onClose={() => {
          setStatusError(null);
          setStatusModalOpen(false);
        }}
        onConfirm={() => {
          void handleConfirmStatusToggle();
        }}
        partNumber={part.partNumber}
        targetActiveState={!part.isActive}
        isPending={updateMutation.isPending}
        errorMessage={statusError}
      />
    </div>
  );
}
