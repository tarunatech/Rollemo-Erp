import { zodResolver } from '@hookform/resolvers/zod';
import { ArrowLeft } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { Link, useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { Button, Card, Input, Select } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useParts } from '@/modules/item-master/hooks/useParts';
import { extractApiErrorMessage } from '@/modules/item-master/hooks/useRawMaterials';
import { PartItemTypeBadge } from '../components/BomStatusBadge';
import { useCreateBom } from '../hooks/useBoms';
import { createBomSchema, type CreateBomFormValues } from '../schemas/bom.schema';
import type { PartItemType } from '../types/bom.types';

export function BomCreatePage() {
  const navigate = useNavigate();
  const [partSearch, setPartSearch] = useState('');
  const [serverError, setServerError] = useState<string | null>(null);

  const debouncedSearch = useDebounce(partSearch, 300);
  const createBomMutation = useCreateBom();

  const { data: partsData, isLoading: partsLoading } = useParts({
    page: 1,
    limit: 50,
    search: debouncedSearch.trim() || undefined,
    isActive: 'true',
    sortBy: 'partNumber',
    sortOrder: 'asc',
  });

  const eligibleParts = useMemo(
    () => (partsData?.data ?? []).filter((p) => p.itemType !== 'BOUGHT_OUT'),
    [partsData],
  );

  const {
    register,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<CreateBomFormValues>({
    resolver: zodResolver(createBomSchema),
    defaultValues: {
      parentPartId: '',
      description: '',
      effectiveFrom: '',
      notes: '',
    },
  });

  const selectedParentPartId = watch('parentPartId');
  const selectedPart = useMemo(
    () => eligibleParts.find((p) => p.id === selectedParentPartId) ?? null,
    [eligibleParts, selectedParentPartId],
  );

  const partOptions = useMemo(
    () => [
      { value: '', label: partsLoading ? 'Loading active parts...' : 'Select parent part' },
      ...eligibleParts.map((p) => ({
        value: p.id,
        label: `${p.partNumber} — ${p.partDescription} (${p.itemType ?? 'MANUFACTURED'}, ${p.uom ?? 'NOS'})`,
      })),
    ],
    [eligibleParts, partsLoading],
  );

  const onSubmit = async (values: CreateBomFormValues) => {
    setServerError(null);
    try {
      const created = await createBomMutation.mutateAsync({
        parentPartId: values.parentPartId,
        description: values.description.trim() || null,
        effectiveFrom: values.effectiveFrom.trim() || null,
        notes: values.notes.trim() || null,
      });
      navigate(ROUTES.bomDetail(created.header.id), { replace: true });
    } catch (error) {
      setServerError(extractApiErrorMessage(error, 'Failed to create BOM.'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Bill of Materials"
        description="Select an active parent Part from Item Master to initialize a BOM header and Revision 1 (DRAFT)."
        actions={
          <Link to={ROUTES.BOMS}>
            <Button variant="secondary" leftIcon={<ArrowLeft className="h-4 w-4" />}>
              Back to BOMs
            </Button>
          </Link>
        }
      />

      <Card>
        <form
          onSubmit={(e) => {
            void handleSubmit(onSubmit)(e);
          }}
          className="space-y-5"
        >
          {serverError && (
            <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {serverError}
            </div>
          )}

          <div className="space-y-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-4">
            <Input
              label="Search Active Parent Part"
              placeholder="Search by part number, description, or code number..."
              value={partSearch}
              onChange={(e) => setPartSearch(e.target.value)}
            />

            <Select
              label="Parent Part *"
              options={partOptions}
              {...register('parentPartId')}
              error={errors.parentPartId?.message}
            />

            <p className="text-xs text-[#5C5F66]">
              Only active non-BOUGHT_OUT parts are eligible to own a BOM. Each part can have at
              most one BOM header.
            </p>
          </div>

          {selectedPart && (
            <div className="grid grid-cols-1 gap-4 rounded-md border border-[#E5E2DA] bg-white p-4 sm:grid-cols-4">
              <div>
                <div className="text-xs font-semibold uppercase text-[#5C5F66]">Part Number</div>
                <div className="mt-1 font-mono text-sm font-semibold text-[#1E1F22]">
                  {selectedPart.partNumber}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-[#5C5F66]">Item Type</div>
                <div className="mt-1">
                  <PartItemTypeBadge
                    itemType={(selectedPart.itemType ?? 'MANUFACTURED') as PartItemType}
                  />
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-[#5C5F66]">UOM</div>
                <div className="mt-1 font-mono text-sm text-[#1E1F22]">
                  {selectedPart.uom ?? 'NOS'}
                </div>
              </div>
              <div>
                <div className="text-xs font-semibold uppercase text-[#5C5F66]">Drawing Rev</div>
                <div className="mt-1 font-mono text-sm text-[#1E1F22]">
                  {selectedPart.drawingRevision || '—'}
                </div>
              </div>
            </div>
          )}

          <div>
            <label
              htmlFor="create-bom-desc"
              className="mb-1 block text-xs font-semibold text-[#1E1F22]"
            >
              BOM Description (Optional)
            </label>
            <textarea
              id="create-bom-desc"
              rows={3}
              {...register('description')}
              className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#004B57] focus:outline-none"
              placeholder="Optional BOM description"
            />
            {errors.description?.message && (
              <p className="mt-1 text-xs text-rose-600">{errors.description.message}</p>
            )}
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <Input
              label="Revision 1 Effective From (Optional)"
              type="date"
              {...register('effectiveFrom')}
              error={errors.effectiveFrom?.message}
            />

            <Input
              label="Revision 1 Notes (Optional)"
              placeholder="Initial draft notes"
              {...register('notes')}
              error={errors.notes?.message}
            />
          </div>

          <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-4">
            <Link to={ROUTES.BOMS}>
              <Button type="button" variant="secondary">
                Cancel
              </Button>
            </Link>
            <Button
              type="submit"
              variant="primary"
              isLoading={isSubmitting || createBomMutation.isPending}
            >
              Create BOM
            </Button>
          </div>
        </form>
      </Card>
    </div>
  );
}
