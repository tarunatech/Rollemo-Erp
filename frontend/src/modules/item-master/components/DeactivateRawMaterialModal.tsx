import { Button, Modal } from '@/components/ui';

export interface DeactivateRawMaterialModalProps {
  open: boolean;
  onClose: () => void;
  onConfirm: () => void;
  materialGrade: string;
  targetActiveState: boolean;
  isPending: boolean;
  errorMessage?: string | null;
}

export function DeactivateRawMaterialModal({
  open,
  onClose,
  onConfirm,
  materialGrade,
  targetActiveState,
  isPending,
  errorMessage,
}: DeactivateRawMaterialModalProps) {
  const isActivating = targetActiveState;

  return (
    <Modal
      open={open}
      onClose={isPending ? () => {} : onClose}
      title={isActivating ? 'Activate Raw Material' : 'Deactivate Raw Material'}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            type="button"
            variant={isActivating ? 'primary' : 'danger'}
            onClick={onConfirm}
            isLoading={isPending}
            disabled={isPending}
          >
            {isActivating ? 'Confirm Activate' : 'Confirm Deactivate'}
          </Button>
        </>
      }
    >
      <div className="space-y-3 text-sm text-[#1E1F22]">
        <p>
          {isActivating
            ? `Are you sure you want to activate raw material "${materialGrade}"?`
            : `Are you sure you want to deactivate raw material "${materialGrade}"? Inactive materials cannot have new sizes, suppliers, or parts associated with them.`}
        </p>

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
