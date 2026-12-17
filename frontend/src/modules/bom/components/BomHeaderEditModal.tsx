import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Modal } from '@/components/ui';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useUpdateBomHeader } from '../hooks/useBoms';
import { updateBomHeaderSchema, type UpdateBomHeaderFormValues } from '../schemas/bom.schema';

interface BomHeaderEditModalProps {
  open: boolean;
  onClose: () => void;
  bomId: string;
  bomNumber: string;
  currentDescription: string | null;
}

export function BomHeaderEditModal({
  open,
  onClose,
  bomId,
  bomNumber,
  currentDescription,
}: BomHeaderEditModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const updateMutation = useUpdateBomHeader(bomId);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<UpdateBomHeaderFormValues>({
    resolver: zodResolver(updateBomHeaderSchema),
    defaultValues: {
      description: currentDescription ?? '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({ description: currentDescription ?? '' });
    }
  }, [open, currentDescription, reset]);

  const handleClose = () => {
    setServerError(null);
    onClose();
  };

  const onSubmit = async (values: UpdateBomHeaderFormValues) => {
    setServerError(null);
    try {
      await updateMutation.mutateAsync({
        description: values.description.trim() || null,
      });
      onClose();
    } catch (error) {
      setServerError(extractApiErrorMessage(error, 'Failed to update BOM description.'));
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={`Edit BOM ${bomNumber}`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="bom-header-edit-form"
            isLoading={isSubmitting || updateMutation.isPending}
          >
            Save Changes
          </Button>
        </>
      }
    >
      <form
        id="bom-header-edit-form"
        onSubmit={(e) => {
          void handleSubmit(onSubmit)(e);
        }}
        className="space-y-4"
      >
        {serverError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {serverError}
          </div>
        )}

        <div>
          <label
            htmlFor="bom-description"
            className="mb-1 block text-xs font-semibold text-[#1E1F22]"
          >
            Description
          </label>
          <textarea
            id="bom-description"
            rows={4}
            {...register('description')}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#004B57] focus:outline-none"
            placeholder="Optional BOM description or engineering notes"
          />
          {errors.description?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.description.message}</p>
          )}
        </div>
      </form>
    </Modal>
  );
}
