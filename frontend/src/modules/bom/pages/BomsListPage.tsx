import { Eye, Layers, Plus } from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useAuthStore } from '@/store/auth.store';
import { BomActiveBadge, BomRevisionStatusBadge, PartItemTypeBadge } from '../components/BomStatusBadge';
import { useBoms } from '../hooks/useBoms';
import type { BomListItem, BomListParams, BomRevisionStatus } from '../types/bom.types';

const DEFAULT_PAGE_SIZE = 25;

const ACTIVE_FILTER_OPTIONS = [
  { value: 'true', label: 'Active' },
  { value: 'false', label: 'Inactive' },
  { value: 'all', label: 'All Statuses' },
] as const;

const REVISION_STATUS_OPTIONS = [
  { value: '', label: 'All Revision States' },
  { value: 'ACTIVE', label: 'Has ACTIVE Revision' },
  { value: 'DRAFT', label: 'Has DRAFT Revision' },
  { value: 'SUPERSEDED', label: 'Has SUPERSEDED Revision' },
] as const;

export function BomsListPage() {
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'bom.header.create');

  const [searchParams, setSearchParams] = useSearchParams();
  const initialPage = Math.max(1, Number(searchParams.get('page') ?? '1') || 1);
  const initialSearch = searchParams.get('search') ?? '';
  const initialIsActive = (searchParams.get('isActive') ?? 'true') as 'true' | 'false' | 'all';
  const initialRevStatus = (searchParams.get('revisionStatus') ?? '') as BomRevisionStatus | '';

  const [page, setPage] = useState(initialPage);
  const [searchInput, setSearchInput] = useState(initialSearch);
  const [isActiveFilter, setIsActiveFilter] = useState<'true' | 'false' | 'all'>(initialIsActive);
  const [revisionStatusFilter, setRevisionStatusFilter] = useState<BomRevisionStatus | ''>(
    initialRevStatus,
  );

  const debouncedSearch = useDebounce(searchInput, 350);

  useEffect(() => {
    const next = new URLSearchParams();
    if (page > 1) next.set('page', String(page));
    if (debouncedSearch.trim()) next.set('search', debouncedSearch.trim());
    if (isActiveFilter !== 'true') next.set('isActive', isActiveFilter);
    if (revisionStatusFilter) next.set('revisionStatus', revisionStatusFilter);
    setSearchParams(next, { replace: true });
  }, [page, debouncedSearch, isActiveFilter, revisionStatusFilter, setSearchParams]);

  const queryParams: BomListParams = useMemo(
    () => ({
      page,
      limit: DEFAULT_PAGE_SIZE,
      search: debouncedSearch.trim() || undefined,
      isActive: isActiveFilter,
      revisionStatus: revisionStatusFilter || undefined,
      sortBy: 'bomNumber',
      sortOrder: 'asc',
    }),
    [page, debouncedSearch, isActiveFilter, revisionStatusFilter],
  );

  const { data, isLoading, isError, error, refetch } = useBoms(queryParams);
  const items = data?.data ?? [];
  const meta = data?.meta;

  const columns: TableColumn<BomListItem>[] = [
    {
      key: 'bomNumber',
      header: 'BOM Number',
      render: (row) => (
        <Link
          to={ROUTES.bomDetail(row.id)}
          className="font-mono text-xs font-semibold text-[#004B57] hover:underline"
        >
          {row.bomNumber}
        </Link>
      ),
    },
    {
      key: 'parentPart',
      header: 'Parent Part',
      render: (row) => (
        <div>
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-medium text-[#1E1F22]">
              {row.parentPart.partNumber}
            </span>
            <PartItemTypeBadge itemType={row.parentPart.itemType} />
          </div>
          <div className="text-xs text-[#5C5F66]">{row.parentPart.partDescription}</div>
        </div>
      ),
    },
    {
      key: 'activeRevision',
      header: 'Active Revision',
      render: (row) =>
        row.activeRevision ? (
          <div className="flex items-center gap-2">
            <span className="font-mono text-xs font-semibold text-[#1E1F22]">
              Rev {row.activeRevision.revisionNumber}
            </span>
            <BomRevisionStatusBadge status={row.activeRevision.status} />
          </div>
        ) : (
          <span className="text-xs text-[#5C5F66]">No active revision</span>
        ),
    },
    {
      key: 'revisions',
      header: 'Revisions',
      render: (row) => (
        <div className="flex items-center gap-2 text-xs text-[#5C5F66]">
          <span className="font-mono">{row.revisionCount}</span>
          {row.latestRevisionStatus && (
            <BomRevisionStatusBadge status={row.latestRevisionStatus} />
          )}
        </div>
      ),
    },
    {
      key: 'status',
      header: 'BOM Status',
      render: (row) => <BomActiveBadge isActive={row.isActive} />,
    },
    {
      key: 'actions',
      header: 'Actions',
      className: 'text-right',
      render: (row) => (
        <Link
          to={ROUTES.bomDetail(row.id)}
          className="inline-flex items-center gap-1 rounded border border-[#E5E2DA] bg-white px-2.5 py-1 text-xs font-semibold text-[#1E1F22] hover:bg-[#F5F4F0]"
        >
          <Eye className="h-3.5 w-3.5" />
          Open
        </Link>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Bills of Materials"
        description="Manage engineering BOM headers, revisions, component structures, multi-level trees, and material explosions."
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.BOM_WHERE_USED}>
              <Button variant="secondary" leftIcon={<Layers className="h-4 w-4" />}>
                Where Used
              </Button>
            </Link>
            {canCreate && (
              <Link to={ROUTES.BOM_CREATE}>
                <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                  Create BOM
                </Button>
              </Link>
            )}
          </div>
        }
      />

      <Card>
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <Input
              label="Search"
              placeholder="Search BOM number or parent part..."
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                setPage(1);
              }}
            />
          </div>

          <Select
            label="BOM Status"
            value={isActiveFilter}
            onChange={(e) => {
              setIsActiveFilter(e.target.value as 'true' | 'false' | 'all');
              setPage(1);
            }}
            options={[...ACTIVE_FILTER_OPTIONS]}
          />

          <Select
            label="Revision Filter"
            value={revisionStatusFilter}
            onChange={(e) => {
              setRevisionStatusFilter(e.target.value as BomRevisionStatus | '');
              setPage(1);
            }}
            options={[...REVISION_STATUS_OPTIONS]}
          />
        </div>
      </Card>

      {isLoading ? (
        <LoadingState label="Loading Bills of Materials..." />
      ) : isError ? (
        <ErrorState
          title="Unable to load BOMs"
          message={extractApiErrorMessage(error, 'Failed to fetch BOM list.')}
          onRetry={() => {
            void refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No Bills of Materials found"
          description="Try adjusting your search or create a new BOM for an active parent part."
          action={
            canCreate ? (
              <Link to={ROUTES.BOM_CREATE}>
                <Button variant="primary" leftIcon={<Plus className="h-4 w-4" />}>
                  Create BOM
                </Button>
              </Link>
            ) : undefined
          }
        />
      ) : (
        <div className="space-y-4">
          <Table columns={columns} data={items} rowKey={(r) => r.id} />

          {meta && meta.totalPages > 1 && (
            <div className="flex items-center justify-between rounded-md border border-[#E5E2DA] bg-white px-4 py-3 text-xs text-[#5C5F66]">
              <span>
                Page {meta.page} of {meta.totalPages} ({meta.total} total BOMs)
              </span>
              <div className="flex items-center gap-2">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={meta.page <= 1}
                  onClick={() => setPage((p) => Math.max(1, p - 1))}
                >
                  Previous
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={meta.page >= meta.totalPages}
                  onClick={() => setPage((p) => Math.min(meta.totalPages, p + 1))}
                >
                  Next
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
