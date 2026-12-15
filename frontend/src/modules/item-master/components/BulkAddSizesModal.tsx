import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Trash2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useFieldArray, useForm } from 'react-hook-form';
import { Button, Input, Modal } from '@/components/ui';
import { extractApiErrorMessage } from '../hooks/useRawMaterials';
import {
  extractSizeApiDuplicates,
  useCreateRawMaterialSizes,
} from '../hooks/useRawMaterialSizes';
import {
  bulkRawMaterialSizesFormSchema,
  type BulkRawMaterialSizesFormValues,
} from '../schemas/rawMaterialSize.schema';

const MAX_BULK_SIZES = 100;

export interface BulkAddSizesModalProps {
  open: boolean;
  onClose: () => void;
  rawMaterialId: string;
}

export function BulkAddSizesModal({
  open,
  onClose,
  rawMaterialId,
}: BulkAddSizesModalProps) {
  const [submitError, setSubmitError] = useState<string | null>(null);
  const createMutation = useCreateRawMaterialSizes(rawMaterialId);
  const isPending = createMutation.isPending;

  const {
    control,
    register,
    handleSubmit,
    reset,
    setError,
    formState: { errors },
  } = useForm<BulkRawMaterialSizesFormValues>({
    resolver: zodResolver(bulkRawMaterialSizesFormSchema),
    defaultValues: {
      sizes: [{ sizeLabel: '' }, { sizeLabel: '' }],
    },
  });

  const { fields, append, remove } = useFieldArray({
    control,
    name: 'sizes',
  });

  useEffect(() => {
    if (open) {
      reset({
        sizes: [{ sizeLabel: '' }, { sizeLabel: '' }],
      });
    }
  }, [open, reset]);

  const handleClose = () => {
    if (isPending) {
      return;
    }
    setSubmitError(null);
    onClose();
  };

  const onSubmit = async (values: BulkRawMaterialSizesFormValues) => {
    if (isPending) {
      return;
    }

    setSubmitError(null);

    try {
      await createMutation.mutateAsync({
        sizes: values.sizes.map((s) => ({ sizeLabel: s.sizeLabel.trim() })),
      });
      setSubmitError(null);
      onClose();
    } catch (error) {
      const message = extractApiErrorMessage(error, 'Failed to add raw material sizes.');
      setSubmitError(message);

      const duplicates = extractSizeApiDuplicates(error);
      for (const dup of duplicates) {
        if (typeof dup.index === 'number') {
          setError(`sizes.${dup.index}.sizeLabel`, {
            type: 'server',
            message:
              dup.firstIndex !== undefined
                ? `Duplicate of row ${dup.firstIndex + 1}`
                : `"${dup.sizeLabel}" already exists for this material`,
          });
        }
      }
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title="Bulk Add Raw Material Sizes"
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" form="bulk-raw-material-sizes-form" isLoading={isPending} disabled={isPending}>
            Add {fields.length} {fields.length === 1 ? 'Size' : 'Sizes'}
          </Button>
        </>
      }
    >
      <form
        id="bulk-raw-material-sizes-form"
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

        <p className="text-xs text-[#5C5F66]">
          Enter up to {MAX_BULK_SIZES} sizes in one batch. Formatting such as Ø symbols and trailing
          zeroes is preserved.
        </p>

        <div className="max-h-80 space-y-2 overflow-y-auto pr-1">
          {fields.map((field, index) => (
            <div key={field.id} className="flex items-start gap-2">
              <div className="flex-1">
                <Input
                  aria-label={`Size label row ${index + 1}`}
                  placeholder={`Size #${index + 1} (e.g. Ø10.00)`}
                  error={errors.sizes?.[index]?.sizeLabel?.message}
                  disabled={isPending}
                  {...register(`sizes.${index}.sizeLabel`)}
                />
              </div>
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() => remove(index)}
                disabled={isPending || fields.length <= 1}
                aria-label={`Remove size row ${index + 1}`}
                className="mt-0.5"
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
          ))}
        </div>

        {errors.sizes?.root?.message && (
          <p className="text-xs text-red-600">{errors.sizes.root.message}</p>
        )}

        <div className="flex items-center justify-between pt-1">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            onClick={() => append({ sizeLabel: '' })}
            disabled={isPending || fields.length >= MAX_BULK_SIZES}
          >
            <Plus className="mr-1 h-4 w-4" />
            Add Row
          </Button>
          <span className="text-xs text-[#5C5F66]">
            {fields.length} / {MAX_BULK_SIZES} rows
          </span>
        </div>
      </form>
    </Modal>
  );
}
