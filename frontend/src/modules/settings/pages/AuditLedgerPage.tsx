import { Eye, FileSearch, Lock, Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import {
  Badge,
  Button,
  Card,
  Input,
  Modal,
  Select,
  Table,
  type TableColumn,
} from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuditLogsQuery } from '@/modules/admin/hooks/useAdmin';
import type {
  AuditEventCategory,
  AuditEventOutcome,
  AuditEventSource,
  AuditLedgerItem,
} from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { SettingsSubNav } from '../components/SettingsSubNav';

export function AuditLedgerPage() {
  const user = useAuthStore((s) => s.user);
  const canViewSensitive = hasAnyPermission(user, [
    'settings.audit_sensitive.read',
    'settings.security_events.read',
  ]);

  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || '1');
  const moduleFilter = searchParams.get('module') || '';
  const eventSource = (searchParams.get('eventSource') || 'ALL') as 'ALL' | AuditEventSource;
  const eventCategory = (searchParams.get('eventCategory') || 'ALL') as 'ALL' | AuditEventCategory;
  const outcome = (searchParams.get('outcome') || 'ALL') as 'ALL' | AuditEventOutcome;
  const fromDate = searchParams.get('fromDate') || '';
  const toDate = searchParams.get('toDate') || '';

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [selectedEntry, setSelectedEntry] = useState<AuditLedgerItem | null>(null);
  const debouncedSearch = useDebounce(searchInput, 300);

  const invalidDateRange = Boolean(fromDate && toDate && fromDate > toDate);

  const { data, isLoading, isError, error, refetch } = useAuditLogsQuery({
    page,
    limit: 25,
    module: moduleFilter || undefined,
    eventSource,
    eventCategory,
    outcome,
    fromDate: fromDate && !invalidDateRange ? new Date(`${fromDate}T00:00:00.000Z`).toISOString() : undefined,
    toDate: toDate && !invalidDateRange ? new Date(`${toDate}T23:59:59.999Z`).toISOString() : undefined,
    search: debouncedSearch || undefined,
  });

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value && value !== 'ALL') next.set(key, value);
    else next.delete(key);
    next.set('page', '1');
    setSearchParams(next);
  };

  const columns: TableColumn<AuditLedgerItem>[] = [
    {
      key: 'timestamp',
      header: 'Timestamp',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {new Date(row.createdAt).toLocaleString()}
        </span>
      ),
    },
    {
      key: 'actor',
      header: 'Actor',
      render: (row) => (
        <span className="text-xs font-medium text-[#1E1F22]">
          {row.actorEmail || row.actorUserId || 'System'}
        </span>
      ),
    },
    {
      key: 'action',
      header: 'Action & Source',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone={row.eventSource === 'SECURITY_EVENT' ? 'danger' : 'gold'}>
            {row.action}
          </Badge>
          {row.outcome && row.outcome !== 'SUCCESS' && (
            <Badge tone="danger">{row.outcome}</Badge>
          )}
          {row.isSensitiveRedacted && (
            <Badge tone="neutral">
              <Lock className="mr-1 inline h-3 w-3" />
              Redacted
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'module',
      header: 'Module / Entity',
      render: (row) => (
        <div className="text-xs">
          <div className="font-semibold text-[#1E1F22]">
            {row.module} {row.eventCategory ? `· ${row.eventCategory}` : ''}
          </div>
          <div className="text-[#5C5F66]">
            {row.entityType} {row.entityId ? `· ${row.entityId}` : ''}
          </div>
        </div>
      ),
    },
    {
      key: 'inspect',
      header: 'Details',
      render: (row) => (
        <Button
          variant="outline"
          size="sm"
          leftIcon={<Eye className="h-3.5 w-3.5" />}
          onClick={() => setSelectedEntry(row)}
        >
          Inspect
        </Button>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit & Security Ledger"
        description="Append-only immutable audit trail covering ERP transactions, RBAC governance, and authentication security events."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'System Settings', to: ROUTES.SETTINGS },
          { label: 'Audit Ledger' },
        ]}
      />

      <SettingsSubNav />

      <Card
        title="Unified Ledger Trail"
        actions={<FileSearch className="h-4 w-4 text-[#5C5F66]" />}
      >
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-6">
          <div className="relative lg:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              placeholder="Search actor email, action, module, or entity ID..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
          </div>

          <Select
            aria-label="Filter by module"
            value={moduleFilter}
            onChange={(e) => updateFilter('module', e.target.value)}
            options={[
              { value: '', label: 'All Modules' },
              { value: 'settings', label: 'Settings' },
              { value: 'organization', label: 'Organization' },
              { value: 'users', label: 'Users' },
              { value: 'roles', label: 'Roles & RBAC' },
              { value: 'document_sequences', label: 'Document Sequences' },
              { value: 'machines', label: 'Machines' },
              { value: 'people', label: 'People' },
              { value: 'sales_orders', label: 'Sales Orders' },
              ...(canViewSensitive ? [{ value: 'security', label: 'Auth & Security' }] : []),
            ]}
          />

          <Select
            aria-label="Filter by event category"
            value={eventCategory}
            onChange={(e) => updateFilter('eventCategory', e.target.value)}
            options={[
              { value: 'ALL', label: 'All Categories' },
              { value: 'SYSTEM', label: 'System Config' },
              { value: 'RBAC', label: 'RBAC' },
              { value: 'USER', label: 'User Lifecycle' },
              { value: 'BUSINESS', label: 'Business Modules' },
              ...(canViewSensitive ? [{ value: 'SECURITY', label: 'Security Events' }] : []),
            ]}
          />

          <Select
            aria-label="Filter by outcome"
            value={outcome}
            onChange={(e) => updateFilter('outcome', e.target.value)}
            options={[
              { value: 'ALL', label: 'All Outcomes' },
              { value: 'SUCCESS', label: 'Success' },
              { value: 'FAILURE', label: 'Failure' },
              { value: 'DENIED', label: 'Denied' },
            ]}
          />

          {canViewSensitive && (
            <Select
              aria-label="Filter by event source"
              value={eventSource}
              onChange={(e) => updateFilter('eventSource', e.target.value)}
              options={[
                { value: 'ALL', label: 'All Sources' },
                { value: 'AUDIT_LOG', label: 'Audit Logs Only' },
                { value: 'SECURITY_EVENT', label: 'Security Events Only' },
              ]}
            />
          )}
        </div>

        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Input
            label="From Date"
            type="date"
            value={fromDate}
            onChange={(e) => updateFilter('fromDate', e.target.value)}
          />
          <Input
            label="To Date"
            type="date"
            value={toDate}
            onChange={(e) => updateFilter('toDate', e.target.value)}
          />
        </div>

        {invalidDateRange ? (
          <ErrorState message="From Date cannot be later than To Date." />
        ) : isLoading ? (
          <LoadingState label="Loading audit ledger..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load audit ledger'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState
            title="No audit logs found"
            description="No recorded events match your filter."
          />
        ) : (
          <>
            <Table columns={columns} data={data.data} rowKey={(r) => `${r.eventSource ?? 'AL'}-${r.id}`} />
            {data.meta && data.meta.totalPages > 1 && (
              <div className="mt-4 flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {data.meta.page} of {data.meta.totalPages} ({data.meta.total} total)
                </span>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page <= 1}
                    onClick={() => updateFilter('page', String(page - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    disabled={page >= data.meta.totalPages}
                    onClick={() => updateFilter('page', String(page + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </Card>

      <Modal
        open={Boolean(selectedEntry)}
        onClose={() => setSelectedEntry(null)}
        title="Audit Event Snapshot"
      >
        {selectedEntry && (
          <div className="space-y-4 text-xs">
            <div className="grid grid-cols-2 gap-3 rounded-md bg-[#FAF9F5] p-3">
              <div>
                <div className="text-[#5C5F66]">Action</div>
                <div className="font-semibold text-[#1E1F22]">{selectedEntry.action}</div>
              </div>
              <div>
                <div className="text-[#5C5F66]">Outcome / Source</div>
                <div className="font-semibold text-[#1E1F22]">
                  {selectedEntry.outcome ?? 'SUCCESS'} · {selectedEntry.eventSource ?? 'AUDIT_LOG'}
                </div>
              </div>
              <div>
                <div className="text-[#5C5F66]">Actor</div>
                <div className="font-semibold text-[#1E1F22]">
                  {selectedEntry.actorEmail || selectedEntry.actorUserId || 'System'}
                </div>
              </div>
              <div>
                <div className="text-[#5C5F66]">Client IP</div>
                <div className="font-mono text-[#1E1F22]">{selectedEntry.ipAddress || '—'}</div>
              </div>
            </div>

            {selectedEntry.previousValues && (
              <div>
                <div className="mb-1 font-semibold text-[#1E1F22]">Previous Values</div>
                <pre className="max-h-40 overflow-auto rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-2 font-mono text-[11px]">
                  {JSON.stringify(selectedEntry.previousValues, null, 2)}
                </pre>
              </div>
            )}

            {selectedEntry.updatedValues && (
              <div>
                <div className="mb-1 font-semibold text-[#1E1F22]">Updated Values</div>
                <pre className="max-h-40 overflow-auto rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-2 font-mono text-[11px]">
                  {JSON.stringify(selectedEntry.updatedValues, null, 2)}
                </pre>
              </div>
            )}

            <div>
              <div className="mb-1 font-semibold text-[#1E1F22]">Metadata</div>
              <pre className="max-h-40 overflow-auto rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-2 font-mono text-[11px]">
                {JSON.stringify(selectedEntry.metadata ?? {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}
