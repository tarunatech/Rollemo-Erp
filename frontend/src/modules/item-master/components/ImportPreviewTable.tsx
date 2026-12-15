import { useMemo, useState } from 'react';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Select, Table, type TableColumn } from '@/components/ui';
import { useImportPreviewSlice } from '../hooks/useItemMasterImport';
import type {
  AnyPreviewItem,
  ImportPreviewSection,
  ImportPreviewSummary,
  PreviewDecisionValue,
  PreviewMaterialItem,
  PreviewPartItem,
  PreviewRecordStatus,
  PreviewSizeItem,
  PreviewSupplierItem,
} from '../types/itemMaster.types';
import { ImportDiffCell } from './ImportDiffCell';

const DEFAULT_PAGE_SIZE = 25;

const STATUS_BADGE_MAP: Record<
  PreviewRecordStatus,
  { label: string; tone: 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info' }
> = {
  READY_TO_INSERT: { label: 'Ready to Insert', tone: 'success' },
  UNCHANGED: { label: 'Unchanged', tone: 'neutral' },
  UPDATE_PENDING: { label: 'Update Pending', tone: 'warning' },
  UPDATE_APPROVED: { label: 'Update Approved', tone: 'info' },
  KEEP_EXISTING: { label: 'Keep Existing', tone: 'neutral' },
  REVIEW: { label: 'Needs Review', tone: 'gold' },
  ERROR: { label: 'Error', tone: 'danger' },
};

const STATUS_FILTER_OPTIONS = [
  { value: '', label: 'All Statuses (Page)' },
  { value: 'READY_TO_INSERT', label: 'Ready to Insert' },
  { value: 'UNCHANGED', label: 'Unchanged' },
  { value: 'UPDATE_PENDING', label: 'Update Pending' },
  { value: 'UPDATE_APPROVED', label: 'Update Approved' },
  { value: 'KEEP_EXISTING', label: 'Keep Existing' },
  { value: 'REVIEW', label: 'Needs Review' },
  { value: 'ERROR', label: 'Error' },
] as const;

function getRecordIdentifier(section: ImportPreviewSection, item: AnyPreviewItem): string {
  switch (section) {
    case 'materials':
      return (item as PreviewMaterialItem).materialGrade;
    case 'sizes': {
      const size = item as PreviewSizeItem;
      return `${size.materialGrade} / ${size.sizeLabel}`;
    }
    case 'suppliers': {
      const sup = item as PreviewSupplierItem;
      return `${sup.materialGrade} — ${sup.extractedName}`;
    }
    case 'parts': {
      const part = item as PreviewPartItem;
      return `${part.partNumber} (${part.partDescription})`;
    }
  }
}

export interface ImportPreviewTableProps {
  previewToken: string;
  summary: ImportPreviewSummary;
  onDecision: (recordKey: string, decision: PreviewDecisionValue) => void;
  pendingDecisionKey: string | null;
}

export function ImportPreviewTable({
  previewToken,
  summary,
  onDecision,
  pendingDecisionKey,
}: ImportPreviewTableProps) {
  const [section, setSection] = useState<ImportPreviewSection>('materials');
  const [pageBySection, setPageBySection] = useState<Record<ImportPreviewSection, number>>({
    materials: 1,
    sizes: 1,
    suppliers: 1,
    parts: 1,
  });
  const [statusFilter, setStatusFilter] = useState<string>('');

  const currentPage = pageBySection[section];

  const { data, isLoading, isError, refetch } = useImportPreviewSlice(previewToken, {
    section,
    page: currentPage,
    limit: DEFAULT_PAGE_SIZE,
  });

  const filteredItems = useMemo(() => {
    const items = data?.data ?? [];
    if (!statusFilter) {
      return items;
    }
    return items.filter((item) => item.status === statusFilter);
  }, [data?.data, statusFilter]);

  const columns: TableColumn<AnyPreviewItem>[] = useMemo(
    () => [
      {
        key: 'excelRow',
        header: 'Row',
        render: (row) => (
          <span className="font-mono text-xs text-[#5C5F66]">#{row.excelRow}</span>
        ),
      },
      {
        key: 'identifier',
        header: 'Record Identifier',
        render: (row) => (
          <div className="space-y-0.5">
            <div className="text-sm font-medium text-[#1E1F22]">
              {getRecordIdentifier(section, row)}
            </div>
            <div className="font-mono text-[11px] text-[#5C5F66]">{row.recordKey}</div>
          </div>
        ),
      },
      {
        key: 'comparison',
        header: 'Details / Diff',
        render: (row) => <ImportDiffCell item={row} />,
      },
      {
        key: 'status',
        header: 'Status',
        render: (row) => {
          const meta = STATUS_BADGE_MAP[row.status];
          return <Badge tone={meta.tone}>{meta.label}</Badge>;
        },
      },
      {
        key: 'actions',
        header: 'Decision',
        className: 'text-right',
        render: (row) => {
          const supportsDecision =
            row.status === 'UPDATE_PENDING' ||
            row.status === 'UPDATE_APPROVED' ||
            row.status === 'KEEP_EXISTING';

          if (!supportsDecision) {
            return <span className="text-xs text-[#5C5F66]">—</span>;
          }

          const isRowPending = pendingDecisionKey === row.recordKey;
          const isAnyPending = pendingDecisionKey !== null;

          return (
            <div className="flex items-center justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant={row.status === 'UPDATE_APPROVED' ? 'primary' : 'secondary'}
                disabled={isAnyPending || row.status === 'UPDATE_APPROVED'}
                isLoading={isRowPending}
                onClick={() => onDecision(row.recordKey, 'UPDATE')}
              >
                Update
              </Button>
              <Button
                type="button"
                size="sm"
                variant={row.status === 'KEEP_EXISTING' ? 'primary' : 'secondary'}
                disabled={isAnyPending || row.status === 'KEEP_EXISTING'}
                onClick={() => onDecision(row.recordKey, 'KEEP_EXISTING')}
              >
                Keep Existing
              </Button>
            </div>
          );
        },
      },
    ],
    [section, onDecision, pendingDecisionKey],
  );

  const tabs: Array<{ id: ImportPreviewSection; label: string }> = [
    { id: 'materials', label: `Raw Materials (${summary.totalMaterials})` },
    { id: 'sizes', label: `Sizes (${summary.totalSizes})` },
    { id: 'suppliers', label: `Suppliers (${summary.totalSuppliers})` },
    { id: 'parts', label: `Parts (${summary.totalParts})` },
  ];

  return (
    <Card>
      <div className="mb-4 flex flex-col gap-3 border-b border-[#E5E2DA] pb-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap gap-2" role="tablist">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={section === tab.id}
              onClick={() => {
                setSection(tab.id);
                setStatusFilter('');
              }}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                section === tab.id
                  ? 'bg-[#004B57] text-white'
                  : 'text-[#5C5F66] hover:bg-[#F7F6F2] hover:text-[#1E1F22]'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="w-full sm:w-52">
          <Select
            aria-label="Filter preview rows by status"
            options={STATUS_FILTER_OPTIONS}
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          />
        </div>
      </div>

      {isLoading ? (
        <LoadingState label="Loading preview section..." />
      ) : isError ? (
        <ErrorState
          message="Failed to load preview records. The preview token may have expired."
          onRetry={() => {
            void refetch();
          }}
        />
      ) : filteredItems.length === 0 ? (
        <EmptyState
          title="No preview records found"
          description={
            statusFilter
              ? 'No records on this page match the selected status filter.'
              : 'This section has no records.'
          }
        />
      ) : (
        <Table
          columns={columns}
          data={filteredItems}
          rowKey={(row) => row.recordKey}
          pagination={data?.meta}
          onPageChange={(nextPage) =>
            setPageBySection((prev) => ({
              ...prev,
              [section]: nextPage,
            }))
          }
          emptyMessage="No preview records found."
        />
      )}
    </Card>
  );
}
