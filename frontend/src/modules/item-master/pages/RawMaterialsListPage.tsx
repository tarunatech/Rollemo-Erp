import { Eye, Pencil, Plus, Search, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { RawMaterialFormModal } from '../components/RawMaterialFormModal';
import { useRawMaterials } from '../hooks/useRawMaterials';
import type { RawMaterialListItem, RawMaterialsListParams } from '../types/itemMaster.types';

const DEFAULT_PAGE_SIZE = 25;

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All Statuses' },
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
] as const;

export function RawMaterialsListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'item_master.raw_materials.create');
  const canUpdate = hasPermission(user, 'item_master.raw_materials.update');
  const canImport = hasPermission(user, 'item_master.master_data.import');

  const [searchParams, setSearchParams] = useSearchParams();
  const initialPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const initialSearch = searchParams.get('search') ?? '';
  const initialIsActive = (searchParams.get('isActive') ?? '') as '' | 'true' | 'false';

  const [page, setPage] = useState(initialPage);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [isActiveFilter, setIsActiveFilter] = useState<'' | 'true' | 'false'>(initialIsActive);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMaterial, setEditingMaterial] = useState<RawMaterialListItem | null>(null);

  const debouncedSearch = useDebounce(searchInput, 350);

  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (page > 1) {
      nextParams.set('page', String(page));
    }
    if (debouncedSearch.trim()) {
      nextParams.set('search', debouncedSearch.trim());
    }
    if (isActiveFilter) {
      nextParams.set('isActive', isActiveFilter);
    }
    setSearchParams(nextParams, { replace: true });
  }, [page, debouncedSearch, isActiveFilter, setSearchParams]);

  const queryParams: RawMaterialsListParams = useMemo(
    () => ({
      page,
      limit: DEFAULT_PAGE_SIZE,
      search: debouncedSearch.trim() || undefined,
      isActive: isActiveFilter || undefined,
      sortBy: 'materialGrade',
      sortOrder: 'asc',
    }),
    [page, debouncedSearch, isActiveFilter],
  );

  const { data, isLoading, isError, refetch } = useRawMaterials(queryParams);

  const handleSearchChange = (value: string) => {
    setSearchInput(value);
    setPage(1);
  };

  const handleStatusFilterChange = (value: string) => {
    setIsActiveFilter(value as '' | 'true' | 'false');
    setPage(1);
  };

  const handleOpenCreate = () => {
    setEditingMaterial(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (material: RawMaterialListItem) => {
    setEditingMaterial(material);
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    setEditingMaterial(null);
  };

  const columns: TableColumn<RawMaterialListItem>[] = useMemo(
    () => [
      {
        key: 'materialGrade',
        header: 'Material Grade',
        render: (row) => (
          <Link
            to={ROUTES.itemMasterRawMaterialDetail(row.id)}
            className="font-medium text-[#004B57] hover:underline"
          >
            {row.materialGrade}
          </Link>
        ),
      },
      {
        key: 'materialNumber',
        header: 'Material Number',
        render: (row) => (
          <span className="font-mono text-xs text-[#1E1F22]">
            {row.materialNumber || '—'}
          </span>
        ),
      },
      {
        key: 'description',
        header: 'Description',
        render: (row) => (
          <span className="line-clamp-2 max-w-md text-sm text-[#5C5F66]">
            {row.description || '—'}
          </span>
        ),
      },
      {
        key: 'activeSizeCount',
        header: 'Active Sizes',
        render: (row) => (
          <Link
            to={`${ROUTES.itemMasterRawMaterialDetail(row.id)}?tab=sizes`}
            title={`View sizes for ${row.materialGrade}`}
            className="inline-flex items-center rounded-md border border-[#E5E2DA] bg-[#F7F6F2] px-2.5 py-0.5 text-xs font-semibold text-[#004B57] transition-colors hover:border-[#004B57] hover:bg-[#004B57] hover:text-white"
          >
            {row.activeSizeCount}
          </Link>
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
        render: (row) => (
          <div className="flex items-center justify-end gap-2">
            <Link
              to={ROUTES.itemMasterRawMaterialDetail(row.id)}
              className="inline-flex items-center gap-1 rounded-md border border-[#E5E2DA] bg-white px-2.5 py-1 text-xs font-medium text-[#1E1F22] hover:bg-[#F7F6F2]"
            >
              <Eye className="h-3.5 w-3.5" />
              View
            </Link>
            {canUpdate && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => handleOpenEdit(row)}
                aria-label={`Edit ${row.materialGrade}`}
              >
                <Pencil className="mr-1 h-3.5 w-3.5" />
                Edit
              </Button>
            )}
          </div>
        ),
      },
    ],
    [canUpdate],
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Raw Materials"
        description="Manage canonical raw material grades, numbers, descriptions, and active status."
        breadcrumbs={[
          { label: 'Item Master' },
          { label: 'Raw Materials' },
        ]}
        actions={
          canCreate || canImport ? (
            <div className="flex flex-wrap items-center gap-2">
              {canImport && (
                <Link
                  to={ROUTES.ITEM_MASTER_IMPORT}
                  className="inline-flex h-9 items-center gap-1.5 rounded-md border border-[#E5E2DA] bg-white px-3 text-sm font-medium text-[#1E1F22] hover:bg-[#F7F6F2]"
                >
                  <Upload className="h-4 w-4" />
                  Import Excel
                </Link>
              )}
              {canCreate && (
                <Button type="button" onClick={handleOpenCreate}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  New Raw Material
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      <Card>
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div className="relative w-full sm:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C5F66]" />
            <Input
              aria-label="Search raw materials"
              placeholder="Search by grade, number, or description..."
              value={searchInput}
              onChange={(e) => handleSearchChange(e.target.value)}
              className="pl-9"
            />
          </div>
          <div className="w-full sm:w-48">
            <Select
              aria-label="Filter by status"
              options={STATUS_FILTER_OPTIONS}
              value={isActiveFilter}
              onChange={(e) => handleStatusFilterChange(e.target.value)}
            />
          </div>
        </div>

        {isLoading ? (
          <LoadingState label="Loading raw materials..." />
        ) : isError ? (
          <ErrorState
            message="Failed to load raw materials."
            onRetry={() => {
              void refetch();
            }}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No raw materials found"
            description={
              debouncedSearch.trim() || isActiveFilter
                ? 'Try adjusting your search or status filter.'
                : 'Get started by creating your first raw material grade.'
            }
            action={
              canCreate && !debouncedSearch.trim() && !isActiveFilter ? (
                <Button type="button" onClick={handleOpenCreate}>
                  <Plus className="mr-1.5 h-4 w-4" />
                  New Raw Material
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
            emptyMessage="No raw materials found."
          />
        )}
      </Card>

      <RawMaterialFormModal
        open={modalOpen}
        onClose={handleCloseModal}
        rawMaterial={editingMaterial}
      />
    </div>
  );
}
