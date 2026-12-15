import { zodResolver } from '@hookform/resolvers/zod';
import { Save } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select } from '@/components/ui';
import {
  useUpdateVendorMutation,
  useVendorCategoriesQuery,
  useVendorDetailQuery,
} from '@/modules/vendors/hooks/useVendors';
import {
  editVendorFormSchema,
  type EditVendorFormValues,
} from '@/modules/vendors/schemas/vendor.schema';

export function VendorEditPage() {
  const { vendorId = '' } = useParams<{ vendorId: string }>();
  const navigate = useNavigate();

  const { data: vendor, isLoading, isError, error, refetch } = useVendorDetailQuery(vendorId);
  const { data: categories } = useVendorCategoriesQuery();
  const updateMutation = useUpdateVendorMutation(vendorId);

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<EditVendorFormValues>({
    resolver: zodResolver(editVendorFormSchema) as never,
    mode: 'onTouched',
    reValidateMode: 'onChange',
  });

  useEffect(() => {
    if (vendor) {
      reset({
        legalName: vendor.legalName,
        displayName: vendor.displayName,
        categoryId: vendor.categoryId,
        vendorType: vendor.vendorType,
        description: vendor.description ?? '',
        website: vendor.website ?? '',
        remarks: vendor.remarks ?? '',
        gstin: vendor.gstin ?? '',
        pan: vendor.pan ?? '',
        cin: vendor.cin ?? '',
        msmeNumber: vendor.msmeNumber ?? '',
        msmeCategory: vendor.msmeCategory ?? '',
        otherRegistrations: vendor.otherRegistrations ?? '',
        defaultCurrency: vendor.defaultCurrency,
        paymentTerms: vendor.paymentTerms ?? '',
        creditPeriodDays: vendor.creditPeriodDays,
        preferredPaymentMethod: vendor.preferredPaymentMethod ?? '',
        taxInfo: vendor.taxInfo ?? '',
        tdsApplicable: vendor.tdsApplicable,
        commercialRemarks: vendor.commercialRemarks ?? '',
      });
    }
  }, [vendor, reset]);

  const onSubmit = async (values: EditVendorFormValues) => {
    await updateMutation.mutateAsync({
      legalName: values.legalName,
      displayName: values.displayName,
      categoryId: values.categoryId,
      vendorType: values.vendorType,
      description: values.description || null,
      website: values.website || null,
      remarks: values.remarks || null,
      gstin: values.gstin || null,
      pan: values.pan || null,
      cin: values.cin || null,
      msmeNumber: values.msmeNumber || null,
      msmeCategory: values.msmeCategory || null,
      otherRegistrations: values.otherRegistrations || null,
      defaultCurrency: values.defaultCurrency,
      paymentTerms: values.paymentTerms || null,
      creditPeriodDays: values.creditPeriodDays,
      preferredPaymentMethod: values.preferredPaymentMethod || null,
      taxInfo: values.taxInfo || null,
      tdsApplicable: values.tdsApplicable,
      commercialRemarks: values.commercialRemarks || null,
    });
    navigate(ROUTES.vendorDetail(vendorId), { replace: true });
  };

  if (isLoading) return <LoadingState label="Loading vendor for editing..." />;
  if (isError || !vendor) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Vendor not found'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit ${vendor.displayName}`}
        description={`Vendor Code: ${vendor.vendorCode} (immutable)`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Vendors', to: ROUTES.VENDORS },
          { label: vendor.vendorCode, to: ROUTES.vendorDetail(vendor.id) },
          { label: 'Edit' },
        ]}
      />

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-6" noValidate>
        <Card title="Basic Information">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Input
              label="Legal Name *"
              error={errors.legalName?.message}
              {...register('legalName')}
            />
            <Input
              label="Display Name *"
              error={errors.displayName?.message}
              {...register('displayName')}
            />
            <Select
              label="Vendor Category *"
              error={errors.categoryId?.message}
              options={(categories ?? []).map((c) => ({ value: c.id, label: c.name }))}
              {...register('categoryId')}
            />
            <Select
              label="Vendor Type"
              options={[
                { value: 'MANUFACTURER', label: 'Manufacturer' },
                { value: 'DISTRIBUTOR', label: 'Distributor' },
                { value: 'SERVICE_PROVIDER', label: 'Service Provider' },
                { value: 'JOB_WORK', label: 'Job Work Partner' },
                { value: 'TRADER', label: 'Trader' },
                { value: 'OTHER', label: 'Other' },
              ]}
              {...register('vendorType')}
            />
            <Input
              label="Website"
              error={errors.website?.message}
              {...register('website')}
            />
            <Input label="Description" {...register('description')} />
          </div>
        </Card>

        <Card title="Tax & Registration">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Input label="GSTIN" error={errors.gstin?.message} {...register('gstin')} />
            <Input label="PAN" error={errors.pan?.message} {...register('pan')} />
            <Input label="CIN" error={errors.cin?.message} {...register('cin')} />
            <Input label="MSME Registration No." {...register('msmeNumber')} />
            <Select
              label="MSME Category"
              options={[
                { value: '', label: 'Not Applicable' },
                { value: 'MICRO', label: 'Micro' },
                { value: 'SMALL', label: 'Small' },
                { value: 'MEDIUM', label: 'Medium' },
              ]}
              {...register('msmeCategory')}
            />
            <Input label="Other Registrations" {...register('otherRegistrations')} />
          </div>
        </Card>

        <Card title="Commercial Information & Remarks">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Select
              label="Default Currency"
              options={[
                { value: 'INR', label: 'INR (₹)' },
                { value: 'USD', label: 'USD ($)' },
                { value: 'EUR', label: 'EUR (€)' },
              ]}
              {...register('defaultCurrency')}
            />
            <Input label="Payment Terms" {...register('paymentTerms')} />
            <Input
              label="Credit Period (Days)"
              type="number"
              min={0}
              {...register('creditPeriodDays')}
            />
            <Select
              label="Preferred Payment Method"
              options={[
                { value: '', label: 'Select...' },
                { value: 'NEFT', label: 'NEFT' },
                { value: 'RTGS', label: 'RTGS' },
                { value: 'IMPS', label: 'IMPS' },
                { value: 'CHEQUE', label: 'Cheque' },
                { value: 'UPI', label: 'UPI' },
                { value: 'WIRE', label: 'Wire' },
                { value: 'OTHER', label: 'Other' },
              ]}
              {...register('preferredPaymentMethod')}
            />
            <Input label="Tax Info" {...register('taxInfo')} />
            <div className="flex items-center pt-6">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-[#F5B800]"
                  {...register('tdsApplicable')}
                />
                TDS Applicable
              </label>
            </div>
            <div className="md:col-span-3">
              <Input label="Internal Remarks" {...register('remarks')} />
            </div>
          </div>
        </Card>

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            onClick={() => navigate(ROUTES.vendorDetail(vendorId))}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={updateMutation.isPending}
            disabled={!isDirty}
          >
            Save Changes
          </Button>
        </div>
      </form>
    </div>
  );
}
