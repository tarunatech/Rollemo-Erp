import { ArrowLeft, Pencil, Power } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { DeactivateRawMaterialModal } from '../components/DeactivateRawMaterialModal';
import { RawMaterialFormModal } from '../components/RawMaterialFormModal';
import { RawMaterialSizesTab } from '../components/RawMaterialSizesTab';
import { RawMaterialSuppliersTab } from '../components/RawMaterialSuppliersTab';
import {
  extractApiErrorMessage,
  extractApiErrorStatus,
  useRawMaterial,
  useUpdateRawMaterial,
} from '../hooks/useRawMaterials';

type DetailTab = 'overview' | 'sizes' | 'suppliers';

function formatTimestamp(isoString: string): string {
  const date = new Date(isoString);
  if (Number.isNaN(date.getTime())) {
    return isoString;
  }
  return date.toLocaleString();
}

export function RawMaterialDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const canUpdate = hasPermission(user, 'item_master.raw_materials.update');

  const { data: material, isLoading, isError, refetch } = useRawMaterial(id);
  const updateMutation = useUpdateRawMaterial(id);

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const activeTab: DetailTab =
    tabParam === 'sizes' || tabParam === 'suppliers' ? tabParam : 'overview';
  const setActiveTab = (tab: DetailTab) => {
    const next = new URLSearchParams(searchParams);
    if (tab === 'overview') {
      next.delete('tab');
    } else {
      next.set('tab', tab);
    }
    setSearchParams(next, { replace: true });
  };
  const [editModalOpen, setEditModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [statusError, setStatusError] = useState<string | null>(null);

  const handleOpenStatusModal = () => {
    setStatusError(null);
    setStatusModalOpen(true);
  };

  const handleConfirmStatusToggle = async () => {
    if (!material || updateMutation.isPending) {
      return;
    }

    setStatusError(null);
    const targetActive = !material.isActive;

    try {
      await updateMutation.mutateAsync({ isActive: targetActive });
      setStatusModalOpen(false);
    } catch (error) {
      const status = extractApiErrorStatus(error);
      const rawMessage = extractApiErrorMessage(
        error,
        targetActive
          ? 'Failed to activate raw material.'
          : 'Failed to deactivate raw material.',
      );

      if (status === 409 && !targetActive) {
        setStatusError(
          rawMessage.toLowerCase().includes('part')
            ? rawMessage
            : `Cannot deactivate "${material.materialGrade}" because it is currently referenced by active parts. Deactivate or reassign those parts first.`,
        );
      } else {
        setStatusError(rawMessage);
      }
    }
  };

  if (isLoading) {
    return <LoadingState label="Loading raw material details..." />;
  }

  if (isError || !material) {
    return (
      <ErrorState
        message="Unable to load raw material details."
        onRetry={() => {
          void refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={material.materialGrade}
        description={material.description || 'Raw material master record'}
        breadcrumbs={[
          { label: 'Item Master' },
          { label: 'Raw Materials', to: ROUTES.ITEM_MASTER_RAW_MATERIALS },
          { label: material.materialGrade },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link
              to={ROUTES.ITEM_MASTER_RAW_MATERIALS}
              className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#E5E2DA] bg-white px-3 text-sm font-medium text-[#1E1F22] hover:bg-[#F7F6F2]"
            >
              <ArrowLeft className="h-4 w-4" />
              Back to Raw Materials
            </Link>
            {canUpdate && (
              <>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => setEditModalOpen(true)}
                >
                  <Pencil className="mr-1.5 h-4 w-4" />
                  Edit
                </Button>
                <Button
                  type="button"
                  variant={material.isActive ? 'danger' : 'primary'}
                  onClick={handleOpenStatusModal}
                >
                  <Power className="mr-1.5 h-4 w-4" />
                  {material.isActive ? 'Deactivate' : 'Activate'}
                </Button>
              </>
            )}
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-2" role="tablist">
        {(
          [
            { id: 'overview', label: 'Overview' },
            { id: 'sizes', label: `Sizes (${material.sizes?.length ?? 0})` },
            { id: 'suppliers', label: `Suppliers (${material.suppliers?.length ?? 0})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            role="tab"
            aria-selected={activeTab === tab.id}
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
              activeTab === tab.id
                ? 'bg-[#004B57] text-white'
                : 'text-[#5C5F66] hover:bg-[#F7F6F2] hover:text-[#1E1F22]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <Card>
          <div className="grid grid-cols-1 gap-6 sm:grid-cols-2">
            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Material Grade
              </dt>
              <dd className="mt-1 text-sm font-medium text-[#1E1F22]">
                {material.materialGrade}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Material Number
              </dt>
              <dd className="mt-1 font-mono text-sm text-[#1E1F22]">
                {material.materialNumber || '—'}
              </dd>
            </div>

            <div className="sm:col-span-2">
              <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Description
              </dt>
              <dd className="mt-1 whitespace-pre-wrap text-sm text-[#1E1F22]">
                {material.description || '—'}
              </dd>
            </div>

            <div>
              <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Status
              </dt>
              <dd className="mt-1">
                <Badge tone={material.isActive ? 'success' : 'neutral'}>
                  {material.isActive ? 'Active' : 'Inactive'}
                </Badge>
              </dd>
            </div>

            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Created At
                </dt>
                <dd className="mt-1 text-sm text-[#1E1F22]">
                  {formatTimestamp(material.createdAt)}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Updated At
                </dt>
                <dd className="mt-1 text-sm text-[#1E1F22]">
                  {formatTimestamp(material.updatedAt)}
                </dd>
              </div>
            </div>
          </div>
        </Card>
      )}

      {activeTab === 'sizes' && (
        <RawMaterialSizesTab
          rawMaterialId={material.id}
          materialGrade={material.materialGrade}
          isMaterialActive={material.isActive}
        />
      )}

      {activeTab === 'suppliers' && (
        <RawMaterialSuppliersTab
          rawMaterialId={material.id}
          materialGrade={material.materialGrade}
          isMaterialActive={material.isActive}
        />
      )}

      <RawMaterialFormModal
        open={editModalOpen}
        onClose={() => setEditModalOpen(false)}
        rawMaterial={material}
      />

      <DeactivateRawMaterialModal
        open={statusModalOpen}
        onClose={() => {
          setStatusError(null);
          setStatusModalOpen(false);
        }}
        onConfirm={() => {
          void handleConfirmStatusToggle();
        }}
        materialGrade={material.materialGrade}
        targetActiveState={!material.isActive}
        isPending={updateMutation.isPending}
        errorMessage={statusError}
      />
    </div>
  );
}
