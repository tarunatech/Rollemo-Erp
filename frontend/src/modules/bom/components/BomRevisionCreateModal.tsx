import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal } from '@/components/ui';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { useCreateBomRevision } from '../hooks/useBoms';
import {
  createBomRevisionSchema,
  type CreateBomRevisionFormValues,
} from '../schemas/bom.schema';

interface BomRevisionCreateModalProps {
  open: boolean;
  onClose: () => void;
  bomId: string;
  bomNumber: string;
  onCreated?: (revisionId: string) => void;
}

export function BomRevisionCreateModal({
  open,
  onClose,
  bomId,
  bomNumber,
  onCreated,
}: BomRevisionCreateModalProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const createRevision = useCreateBomRevision(bomId);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<CreateBomRevisionFormValues>({
    resolver: zodResolver(createBomRevisionSchema),
    defaultValues: {
      effectiveFrom: '',
      notes: '',
    },
  });

  useEffect(() => {
    if (open) {
      reset({ effectiveFrom: '', notes: '' });
    }
  }, [open, reset]);

  const handleClose = () => {
    setServerError(null);
    onClose();
  };

  const onSubmit = async (values: CreateBomRevisionFormValues) => {
    setServerError(null);
    try {
      const created = await createRevision.mutateAsync({
        effectiveFrom: values.effectiveFrom.trim() || null,
        notes: values.notes.trim() || null,
      });
      onCreated?.(created.id);
      onClose();
    } catch (error) {
      setServerError(extractApiErrorMessage(error, 'Failed to create BOM revision.'));
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={`Create New Revision for ${bomNumber}`}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="bom-revision-create-form"
            isLoading={isSubmitting || createRevision.isPending}
          >
            Create DRAFT Revision
          </Button>
        </>
      }
    >
      <form
        id="bom-revision-create-form"
        onSubmit={(e) => {
          void handleSubmit(onSubmit)(e);
        }}
        className="space-y-4"
      >
        <p className="text-xs text-[#5C5F66]">
          A new DRAFT revision will be created and component lines from the latest existing
          revision will be cloned automatically without modifying the source revision.
        </p>

        {serverError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {serverError}
          </div>
        )}

        <Input
          label="Effective From (Optional)"
          type="date"
          {...register('effectiveFrom')}
          error={errors.effectiveFrom?.message}
        />

        <div>
          <label
            htmlFor="rev-notes"
            className="mb-1 block text-xs font-semibold text-[#1E1F22]"
          >
            Revision Notes (Optional)
          </label>
          <textarea
            id="rev-notes"
            rows={3}
            {...register('notes')}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#004B57] focus:outline-none"
            placeholder="Reason for new revision"
          />
          {errors.notes?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.notes.message}</p>
          )}
        </div>
      </form>
    </Modal>
  );
}
