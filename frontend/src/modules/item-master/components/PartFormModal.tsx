import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Button, Input, Modal, Select } from '@/components/ui';
import { extractApiErrorMessage, useRawMaterials } from '../hooks/useRawMaterials';
import { useRawMaterialSizes } from '../hooks/useRawMaterialSizes';
import { useCreatePart, useUpdatePart } from '../hooks/useParts';
import { partFormSchema, type PartFormValues } from '../schemas/part.schema';
import type { PartWithMaterialSummary } from '../types/itemMaster.types';

export interface PartFormModalProps {
  open: boolean;
  onClose: () => void;
  part?: PartWithMaterialSummary | null;
}

export function PartFormModal({ open, onClose, part }: PartFormModalProps) {
  const isEdit = Boolean(part);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const createMutation = useCreatePart();
  const updateMutation = useUpdatePart(part?.id ?? '');
  const isPending = createMutation.isPending || updateMutation.isPending;

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<PartFormValues>({
    resolver: zodResolver(partFormSchema),
    defaultValues: {
      serialNumber: part?.serialNumber ?? '',
      partNumber: part?.partNumber ?? '',
      drawingRevision: part?.drawingRevision ?? '',
      drawingRevisionDate: part?.drawingRevisionDate ?? '',
      codeNumber: part?.codeNumber ?? '',
      partDescription: part?.partDescription ?? '',
      rawMaterialId: part?.rawMaterial?.id ?? '',
      rawMaterialSizeId: part?.rawMaterialSize?.id ?? '',
      weightPerPieceKg: part?.weightPerPieceKg ?? '',
    },
  });

  const selectedMaterialId = useWatch({ control, name: 'rawMaterialId' });
  const selectedSizeId = useWatch({ control, name: 'rawMaterialSizeId' });

  const { data: materialsData, isLoading: materialsLoading } = useRawMaterials(
    {
      isActive: 'true',
      limit: 100,
      sortBy: 'materialGrade',
      sortOrder: 'asc',
    },
    open,
  );

  const { data: sizesData, isLoading: sizesLoading } = useRawMaterialSizes(
    selectedMaterialId || undefined,
    {
      isActive: 'true',
      limit: 100,
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    },
    open && Boolean(selectedMaterialId),
  );

  useEffect(() => {
    if (open) {
      reset({
        serialNumber: part?.serialNumber ?? '',
        partNumber: part?.partNumber ?? '',
        drawingRevision: part?.drawingRevision ?? '',
        drawingRevisionDate: part?.drawingRevisionDate ?? '',
        codeNumber: part?.codeNumber ?? '',
        partDescription: part?.partDescription ?? '',
        rawMaterialId: part?.rawMaterial?.id ?? '',
        rawMaterialSizeId: part?.rawMaterialSize?.id ?? '',
        weightPerPieceKg: part?.weightPerPieceKg ?? '',
      });
    }
  }, [open, part, reset]);

  const materialOptions = useMemo(() => {
    const items = materialsData?.data ?? [];
    const options = [
      { value: '', label: materialsLoading ? 'Loading raw materials...' : 'Select raw material' },
      ...items.map((m) => ({
        value: m.id,
        label: m.materialNumber ? `${m.materialGrade} (${m.materialNumber})` : m.materialGrade,
      })),
    ];

    if (part?.rawMaterial && !items.some((m) => m.id === part.rawMaterial.id)) {
      options.push({
        value: part.rawMaterial.id,
        label: `${part.rawMaterial.materialGrade}${part.rawMaterial.isActive ? '' : ' (Inactive)'}`,
      });
    }

    return options;
  }, [materialsData?.data, materialsLoading, part]);

  const sizeOptions = useMemo(() => {
    if (!selectedMaterialId) {
      return [{ value: '', label: 'Select a raw material first' }];
    }

    const items = sizesData?.data ?? [];
    const options = [
      {
        value: '',
        label: sizesLoading
          ? 'Loading sizes...'
          : items.length === 0
            ? 'No active sizes available'
            : 'Select raw material size',
      },
      ...items.map((s) => ({
        value: s.id,
        label: s.sizeLabel,
      })),
    ];

    if (
      part?.rawMaterialSize &&
      part.rawMaterial?.id === selectedMaterialId &&
      !items.some((s) => s.id === part.rawMaterialSize!.id)
    ) {
      options.push({
        value: part.rawMaterialSize.id,
        label: `${part.rawMaterialSize.sizeLabel}${part.rawMaterialSize.isActive ? '' : ' (Inactive)'}`,
      });
    }

    return options;
  }, [selectedMaterialId, sizesData?.data, sizesLoading, part]);

  const handleClose = () => {
    if (isPending) {
      return;
    }
    setSubmitError(null);
    onClose();
  };

  const onSubmit = async (values: PartFormValues) => {
    if (isPending) {
      return;
    }

    setSubmitError(null);

    const payload = {
      serialNumber: values.serialNumber?.trim() ? values.serialNumber.trim() : null,
      partNumber: values.partNumber.trim(),
      drawingRevision: values.drawingRevision?.trim() ? values.drawingRevision.trim() : null,
      drawingRevisionDate: values.drawingRevisionDate?.trim()
        ? values.drawingRevisionDate.trim()
        : null,
      codeNumber: values.codeNumber?.trim() ? values.codeNumber.trim() : null,
      partDescription: values.partDescription.trim(),
      rawMaterialId: values.rawMaterialId,
      rawMaterialSizeId: values.rawMaterialSizeId,
      weightPerPieceKg: values.weightPerPieceKg.trim(),
    };

    try {
      if (isEdit) {
        await updateMutation.mutateAsync(payload);
      } else {
        await createMutation.mutateAsync(payload);
      }
      setSubmitError(null);
      onClose();
    } catch (error) {
      setSubmitError(
        extractApiErrorMessage(
          error,
          isEdit ? 'Failed to update part.' : 'Failed to create part.',
        ),
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={isEdit ? 'Edit Part' : 'Create Part'}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" form="part-form" isLoading={isPending} disabled={isPending}>
            {isEdit ? 'Save Changes' : 'Create Part'}
          </Button>
        </>
      }
    >
      <form id="part-form" onSubmit={handleSubmit(onSubmit)} className="space-y-4" noValidate>
        {submitError && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700"
          >
            {submitError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Input
            label="Part Number *"
            placeholder="e.g. 0043181 or THM0043181"
            error={errors.partNumber?.message}
            disabled={isPending}
            {...register('partNumber')}
          />

          <Input
            label="Serial Number"
            placeholder="e.g. 001"
            error={errors.serialNumber?.message}
            disabled={isPending}
            {...register('serialNumber')}
          />

          <Input
            label="Drawing Revision"
            placeholder="e.g. 02 or REV-A"
            error={errors.drawingRevision?.message}
            disabled={isPending}
            {...register('drawingRevision')}
          />

          <Input
            label="Drawing Revision Date"
            type="date"
            error={errors.drawingRevisionDate?.message}
            disabled={isPending}
            {...register('drawingRevisionDate')}
          />

          <Input
            label="Code Number"
            placeholder="e.g. 0232"
            error={errors.codeNumber?.message}
            disabled={isPending}
            {...register('codeNumber')}
          />

          <Input
            label="Weight per Piece (kg) *"
            type="text"
            inputMode="decimal"
            placeholder="e.g. 0.3560"
            error={errors.weightPerPieceKg?.message}
            disabled={isPending}
            {...register('weightPerPieceKg')}
          />
        </div>

        <Input
          label="Part Description *"
          placeholder="e.g. AEGIS B15 SW MECH INPUT SHAFT"
          error={errors.partDescription?.message}
          disabled={isPending}
          {...register('partDescription')}
        />

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Select
            label="Raw Material *"
            name="rawMaterialId"
            options={materialOptions}
            value={selectedMaterialId ?? ''}
            error={errors.rawMaterialId?.message}
            disabled={isPending || materialsLoading}
            onChange={(e) => {
              setValue('rawMaterialId', e.target.value, { shouldValidate: true });
              setValue('rawMaterialSizeId', '', { shouldValidate: false });
            }}
          />

          <Select
            label="Raw Material Size *"
            name="rawMaterialSizeId"
            options={sizeOptions}
            value={selectedSizeId ?? ''}
            error={errors.rawMaterialSizeId?.message}
            disabled={isPending || !selectedMaterialId || sizesLoading}
            onChange={(e) => {
              setValue('rawMaterialSizeId', e.target.value, { shouldValidate: true });
            }}
          />
        </div>
      </form>
    </Modal>
  );
}
