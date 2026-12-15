import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Plus, Save, Search } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Button, Card, Input, Select } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import {
  useEnquiryAssigneeUsersQuery,
  useEnquiryCustomerContactsQuery,
  useEnquiryCustomerOptionsQuery,
} from '../hooks/useEnquiries';
import {
  ENQUIRY_PRIORITIES,
  ENQUIRY_SOURCES,
  enquiryMasterFormSchema,
  type EnquiryMasterFormValues,
} from '../schemas/enquiry.schema';
import type { EnquiryCustomerSummary } from '../types/enquiries.types';
import { formatEnquirySourceLabel } from '../utils/enquiryFormat';

interface EnquiryMasterFormProps {
  mode: 'create' | 'edit';
  initialValues: EnquiryMasterFormValues;
  initialCustomer?: EnquiryCustomerSummary | null;
  canEditCustomer: boolean;
  customerLockReason?: string | null;
  isSubmitting: boolean;
  serverError: string | null;
  submitLabel: string;
  onSubmit: (
    values: EnquiryMasterFormValues,
    setError: UseFormSetError<EnquiryMasterFormValues>,
  ) => Promise<void>;
  onCancel: (isDirty: boolean) => void;
}

export function EnquiryMasterForm({
  mode,
  initialValues,
  initialCustomer,
  canEditCustomer,
  customerLockReason,
  isSubmitting,
  serverError,
  submitLabel,
  onSubmit,
  onCancel,
}: EnquiryMasterFormProps) {
  const user = useAuthStore((s) => s.user);
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canCreateCustomer = hasPermission(user, 'crm.customers.create');
  const canReadUsers = hasAnyPermission(user, ['admin.users.view', 'settings.users.read']);

  const [customerSearch, setCustomerSearch] = useState('');
  const debouncedCustomerSearch = useDebounce(customerSearch.trim(), 250);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty, isSubmitting: rhfSubmitting },
  } = useForm<EnquiryMasterFormValues>({
    resolver: zodResolver(enquiryMasterFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  const selectedCustomerId = useWatch({ control, name: 'customerId' }) || '';
  const busy = isSubmitting || rhfSubmitting;

  const { data: customerPage, isLoading: loadingCustomers } = useEnquiryCustomerOptionsQuery(
    debouncedCustomerSearch,
    canReadCustomers && canEditCustomer,
  );
  const { data: contacts, isLoading: loadingContacts } = useEnquiryCustomerContactsQuery(
    selectedCustomerId,
    canReadCustomers && Boolean(selectedCustomerId),
  );
  const { data: assigneeUsersPage } = useEnquiryAssigneeUsersQuery(
    mode === 'create' && canReadUsers,
  );

  const fetchedCustomers = customerPage?.data ?? [];
  const customerOptions = [
    ...(initialCustomer &&
    !fetchedCustomers.some((c) => c.id === initialCustomer.id)
      ? [initialCustomer]
      : []),
    ...fetchedCustomers,
  ];

  const handleCustomerSelect = (nextCustomerId: string) => {
    setValue('customerId', nextCustomerId, { shouldDirty: true, shouldValidate: true });
    setValue('contactId', '', { shouldDirty: true });
  };

  const activeUsers = assigneeUsersPage?.data ?? [];
  const assigneeOptions: Array<{ value: string; label: string }> = [
    { value: '', label: 'Unassigned' },
    ...(user
      ? [
          {
            value: user.id,
            label: `${user.email} (Me)`,
          },
        ]
      : []),
    ...activeUsers
      .filter((u) => u.id !== user?.id)
      .map((u) => {
        const fullName = u.employeeProfile
          ? `${u.employeeProfile.firstName} ${u.employeeProfile.lastName}`.trim()
          : '';
        return {
          value: u.id,
          label: fullName ? `${fullName} (${u.email})` : u.email,
        };
      }),
  ];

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
            <p className="font-semibold">Unable to save enquiry</p>
            <p className="text-xs text-rose-700">{serverError}</p>
          </div>
        </div>
      )}

      <Card
        title="1. Customer & Contact"
        subtitle="Link the enquiry to an existing active customer record and optional commercial contact"
        actions={
          canCreateCustomer && canEditCustomer ? (
            <Link to={ROUTES.CUSTOMER_CREATE}>
              <Button type="button" variant="outline" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                New Customer
              </Button>
            </Link>
          ) : undefined
        }
      >
        {!canEditCustomer ? (
          <div className="space-y-4">
            <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
              {customerLockReason ||
                'Customer cannot be reassigned at the current enquiry lifecycle stage.'}
            </div>
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Customer
                </span>
                <div className="flex h-9 items-center rounded-md border border-[#E5E2DA] bg-[#F5F4F0] px-3 text-sm font-medium text-[#1E1F22]">
                  {initialCustomer
                    ? `${initialCustomer.customerCode} — ${initialCustomer.name}`
                    : selectedCustomerId}
                </div>
              </div>

              {canReadCustomers ? (
                <Select
                  label="Customer Contact"
                  error={errors.contactId?.message}
                  disabled={loadingContacts}
                  options={[
                    { value: '', label: loadingContacts ? 'Loading contacts...' : 'No specific contact' },
                    ...(contacts ?? []).map((c) => ({
                      value: c.id,
                      label: `${c.name}${c.isPrimary ? ' (Primary)' : ''}${c.designation ? ` — ${c.designation}` : ''}`,
                    })),
                  ]}
                  {...register('contactId')}
                />
              ) : (
                <Input
                  label="Contact ID (Optional UUID)"
                  placeholder="Enter contact UUID if applicable"
                  error={errors.contactId?.message}
                  {...register('contactId')}
                />
              )}
            </div>
          </div>
        ) : canReadCustomers ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="enquiryCustomerSearch"
                  className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Filter Customers
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
                  <input
                    id="enquiryCustomerSearch"
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Type customer code, name, GSTIN, or city..."
                    className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-9 pr-3 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
                  />
                </div>
              </div>

              <Select
                name="customerId"
                label="Customer *"
                aria-invalid={Boolean(errors.customerId)}
                error={errors.customerId?.message}
                value={selectedCustomerId}
                onChange={(e) => handleCustomerSelect(e.target.value)}
                disabled={loadingCustomers}
                options={[
                  {
                    value: '',
                    label: loadingCustomers
                      ? 'Searching active customers...'
                      : customerOptions.length === 0
                        ? 'No active customers matched search'
                        : 'Select an active customer...',
                  },
                  ...customerOptions.map((c) => ({
                    value: c.id,
                    label: `${c.customerCode} — ${c.name}`,
                  })),
                ]}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <Select
                label="Customer Contact (Optional)"
                error={errors.contactId?.message}
                disabled={!selectedCustomerId || loadingContacts}
                options={[
                  {
                    value: '',
                    label: !selectedCustomerId
                      ? 'Select a customer first'
                      : loadingContacts
                        ? 'Loading active contacts...'
                        : 'No specific contact',
                  },
                  ...(contacts ?? []).map((c) => ({
                    value: c.id,
                    label: `${c.name}${c.isPrimary ? ' (Primary)' : ''}${c.designation ? ` — ${c.designation}` : ''}`,
                  })),
                ]}
                {...register('contactId')}
              />

              {selectedCustomerId && (
                <div className="flex items-end pb-1">
                  <Link
                    to={ROUTES.customerDetail(selectedCustomerId)}
                    className="text-xs font-semibold text-[#1E1F22] underline hover:text-[#8A6600]"
                  >
                    Open selected Customer record
                  </Link>
                </div>
              )}
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Customer ID (UUID) *"
              placeholder="Enter valid customer UUID"
              aria-invalid={Boolean(errors.customerId)}
              error={errors.customerId?.message}
              hint="Assign crm.customers.read to browse customers by name and code."
              {...register('customerId')}
            />
            <Input
              label="Contact ID (Optional UUID)"
              placeholder="Enter valid contact UUID"
              error={errors.contactId?.message}
              {...register('contactId')}
            />
          </div>
        )}
      </Card>

      <Card
        title="2. Enquiry Details & Schedule"
        subtitle="Commercial subject, source channel, urgency, and response timeline"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <div className="md:col-span-2 lg:col-span-3">
            <Input
              label="Subject / Title *"
              placeholder="e.g. Progressive Stamping Die for Stator Core (Rev B)"
              maxLength={255}
              aria-invalid={Boolean(errors.subject)}
              error={errors.subject?.message}
              {...register('subject')}
            />
          </div>

          <Select
            label="Source Channel"
            error={errors.source?.message}
            options={ENQUIRY_SOURCES.map((src) => ({
              value: src,
              label: formatEnquirySourceLabel(src),
            }))}
            {...register('source')}
          />

          <Select
            label="Priority"
            error={errors.priority?.message}
            options={ENQUIRY_PRIORITIES.map((prio) => ({
              value: prio,
              label: prio,
            }))}
            {...register('priority')}
          />

          {mode === 'create' && (
            <Select
              label="Assigned Owner (Optional)"
              error={errors.assignedToUserId?.message}
              options={assigneeOptions}
              {...register('assignedToUserId')}
            />
          )}

          <Input
            label="Received Date"
            type="date"
            aria-invalid={Boolean(errors.receivedAt)}
            error={errors.receivedAt?.message}
            {...register('receivedAt')}
          />

          <Input
            label="Target Quote Date"
            type="date"
            aria-invalid={Boolean(errors.targetQuoteDate)}
            error={errors.targetQuoteDate?.message}
            {...register('targetQuoteDate')}
          />
        </div>
      </Card>

      <Card
        title="3. Technical Requirements & Notes"
        subtitle="Scope summary, material expectations, or commercial background; line items are structured upon RFQ conversion."
      >
        <div className="flex flex-col gap-1">
          <label
            htmlFor="enquiryDescription"
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Description / Requirements
          </label>
          <textarea
            id="enquiryDescription"
            rows={4}
            maxLength={4000}
            placeholder="Describe part scope, annual volumes, tooling requirements, customer notes, or target delivery expectations..."
            aria-invalid={Boolean(errors.description)}
            className={cn(
              'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
              errors.description ? 'border-rose-500' : 'border-[#E5E2DA]',
            )}
            {...register('description')}
          />
          {errors.description && (
            <span className="text-xs text-rose-600">{errors.description.message}</span>
          )}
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
