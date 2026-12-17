import { zodResolver } from '@hookform/resolvers/zod';
import { useEffect, useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Button, Input, Modal, Select } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useParts } from '@/modules/item-master/hooks/useParts';
import {
  extractApiErrorMessage,
  useRawMaterials,
} from '@/modules/item-master/hooks/useRawMaterials';
import { useRawMaterialSizes } from '@/modules/item-master/hooks/useRawMaterialSizes';
import { useAddBomLine, useUpdateBomLine } from '../hooks/useBoms';
import {
  bomLineFormSchema,
  getAllowedMakeBuyOptions,
  type BomLineFormValues,
} from '../schemas/bom.schema';
import {
  ALLOWED_RAW_MATERIAL_UOMS,
  type BomLineView,
  type PartItemType,
} from '../types/bom.types';

interface BomLineFormModalProps {
  open: boolean;
  onClose: () => void;
  bomId: string;
  revisionId: string;
  parentPartId: string;
  nextLineNumber: number;
  editingLine: BomLineView | null;
}

export function BomLineFormModal({
  open,
  onClose,
  bomId,
  revisionId,
  parentPartId,
  nextLineNumber,
  editingLine,
}: BomLineFormModalProps) {
  const isEdit = Boolean(editingLine);
  const [serverError, setServerError] = useState<string | null>(null);
  const [partSearch, setPartSearch] = useState('');
  const [rmSearch, setRmSearch] = useState('');

  const debouncedPartSearch = useDebounce(partSearch, 300);
  const debouncedRmSearch = useDebounce(rmSearch, 300);

  const addMutation = useAddBomLine(bomId, revisionId);
  const updateMutation = useUpdateBomLine(bomId, revisionId);

  const {
    register,
    handleSubmit,
    watch,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<BomLineFormValues>({
    resolver: zodResolver(bomLineFormSchema),
    defaultValues: {
      lineNumber: String(nextLineNumber),
      componentType: 'PART',
      componentPartId: '',
      rawMaterialId: '',
      rawMaterialSizeId: '',
      quantityPerParent: '1',
      uom: 'NOS',
      scrapPct: '0.0000',
      makeBuy: 'MAKE',
      notes: '',
    },
  });

  const componentType = watch('componentType');
  const selectedPartId = watch('componentPartId');
  const selectedRmId = watch('rawMaterialId');

  const { data: partsData, isLoading: partsLoading } = useParts({
    page: 1,
    limit: 50,
    search: debouncedPartSearch.trim() || undefined,
    isActive: 'true',
    sortBy: 'partNumber',
    sortOrder: 'asc',
  });

  const { data: materialsData, isLoading: materialsLoading } = useRawMaterials({
    page: 1,
    limit: 50,
    search: debouncedRmSearch.trim() || undefined,
    isActive: 'true',
    sortBy: 'materialGrade',
    sortOrder: 'asc',
  });

  const { data: sizesData, isLoading: sizesLoading } = useRawMaterialSizes(
    selectedRmId || undefined,
    {
      page: 1,
      limit: 100,
      isActive: 'true',
      sortBy: 'sizeLabel',
      sortOrder: 'asc',
    },
    Boolean(selectedRmId && componentType === 'RAW_MATERIAL_SIZE'),
  );

  const candidateParts = useMemo(
    () => (partsData?.data ?? []).filter((p) => p.id !== parentPartId),
    [partsData, parentPartId],
  );

  const selectedPart = useMemo(() => {
    const fromList = candidateParts.find((p) => p.id === selectedPartId);
    if (fromList) {
      return {
        id: fromList.id,
        partNumber: fromList.partNumber,
        partDescription: fromList.partDescription,
        itemType: (fromList.itemType ?? 'MANUFACTURED') as PartItemType,
        uom: fromList.uom ?? 'NOS',
      };
    }
    if (editingLine?.componentPart && editingLine.componentPart.id === selectedPartId) {
      return editingLine.componentPart;
    }
    return null;
  }, [candidateParts, selectedPartId, editingLine]);

  const allowedMakeBuy = useMemo(
    () => getAllowedMakeBuyOptions(componentType, selectedPart?.itemType),
    [componentType, selectedPart?.itemType],
  );

  useEffect(() => {
    if (!open) return;
    if (editingLine) {
      reset({
        lineNumber: String(editingLine.lineNumber),
        componentType: editingLine.componentType,
        componentPartId: editingLine.componentPart?.id ?? '',
        rawMaterialId: editingLine.rawMaterial?.id ?? '',
        rawMaterialSizeId: editingLine.rawMaterialSize?.id ?? '',
        quantityPerParent: editingLine.quantityPerParent,
        uom: editingLine.uom,
        scrapPct: editingLine.scrapPct,
        makeBuy: editingLine.makeBuy,
        notes: editingLine.notes ?? '',
      });
    } else {
      reset({
        lineNumber: String(nextLineNumber),
        componentType: 'PART',
        componentPartId: '',
        rawMaterialId: '',
        rawMaterialSizeId: '',
        quantityPerParent: '1',
        uom: 'NOS',
        scrapPct: '0.0000',
        makeBuy: 'MAKE',
        notes: '',
      });
    }
  }, [open, editingLine, nextLineNumber, reset]);

  // Keep UOM and Make/Buy aligned when component selection changes
  useEffect(() => {
    if (!open) return;
    if (componentType === 'RAW_MATERIAL_SIZE') {
      setValue('makeBuy', 'BUY', { shouldValidate: true });
      const currentUom = watch('uom');
      if (!(ALLOWED_RAW_MATERIAL_UOMS as readonly string[]).includes(currentUom)) {
        setValue('uom', 'KG', { shouldValidate: true });
      }
    } else if (selectedPart) {
      setValue('uom', selectedPart.uom.toUpperCase(), { shouldValidate: true });
      const allowed = getAllowedMakeBuyOptions('PART', selectedPart.itemType);
      const currentMakeBuy = watch('makeBuy');
      if (!allowed.includes(currentMakeBuy)) {
        setValue('makeBuy', allowed[0], { shouldValidate: true });
      }
    }
  }, [open, componentType, selectedPart, setValue, watch]);

  const handleClose = () => {
    setServerError(null);
    setPartSearch('');
    setRmSearch('');
    onClose();
  };

  const partOptions = useMemo(() => {
    const opts = [
      { value: '', label: partsLoading ? 'Loading parts...' : 'Select a part' },
      ...candidateParts.map((p) => ({
        value: p.id,
        label: `${p.partNumber} — ${p.partDescription} (${p.itemType ?? 'MANUFACTURED'}, ${p.uom ?? 'NOS'})`,
      })),
    ];
    if (
      editingLine?.componentPart &&
      !opts.some((o) => o.value === editingLine.componentPart!.id)
    ) {
      opts.splice(1, 0, {
        value: editingLine.componentPart.id,
        label: `${editingLine.componentPart.partNumber} — ${editingLine.componentPart.partDescription} (${editingLine.componentPart.itemType}, ${editingLine.componentPart.uom})`,
      });
    }
    return opts;
  }, [candidateParts, editingLine, partsLoading]);

  const materialOptions = useMemo(() => {
    const opts = [
      { value: '', label: materialsLoading ? 'Loading raw materials...' : 'Select grade' },
      ...(materialsData?.data ?? []).map((m) => ({
        value: m.id,
        label: m.materialNumber ? `${m.materialGrade} (${m.materialNumber})` : m.materialGrade,
      })),
    ];
    if (
      editingLine?.rawMaterial &&
      !opts.some((o) => o.value === editingLine.rawMaterial!.id)
    ) {
      opts.splice(1, 0, {
        value: editingLine.rawMaterial.id,
        label: editingLine.rawMaterial.materialNumber
          ? `${editingLine.rawMaterial.materialGrade} (${editingLine.rawMaterial.materialNumber})`
          : editingLine.rawMaterial.materialGrade,
      });
    }
    return opts;
  }, [materialsData, editingLine, materialsLoading]);

  const sizeOptions = useMemo(() => {
    const opts = [
      {
        value: '',
        label: !selectedRmId
          ? 'Select raw material first'
          : sizesLoading
            ? 'Loading sizes...'
            : 'Select size',
      },
      ...(sizesData?.data ?? []).map((s) => ({
        value: s.id,
        label: s.sizeLabel,
      })),
    ];
    if (
      editingLine?.rawMaterialSize &&
      editingLine.rawMaterial?.id === selectedRmId &&
      !opts.some((o) => o.value === editingLine.rawMaterialSize!.id)
    ) {
      opts.splice(1, 0, {
        value: editingLine.rawMaterialSize.id,
        label: editingLine.rawMaterialSize.sizeLabel,
      });
    }
    return opts;
  }, [sizesData, editingLine, selectedRmId, sizesLoading]);

  const onSubmit = async (values: BomLineFormValues) => {
    setServerError(null);
    const payload =
      values.componentType === 'PART'
        ? {
            lineNumber: Number(values.lineNumber),
            componentType: 'PART' as const,
            componentPartId: values.componentPartId || null,
            rawMaterialId: null,
            rawMaterialSizeId: null,
            quantityPerParent: values.quantityPerParent.trim(),
            uom: values.uom.trim().toUpperCase(),
            scrapPct: values.scrapPct.trim(),
            makeBuy: values.makeBuy,
            notes: values.notes.trim() || null,
          }
        : {
            lineNumber: Number(values.lineNumber),
            componentType: 'RAW_MATERIAL_SIZE' as const,
            componentPartId: null,
            rawMaterialId: values.rawMaterialId || null,
            rawMaterialSizeId: values.rawMaterialSizeId || null,
            quantityPerParent: values.quantityPerParent.trim(),
            uom: values.uom.trim().toUpperCase(),
            scrapPct: values.scrapPct.trim(),
            makeBuy: 'BUY' as const,
            notes: values.notes.trim() || null,
          };

    try {
      if (isEdit && editingLine) {
        await updateMutation.mutateAsync({ lineId: editingLine.id, payload });
      } else {
        await addMutation.mutateAsync(payload);
      }
      onClose();
    } catch (error) {
      setServerError(
        extractApiErrorMessage(
          error,
          isEdit ? 'Failed to update BOM line.' : 'Failed to add BOM line.',
        ),
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={isEdit ? `Edit Line #${editingLine?.lineNumber}` : 'Add BOM Component Line'}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="bom-line-form"
            isLoading={isSubmitting || addMutation.isPending || updateMutation.isPending}
          >
            {isEdit ? 'Save Line' : 'Add Line'}
          </Button>
        </>
      }
    >
      <form
        id="bom-line-form"
        onSubmit={(e) => {
          void handleSubmit(onSubmit)(e);
        }}
        className="max-h-[70vh] space-y-4 overflow-y-auto pr-1"
      >
        {serverError && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            {serverError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Line Number"
            type="number"
            min={1}
            step={1}
            {...register('lineNumber')}
            error={errors.lineNumber?.message}
          />

          <Select
            label="Component Type"
            {...register('componentType')}
            onChange={(e) => {
              const nextType = e.target.value as 'PART' | 'RAW_MATERIAL_SIZE';
              setValue('componentType', nextType);
              if (nextType === 'RAW_MATERIAL_SIZE') {
                setValue('componentPartId', '');
                setValue('makeBuy', 'BUY');
                setValue('uom', 'KG');
              } else {
                setValue('rawMaterialId', '');
                setValue('rawMaterialSizeId', '');
                setValue('makeBuy', 'MAKE');
                setValue('uom', 'NOS');
              }
            }}
            options={[
              { value: 'PART', label: 'Part (Subassembly / Component)' },
              { value: 'RAW_MATERIAL_SIZE', label: 'Raw Material Size' },
            ]}
            error={errors.componentType?.message}
          />
        </div>

        {componentType === 'PART' ? (
          <div className="space-y-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
            <Input
              label="Search Component Part"
              placeholder="Search by part number or description..."
              value={partSearch}
              onChange={(e) => setPartSearch(e.target.value)}
            />
            <Select
              label="Component Part"
              options={partOptions}
              {...register('componentPartId')}
              error={errors.componentPartId?.message}
            />
            {selectedPart && (
              <p className="text-xs text-[#5C5F66]">
                Type: <strong>{selectedPart.itemType}</strong> · Authoritative UOM:{' '}
                <strong>{selectedPart.uom}</strong>
              </p>
            )}
          </div>
        ) : (
          <div className="space-y-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
            <Input
              label="Search Raw Material Grade"
              placeholder="Search by material grade or number..."
              value={rmSearch}
              onChange={(e) => setRmSearch(e.target.value)}
            />
            <Select
              label="Raw Material Grade"
              options={materialOptions}
              {...register('rawMaterialId')}
              onChange={(e) => {
                setValue('rawMaterialId', e.target.value);
                setValue('rawMaterialSizeId', '');
              }}
              error={errors.rawMaterialId?.message}
            />
            <Select
              label="Raw Material Size"
              disabled={!selectedRmId || sizesLoading}
              options={sizeOptions}
              {...register('rawMaterialSizeId')}
              error={errors.rawMaterialSizeId?.message}
            />
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Quantity Per Parent"
            placeholder="e.g. 2.5000"
            {...register('quantityPerParent')}
            error={errors.quantityPerParent?.message}
          />

          {componentType === 'PART' ? (
            <Input
              label="UOM (Part Master)"
              readOnly
              disabled
              {...register('uom')}
              error={errors.uom?.message}
            />
          ) : (
            <Select
              label="UOM"
              options={ALLOWED_RAW_MATERIAL_UOMS.map((u) => ({ value: u, label: u }))}
              {...register('uom')}
              error={errors.uom?.message}
            />
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Scrap %"
            placeholder="0.0000"
            {...register('scrapPct')}
            error={errors.scrapPct?.message}
          />

          <Select
            label="Make / Buy"
            options={allowedMakeBuy.map((opt) => ({ value: opt, label: opt }))}
            disabled={allowedMakeBuy.length === 1}
            {...register('makeBuy')}
            error={errors.makeBuy?.message}
          />
        </div>

        <div>
          <label
            htmlFor="bom-line-notes"
            className="mb-1 block text-xs font-semibold text-[#1E1F22]"
          >
            Notes (Optional)
          </label>
          <textarea
            id="bom-line-notes"
            rows={2}
            {...register('notes')}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#004B57] focus:outline-none"
            placeholder="Optional process or cutting notes"
          />
          {errors.notes?.message && (
            <p className="mt-1 text-xs text-rose-600">{errors.notes.message}</p>
          )}
        </div>
      </form>
    </Modal>
  );
}
