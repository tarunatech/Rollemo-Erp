import { Button, Modal } from '@/components/ui';
import type { ImportPreviewSummary } from '../types/itemMaster.types';

export interface ImportConfirmationDialogProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  summary: ImportPreviewSummary;
  isPending: boolean;
  errorMessage?: string | null;
}

export function ImportConfirmationDialog({
  open,
  onClose,
  onConfirm,
  summary,
  isPending,
  errorMessage,
}: ImportConfirmationDialogProps) {
  return (
    <Modal
      open={open}
      onClose={isPending ? () => {} : onClose}
      title="Confirm Item Master Import"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="primary"
            onClick={onConfirm}
            isLoading={isPending}
            disabled={isPending}
          >
            Confirm &amp; Commit Import
          </Button>
        </>
      }
    >
      <div className="space-y-4 text-sm text-[#1E1F22]">
        <p>
          Review the final import summary below before committing changes to the database. Records
          marked <strong>Update Pending</strong> are treated as Keep Existing unless explicitly
          approved.
        </p>

        <dl className="grid grid-cols-2 gap-3 rounded-md border border-[#E5E2DA] bg-[#F7F6F2]/70 p-3 text-xs">
          <div>
            <dt className="text-[#5C5F66]">New Records to Insert</dt>
            <dd className="text-base font-bold text-emerald-700">
              {summary.readyToInsertCount}
            </dd>
          </div>
          <div>
            <dt className="text-[#5C5F66]">Approved for Update</dt>
            <dd className="text-base font-bold text-blue-700">
              {summary.updateApprovedCount}
            </dd>
          </div>
          <div>
            <dt className="text-[#5C5F66]">Unchanged (Skipped)</dt>
            <dd className="text-base font-bold text-[#1E1F22]">{summary.unchangedCount}</dd>
          </div>
          <div>
            <dt className="text-[#5C5F66]">Keep Existing</dt>
            <dd className="text-base font-bold text-[#1E1F22]">
              {summary.keepExistingCount + summary.updatePendingCount}
            </dd>
          </div>
          <div>
            <dt className="text-[#5C5F66]">Requires Review (Excluded)</dt>
            <dd className="text-base font-bold text-amber-700">{summary.reviewCount}</dd>
          </div>
          <div>
            <dt className="text-[#5C5F66]">Errors (Excluded)</dt>
            <dd className="text-base font-bold text-red-700">{summary.errorCount}</dd>
          </div>
        </dl>

        {errorMessage && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {errorMessage}
          </div>
        )}
      </div>
    </Modal>
  );
}
