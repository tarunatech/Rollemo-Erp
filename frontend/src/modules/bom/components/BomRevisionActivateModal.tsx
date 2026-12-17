import { Button, Modal } from '@/components/ui';

interface BomRevisionActivateModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  bomNumber: string;
  revisionNumber: number;
  isPending: boolean;
  errorMessage?: string | null;
}

export function BomRevisionActivateModal({
  open,
  onClose,
  onConfirm,
  bomNumber,
  revisionNumber,
  isPending,
  errorMessage,
}: BomRevisionActivateModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Activate ${bomNumber} Rev ${revisionNumber}`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button type="button" variant="primary" isLoading={isPending} onClick={onConfirm}>
            Activate Revision
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-[#1E1F22]">
        <p>
          Activating <strong>Revision {revisionNumber}</strong> will mark it as{' '}
          <strong>ACTIVE</strong>, supersede any previously active revision, and lock this
          revision as read-only.
        </p>
        {errorMessage && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {errorMessage}
          </div>
        )}
      </div>
    </Modal>
  );
}
