import { Eye, Plus } from 'lucide-react';
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { RoutingStatusBadge } from '../components/RoutingStatusBadge';
import {
  useCreateRoutingMutation,
  useRoutingLookupsQuery,
  useRoutingsListQuery,
} from '../hooks/useRouting';
import type { RoutingListItem, RoutingRevisionStatus } from '../types/routing.types';

const STATUS_OPTIONS = [
  { value: '', label: 'All Revision Statuses' },
  { value: 'ACTIVE', label: 'Active' },
  { value: 'APPROVED', label: 'Approved' },
  { value: 'PENDING_APPROVAL', label: 'Pending Approval' },
  { value: 'DRAFT', label: 'Draft' },
  { value: 'SUPERSEDED', label: 'Superseded' },
  { value: 'INACTIVE', label: 'Inactive' },
] as const;

const EFFECTIVE_OPTIONS = [
  { value: 'ALL', label: 'All Effective Windows' },
  { value: 'CURRENT', label: 'Currently Effective' },
  { value: 'FUTURE', label: 'Future Dated' },
  { value: 'EXPIRED', label: 'Expired' },
] as const;

function getErrorText(err: unknown): string {
  const axiosMsg = (err as { response?: { data?: { message?: string } } })?.response?.data
    ?.message;
  return axiosMsg || (err as Error)?.message || 'Request failed';
}

