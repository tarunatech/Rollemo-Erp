import { zodResolver } from '@hookform/resolvers/zod';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useFieldArray, useForm } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { Button, Card, Input, Select } from '@/components/ui';
import {
  useCreateVendorMutation,
  useVendorCategoriesQuery,
} from '@/modules/vendors/hooks/useVendors';
import {
  createVendorFormSchema,
  type CreateVendorFormValues,
} from '@/modules/vendors/schemas/vendor.schema';

export function VendorCreatePage() {
  const navigate = useNavigate();
  const { data: categories } = useVendorCategoriesQuery();
  const createMutation = useCreateVendorMutation();

  const {
    register,
    control,
    handleSubmit,
    formState: { errors, isDirty },
  } = useForm<CreateVendorFormValues>({
    resolver: zodResolver(createVendorFormSchema) as never,
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      legalName: '',
      displayName: '',
      categoryId: '',
      vendorType: 'MANUFACTURER',
      description: '',
      website: '',
      remarks: '',
      gstin: '',
      pan: '',
      cin: '',
      msmeNumber: '',
      msmeCategory: '',
      otherRegistrations: '',
      defaultCurrency: 'INR',
      paymentTerms: 'Net 30 Days',
      creditPeriodDays: 30,
      preferredPaymentMethod: 'NEFT',
      taxInfo: '',
      tdsApplicable: false,
      commercialRemarks: '',
      contacts: [
        {
          name: '',
          designation: '',
          department: '',
          email: '',
          mobile: '',
          alternatePhone: '',
          isPrimary: true,
          remarks: '',
        },
      ],
      addresses: [
        {
          addressType: 'REGISTERED',
          addressLine1: '',
          addressLine2: '',
          country: 'India',
          state: '',
          city: '',
          district: '',
          pinCode: '',
          isDefault: true,
        },
      ],
    },
  });

  const contactsArray = useFieldArray({ control, name: 'contacts' });
  const addressesArray = useFieldArray({ control, name: 'addresses' });

  const handleCancel = () => {
    if (isDirty && !window.confirm('Discard unsaved vendor changes?')) {
      return;
    }
    navigate(ROUTES.VENDORS);
  };

  const onSubmit = async (values: CreateVendorFormValues) => {
    const created = await createMutation.mutateAsync({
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
      contacts: values.contacts.filter((c) => c.name.trim().length > 0),
      addresses: values.addresses.filter((a) => a.addressLine1.trim().length > 0),
    });
    navigate(ROUTES.vendorDetail(created.id), { replace: true });
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Vendor"
        description="Register a new supplier, job-work, or subcontracting partner. Vendor code is auto-generated."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Vendors', to: ROUTES.VENDORS },
          { label: 'New Vendor' },
        ]}
      />

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-6" noValidate>
        <Card title="1. Basic Information" subtitle="Legal identity and classification">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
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
              options={[
                { value: '', label: 'Select Category...' },
                ...(categories ?? [])
                  .filter((c) => c.isActive)
                  .map((c) => ({ value: c.id, label: c.name })),
              ]}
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
              placeholder="https://example.com"
              error={errors.website?.message}
              {...register('website')}
            />
            <Input label="Description" {...register('description')} />
          </div>
        </Card>

        <Card
          title="2. Contact Information"
          subtitle="Multiple contacts supported; one primary contact"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() =>
                contactsArray.append({
                  name: '',
                  designation: '',
                  department: '',
                  email: '',
                  mobile: '',
                  alternatePhone: '',
                  isPrimary: false,
                  remarks: '',
                })
              }
            >
              Add Contact
            </Button>
          }
        >
          <div className="space-y-4">
            {contactsArray.fields.map((field, index) => (
              <div
                key={field.id}
                className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-4"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-[#5C5F66]">
                    Contact #{index + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs font-medium text-[#1E1F22]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#F5B800]"
                        {...register(`contacts.${index}.isPrimary`)}
                      />
                      Primary Contact
                    </label>
                    {contactsArray.fields.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => contactsArray.remove(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <Input
                    label="Contact Person Name *"
                    error={errors.contacts?.[index]?.name?.message}
                    {...register(`contacts.${index}.name`)}
                  />
                  <Input label="Designation" {...register(`contacts.${index}.designation`)} />
                  <Input label="Department" {...register(`contacts.${index}.department`)} />
                  <Input
                    label="Email"
                    type="email"
                    error={errors.contacts?.[index]?.email?.message}
                    {...register(`contacts.${index}.email`)}
                  />
                  <Input label="Mobile Number" {...register(`contacts.${index}.mobile`)} />
                  <Input
                    label="Alternate Phone"
                    {...register(`contacts.${index}.alternatePhone`)}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card
          title="3. Address Information"
          subtitle="Multiple addresses supported"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() =>
                addressesArray.append({
                  addressType: 'BILLING',
                  addressLine1: '',
                  addressLine2: '',
                  country: 'India',
                  state: '',
                  city: '',
                  district: '',
                  pinCode: '',
                  isDefault: false,
                })
              }
            >
              Add Address
            </Button>
          }
        >
          <div className="space-y-4">
            {addressesArray.fields.map((field, index) => (
              <div
                key={field.id}
                className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-4"
              >
                <div className="mb-3 flex items-center justify-between">
                  <span className="text-xs font-bold uppercase text-[#5C5F66]">
                    Address #{index + 1}
                  </span>
                  <div className="flex items-center gap-3">
                    <label className="flex items-center gap-1.5 text-xs font-medium text-[#1E1F22]">
                      <input
                        type="checkbox"
                        className="h-4 w-4 accent-[#F5B800]"
                        {...register(`addresses.${index}.isDefault`)}
                      />
                      Default for Type
                    </label>
                    {addressesArray.fields.length > 1 && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={() => addressesArray.remove(index)}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </div>
                </div>
                <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
                  <Select
                    label="Address Type"
                    options={[
                      { value: 'REGISTERED', label: 'Registered' },
                      { value: 'BILLING', label: 'Billing' },
                      { value: 'OFFICE', label: 'Office' },
                      { value: 'OTHER', label: 'Other' },
                    ]}
                    {...register(`addresses.${index}.addressType`)}
                  />
                  <Input
                    label="Address Line 1 *"
                    error={errors.addresses?.[index]?.addressLine1?.message}
                    {...register(`addresses.${index}.addressLine1`)}
                  />
                  <Input label="Address Line 2" {...register(`addresses.${index}.addressLine2`)} />
                  <Input
                    label="City *"
                    error={errors.addresses?.[index]?.city?.message}
                    {...register(`addresses.${index}.city`)}
                  />
                  <Input
                    label="State *"
                    error={errors.addresses?.[index]?.state?.message}
                    {...register(`addresses.${index}.state`)}
                  />
                  <Input
                    label="PIN Code *"
                    error={errors.addresses?.[index]?.pinCode?.message}
                    {...register(`addresses.${index}.pinCode`)}
                  />
                  <Input label="District" {...register(`addresses.${index}.district`)} />
                  <Input
                    label="Country *"
                    error={errors.addresses?.[index]?.country?.message}
                    {...register(`addresses.${index}.country`)}
                  />
                </div>
              </div>
            ))}
          </div>
        </Card>

        <Card title="4. Tax & Registration Details" subtitle="India statutory identifiers">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
            <Input
              label="GSTIN"
              placeholder="24AABCR1234F1Z5"
              error={errors.gstin?.message}
              {...register('gstin')}
            />
            <Input
              label="PAN"
              placeholder="AABCR1234F"
              error={errors.pan?.message}
              {...register('pan')}
            />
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

        <Card title="5. Commercial Information & Remarks">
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
              error={errors.creditPeriodDays?.message}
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
            <Input label="Applicable Tax Info" {...register('taxInfo')} />
            <div className="flex items-center pt-6">
              <label className="flex items-center gap-2 text-sm font-medium text-[#1E1F22]">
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
          <Button type="button" variant="outline" onClick={handleCancel}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            leftIcon={<Save className="h-4 w-4" />}
            isLoading={createMutation.isPending}
          >
            Create Vendor
          </Button>
        </div>
      </form>
    </div>
  );
}
