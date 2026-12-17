import { Button, Modal } from '@/components/ui';

interface BomStatusConfirmModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  bomNumber: string;
  targetActiveState: boolean;
  isPending: boolean;
  errorMessage?: string | null;
}

export function BomStatusConfirmModal({
  open,
  onClose,
  onConfirm,
  bomNumber,
  targetActiveState,
  isPending,
  errorMessage,
}: BomStatusConfirmModalProps) {
  return (
    <Modal
      open={open}
      onClose={onClose}
      title={targetActiveState ? `Reactivate ${bomNumber}` : `Deactivate ${bomNumber}`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={targetActiveState ? 'primary' : 'danger'}
            isLoading={isPending}
            onClick={onConfirm}
          >
            {targetActiveState ? 'Reactivate BOM' : 'Deactivate BOM'}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-[#1E1F22]">
        <p>
          {targetActiveState
            ? `Are you sure you want to reactivate BOM "${bomNumber}"?`
            : `Are you sure you want to deactivate BOM "${bomNumber}"? Deactivation is blocked if its parent part is referenced by an ACTIVE parent BOM.`}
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
