import { Layers, ListPlus, Pencil, Plus, Power, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { extractApiErrorMessage, extractApiErrorStatus } from '../hooks/useRawMaterials';
import { useRawMaterialSizes, useUpdateRawMaterialSize } from '../hooks/useRawMaterialSizes';
import type { RawMaterialSizeListItem, RawMaterialSizesListParams } from '../types/itemMaster.types';
import { BulkAddSizesModal } from './BulkAddSizesModal';
import { DeactivateSizeModal } from './DeactivateSizeModal';
import { RawMaterialSizeFormModal } from './RawMaterialSizeFormModal';

const DEFAULT_PAGE_SIZE = 25;

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
] as const;

export interface RawMaterialSizesTabProps {
  rawMaterialId: string;
  materialGrade: string;
  isMaterialActive: boolean;
}

export function RawMaterialSizesTab({
  rawMaterialId,
  materialGrade,
  isMaterialActive,
}: RawMaterialSizesTabProps) {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'item_master.raw_materials.create');
  const canUpdate = hasPermission(user, 'item_master.raw_materials.update');

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [isActiveFilter, setIsActiveFilter] = useState<'' | 'true' | 'false'>('');

  const [singleModalOpen, setSingleModalOpen] = useState(false);
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [editingSize, setEditingSize] = useState<RawMaterialSizeListItem | null>(null);

  const [statusTarget, setStatusTarget] = useState<RawMaterialSizeListItem | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const debouncedSearch = useDebounce(searchInput, 350);

  const queryParams: RawMaterialSizesListParams = useMemo(
    () => ({
      page,
      limit: DEFAULT_PAGE_SIZE,
      search: debouncedSearch.trim() || undefined,
      isActive: isActiveFilter || undefined,
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    }),
    [page, debouncedSearch, isActiveFilter],
  );

  const { data, isLoading, isError, refetch } = useRawMaterialSizes(rawMaterialId, queryParams);
  const updateSizeMutation = useUpdateRawMaterialSize(rawMaterialId);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    setPage(1);
  };

  const handleStatusFilterChange = (value: string) => {
    setIsActiveFilter(value as '' | 'true' | 'false');
    setPage(1);
  };

  const handleOpenAddSingle = () => {
    setEditingSize(null);
    setSingleModalOpen(true);
  };

  const handleOpenEdit = (size: RawMaterialSizeListItem) => {
    setEditingSize(size);
    setSingleModalOpen(true);
  };

  const handleCloseSingleModal = () => {
    setSingleModalOpen(false);
    setEditingSize(null);
  };

  const handleOpenStatusModal = (size: RawMaterialSizeListItem) => {
    setStatusError(null);
    setStatusTarget(size);
  };

  const handleConfirmStatusToggle = async () => {
    if (!statusTarget || updateSizeMutation.isPending) {
      return;
    }

    setStatusError(null);
    const targetActive = !statusTarget.isActive;

    try {
      await updateSizeMutation.mutateAsync({
        sizeId: statusTarget.id,
        payload: { isActive: targetActive },
      });
      setStatusTarget(null);
    } catch (error) {
      const status = extractApiErrorStatus(error);
      const rawMessage = extractApiErrorMessage(
        error,
        targetActive ? 'Failed to activate size.' : 'Failed to deactivate size.',
      );

      if (status === 409 && !targetActive) {
        setStatusError(
          rawMessage.toLowerCase().includes('part')
            ? rawMessage
            : `Cannot deactivate size "${statusTarget.sizeLabel}" because it is currently referenced by active parts. Deactivate or reassign those parts first.`,
        );
      } else {
        setStatusError(rawMessage);
      }
    }
  };

  const columns: TableColumn<RawMaterialSizeListItem>[] = useMemo(
    () => [
      {
        key: 'sizeLabel',
        header: 'Size Label',
        render: (row) => (
          <span className="font-mono text-sm font-medium text-[#1E1F22]">{row.sizeLabel}</span>
        ),
      },
      {
        key: 'normalizedSize',
        header: 'Normalized Size',
        render: (row) => (
          <span className="font-mono text-xs text-[#5C5F66]">{row.normalizedSize}</span>
        ),
      },
      {
        key: 'isActive',
        header: 'Status',
        render: (row) => (
          <Badge tone={row.isActive ? 'success' : 'neutral'}>
            {row.isActive ? 'Active' : 'Inactive'}
          </Badge>
        ),
      },
      {
        key: 'actions',
        header: 'Actions',
        className: 'text-right',
        render: (row) =>
          canUpdate ? (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => handleOpenEdit(row)}
                aria-label={`Edit size ${row.sizeLabel}`}
              >
                <Pencil className="mr-1 h-3.5 w-3.5" />
                Edit
              </Button>
              <Button
                type="button"
                variant={row.isActive ? 'danger' : 'primary'}
                size="sm"
                onClick={() => handleOpenStatusModal(row)}
                aria-label={`${row.isActive ? 'Deactivate' : 'Activate'} size ${row.sizeLabel}`}
              >
                <Power className="mr-1 h-3.5 w-3.5" />
                {row.isActive ? 'Deactivate' : 'Activate'}
              </Button>
            </div>
          ) : (
            <span className="text-xs text-[#5C5F66]">—</span>
          ),
      },
    ],
    [canUpdate],
  );

  return (
    <Card>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#1E1F22]">
            Available Sizes for {materialGrade}
          </h2>
          {!isMaterialActive && (
            <p className="text-xs text-amber-700">
              This raw material is inactive. New sizes cannot be added until it is activated.
            </p>
          )}
        </div>

        {canCreate && (
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={() => setBulkModalOpen(true)}
              disabled={!isMaterialActive}
            >
              <ListPlus className="mr-1.5 h-4 w-4" />
              Bulk Add Sizes
            </Button>
            <Button
              type="button"
              size="sm"
              onClick={handleOpenAddSingle}
              disabled={!isMaterialActive}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              Add Size
            </Button>
          </div>
        )}
      </div>

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div className="relative w-full sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C5F66]" />
          <Input
            aria-label="Search raw material sizes"
            placeholder="Search by size label..."
            value={searchInput}
            onChange={(e) => handleSearchChange(e.target.value)}
            className="pl-9"
          />
        </div>
        <div className="w-full sm:w-48">
          <Select
            aria-label="Filter sizes by status"
            options={STATUS_FILTER_OPTIONS}
            value={isActiveFilter}
            onChange={(e) => handleStatusFilterChange(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <LoadingState label="Loading raw material sizes..." />
      ) : isError ? (
        <ErrorState
          message="Failed to load raw material sizes."
          onRetry={() => {
            void refetch();
          }}
        />
      ) : !data || data.data.length === 0 ? (
        <EmptyState
          title="No sizes found"
          description={
            debouncedSearch.trim() || isActiveFilter
              ? 'Try adjusting your size search or status filter.'
              : 'No sizes have been added to this raw material yet.'
          }
          action={
            canCreate && isMaterialActive && !debouncedSearch.trim() && !isActiveFilter ? (
              <Button type="button" size="sm" onClick={handleOpenAddSingle}>
                <Layers className="mr-1.5 h-4 w-4" />
                Add Size
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          columns={columns}
          data={data.data}
          rowKey={(row) => row.id}
          pagination={data.meta}
          onPageChange={setPage}
          emptyMessage="No sizes found."
        />
      )}

      <RawMaterialSizeFormModal
        open={singleModalOpen}
        onClose={handleCloseSingleModal}
        rawMaterialId={rawMaterialId}
        size={editingSize}
      />

      <BulkAddSizesModal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        rawMaterialId={rawMaterialId}
      />

      <DeactivateSizeModal
        open={Boolean(statusTarget)}
        onClose={() => {
          setStatusError(null);
          setStatusTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmStatusToggle();
        }}
        sizeLabel={statusTarget?.sizeLabel ?? ''}
        targetActiveState={statusTarget ? !statusTarget.isActive : false}
        isPending={updateSizeMutation.isPending}
        errorMessage={statusError}
      />
    </Card>
  );
}