export function RoutingRegisterPage() {
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canCreate = hasPermission(user, 'routing.plans.create');

  const [searchParams, setSearchParams] = useSearchParams();
  const [page, setPage] = useState(
    Math.max(1, Number(searchParams.get('page') ?? '1') || 1),
  );
  const [search, setSearch] = useState(searchParams.get('search') ?? '');
  const [statusFilter, setStatusFilter] = useState<RoutingRevisionStatus | ''>(
    (searchParams.get('status') ?? '') as RoutingRevisionStatus | '',
  );
  const [effectiveFilter, setEffectiveFilter] = useState<'ALL' | 'CURRENT' | 'FUTURE' | 'EXPIRED'>(
    (searchParams.get('effectiveState') ?? 'ALL') as 'ALL' | 'CURRENT' | 'FUTURE' | 'EXPIRED',
  );
  const [createOpen, setCreateOpen] = useState(false);

  const [routingName, setRoutingName] = useState('');
  const [routingCode, setRoutingCode] = useState('');
  const [partId, setPartId] = useState('');
  const [bomId, setBomId] = useState('');
  const [isDefaultForPart, setIsDefaultForPart] = useState(false);
  const [effectiveFrom, setEffectiveFrom] = useState('');
  const [instructions, setInstructions] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState<string | null>(null);

  const debouncedSearch = useDebounce(search, 300);

  useEffect(() => {
    const next = new URLSearchParams();
    if (page > 1) next.set('page', String(page));
    if (debouncedSearch.trim()) next.set('search', debouncedSearch.trim());
    if (statusFilter) next.set('status', statusFilter);
    if (effectiveFilter !== 'ALL') next.set('effectiveState', effectiveFilter);
    setSearchParams(next, { replace: true });
  }, [page, debouncedSearch, statusFilter, effectiveFilter, setSearchParams]);

  const queryParams = useMemo(
    () => ({
      page,
      limit: 25,
      search: debouncedSearch.trim() || undefined,
      status: statusFilter || undefined,
      effectiveState: effectiveFilter !== 'ALL' ? effectiveFilter : undefined,
    }),
    [page, debouncedSearch, statusFilter, effectiveFilter],
  );

  const { data, isLoading, isError, error, refetch } = useRoutingsListQuery(queryParams);
  const { data: lookups } = useRoutingLookupsQuery(createOpen && canCreate);
  const createMutation = useCreateRoutingMutation();

  const matchingBoms = useMemo(
    () => (lookups?.boms ?? []).filter((b) => !partId || b.parentPartId === partId),
    [lookups?.boms, partId],
  );

  const items = data?.data ?? [];
  const meta = data?.meta;

  const handleCreateSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitError(null);
    const nextErrors: Record<string, string> = {};
    if (routingName.trim().length < 2) {
      nextErrors.routingName = 'Routing plan name is required (min 2 chars)';
    }
    if (!partId) {
      nextErrors.partId = 'Manufactured part selection is required';
    }
    if (Object.keys(nextErrors).length > 0) {
      setFormErrors(nextErrors);
      return;
    }

    try {
      const created = await createMutation.mutateAsync({
        ...(routingCode.trim() ? { routingCode: routingCode.trim().toUpperCase() } : {}),
        routingName: routingName.trim(),
        partId,
        bomId: bomId || null,
        isDefaultForPart,
        effectiveFrom: effectiveFrom || null,
        manufacturingInstructions: instructions.trim() || null,
      });
      setCreateOpen(false);
      navigate(ROUTES.routingDetail(created.routing.id));
    } catch (err) {
      setSubmitError(getErrorText(err));
    }
  };

  const columns: TableColumn<RoutingListItem>[] = [
    {
      key: 'routingCode',
      header: 'Routing Plan',
      render: (row) => (
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              to={ROUTES.routingDetail(row.id)}
              className="font-mono text-xs font-bold text-[#004B57] hover:underline"
            >
              {row.routingCode}
            </Link>
            {row.isDefaultForPart && <Badge tone="gold">Default</Badge>}
          </div>
          <p className="text-xs font-medium text-[#1E1F22]">{row.routingName}</p>
        </div>
      ),
    },
    {
      key: 'part',
      header: 'Part & BOM Link',
      render: (row) => (
        <div className="text-xs">
          <Link
            to={ROUTES.itemMasterPartDetail(row.partId)}
            className="font-mono font-semibold text-[#1E1F22] hover:text-[#004B57] hover:underline"
          >
            {row.partNumber}
          </Link>
          <p className="text-[#5C5F66]">{row.partDescription}</p>
          {row.bomId && row.bomNumber && (
            <Link
              to={ROUTES.bomDetail(row.bomId)}
              className="mt-0.5 inline-block font-mono text-[11px] text-[#004B57] hover:underline"
            >
              BOM: {row.bomNumber}
            </Link>
          )}
        </div>
      ),
    },
    {
      key: 'revision',
      header: 'Current Revision',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="font-mono text-xs font-semibold text-[#1E1F22]">
            Rev {row.latestRevision?.revisionNumber ?? 1}
          </span>
          <RoutingStatusBadge status={row.latestRevision?.status ?? 'DRAFT'} />
        </div>
      ),
    },
    {
      key: 'operations',
      header: 'Ops & QC Gates',
      render: (row) => (
        <div className="text-xs">
          <span className="font-semibold text-[#1E1F22]">{row.operationCount}</span> ops
          <span className="mx-1 text-[#5C5F66]">•</span>
          <span className="font-semibold text-amber-800">{row.qcOperationCount}</span> QC locked
        </div>
      ),
    },
    {
      key: 'effective',
      header: 'Effective Window',
      render: (row) => <RoutingStatusBadge status={row.effectiveStatus} />,
    },
    {
      key: 'actions',
      header: 'Workspace',
      render: (row) => (
        <Link
          to={ROUTES.routingDetail(row.id)}
          className="inline-flex items-center gap-1 rounded border border-[#E5E2DA] bg-white px-2.5 py-1 text-xs font-semibold text-[#1E1F22] hover:bg-[#FAF9F5]"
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
        title="Manufacturing Routing Plans"
        description="Define versioned operation sequences, machine category eligibility, operator skills, and mandatory QC release gates."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Manufacturing Routing' },
        ]}
        actions={
          canCreate ? (
            <Button
              onClick={() => {
                setSubmitError(null);
                setFormErrors({});
                setCreateOpen(true);
              }}
            >
              <Plus className="mr-1.5 h-4 w-4" />
              New Routing Plan
            </Button>
          ) : undefined
        }
      />

      <Card>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-4">
          <div className="md:col-span-2">
            <Input
              label="Search"
              placeholder="Search routing code, name, or part number..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <Select
            label="Revision Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as RoutingRevisionStatus | '');
              setPage(1);
            }}
            options={STATUS_OPTIONS}
          />
          <Select
            label="Effective Status"
            value={effectiveFilter}
            onChange={(e) => {
              setEffectiveFilter(e.target.value as 'ALL' | 'CURRENT' | 'FUTURE' | 'EXPIRED');
              setPage(1);
            }}
            options={EFFECTIVE_OPTIONS}
          />
        </div>
      </Card>

      {isLoading ? (
        <LoadingState label="Loading manufacturing routing plans..." />
      ) : isError ? (
        <ErrorState
          message={getErrorText(error)}
          onRetry={() => void refetch()}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title="No manufacturing routings found"
          description="Create a routing plan linked to a manufactured part to define ordered shop-floor operations and mandatory QC checkpoints."
          action={
            canCreate ? (
              <Button onClick={() => setCreateOpen(true)}>
                <Plus className="mr-1.5 h-4 w-4" />
                Create First Routing Plan
              </Button>
            ) : undefined
          }
        />
      ) : (
        <Table
          columns={columns}
          data={items}
          rowKey={(row) => row.id}
          pagination={meta}
          onPageChange={(nextPage) => setPage(nextPage)}
        />
      )}

      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Manufacturing Routing Plan"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)} type="button">
              Cancel
            </Button>
            <Button type="submit" form="create-routing-form" disabled={createMutation.isPending}>
              {createMutation.isPending ? 'Creating...' : 'Create Routing Plan'}
            </Button>
          </>
        }
      >
        <form id="create-routing-form" onSubmit={(e) => void handleCreateSubmit(e)} className="space-y-3.5">
          {submitError && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {submitError}
            </div>
          )}

          <Input
            label="Routing Plan Name *"
            value={routingName}
            error={formErrors.routingName}
            onChange={(e) => setRoutingName(e.target.value)}
            placeholder="Flange CNC Machining Process"
            required
          />

          <Input
            label="Routing Code (Optional — auto-numbered RTG if blank)"
            value={routingCode}
            onChange={(e) => setRoutingCode(e.target.value)}
            placeholder="RTG-2026-000001"
          />

          <Select
            label="Manufactured Part *"
            value={partId}
            error={formErrors.partId}
            onChange={(e) => {
              setPartId(e.target.value);
              setBomId('');
            }}
            options={[
              { value: '', label: 'Select part...' },
              ...(lookups?.parts ?? []).map((p) => ({
                value: p.id,
                label: `${p.partNumber} — ${p.partDescription}`,
              })),
            ]}
            required
          />

          <Select
            label="Linked BOM (Optional)"
            value={bomId}
            onChange={(e) => setBomId(e.target.value)}
            options={[
              { value: '', label: 'No linked BOM header' },
              ...matchingBoms.map((b) => ({
                value: b.id,
                label: b.bomNumber,
              })),
            ]}
          />

          <Input
            label="Effective From Date"
            type="date"
            value={effectiveFrom}
            onChange={(e) => setEffectiveFrom(e.target.value)}
          />

          <label className="flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
            <input
              type="checkbox"
              checked={isDefaultForPart}
              onChange={(e) => setIsDefaultForPart(e.target.checked)}
            />
            Set as default manufacturing routing for this part
          </label>

          <div className="flex flex-col gap-1">
            <label className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Manufacturing Notes
            </label>
            <textarea
              rows={2}
              value={instructions}
              onChange={(e) => setInstructions(e.target.value)}
              placeholder="General process or handling notes..."
              className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}
