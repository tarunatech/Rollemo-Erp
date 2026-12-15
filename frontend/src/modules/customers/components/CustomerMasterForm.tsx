import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Copy, Save } from 'lucide-react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { Button, Card, Input, Select } from '@/components/ui';
import { cn } from '@/utils/cn';
import {
  customerMasterFormSchema,
  type CustomerMasterFormValues,
} from '../schemas/customer.schema';

interface CustomerMasterFormProps {
  mode: 'create' | 'edit';
  initialValues: CustomerMasterFormValues;
  isSubmitting: boolean;
  serverError: string | null;
  submitLabel: string;
  onSubmit: (
    values: CustomerMasterFormValues,
    setError: UseFormSetError<CustomerMasterFormValues>,
  ) => Promise<void>;
  onCancel: (isDirty: boolean) => void;
}

export function CustomerMasterForm({
  mode,
  initialValues,
  isSubmitting,
  serverError,
  submitLabel,
  onSubmit,
  onCancel,
}: CustomerMasterFormProps) {
  const {
    register,
    handleSubmit,
    getValues,
    setValue,
    setError,
    formState: { errors, isDirty, isSubmitting: rhfSubmitting },
  } = useForm<CustomerMasterFormValues>({
    resolver: zodResolver(customerMasterFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  const busy = isSubmitting || rhfSubmitting;

  const handleCopyBillingToShipping = () => {
    const billing = getValues();
    setValue('shippingAddress', billing.billingAddress, { shouldDirty: true, shouldValidate: true });
    setValue('shippingCity', billing.billingCity, { shouldDirty: true, shouldValidate: true });
    setValue('shippingState', billing.billingState, { shouldDirty: true, shouldValidate: true });
    setValue('shippingPostalCode', billing.billingPostalCode, {
      shouldDirty: true,
      shouldValidate: true,
    });
    setValue('shippingCountry', billing.billingCountry, { shouldDirty: true, shouldValidate: true });
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit((values) => onSubmit(values, setError))(e)}
      className="space-y-5"
      noValidate
    >
      {serverError && (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-rose-600" />
          <div>
            <p className="font-semibold">Unable to save customer</p>
            <p className="text-xs text-rose-700">{serverError}</p>
          </div>
        </div>
      )}

      <Card
        title="1. Basic Information"
        subtitle="Core customer identity, classification, and account status"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Customer Code *"
            placeholder="e.g. CUST-001"
            maxLength={50}
            aria-invalid={Boolean(errors.customerCode)}
            error={errors.customerCode?.message}
            hint="Unique uppercase identifier (letters, digits, . _ / -)"
            {...register('customerCode')}
          />
          <Input
            label="Customer Name *"
            placeholder="e.g. Bharat Precision Forgings"
            maxLength={200}
            aria-invalid={Boolean(errors.name)}
            error={errors.name?.message}
            {...register('name')}
          />
          <Input
            label="Legal / Business Name"
            placeholder="Registered legal entity name"
            maxLength={255}
            aria-invalid={Boolean(errors.legalName)}
            error={errors.legalName?.message}
            {...register('legalName')}
          />
          <Select
            label="Customer Type"
            error={errors.customerType?.message}
            options={[
              { value: 'PROSPECT', label: 'Prospect' },
              { value: 'ACTIVE_CUSTOMER', label: 'Active Customer' },
            ]}
            {...register('customerType')}
          />
          <div className="flex flex-col justify-end pb-1">
            <label className="inline-flex cursor-pointer items-center gap-2.5 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-sm text-[#1E1F22]">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-[#E5E2DA] text-[#F5B800] focus:ring-2 focus:ring-[#F5B800]"
                {...register('isActive')}
              />
              <span className="font-medium">Active Customer Account</span>
            </label>
          </div>
        </div>
      </Card>

      <Card
        title="2. Business & Statutory Information"
        subtitle="Tax registrations, currency, and commercial credit terms"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="GSTIN"
            placeholder="24AABCR1234F1Z5"
            maxLength={15}
            aria-invalid={Boolean(errors.gstin)}
            error={errors.gstin?.message}
            {...register('gstin')}
          />
          <Input
            label="PAN"
            placeholder="AABCR1234F"
            maxLength={10}
            aria-invalid={Boolean(errors.pan)}
            error={errors.pan?.message}
            {...register('pan')}
          />
          <Input
            label="Tax Registration Number"
            placeholder="For non-GST or export registrations"
            maxLength={60}
            aria-invalid={Boolean(errors.taxRegistrationNumber)}
            error={errors.taxRegistrationNumber?.message}
            {...register('taxRegistrationNumber')}
          />
          <Input
            label="Default Currency *"
            placeholder="INR"
            maxLength={3}
            aria-invalid={Boolean(errors.currency)}
            error={errors.currency?.message}
            hint="3-letter ISO currency code (e.g. INR, USD, EUR)"
            {...register('currency')}
          />
          <Input
            label="Payment Terms"
            placeholder="e.g. Net 30 Days"
            maxLength={120}
            aria-invalid={Boolean(errors.paymentTerms)}
            error={errors.paymentTerms?.message}
            {...register('paymentTerms')}
          />
          <Input
            label="Credit Days"
            type="number"
            min={0}
            max={3650}
            step={1}
            placeholder="e.g. 30"
            aria-invalid={Boolean(errors.creditDays)}
            error={errors.creditDays?.message}
            {...register('creditDays')}
          />
        </div>
      </Card>

      {mode === 'create' && (
        <Card
          title="3. Primary Contact (Optional)"
          subtitle="Added as the initial primary contact for this customer; additional contacts can be managed on the detail screen."
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Contact Person"
              placeholder="e.g. Suresh Kulkarni"
              maxLength={150}
              aria-invalid={Boolean(errors.primaryContactName)}
              error={errors.primaryContactName?.message}
              {...register('primaryContactName')}
            />
            <Input
              label="Designation"
              placeholder="e.g. Procurement Manager"
              maxLength={120}
              aria-invalid={Boolean(errors.primaryContactDesignation)}
              error={errors.primaryContactDesignation?.message}
              {...register('primaryContactDesignation')}
            />
            <Input
              label="Email"
              type="email"
              placeholder="contact@company.com"
              maxLength={255}
              aria-invalid={Boolean(errors.primaryContactEmail)}
              error={errors.primaryContactEmail?.message}
              {...register('primaryContactEmail')}
            />
            <Input
              label="Phone"
              placeholder="+91 9876543210"
              maxLength={40}
              aria-invalid={Boolean(errors.primaryContactPhone)}
              error={errors.primaryContactPhone?.message}
              {...register('primaryContactPhone')}
            />
          </div>
        </Card>
      )}

      <Card
        title={mode === 'create' ? '4. Billing Address' : '3. Billing Address'}
        subtitle="Registered invoicing and commercial correspondence address"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1 md:col-span-2 lg:col-span-4">
            <label
              htmlFor="billingAddress"
              className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Street / Billing Address
            </label>
            <textarea
              id="billingAddress"
              rows={2}
              maxLength={1000}
              placeholder="Plot / Street / Industrial Estate"
              aria-invalid={Boolean(errors.billingAddress)}
              className={cn(
                'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
                errors.billingAddress ? 'border-rose-500' : 'border-[#E5E2DA]',
              )}
              {...register('billingAddress')}
            />
            {errors.billingAddress && (
              <span className="text-xs text-rose-600">{errors.billingAddress.message}</span>
            )}
          </div>
          <Input
            label="City"
            placeholder="e.g. Pune"
            maxLength={100}
            aria-invalid={Boolean(errors.billingCity)}
            error={errors.billingCity?.message}
            {...register('billingCity')}
          />
          <Input
            label="State"
            placeholder="e.g. Maharashtra"
            maxLength={100}
            aria-invalid={Boolean(errors.billingState)}
            error={errors.billingState?.message}
            {...register('billingState')}
          />
          <Input
            label="PIN / Postal Code"
            placeholder="e.g. 411026"
            maxLength={20}
            aria-invalid={Boolean(errors.billingPostalCode)}
            error={errors.billingPostalCode?.message}
            {...register('billingPostalCode')}
          />
          <Input
            label="Country *"
            placeholder="India"
            maxLength={100}
            aria-invalid={Boolean(errors.billingCountry)}
            error={errors.billingCountry?.message}
            {...register('billingCountry')}
          />
        </div>
      </Card>

      <Card
        title={mode === 'create' ? '5. Shipping Address' : '4. Shipping Address'}
        subtitle="Plant / receiving dock delivery address"
        actions={
          <Button
            type="button"
            variant="outline"
            size="sm"
            leftIcon={<Copy className="h-3.5 w-3.5" />}
            onClick={handleCopyBillingToShipping}
          >
            Same as Billing
          </Button>
        }
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="flex flex-col gap-1 md:col-span-2 lg:col-span-4">
            <label
              htmlFor="shippingAddress"
              className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Street / Shipping Address
            </label>
            <textarea
              id="shippingAddress"
              rows={2}
              maxLength={1000}
              placeholder="Delivery gate / Plant address"
              aria-invalid={Boolean(errors.shippingAddress)}
              className={cn(
                'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
                errors.shippingAddress ? 'border-rose-500' : 'border-[#E5E2DA]',
              )}
              {...register('shippingAddress')}
            />
            {errors.shippingAddress && (
              <span className="text-xs text-rose-600">{errors.shippingAddress.message}</span>
            )}
          </div>
          <Input
            label="City"
            placeholder="e.g. Pune"
            maxLength={100}
            aria-invalid={Boolean(errors.shippingCity)}
            error={errors.shippingCity?.message}
            {...register('shippingCity')}
          />
          <Input
            label="State"
            placeholder="e.g. Maharashtra"
            maxLength={100}
            aria-invalid={Boolean(errors.shippingState)}
            error={errors.shippingState?.message}
            {...register('shippingState')}
          />
          <Input
            label="PIN / Postal Code"
            placeholder="e.g. 411026"
            maxLength={20}
            aria-invalid={Boolean(errors.shippingPostalCode)}
            error={errors.shippingPostalCode?.message}
            {...register('shippingPostalCode')}
          />
          <Input
            label="Country"
            placeholder="India"
            maxLength={100}
            aria-invalid={Boolean(errors.shippingCountry)}
            error={errors.shippingCountry?.message}
            {...register('shippingCountry')}
          />
        </div>
      </Card>

      <div className="flex items-center justify-end gap-3 border-t border-[#E5E2DA] pt-4">
        <Button type="button" variant="outline" onClick={() => onCancel(isDirty)} disabled={busy}>
          Cancel
        </Button>
        <Button
          type="submit"
          variant="primary"
          isLoading={busy}
          leftIcon={<Save className="h-4 w-4" />}
        >
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
