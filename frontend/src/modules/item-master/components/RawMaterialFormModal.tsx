import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal } from '@/components/ui';
import {
  extractApiErrorMessage,
  useCreateRawMaterial,
  useUpdateRawMaterial,
} from '../hooks/useRawMaterials';
import { rawMaterialFormSchema, type RawMaterialFormValues } from '../schemas/rawMaterial.schema';
import type { RawMaterialRecord } from '../types/itemMaster.types';

export interface RawMaterialFormModalProps {
  open: boolean;
  onClose: () => void;
  rawMaterial?: RawMaterialRecord | null;
  onSaved?: (saved: RawMaterialRecord) => void;
}

export function RawMaterialFormModal({
  open,
  onClose,
  rawMaterial,
  onSaved,
}: RawMaterialFormModalProps) {
  const isEdit = Boolean(rawMaterial);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createMutation = useCreateRawMaterial();
  const updateMutation = useUpdateRawMaterial(rawMaterial?.id ?? '');
  const isPending = createMutation.isPending || updateMutation.isPending;

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors },
  } = useForm<RawMaterialFormValues>({
    resolver: zodResolver(rawMaterialFormSchema),
    defaultValues: {
      materialGrade: rawMaterial?.materialGrade ?? '',
      materialNumber: rawMaterial?.materialNumber ?? '',
      description: rawMaterial?.description ?? '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({
        materialGrade: rawMaterial?.materialGrade ?? '',
        materialNumber: rawMaterial?.materialNumber ?? '',
        description: rawMaterial?.description ?? '',
      });
    }
  }, [open, rawMaterial, reset]);

  const handleClose = () => {
    if (isPending) {
      return;
    }
    setSubmitError(null);
    onClose();
  };

  const onSubmit = async (values: RawMaterialFormValues) => {
    if (isPending) {
      return;
    }

    setSubmitError(null);

    const payload = {
      materialGrade: values.materialGrade.trim(),
      materialNumber: values.materialNumber?.trim() ? values.materialNumber.trim() : null,
      description: values.description?.trim() ? values.description.trim() : null,
    };

    try {
      const saved = isEdit
        ? await updateMutation.mutateAsync(payload)
        : await createMutation.mutateAsync(payload);
      onSaved?.(saved);
      onClose();
    } catch (error) {
      setSubmitError(
        extractApiErrorMessage(
          error,
          isEdit ? 'Failed to update raw material.' : 'Failed to create raw material.',
        ),
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={isEdit ? 'Edit Raw Material' : 'Create Raw Material'}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" form="raw-material-form" isLoading={isPending} disabled={isPending}>
            {isEdit ? 'Save Changes' : 'Create Raw Material'}
          </Button>
        </>
      }
    >
      <form
        id="raw-material-form"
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
          label="Material Grade *"
          placeholder="e.g. EN1A"
          error={errors.materialGrade?.message}
          disabled={isPending}
          {...register('materialGrade')}
        />

        <Input
          label="Material Number"
          placeholder="e.g. 1.0715"
          error={errors.materialNumber?.message}
          disabled={isPending}
          {...register('materialNumber')}
        />

        <div className="space-y-1.5">
          <label
            htmlFor="raw-material-description"
            className="block text-sm font-medium text-[#1E1F22]"
          >
            Description
          </label>
          <textarea
            id="raw-material-description"
            rows={3}
            placeholder="e.g. EN1A, (H9), Bright Bar (BS 970 : 1955) (Cold Drawn)"
            disabled={isPending}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#9CA3AF] focus:border-[#004B57] focus:outline-none focus:ring-1 focus:ring-[#004B57] disabled:bg-gray-50 disabled:text-[#5C5F66]"
            {...register('description')}
          />
          {errors.description?.message && (
            <p className="text-xs text-red-600">{errors.description.message}</p>
          )}
        </div>
      </form>
    </Modal>
  );
}
