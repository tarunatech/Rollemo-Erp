import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal } from '@/components/ui';
import { extractApiErrorMessage } from '../hooks/useRawMaterials';
import {
  useCreateRawMaterialSizes,
  useUpdateRawMaterialSize,
} from '../hooks/useRawMaterialSizes';
import {
  rawMaterialSizeFormSchema,
  type RawMaterialSizeFormValues,
} from '../schemas/rawMaterialSize.schema';
import type { RawMaterialSizeRecord } from '../types/itemMaster.types';

export interface RawMaterialSizeFormModalProps {
  open: boolean;
  onClose: () => void;
  rawMaterialId: string;
  size?: RawMaterialSizeRecord | null;
}

export function RawMaterialSizeFormModal({
  open,
  onClose,
  rawMaterialId,
  size,
}: RawMaterialSizeFormModalProps) {
  const isEdit = Boolean(size);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createMutation = useCreateRawMaterialSizes(rawMaterialId);
  const updateMutation = useUpdateRawMaterialSize(rawMaterialId);
  const isPending = createMutation.isPending || updateMutation.isPending;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RawMaterialSizeFormValues>({
    resolver: zodResolver(rawMaterialSizeFormSchema),
    defaultValues: {
      sizeLabel: size?.sizeLabel ?? '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        sizeLabel: size?.sizeLabel ?? '',
      });
    }
  }, [open, size, reset]);

  const handleClose = () => {
    if (isPending) {
      return;
    }
    setSubmitError(null);
    onClose();
  };

  const onSubmit = async (values: RawMaterialSizeFormValues) => {
    if (isPending) {
      return;
    }

    setSubmitError(null);
    const trimmedLabel = values.sizeLabel.trim();

    try {
      if (isEdit && size) {
        await updateMutation.mutateAsync({
          sizeId: size.id,
          payload: { sizeLabel: trimmedLabel },
        });
      } else {
        await createMutation.mutateAsync({
          sizes: [{ sizeLabel: trimmedLabel }],
        });
      }
      setSubmitError(null);
      onClose();
    } catch (error) {
      setSubmitError(
        extractApiErrorMessage(
          error,
          isEdit ? 'Failed to update raw material size.' : 'Failed to add raw material size.',
        ),
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={isEdit ? 'Edit Raw Material Size' : 'Add Raw Material Size'}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" form="raw-material-size-form" isLoading={isPending} disabled={isPending}>
            {isEdit ? 'Save Changes' : 'Add Size'}
          </Button>
        </>
      }
    >
      <form
        id="raw-material-size-form"
        onSubmit={handleSubmit(onSubmit)}
        className="space-y-4"
        noValidate
      >
        {submitError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {submitError}
          </div>
        )}

        <Input
          label="Size Label *"
          placeholder="e.g. Ø10.00 or 25"
          error={errors.sizeLabel?.message}
          disabled={isPending}
          {...register('sizeLabel')}
        />
        <p className="text-xs text-[#5C5F66]">
          Formatting such as Ø symbols and trailing zeroes (e.g. Ø10.00) is preserved as entered.
        </p>
      </form>
    </Modal>
  );
}
