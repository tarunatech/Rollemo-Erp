import { Box, Eye, Pencil, Plus, Search, Upload } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { PartFormModal } from '../components/PartFormModal';
import { useParts } from '../hooks/useParts';
import { useRawMaterials } from '../hooks/useRawMaterials';
import { useRawMaterialSizes } from '../hooks/useRawMaterialSizes';
import { formatIsoDateDisplay } from '../schemas/part.schema';
import type { PartsListParams, PartWithMaterialSummary } from '../types/itemMaster.types';

const DEFAULT_PAGE_SIZE = 25;

const STATUS_FILTER_OPTIONS = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
  { value: 'all', label: 'All Statuses' },
] as const;

export function PartsListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'item_master.parts.create');
  const canUpdate = hasPermission(user, 'item_master.parts.update');
  const canImport = hasPermission(user, 'item_master.master_data.import');

  const [searchParams, setSearchParams] = useSearchParams();
  const initialPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const initialSearch = searchParams.get('search') ?? '';
  const initialDrawingRevision = searchParams.get('drawingRevision') ?? '';
  const initialRawMaterialId = searchParams.get('rawMaterialId') ?? '';
  const initialRawMaterialSizeId = searchParams.get('rawMaterialSizeId') ?? '';
  const initialIsActive = (searchParams.get('isActive') ?? 'true') as 'true' | 'false' | 'all';

  const [page, setPage] = useState(initialPage);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [drawingRevisionInput, setDrawingRevisionInput] = useState(initialDrawingRevision);
  const [rawMaterialFilter, setRawMaterialFilter] = useState(initialRawMaterialId);
  const [rawMaterialSizeFilter, setRawMaterialSizeFilter] = useState(initialRawMaterialSizeId);
  const [isActiveFilter, setIsActiveFilter] = useState<'true' | 'false' | 'all'>(initialIsActive);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingPart, setEditingPart] = useState<PartWithMaterialSummary | null>(null);

  const debouncedSearch = useDebounce(searchInput, 350);
  const debouncedDrawingRevision = useDebounce(drawingRevisionInput, 350);

  const { data: materialsData } = useRawMaterials({
    limit: 100,
    sortBy: 'materialGrade',
    sortOrder: 'asc',
  });

  const { data: sizesData } = useRawMaterialSizes(
    rawMaterialFilter || undefined,
    {
      limit: 100,
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    },
    Boolean(rawMaterialFilter),
  );

  useEffect(() => {
    const nextParams = new URLSearchParams();
    if (page > 1) {
      nextParams.set('page', String(page));
    }
    if (debouncedSearch.trim()) {
      nextParams.set('search', debouncedSearch.trim());
    }
    if (debouncedDrawingRevision.trim()) {
      nextParams.set('drawingRevision', debouncedDrawingRevision.trim());
    }
    if (rawMaterialFilter) {
      nextParams.set('rawMaterialId', rawMaterialFilter);
    }
    if (rawMaterialSizeFilter) {
      nextParams.set('rawMaterialSizeId', rawMaterialSizeFilter);
    }
    if (isActiveFilter !== 'true') {
      nextParams.set('isActive', isActiveFilter);
    }
    setSearchParams(nextParams, { replace: true });
  }, [
    page,
    debouncedSearch,
    debouncedDrawingRevision,
    rawMaterialFilter,
    rawMaterialSizeFilter,
    isActiveFilter,
    setSearchParams,
  ]);

  const queryParams: PartsListParams = useMemo(
    () => ({
      page,
      limit: DEFAULT_PAGE_SIZE,
      search: debouncedSearch.trim() || undefined,
      drawingRevision: debouncedDrawingRevision.trim() || undefined,
      rawMaterialId: rawMaterialFilter || undefined,
      rawMaterialSizeId: rawMaterialSizeFilter || undefined,
      isActive: isActiveFilter,
      sortBy: 'partNumber',
      sortOrder: 'asc',
    }),
    [
      page,
      debouncedSearch,
      debouncedDrawingRevision,
      rawMaterialFilter,
      rawMaterialSizeFilter,
      isActiveFilter,
    ],
  );

  const { data, isLoading, isError, refetch } = useParts(queryParams);

  const materialFilterOptions = useMemo(
    () => [
      { value: '', label: 'All Materials' },
      ...(materialsData?.data ?? []).map((m) => ({
        value: m.id,
        label: m.materialGrade,
      })),
    ],
    [materialsData?.data],
  );

  const sizeFilterOptions = useMemo(
    () =>
      rawMaterialFilter
        ? [
            { value: '', label: 'All Sizes' },
            ...(sizesData?.data ?? []).map((s) => ({
              value: s.id,
              label: s.sizeLabel,
            })),
          ]
        : [{ value: '', label: 'Select material first' }],
    [rawMaterialFilter, sizesData?.data],
  );

  const handleOpenCreate = () => {
    setEditingPart(null);
    setModalOpen(true);
  };

  const handleOpenEdit = (part: PartWithMaterialSummary) => {
    setEditingPart(part);
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    setEditingPart(null);
  };

  const columns: TableColumn<PartWithMaterialSummary>[] = useMemo(
    () => [
      {
        key: 'serialNumber',
        header: 'Serial No.',
        render: (row) => (
          <span className="font-mono text-xs text-[#5C5F66]">{row.serialNumber || '—'}</span>
        ),
      },
      {
        key: 'partNumber',
        header: 'Part Number',
        render: (row) => (
          <Link
            to={ROUTES.itemMasterPartDetail(row.id)}
            className="font-mono font-medium text-[#004B57] hover:underline"
          >
            {row.partNumber}
          </Link>
        ),
      },
      {
        key: 'drawingRevision',
        header: 'Rev.',
        render: (row) => (
          <span className="font-mono text-xs text-[#1E1F22]">{row.drawingRevision || '—'}</span>
        ),
      },
      {
        key: 'drawingRevisionDate',
        header: 'Rev. Date',
        render: (row) => (
          <span className="text-xs text-[#5C5F66]">
            {formatIsoDateDisplay(row.drawingRevisionDate)}
          </span>
        ),
      },
      {
        key: 'codeNumber',
        header: 'Code No.',
        render: (row) => (
          <span className="font-mono text-xs text-[#1E1F22]">{row.codeNumber || '—'}</span>
        ),
      },
      {
        key: 'partDescription',
        header: 'Part Description',
        render: (row) => (
          <span className="line-clamp-2 max-w-xs text-sm text-[#1E1F22]">
            {row.partDescription}
          </span>
        ),
      },
      {
        key: 'rawMaterial',
        header: 'Raw Material',
        render: (row) =>
          row.rawMaterial ? (
            <Link
              to={ROUTES.itemMasterRawMaterialDetail(row.rawMaterial.id)}
              className="text-sm font-medium text-[#004B57] hover:underline"
            >
              {row.rawMaterial.materialGrade}
            </Link>
          ) : (
            <span className="text-xs text-[#5C5F66]">—</span>
          ),
      },
      {
        key: 'rawMaterialSize',
        header: 'RM Size',
        render: (row) => (
          <span className="font-mono text-xs text-[#1E1F22]">
            {row.rawMaterialSize?.sizeLabel ?? '—'}
          </span>
        ),
      },
      {
        key: 'weightPerPieceKg',
        header: 'Weight (kg)',
        render: (row) => (
          <span className="font-mono text-xs text-[#1E1F22]">{row.weightPerPieceKg ?? '—'}</span>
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
              to={ROUTES.itemMasterPartDetail(row.id)}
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
                aria-label={`Edit ${row.partNumber}`}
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

  const hasActiveFilters = Boolean(
    debouncedSearch.trim() ||
      debouncedDrawingRevision.trim() ||
      rawMaterialFilter ||
      rawMaterialSizeFilter ||
      isActiveFilter !== 'true',
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title="Parts Master"
        description="Manage manufactured parts, drawing revisions, raw material grades, sizes, and piece weights."
        breadcrumbs={[{ label: 'Item Master' }, { label: 'Parts' }]}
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
                  New Part
                </Button>
              )}
            </div>
          ) : undefined
        }
      />

      <Card>
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#5C5F66]" />
            <Input
              aria-label="Search parts"
              placeholder="Search part number, code, description, grade..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
              className="pl-9"
            />
          </div>

          <Input
            aria-label="Filter by drawing revision"
            placeholder="Drawing revision..."
            value={drawingRevisionInput}
            onChange={(e) => {
              setDrawingRevisionInput(e.target.value);
              setPage(1);
            }}
          />

          <Select
            aria-label="Filter by raw material"
            options={materialFilterOptions}
            value={rawMaterialFilter}
            onChange={(e) => {
              setRawMaterialFilter(e.target.value);
              setRawMaterialSizeFilter('');
              setPage(1);
            }}
          />

          <div className="grid grid-cols-2 gap-2">
            <Select
              aria-label="Filter by raw material size"
              options={sizeFilterOptions}
              value={rawMaterialSizeFilter}
              disabled={!rawMaterialFilter}
              onChange={(e) => {
                setRawMaterialSizeFilter(e.target.value);
                setPage(1);
              }}
            />

            <Select
              aria-label="Filter parts by status"
              options={STATUS_FILTER_OPTIONS}
              value={isActiveFilter}
              onChange={(e) => {
                setIsActiveFilter(e.target.value as 'true' | 'false' | 'all');
                setPage(1);
              }}
            />
          </div>
        </div>

        {isLoading ? (
          <LoadingState label="Loading parts..." />
        ) : isError ? (
          <ErrorState
            message="Failed to load parts."
            onRetry={() => {
              void refetch();
            }}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No parts found"
            description={
              hasActiveFilters
                ? 'Try adjusting your search or filter criteria.'
                : 'Get started by creating your first part master record.'
            }
            action={
              canCreate && !hasActiveFilters ? (
                <Button type="button" onClick={handleOpenCreate}>
                  <Box className="mr-1.5 h-4 w-4" />
                  New Part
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
            emptyMessage="No parts found."
          />
        )}
      </Card>

      <PartFormModal open={modalOpen} onClose={handleCloseModal} part={editingPart} />
    </div>
  );
}
