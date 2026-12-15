import { zodResolver } from '@hookform/resolvers/zod';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useMemo, useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { Button, Input, Modal, Select } from '@/components/ui';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { vendorsService } from '@/modules/vendors/services/vendors.service';
import { useAuthStore } from '@/store/auth.store';
import { extractApiErrorMessage } from '../hooks/useRawMaterials';
import {
  useCreateRawMaterialSupplier,
  useUpdateRawMaterialSupplier,
} from '../hooks/useRawMaterialSuppliers';
import {
  rawMaterialSupplierFormSchema,
  type RawMaterialSupplierFormValues,
} from '../schemas/rawMaterialSupplier.schema';
import type { RawMaterialSupplierListItem } from '../types/itemMaster.types';

export interface RawMaterialSupplierFormModalProps {
  open: boolean;
  onClose: () => void;
  rawMaterialId: string;
  supplier?: RawMaterialSupplierListItem | null;
}

export function RawMaterialSupplierFormModal({
  open,
  onClose,
  rawMaterialId,
  supplier,
}: RawMaterialSupplierFormModalProps) {
  const isEdit = Boolean(supplier);
  const user = useAuthStore((s) => s.user);
  const canViewVendors = hasAnyPermission(user, ['vendors.vendor.view', 'purchase.vendors.read']);

  const [vendorSearch, setVendorSearch] = useState('');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const debouncedVendorSearch = useDebounce(vendorSearch, 300);

  const createMutation = useCreateRawMaterialSupplier(rawMaterialId);
  const updateMutation = useUpdateRawMaterialSupplier(rawMaterialId);
  const isPending = createMutation.isPending || updateMutation.isPending;

  const defaultMode: 'LINK_VENDOR' | 'UNMATCHED_TEXT' =
    supplier?.vendor?.id
      ? 'LINK_VENDOR'
      : canViewVendors && !isEdit
        ? 'LINK_VENDOR'
        : 'UNMATCHED_TEXT';

  const {
    register,
    control,
    handleSubmit,
    reset,
    setValue,
    formState: { errors },
  } = useForm<RawMaterialSupplierFormValues>({
    resolver: zodResolver(rawMaterialSupplierFormSchema),
    defaultValues: {
      mode: defaultMode,
      vendorId: supplier?.vendor?.id ?? '',
      rawSupplierText: supplier?.rawSupplierText ?? '',
    },
  });

  const mode = useWatch({ control, name: 'mode' });
  const selectedVendorId = useWatch({ control, name: 'vendorId' });

  const vendorParams = useMemo(
    () => ({
      search: debouncedVendorSearch.trim() || undefined,
      status: 'ACTIVE' as const,
      limit: 25,
    }),
    [debouncedVendorSearch],
  );

  const { data: vendorsData, isLoading: vendorsLoading } = useQuery({
    queryKey: QUERY_KEYS.vendors.list(vendorParams as Record<string, unknown>),
    queryFn: () => vendorsService.listVendors(vendorParams),
    enabled: open && canViewVendors && mode === 'LINK_VENDOR',
    staleTime: CACHE_POLICIES.STATIC.staleTime,
    gcTime: CACHE_POLICIES.STATIC.gcTime,
  });

  useEffect(() => {
    if (open) {
      const nextMode: 'LINK_VENDOR' | 'UNMATCHED_TEXT' = supplier?.vendor?.id
        ? 'LINK_VENDOR'
        : canViewVendors && !supplier
          ? 'LINK_VENDOR'
          : 'UNMATCHED_TEXT';
      reset({
        mode: nextMode,
        vendorId: supplier?.vendor?.id ?? '',
        rawSupplierText: supplier?.rawSupplierText ?? '',
      });
    }
  }, [open, supplier, canViewVendors, reset]);

  const vendorOptions = useMemo(() => {
    const items = vendorsData?.data ?? [];
    const options = [
      { value: '', label: vendorsLoading ? 'Loading vendors...' : 'Select vendor' },
      ...items.map((v) => ({
        value: v.id,
        label: v.gstin ? `${v.displayName} (${v.gstin})` : v.displayName,
      })),
    ];

    if (supplier?.vendor && !items.some((v) => v.id === supplier.vendor!.id)) {
      options.push({
        value: supplier.vendor.id,
        label: supplier.vendor.gstin
          ? `${supplier.vendor.displayName} (${supplier.vendor.gstin})`
          : supplier.vendor.displayName,
      });
    }

    return options;
  }, [vendorsData?.data, vendorsLoading, supplier]);

  const handleClose = () => {
    if (isPending) {
      return;
    }
    setSubmitError(null);
    setVendorSearch('');
    onClose();
  };

  const onSubmit = async (values: RawMaterialSupplierFormValues) => {
    if (isPending) {
      return;
    }

    setSubmitError(null);
    const trimmedText = values.rawSupplierText?.trim() ? values.rawSupplierText.trim() : null;

    const payload =
      values.mode === 'LINK_VENDOR'
        ? {
            vendorId: values.vendorId || null,
            sizeId: null as null,
            rawSupplierText: trimmedText,
            matchStatus: 'VERIFIED' as const,
          }
        : {
            vendorId: null,
            sizeId: null as null,
            rawSupplierText: trimmedText,
            matchStatus: 'NEEDS_REVIEW' as const,
          };

    try {
      if (isEdit && supplier) {
        await updateMutation.mutateAsync({
          supplierId: supplier.id,
          payload,
        });
      } else {
        await createMutation.mutateAsync(payload);
      }
      setSubmitError(null);
      setVendorSearch('');
      onClose();
    } catch (error) {
      setSubmitError(
        extractApiErrorMessage(
          error,
          isEdit
            ? 'Failed to update supplier association.'
            : 'Failed to add supplier association.',
        ),
      );
    }
  };

  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={isEdit ? 'Edit Supplier Association' : 'Add Supplier Association'}
      footer={
        <>
          <Button type="button" variant="secondary" onClick={handleClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            form="raw-material-supplier-form"
            isLoading={isPending}
            disabled={isPending}
          >
            {isEdit ? 'Save Changes' : 'Add Supplier'}
          </Button>
        </>
      }
    >
      <form
        id="raw-material-supplier-form"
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

        <div className="space-y-1.5">
          <span className="block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Association Type
          </span>
          <div className="flex flex-wrap gap-2">
            {canViewVendors && (
              <Button
                type="button"
                size="sm"
                variant={mode === 'LINK_VENDOR' ? 'primary' : 'secondary'}
                disabled={isPending}
                onClick={() => setValue('mode', 'LINK_VENDOR', { shouldValidate: false })}
              >
                Link Existing Vendor (VERIFIED)
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant={mode === 'UNMATCHED_TEXT' ? 'primary' : 'secondary'}
              disabled={isPending}
              onClick={() => {
                setValue('mode', 'UNMATCHED_TEXT', { shouldValidate: false });
                setValue('vendorId', '', { shouldValidate: false });
              }}
            >
              Unmatched Supplier (NEEDS_REVIEW)
            </Button>
          </div>
          {!canViewVendors && (
            <p className="text-xs text-[#5C5F66]">
              Vendor Master lookup requires vendor view permission. You can add or edit unmatched
              supplier text.
            </p>
          )}
        </div>

        {mode === 'LINK_VENDOR' && canViewVendors && (
          <div className="space-y-3">
            <Input
              label="Search Vendors"
              placeholder="Search by vendor name or GSTIN..."
              value={vendorSearch}
              disabled={isPending}
              onChange={(e) => setVendorSearch(e.target.value)}
            />
            <Select
              label="Vendor Master Record *"
              name="vendorId"
              options={vendorOptions}
              value={selectedVendorId ?? ''}
              error={errors.vendorId?.message}
              disabled={isPending || vendorsLoading}
              onChange={(e) => setValue('vendorId', e.target.value, { shouldValidate: true })}
            />
          </div>
        )}

        <div className="space-y-1.5">
          <label
            htmlFor="raw-supplier-text"
            className="block text-sm font-medium text-[#1E1F22]"
          >
            {mode === 'UNMATCHED_TEXT'
              ? 'Supplier Name / Raw Text *'
              : 'Original Supplier Text (Optional)'}
          </label>
          <textarea
            id="raw-supplier-text"
            rows={3}
            placeholder="e.g. Bharat Forge Steels Pvt Ltd, Pune (GSTIN: 27AAACB1234F1Z5)"
            disabled={isPending}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#9CA3AF] focus:border-[#004B57] focus:outline-none focus:ring-1 focus:ring-[#004B57] disabled:bg-gray-50 disabled:text-[#5C5F66]"
            {...register('rawSupplierText')}
          />
          {errors.rawSupplierText?.message && (
            <p className="text-xs text-red-600">{errors.rawSupplierText.message}</p>
          )}
        </div>

        <p className="text-xs text-[#5C5F66]">
          Supplier associations apply to the complete raw material grade (material-level).
        </p>
      </form>
    </Modal>
  );
}
