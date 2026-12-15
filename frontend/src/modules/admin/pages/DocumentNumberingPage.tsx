import { Edit2, Hash, Plus } from 'lucide-react';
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

  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<DocumentSequenceItem | null>(null);
  const [documentType, setDocumentType] = useState('');
  const [prefix, setPrefix] = useState('');
  const [padding, setPadding] = useState(6);
  const [resetCycle, setResetCycle] = useState<DocumentResetCycle>('CALENDAR_YEAR');
  const [currentPeriod, setCurrentPeriod] = useState(String(new Date().getUTCFullYear()));
  const [nextNumber, setNextNumber] = useState(1);
  const [isActive, setIsActive] = useState(true);
  const [fieldErrors, setFieldErrors] = useState<{
    documentType?: string;
    prefix?: string;
    padding?: string;
    currentPeriod?: string;
    nextNumber?: string;
  }>({});

  const closeModal = () => {
    setModalOpen(false);
    setEditing(null);
    setFieldErrors({});
  };

  const openCreate = () => {
    setEditing(null);
    setDocumentType('');
    setPrefix('');
    setPadding(6);
    setResetCycle('CALENDAR_YEAR');
    setCurrentPeriod(String(new Date().getUTCFullYear()));
    setNextNumber(1);
    setIsActive(true);
    setFieldErrors({});
    setModalOpen(true);
  };

  const openEdit = (item: DocumentSequenceItem) => {
    setEditing(item);
    setDocumentType(item.documentType);
    setPrefix(item.prefix);
    setPadding(item.padding);
    setResetCycle(item.resetCycle);
    setCurrentPeriod(item.currentPeriod);
    setNextNumber(item.nextNumber);
    setIsActive(item.isActive);
    setFieldErrors({});
    setModalOpen(true);
  };

  const validateFields = () => {
    const nextErrors: typeof fieldErrors = {};
    if (!editing && !documentType.trim()) {
      nextErrors.documentType = 'Document type is required';
    }
    if (!prefix.trim()) {
      nextErrors.prefix = 'Prefix is required';
    }
    if (!Number.isInteger(padding) || padding < 1 || padding > 12) {
      nextErrors.padding = 'Zero padding must be between 1 and 12';
    }
    if (!currentPeriod.trim()) {
      nextErrors.currentPeriod = 'Current period is required';
    }
    if (!Number.isInteger(nextNumber) || nextNumber < 1) {
      nextErrors.nextNumber = 'Next sequence number must be at least 1';
    }
    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSave = async () => {
    if (!validateFields()) return;
    const normalizedType = (editing ? editing.documentType : documentType).trim().toUpperCase();
    const normalizedPrefix = prefix.trim().toUpperCase();
    const normalizedPeriod = currentPeriod.trim();
    await upsertMutation.mutateAsync({
      documentType: normalizedType,
      prefix: normalizedPrefix,
      padding,
      resetCycle,
      currentPeriod: normalizedPeriod,
      nextNumber,
      isActive,
    });
    closeModal();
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
        actions={
          <div className="flex flex-wrap items-center gap-2">
            {canManage && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={openCreate}
              >
                Add Sequence
              </Button>
            )}
            <Hash className="h-4 w-4 text-[#5C5F66]" />
          </div>
        }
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
        open={modalOpen}
        onClose={closeModal}
        title={
          editing
            ? `Configure ${editing.documentType.replace(/_/g, ' ')}`
            : 'Add Document Sequence'
        }
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void handleSave();
          }}
          className="space-y-4"
          noValidate
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {!editing && (
              <Input
                label="Document Type *"
                placeholder="e.g. RFQ"
                value={documentType}
                error={fieldErrors.documentType}
                onBlur={() =>
                  setFieldErrors((prev) => ({
                    ...prev,
                    documentType: documentType.trim() ? undefined : 'Document type is required',
                  }))
                }
                onChange={(e) => {
                  const val = e.target.value.toUpperCase().replace(/\s+/g, '_');
                  setDocumentType(val);
                  if (fieldErrors.documentType && val.trim()) {
                    setFieldErrors((prev) => ({ ...prev, documentType: undefined }));
                  }
                }}
              />
            )}
            <Input
              label="Prefix *"
              placeholder="e.g. RFQ"
              value={prefix}
              error={fieldErrors.prefix}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  prefix: prefix.trim() ? undefined : 'Prefix is required',
                }))
              }
              onChange={(e) => {
                const val = e.target.value.toUpperCase();
                setPrefix(val);
                if (fieldErrors.prefix && val.trim()) {
                  setFieldErrors((prev) => ({ ...prev, prefix: undefined }));
                }
              }}
            />
            <Input
              label="Zero Padding (1-12) *"
              type="number"
              min={1}
              max={12}
              value={padding}
              error={fieldErrors.padding}
              onChange={(e) => {
                const val = Number(e.target.value);
                setPadding(val);
                setFieldErrors((prev) => ({
                  ...prev,
                  padding:
                    Number.isInteger(val) && val >= 1 && val <= 12
                      ? undefined
                      : 'Zero padding must be between 1 and 12',
                }));
              }}
            />
            <Select
              label="Reset Cycle *"
              value={resetCycle}
              onChange={(e) => setResetCycle(e.target.value as DocumentResetCycle)}
              options={[
                { value: 'CALENDAR_YEAR', label: 'Calendar Year' },
                { value: 'FINANCIAL_YEAR', label: 'Financial Year' },
                { value: 'NONE', label: 'No Reset (Global)' },
              ]}
            />
            <Input
              label="Current Period *"
              value={currentPeriod}
              error={fieldErrors.currentPeriod}
              onBlur={() =>
                setFieldErrors((prev) => ({
                  ...prev,
                  currentPeriod: currentPeriod.trim() ? undefined : 'Current period is required',
                }))
              }
              onChange={(e) => {
                const val = e.target.value;
                setCurrentPeriod(val);
                if (fieldErrors.currentPeriod && val.trim()) {
                  setFieldErrors((prev) => ({ ...prev, currentPeriod: undefined }));
                }
              }}
            />
            <Input
              label="Next Sequence Number *"
              type="number"
              min={1}
              value={nextNumber}
              error={fieldErrors.nextNumber}
              onChange={(e) => {
                const val = Number(e.target.value);
                setNextNumber(val);
                setFieldErrors((prev) => ({
                  ...prev,
                  nextNumber:
                    Number.isInteger(val) && val >= 1
                      ? undefined
                      : 'Next sequence number must be at least 1',
                }));
              }}
            />
            <Select
              label="Status *"
              value={isActive ? 'true' : 'false'}
              onChange={(e) => setIsActive(e.target.value === 'true')}
              options={[
                { value: 'true', label: 'Active' },
                { value: 'false', label: 'Inactive' },
              ]}
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="outline" onClick={closeModal}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={upsertMutation.isPending}
            >
              Save Configuration
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
