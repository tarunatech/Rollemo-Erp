import { zodResolver } from '@hookform/resolvers/zod';
import { Building2, Save } from 'lucide-react';
import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { z } from 'zod';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import {
  useOrganizationQuery,
  useUpdateOrganizationMutation,
} from '@/modules/admin/hooks/useAdmin';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

const organizationFormSchema = z.object({
  name: z.string().trim().min(2, 'Organization name is required').max(200),
  legalName: z.string().trim().min(2, 'Legal name is required').max(255),
  code: z.string().trim().min(2, 'Organization code is required').max(50),
  gstin: z.string().trim().max(30).optional().or(z.literal('')),
  registeredAddress: z.string().trim().max(1000).optional().or(z.literal('')),
  country: z.string().trim().min(2, 'Country is required').max(100),
  state: z.string().trim().max(100).optional().or(z.literal('')),
  city: z.string().trim().max(100).optional().or(z.literal('')),
  contactEmail: z
    .string()
    .trim()
    .email('Invalid email address')
    .max(255)
    .optional()
    .or(z.literal('')),
  contactNumber: z.string().trim().max(40).optional().or(z.literal('')),
  website: z
    .string()
    .trim()
    .url('Must be a valid URL (e.g. https://rollamo.in)')
    .max(255)
    .optional()
    .or(z.literal('')),
  defaultCurrency: z.string().trim().min(3).max(10),
  timezone: z.string().trim().min(2).max(80),
  isActive: z.boolean(),
});

type OrganizationFormValues = z.infer<typeof organizationFormSchema>;

export function OrganizationProfilePage() {
  const user = useAuthStore((s) => s.user);
  const canManage = hasAnyPermission(user, ['admin.organization.manage', 'settings.system.update']);

  const { data: org, isLoading, isError, error, refetch } = useOrganizationQuery();
  const updateMutation = useUpdateOrganizationMutation();

  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isDirty },
  } = useForm<OrganizationFormValues>({
    resolver: zodResolver(organizationFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      name: '',
      legalName: '',
      code: '',
      gstin: '',
      registeredAddress: '',
      country: 'India',
      state: '',
      city: '',
      contactEmail: '',
      contactNumber: '',
      website: '',
      defaultCurrency: 'INR',
      timezone: 'Asia/Kolkata',
      isActive: true,
    },
  });

  useEffect(() => {
    if (org) {
      reset({
        name: org.name,
        legalName: org.legalName,
        code: org.code,
        gstin: org.gstin ?? '',
        registeredAddress: org.registeredAddress ?? '',
        country: org.country,
        state: org.state ?? '',
        city: org.city ?? '',
        contactEmail: org.contactEmail ?? '',
        contactNumber: org.contactNumber ?? '',
        website: org.website ?? '',
        defaultCurrency: org.defaultCurrency,
        timezone: org.timezone,
        isActive: org.isActive,
      });
    }
  }, [org, reset]);

  const onSubmit = async (values: OrganizationFormValues) => {
    await updateMutation.mutateAsync({
      name: values.name,
      legalName: values.legalName,
      code: values.code.toUpperCase(),
      gstin: values.gstin || null,
      registeredAddress: values.registeredAddress || null,
      country: values.country,
      state: values.state || null,
      city: values.city || null,
      contactEmail: values.contactEmail || null,
      contactNumber: values.contactNumber || null,
      website: values.website || null,
      defaultCurrency: values.defaultCurrency.toUpperCase(),
      timezone: values.timezone,
      isActive: values.isActive,
    });
  };

  if (isLoading) return <LoadingState label="Loading organization profile..." />;
  if (isError) {
    return (
      <ErrorState
        message={error instanceof Error ? error.message : 'Failed to load organization profile'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization Profile"
        description="Single-location company profile and legal registration details for Rollamo Die & Tool Pvt. Ltd."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Administration' },
          { label: 'Organization Profile' },
        ]}
        actions={
          <Badge tone={org?.isActive ? 'success' : 'danger'}>
            {org?.isActive ? 'Active' : 'Inactive'}
          </Badge>
        }
      />

      <form onSubmit={(e) => void handleSubmit(onSubmit)(e)} className="space-y-6" noValidate>
        <Card
          title="Identity & Registration"
          subtitle="Primary legal and tax identifiers"
          actions={<Building2 className="h-4 w-4 text-[#5C5F66]" />}
        >
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <Input
              label="Organization Name *"
              error={errors.name?.message}
              disabled={!canManage}
              {...register('name')}
            />
            <Input
              label="Legal Name *"
              error={errors.legalName?.message}
              disabled={!canManage}
              {...register('legalName')}
            />
            <Input
              label="Organization Code *"
              error={errors.code?.message}
              disabled={!canManage}
              {...register('code')}
            />
            <Input
              label="GSTIN / Tax ID"
              placeholder="e.g. 24AABCR1234F1Z5"
              error={errors.gstin?.message}
              disabled={!canManage}
              {...register('gstin')}
            />
            <Select
              label="Default Currency *"
              disabled={!canManage}
              options={[
                { value: 'INR', label: 'INR (₹)' },
                { value: 'USD', label: 'USD ($)' },
                { value: 'EUR', label: 'EUR (€)' },
              ]}
              {...register('defaultCurrency')}
            />
            <Select
              label="Timezone *"
              disabled={!canManage}
              options={[
                { value: 'Asia/Kolkata', label: 'Asia/Kolkata (IST)' },
                { value: 'UTC', label: 'UTC' },
                { value: 'America/Detroit', label: 'America/Detroit (EST)' },
              ]}
              {...register('timezone')}
            />
          </div>
        </Card>

        <Card title="Address & Contact Details" subtitle="Registered single-location facility details">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
            <div className="md:col-span-2 lg:col-span-3">
              <Input
                label="Registered Address"
                error={errors.registeredAddress?.message}
                disabled={!canManage}
                {...register('registeredAddress')}
              />
            </div>
            <Input
              label="City"
              error={errors.city?.message}
              disabled={!canManage}
              {...register('city')}
            />
            <Input
              label="State"
              error={errors.state?.message}
              disabled={!canManage}
              {...register('state')}
            />
            <Input
              label="Country *"
              error={errors.country?.message}
              disabled={!canManage}
              {...register('country')}
            />
            <Input
              label="Contact Email"
              type="email"
              error={errors.contactEmail?.message}
              disabled={!canManage}
              {...register('contactEmail')}
            />
            <Input
              label="Contact Number"
              error={errors.contactNumber?.message}
              disabled={!canManage}
              {...register('contactNumber')}
            />
            <Input
              label="Website"
              placeholder="https://www.rollamo.in"
              error={errors.website?.message}
              disabled={!canManage}
              {...register('website')}
            />
          </div>
        </Card>

        {canManage && (
          <div className="flex justify-end">
            <Button
              type="submit"
              variant="primary"
              leftIcon={<Save className="h-4 w-4" />}
              isLoading={updateMutation.isPending}
              disabled={!isDirty}
            >
              Save Organization Profile
            </Button>
          </div>
        )}
      </form>
    </div>
  );
}
