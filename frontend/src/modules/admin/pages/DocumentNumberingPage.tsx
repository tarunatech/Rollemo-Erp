import { Edit2, Hash } from 'lucide-react';
import { useState } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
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
import {
  useDocumentSequencesQuery,
  useUpsertDocumentSequenceMutation,
} from '@/modules/admin/hooks/useAdmin';
import type { DocumentResetCycle, DocumentSequenceItem } from '@/modules/admin/types/admin.types';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

function previewFormat(item: DocumentSequenceItem): string {
  const padded = String(item.nextNumber).padStart(item.padding, '0');
  if (item.resetCycle === 'NONE' || item.currentPeriod === 'GLOBAL') {
    return `${item.prefix}-${padded}`;
  }
  return `${item.prefix}-${item.currentPeriod}-${padded}`;
}

export function DocumentNumberingPage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasAnyPermission(user, [
    'admin.document_sequences.manage',
    'admin.settings.manage',
    'settings.system.update',
  ]);

  const { data, isLoading, isError, error, refetch } = useDocumentSequencesQuery();
  const upsertMutation = useUpsertDocumentSequenceMutation();

  const [editing, setEditing] = useState<DocumentSequenceItem | null>(null);
  const [prefix, setPrefix] = useState('');
  const [padding, setPadding] = useState(6);
  const [resetCycle, setResetCycle] = useState<DocumentResetCycle>('CALENDAR_YEAR');
  const [currentPeriod, setCurrentPeriod] = useState('2026');
  const [nextNumber, setNextNumber] = useState(1);
  const [isActive, setIsActive] = useState(true);

  const openEdit = (item: DocumentSequenceItem) => {
    setEditing(item);
    setPrefix(item.prefix);
    setPadding(item.padding);
    setResetCycle(item.resetCycle);
    setCurrentPeriod(item.currentPeriod);
    setNextNumber(item.nextNumber);
    setIsActive(item.isActive);
  };

  const handleSave = async () => {
    if (!editing) return;
    await upsertMutation.mutateAsync({
      documentType: editing.documentType,
      prefix,
      padding,
      resetCycle,
      currentPeriod,
      nextNumber,
      isActive,
    });
    setEditing(null);
  };

  const columns: TableColumn<DocumentSequenceItem>[] = [
    {
      key: 'documentType',
      header: 'Document Type',
      render: (row) => (
        <span className="font-semibold text-[#1E1F22]">{row.documentType.replace(/_/g, ' ')}</span>
      ),
    },
    {
      key: 'preview',
      header: 'Next Number Preview',
      render: (row) => (
        <span className="rounded bg-[#FAF9F5] px-2 py-0.5 font-mono text-xs font-semibold text-[#1E1F22]">
          {previewFormat(row)}
        </span>
      ),
    },
    {
      key: 'resetCycle',
      header: 'Reset Cycle',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {row.resetCycle.replace(/_/g, ' ')} ({row.currentPeriod})
        </span>
      ),
    },
    {
      key: 'isActive',
      header: 'Status',
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'danger'}>
          {row.isActive ? 'Active' : 'Inactive'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: '',
      className: 'text-right',
      render: (row) =>
        canManage && (
          <Button
            variant="outline"
            size="sm"
            leftIcon={<Edit2 className="h-3.5 w-3.5" />}
            onClick={() => openEdit(row)}
          >
            Configure
          </Button>
        ),
    },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title="Document Numbering Configuration"
        description="Transaction-safe document sequence formats for future ERP modules."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'Document Numbering' },
        ]}
      />

      <Card
        title="Configured Sequences"
        actions={<Hash className="h-4 w-4 text-[#5C5F66]" />}
      >
        {isLoading ? (
          <LoadingState label="Loading document sequences..." />
        ) : isError ? (
          <ErrorState
            message={error instanceof Error ? error.message : 'Failed to load sequences'}
            onRetry={() => void refetch()}
          />
        ) : (
          <Table columns={columns} data={data ?? []} rowKey={(r) => r.id} />
        )}
      </Card>

      <Modal
        open={Boolean(editing)}
        onClose={() => setEditing(null)}
        title={`Configure ${editing?.documentType.replace(/_/g, ' ') ?? ''}`}
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Prefix"
              value={prefix}
              onChange={(e) => setPrefix(e.target.value.toUpperCase())}
            />
            <Input
              label="Zero Padding (1-12)"
              type="number"
              min={1}
              max={12}
              value={padding}
              onChange={(e) => setPadding(Number(e.target.value))}
            />
            <Select
              label="Reset Cycle"
              value={resetCycle}
              onChange={(e) => setResetCycle(e.target.value as DocumentResetCycle)}
              options={[
                { value: 'CALENDAR_YEAR', label: 'Calendar Year' },
                { value: 'FINANCIAL_YEAR', label: 'Financial Year' },
                { value: 'NONE', label: 'No Reset (Global)' },
              ]}
            />
            <Input
              label="Current Period"
              value={currentPeriod}
              onChange={(e) => setCurrentPeriod(e.target.value)}
            />
            <Input
              label="Next Sequence Number"
              type="number"
              min={1}
              value={nextNumber}
              onChange={(e) => setNextNumber(Number(e.target.value))}
            />
            <Select
              label="Status"
              value={isActive ? 'true' : 'false'}
              onChange={(e) => setIsActive(e.target.value === 'true')}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="outline" onClick={() => setEditing(null)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={upsertMutation.isPending}
              onClick={() => void handleSave()}
            >
              Save Configuration
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
