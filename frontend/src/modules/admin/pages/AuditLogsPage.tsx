import { FileSearch, Search } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useAuditLogsQuery } from '@/modules/admin/hooks/useAdmin';
import type { AuditLogItem } from '@/modules/admin/types/admin.types';

export function AuditLogsPage() {
  const [searchParams, setSearchParams] = useSearchParams();
  const page = Number(searchParams.get('page') || '1');
  const moduleFilter = searchParams.get('module') || '';
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput, 300);

  const { data, isLoading, isError, error, refetch } = useAuditLogsQuery({
    page,
    limit: 25,
    module: moduleFilter || undefined,
    search: debouncedSearch || undefined,
  });

  const updateFilter = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    next.set('page', '1');
    setSearchParams(next);
  };

  const columns: TableColumn<AuditLogItem>[] = [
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
      header: 'Action',
      render: (row) => <Badge tone="gold">{row.action}</Badge>,
    },
    {
      key: 'module',
      header: 'Module / Entity',
      render: (row) => (
        <div className="text-xs">
          <div className="font-semibold text-[#1E1F22]">{row.module}</div>
          <div className="text-[#5C5F66]">
            {row.entityType} {row.entityId ? `· ${row.entityId.slice(0, 8)}...` : ''}
          </div>
        </div>
      ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Immutable business audit trail across administration and ERP modules."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'Audit Logs' },
        ]}
      />

      <Card title="Audit Trail" actions={<FileSearch className="h-4 w-4 text-[#5C5F66]" />}>
        <div className="mb-4 grid grid-cols-1 gap-3 md:grid-cols-3">
          <div className="relative md:col-span-2">
            <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              placeholder="Search by actor email, action, or entity..."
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
              { value: 'organization', label: 'Organization' },
              { value: 'users', label: 'Users' },
              { value: 'roles', label: 'Roles' },
              { value: 'employees', label: 'Employees' },
              { value: 'settings', label: 'Settings' },
              { value: 'document_sequences', label: 'Document Sequences' },
            ]}
          />
        </div>

        {isLoading ? (
          <LoadingState label="Loading audit logs..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load audit logs'}
            onRetry={() => void refetch()}
          />
        ) : !data || data.data.length === 0 ? (
          <EmptyState title="No audit logs found" description="No recorded events match your filter." />
        ) : (
          <>
            <Table columns={columns} data={data.data} rowKey={(r) => r.id} />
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
    </div>
  );
}
