import { Pencil, Plus, Power, Search } from 'lucide-react';
import { useMemo, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { extractApiErrorMessage } from '../hooks/useRawMaterials';
import {
  useRawMaterialSuppliers,
  useUpdateRawMaterialSupplier,
} from '../hooks/useRawMaterialSuppliers';
import type {
  RawMaterialSupplierListItem,
  RawMaterialSuppliersListParams,
  SupplierMatchStatus,
} from '../types/itemMaster.types';
import { DeactivateSupplierModal } from './DeactivateSupplierModal';
import { RawMaterialSupplierFormModal } from './RawMaterialSupplierFormModal';

const DEFAULT_PAGE_SIZE = 25;

const MATCH_STATUS_OPTIONS = [
  { value: '', label: 'All Match Statuses' },
  { value: 'VERIFIED', label: 'VERIFIED' },
  { value: 'NEEDS_REVIEW', label: 'NEEDS_REVIEW' },
] as const;

const ACTIVE_STATUS_OPTIONS = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
  { value: 'all', label: 'All Statuses' },
] as const;

export interface RawMaterialSuppliersTabProps {
  rawMaterialId: string;
  materialGrade: string;
  isMaterialActive: boolean;
}

export function RawMaterialSuppliersTab({
  rawMaterialId,
  materialGrade,
  isMaterialActive,
}: RawMaterialSuppliersTabProps) {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'item_master.raw_materials.create');
  const canUpdate = hasPermission(user, 'item_master.raw_materials.update');

  const [page, setPage] = useState(1);
  const [searchInput, setSearchInput] = useState('');
  const [matchStatusFilter, setMatchStatusFilter] = useState<'' | SupplierMatchStatus>('');
  const [isActiveFilter, setIsActiveFilter] = useState<'true' | 'false' | 'all'>('true');

  const [formModalOpen, setFormModalOpen] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState<RawMaterialSupplierListItem | null>(null);

  const [statusTarget, setStatusTarget] = useState<RawMaterialSupplierListItem | null>(null);
  const [statusError, setStatusError] = useState<string | null>(null);

  const debouncedSearch = useDebounce(searchInput, 350);

  const queryParams: RawMaterialSuppliersListParams = useMemo(
    () => ({
      page,
      limit: DEFAULT_PAGE_SIZE,
      search: debouncedSearch.trim() || undefined,
      matchStatus: matchStatusFilter || undefined,
      isActive: isActiveFilter,
      sortBy: 'createdAt',
      sortOrder: 'desc',
    }),
    [page, debouncedSearch, matchStatusFilter, isActiveFilter],
  );

  const { data, isLoading, isError, refetch } = useRawMaterialSuppliers(rawMaterialId, queryParams);
  const updateSupplierMutation = useUpdateRawMaterialSupplier(rawMaterialId);

  const handleOpenAdd = () => {
    setEditingSupplier(null);
    setFormModalOpen(true);
  };

  const handleOpenEdit = (supplier: RawMaterialSupplierListItem) => {
    setEditingSupplier(supplier);
    setFormModalOpen(true);
  };

  const handleCloseFormModal = () => {
    setFormModalOpen(false);
    setEditingSupplier(null);
  };

  const handleOpenStatusModal = (supplier: RawMaterialSupplierListItem) => {
    setStatusError(null);
    setStatusTarget(supplier);
  };

  const handleConfirmStatusToggle = async () => {
    if (!statusTarget || updateSupplierMutation.isPending) {
      return;
    }

    setStatusError(null);
    const targetActive = !statusTarget.isActive;

    try {
      await updateSupplierMutation.mutateAsync({
        supplierId: statusTarget.id,
        payload: { isActive: targetActive },
      });
      setStatusTarget(null);
    } catch (error) {
      setStatusError(
        extractApiErrorMessage(
          error,
          targetActive
            ? 'Failed to activate supplier association.'
            : 'Failed to deactivate supplier association.',
        ),
      );
    }
  };

  const getDisplayName = (row: RawMaterialSupplierListItem) =>
    row.rawSupplierText || row.vendor?.displayName || 'Unnamed Supplier';

  const columns: TableColumn<RawMaterialSupplierListItem>[] = useMemo(
    () => [
      {
        key: 'supplierName',
        header: 'Supplier Name',
        render: (row) => (
          <span className="line-clamp-2 max-w-xs text-sm font-medium text-[#1E1F22]">
            {row.rawSupplierText || row.vendor?.displayName || '—'}
          </span>
        ),
      },
      {
        key: 'linkedVendor',
        header: 'Linked Vendor',
        render: (row) =>
          row.vendor ? (
            <div className="space-y-0.5">
              <div className="text-sm text-[#1E1F22]">{row.vendor.displayName}</div>
              <div className="font-mono text-xs text-[#5C5F66]">{row.vendor.vendorCode}</div>
            </div>
          ) : (
            <span className="text-xs text-[#5C5F66]">—</span>
          ),
      },
      {
        key: 'gstin',
        header: 'GSTIN',
        render: (row) => (
          <span className="font-mono text-xs text-[#1E1F22]">
            {row.vendor?.gstin || '—'}
          </span>
        ),
      },
      {
        key: 'matchStatus',
        header: 'Match Status',
        render: (row) => (
          <Badge tone={row.matchStatus === 'VERIFIED' ? 'success' : 'warning'}>
            {row.matchStatus}
          </Badge>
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
                aria-label={`Edit supplier ${getDisplayName(row)}`}
              >
                <Pencil className="mr-1 h-3.5 w-3.5" />
                Edit
              </Button>
              <Button
                type="button"
                variant={row.isActive ? 'danger' : 'primary'}
                size="sm"
                onClick={() => handleOpenStatusModal(row)}
                aria-label={`${row.isActive ? 'Deactivate' : 'Activate'} supplier ${getDisplayName(row)}`}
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

  const hasFilters = Boolean(debouncedSearch.trim() || matchStatusFilter || isActiveFilter !== 'true');

  return (
    <Card>
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <h2 className="text-base font-semibold text-[#1E1F22]">
            Material-Level Suppliers for {materialGrade}
          </h2>
          {!isMaterialActive && (
            <p className="text-xs text-amber-700">
              This raw material is inactive. New supplier associations cannot be added until it is
              activated.
            </p>
          )}
        </div>

        {canCreate && (
          <Button type="button" size="sm" onClick={handleOpenAdd} disabled={!isMaterialActive}>
            <Plus className="mr-1.5 h-4 w-4" />
            Add Supplier
          </Button>
        )}
      </div>

      <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="relative">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C5F66]" />
          <Input
            aria-label="Search suppliers"
            placeholder="Search supplier text or vendor..."
            value={searchInput}
            onChange={(e) => {
              setSearchInput(e.target.value);
              setPage(1);
            }}
            className="pl-9"
          />
        </div>

        <Select
          aria-label="Filter by match status"
          options={MATCH_STATUS_OPTIONS}
          value={matchStatusFilter}
          onChange={(e) => {
            setMatchStatusFilter(e.target.value as '' | SupplierMatchStatus);
            setPage(1);
          }}
        />

        <Select
          aria-label="Filter suppliers by status"
          options={ACTIVE_STATUS_OPTIONS}
          value={isActiveFilter}
          onChange={(e) => {
            setIsActiveFilter(e.target.value as 'true' | 'false' | 'all');
            setPage(1);
          }}
        />
      </div>

      {isLoading ? (
        <LoadingState label="Loading supplier associations..." />
      ) : isError ? (
        <ErrorState
          message="Failed to load supplier associations."
          onRetry={() => {
            void refetch();
          }}
        />
      ) : !data || data.data.length === 0 ? (
        <EmptyState
          title="No supplier associations found"
          description={
            hasFilters
              ? 'Try adjusting your search or filter criteria.'
              : 'No suppliers have been associated with this raw material yet.'
          }
          action={
            canCreate && isMaterialActive && !hasFilters ? (
              <Button type="button" size="sm" onClick={handleOpenAdd}>
                <Plus className="mr-1.5 h-4 w-4" />
                Add Supplier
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
          emptyMessage="No supplier associations found."
        />
      )}

      <RawMaterialSupplierFormModal
        open={formModalOpen}
        onClose={handleCloseFormModal}
        rawMaterialId={rawMaterialId}
        supplier={editingSupplier}
      />

      <DeactivateSupplierModal
        open={Boolean(statusTarget)}
        onClose={() => {
          setStatusError(null);
          setStatusTarget(null);
        }}
        onConfirm={() => {
          void handleConfirmStatusToggle();
        }}
        supplierLabel={statusTarget ? getDisplayName(statusTarget) : ''}
        targetActiveState={statusTarget ? !statusTarget.isActive : false}
        isPending={updateSupplierMutation.isPending}
        errorMessage={statusError}
      />
    </Card>
  );
}
