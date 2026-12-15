import { Badge, Card } from '@/components/ui';
import type { ImportPreviewSummary, PreviewRecordStatus } from '../types/itemMaster.types';

export interface ImportSummaryCardsProps {
  summary: ImportPreviewSummary;
}

const STATUS_META: Array<{
  key: keyof ImportPreviewSummary;
  status: PreviewRecordStatus;
  label: string;
  tone: 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info';
}> = [
  { key: 'readyToInsertCount', status: 'READY_TO_INSERT', label: 'Ready to Insert', tone: 'success' },
  { key: 'unchangedCount', status: 'UNCHANGED', label: 'Unchanged', tone: 'neutral' },
  { key: 'updatePendingCount', status: 'UPDATE_PENDING', label: 'Update Pending', tone: 'warning' },
  { key: 'updateApprovedCount', status: 'UPDATE_APPROVED', label: 'Update Approved', tone: 'info' },
  { key: 'keepExistingCount', status: 'KEEP_EXISTING', label: 'Keep Existing', tone: 'neutral' },
  { key: 'reviewCount', status: 'REVIEW', label: 'Needs Review', tone: 'gold' },
  { key: 'errorCount', status: 'ERROR', label: 'Errors', tone: 'danger' },
];

export function ImportSummaryCards({ summary }: ImportSummaryCardsProps) {
  const activeStatuses = STATUS_META.filter((item) => summary[item.key] > 0);

  return (
    <div className="space-y-4">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Raw Materials
          </p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{summary.totalMaterials}</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">Sizes</p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{summary.totalSizes}</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">Suppliers</p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{summary.totalSuppliers}</p>
        </Card>
        <Card>
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">Parts</p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{summary.totalParts}</p>
        </Card>
      </div>

      {activeStatuses.length > 0 && (
        <Card>
          <div className="flex flex-wrap items-center gap-3">
            <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
              Status Breakdown:
            </span>
            {activeStatuses.map((item) => (
              <Badge key={item.status} tone={item.tone}>
                {item.label}: {summary[item.key]}
              </Badge>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
