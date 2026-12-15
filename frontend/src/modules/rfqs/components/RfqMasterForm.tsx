import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Plus, Save, Search, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Badge, Button, Card, Input, Select } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAllPermissions, hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import {
  useEnquiryAssigneeUsersQuery,
  useEnquiryCustomerContactsQuery,
  useEnquiryCustomerOptionsQuery,
} from '@/modules/enquiries/hooks/useEnquiries';
import { isEnquiryConvertibleStatus } from '@/modules/enquiries/schemas/enquiry.schema';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import { useRfqConvertibleEnquiryOptionsQuery } from '../hooks/useRfqs';
import {
  getDefaultRfqItemFormValues,
  rfqItemFormSchema,
  rfqMasterFormSchema,
  toCreateRfqItemPayload,
  type RfqItemFormValues,
  type RfqMasterFormValues,
} from '../schemas/rfq.schema';
import type {
  CreateRfqItemPayload,
  RfqCustomerSummary,
  RfqEnquirySummary,
} from '../types/rfqs.types';

interface RfqMasterFormProps {
  mode: 'create' | 'edit';
  initialValues: RfqMasterFormValues;
  lockedCustomer?: RfqCustomerSummary | null;
  lockedEnquiry?: RfqEnquirySummary | null;
  isSubmitting: boolean;
  serverError: string | null;
  submitLabel: string;
  onSubmit: (
    values: RfqMasterFormValues,
    initialItems: CreateRfqItemPayload[],
    setError: UseFormSetError<RfqMasterFormValues>,
  ) => Promise<void>;
  onCancel: (isDirty: boolean) => void;
}

export function RfqMasterForm({
  mode,
  initialValues,
  lockedCustomer,
  lockedEnquiry,
  isSubmitting,
  serverError,
  submitLabel,
  onSubmit,
  onCancel,
}: RfqMasterFormProps) {
  const user = useAuthStore((s) => s.user);
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canCreateCustomer = hasPermission(user, 'crm.customers.create');
  const canLinkEnquiry = hasAllPermissions(user, [
    'enquiries.records.read',
    'enquiries.records.update',
  ]);
  const canReadUsers = hasAnyPermission(user, ['admin.users.view', 'settings.users.read']);

  const [customerSearch, setCustomerSearch] = useState('');
  const debouncedCustomerSearch = useDebounce(customerSearch.trim(), 250);
  const [stagedItems, setStagedItems] = useState<CreateRfqItemPayload[]>([]);
  const [draftItem, setDraftItem] = useState<RfqItemFormValues>(getDefaultRfqItemFormValues);
  const [draftItemError, setDraftItemError] = useState<string | null>(null);
  const [draftItemFieldErrors, setDraftItemFieldErrors] = useState<
    Partial<Record<'customerPartNumber' | 'partName' | 'quantity' | 'uom' | 'targetPrice', string>>
  >({});
  const [showManualAssigneeId, setShowManualAssigneeId] = useState(false);

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty, isSubmitting: rhfSubmitting },
  } = useForm<RfqMasterFormValues>({
    resolver: zodResolver(rfqMasterFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  const selectedCustomerId = useWatch({ control, name: 'customerId' }) || '';
  const selectedEnquiryId = useWatch({ control, name: 'enquiryId' }) || '';
  const selectedAssigneeId = useWatch({ control, name: 'assignedToUserId' }) || '';
  const busy = isSubmitting || rhfSubmitting;

  const { data: customerPage, isLoading: loadingCustomers } = useEnquiryCustomerOptionsQuery(
    debouncedCustomerSearch,
    mode === 'create' && canReadCustomers,
  );
  const { data: contacts, isLoading: loadingContacts } = useEnquiryCustomerContactsQuery(
    selectedCustomerId,
    canReadCustomers && Boolean(selectedCustomerId),
  );
  const { data: enquiriesPage, isLoading: loadingEnquiries } = useRfqConvertibleEnquiryOptionsQuery(
    selectedCustomerId,
    mode === 'create' && canLinkEnquiry && Boolean(selectedCustomerId),
  );
  const { data: assigneeUsersPage } = useEnquiryAssigneeUsersQuery(
    mode === 'create' && canReadUsers,
  );

  const fetchedCustomers = customerPage?.data ?? [];
  const convertibleEnquiries = (enquiriesPage?.data ?? []).filter((e) =>
    isEnquiryConvertibleStatus(e.status),
  );

  const handleCustomerSelect = (nextCustomerId: string) => {
    setValue('customerId', nextCustomerId, { shouldDirty: true, shouldValidate: true });
    setValue('contactId', '', { shouldDirty: true });
    setValue('enquiryId', '', { shouldDirty: true });

    const matched = fetchedCustomers.find((c) => c.id === nextCustomerId);
    if (matched?.currency) {
      setValue('currency', matched.currency, { shouldDirty: true });
    }
  };

  const handleEnquirySelect = (nextEnquiryId: string) => {
    setValue('enquiryId', nextEnquiryId, { shouldDirty: true, shouldValidate: true });
    const matched = convertibleEnquiries.find((e) => e.id === nextEnquiryId);
    if (matched) {
      if (matched.contactId) {
        setValue('contactId', matched.contactId, { shouldDirty: true });
      }
      if (matched.assignedToUserId) {
        setValue('assignedToUserId', matched.assignedToUserId, { shouldDirty: true });
      }
    }
  };

  const handleAddStagedItem = () => {
    setDraftItemError(null);
    const parsed = rfqItemFormSchema.safeParse(draftItem);
    if (!parsed.success) {
      const nextFieldErrors: typeof draftItemFieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (
          typeof key === 'string' &&
          (key === 'customerPartNumber' ||
            key === 'partName' ||
            key === 'quantity' ||
            key === 'uom' ||
            key === 'targetPrice') &&
          !nextFieldErrors[key]
        ) {
          nextFieldErrors[key] = issue.message;
        }
      }
      setDraftItemFieldErrors(nextFieldErrors);
      const firstErr = parsed.error.issues[0]?.message ?? 'Invalid RFQ item fields';
      setDraftItemError(firstErr);
      return;
    }
    setDraftItemFieldErrors({});
    setStagedItems((prev) => [...prev, toCreateRfqItemPayload(parsed.data)]);
    setDraftItem(getDefaultRfqItemFormValues());
  };

  const activeUsers = assigneeUsersPage?.data ?? [];
  const assigneeOptions: Array<{ value: string; label: string }> = [
    { value: '', label: 'Unassigned' },
    ...(user ? [{ value: user.id, label: `${user.email} (Assign to Me)` }] : []),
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
      onSubmit={(e) => void handleSubmit((values) => onSubmit(values, stagedItems, setError))(e)}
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
            <p className="font-semibold">Unable to save RFQ</p>
            <p className="text-xs text-rose-700">{serverError}</p>
          </div>
        </div>
      )}

      <Card
        title="1. Customer, Source Enquiry & Contact"
        subtitle="Associate this RFQ with an active customer and optionally convert a commercial enquiry"
        actions={
          mode === 'create' && canCreateCustomer ? (
            <Link to={ROUTES.CUSTOMER_CREATE}>
              <Button type="button" variant="outline" size="sm" leftIcon={<Plus className="h-3.5 w-3.5" />}>
                New Customer
              </Button>
            </Link>
          ) : undefined
        }
      >
        {mode === 'edit' ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Customer (Locked)
                </span>
                <div className="flex h-9 items-center rounded-md border border-[#E5E2DA] bg-[#F5F4F0] px-3 text-sm font-medium text-[#1E1F22]">
                  {lockedCustomer
                    ? `${lockedCustomer.customerCode} — ${lockedCustomer.name}`
                    : selectedCustomerId}
                </div>
              </div>

              <div className="flex flex-col gap-1">
                <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Source Enquiry
                </span>
                <div className="flex h-9 items-center rounded-md border border-[#E5E2DA] bg-[#F5F4F0] px-3 text-sm font-medium text-[#1E1F22]">
                  {lockedEnquiry
                    ? `${lockedEnquiry.enquiryNumber} — ${lockedEnquiry.subject}`
                    : 'Standalone RFQ (No Enquiry Linked)'}
                </div>
              </div>
            </div>

            {canReadCustomers ? (
              <Select
                name="contactId"
                label="Customer Contact (Optional)"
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
                placeholder="Enter valid contact UUID"
                error={errors.contactId?.message}
                {...register('contactId')}
              />
            )}
          </div>
        ) : canReadCustomers ? (
          <div className="space-y-4">
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-1">
                <label
                  htmlFor="rfqCustomerSearch"
                  className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
                >
                  Filter Customers
                </label>
                <div className="relative">
                  <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#8E929B]" />
                  <input
                    id="rfqCustomerSearch"
                    type="text"
                    value={customerSearch}
                    onChange={(e) => setCustomerSearch(e.target.value)}
                    placeholder="Type customer code, name, or GSTIN..."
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
                      : fetchedCustomers.length === 0
                        ? 'No active customers matched search'
                        : 'Select an active customer...',
                  },
                  ...fetchedCustomers.map((c) => ({
                    value: c.id,
                    label: `${c.customerCode} — ${c.name} (${c.currency})`,
                  })),
                ]}
              />
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {canLinkEnquiry ? (
                <Select
                  name="enquiryId"
                  label="Link / Convert Enquiry (Optional)"
                  error={errors.enquiryId?.message}
                  value={selectedEnquiryId}
                  onChange={(e) => handleEnquirySelect(e.target.value)}
                  disabled={!selectedCustomerId || loadingEnquiries}
                  options={[
                    {
                      value: '',
                      label: !selectedCustomerId
                        ? 'Select customer first'
                        : loadingEnquiries
                          ? 'Loading convertible enquiries...'
                          : 'Standalone RFQ (No Enquiry)',
                    },
                    ...convertibleEnquiries.map((enq) => ({
                      value: enq.id,
                      label: `${enq.enquiryNumber} — ${enq.subject} (${enq.status})`,
                    })),
                  ]}
                />
              ) : (
                <div className="flex flex-col justify-end">
                  <p className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
                    Standalone RFQ mode. Linking an Enquiry requires `enquiries.records.update`.
                  </p>
                </div>
              )}

              <Select
                name="contactId"
                label="Customer Contact (Optional)"
                error={errors.contactId?.message}
                disabled={!selectedCustomerId || loadingContacts}
                options={[
                  {
                    value: '',
                    label: !selectedCustomerId
                      ? 'Select a customer first'
                      : loadingContacts
                        ? 'Loading contacts...'
                        : 'No specific contact',
                  },
                  ...(contacts ?? []).map((c) => ({
                    value: c.id,
                    label: `${c.name}${c.isPrimary ? ' (Primary)' : ''}${c.designation ? ` — ${c.designation}` : ''}`,
                  })),
                ]}
                {...register('contactId')}
              />
            </div>

            {selectedEnquiryId && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
                Submitting with a selected Enquiry uses the backend Enquiry-to-RFQ conversion
                workflow and sets the RFQ status to <span className="font-semibold">RECEIVED</span>.
              </div>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <Input
              label="Customer ID (UUID) *"
              placeholder="Enter active customer UUID"
              error={errors.customerId?.message}
              {...register('customerId')}
            />
            <Input
              label="Contact ID (Optional UUID)"
              placeholder="Enter contact UUID"
              error={errors.contactId?.message}
              {...register('contactId')}
            />
          </div>
        )}
      </Card>

      <Card
        title="2. RFQ Schedule & Commercial Header"
        subtitle="Customer RFQ reference, dates, currency, and assignment"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Customer RFQ Reference"
            placeholder="e.g. CUST-RFQ-2026-88"
            maxLength={120}
            error={errors.customerRfqRef?.message}
            {...register('customerRfqRef')}
          />

          <Input
            label="Currency"
            placeholder="Default customer currency (e.g. INR)"
            maxLength={3}
            error={errors.currency?.message}
            {...register('currency')}
          />

          <Input
            label="RFQ Date"
            type="date"
            error={errors.rfqDate?.message}
            {...register('rfqDate')}
          />

          <Input
            label="Submission Deadline"
            type="date"
            error={errors.submissionDeadline?.message}
            {...register('submissionDeadline')}
          />

          {mode === 'create' && (
            canReadUsers ? (
              <Select
                name="assignedToUserId"
                label="Assigned Owner (Optional)"
                error={errors.assignedToUserId?.message}
                options={assigneeOptions}
                {...register('assignedToUserId')}
              />
            ) : (
              <div className="flex flex-col gap-1">
                <label className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Assigned Owner
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant={selectedAssigneeId === user?.id ? 'primary' : 'outline'}
                    onClick={() =>
                      setValue('assignedToUserId', user?.id ?? '', { shouldDirty: true })
                    }
                    disabled={!user}
                  >
                    Assign to Me
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant={!selectedAssigneeId ? 'secondary' : 'outline'}
                    onClick={() => setValue('assignedToUserId', '', { shouldDirty: true })}
                  >
                    Unassigned
                  </Button>
                  <button
                    type="button"
                    onClick={() => setShowManualAssigneeId((prev) => !prev)}
                    className="text-xs font-medium text-[#5C5F66] underline hover:text-[#1E1F22]"
                  >
                    {showManualAssigneeId ? 'Hide User ID' : 'Assign another user by ID'}
                  </button>
                </div>
                {showManualAssigneeId && (
                  <Input
                    placeholder="Optional active user UUID"
                    error={errors.assignedToUserId?.message}
                    {...register('assignedToUserId')}
                  />
                )}
              </div>
            )
          )}
        </div>
      </Card>

      <Card
        title="3. Commercial Terms & Delivery Expectations"
        subtitle="Payment expectations, Incoterms, packaging, and delivery notes"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-1">
            <label
              htmlFor="rfqCommercialTerms"
              className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Commercial Terms
            </label>
            <textarea
              id="rfqCommercialTerms"
              rows={3}
              maxLength={8000}
              placeholder="Payment terms, tooling amortization terms, price validity expectations..."
              className={cn(
                'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
                errors.commercialTerms ? 'border-rose-500' : 'border-[#E5E2DA]',
              )}
              {...register('commercialTerms')}
            />
          </div>

          <div className="flex flex-col gap-1">
            <label
              htmlFor="rfqDeliveryExpectations"
              className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Delivery Expectations
            </label>
            <textarea
              id="rfqDeliveryExpectations"
              rows={3}
              maxLength={4000}
              placeholder="Lead time expectations, PPAP samples schedule, dispatch location..."
              className={cn(
                'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
                errors.deliveryExpectations ? 'border-rose-500' : 'border-[#E5E2DA]',
              )}
              {...register('deliveryExpectations')}
            />
          </div>
        </div>
      </Card>

      {mode === 'create' && (
        <Card
          title={`4. Initial RFQ Line Items (${stagedItems.length})`}
          subtitle="Optional — add requested customer parts now or manage line items after creation on the RFQ Detail screen."
        >
          <div className="space-y-4">
            {draftItemError && (
              <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
                {draftItemError}
              </div>
            )}

            <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-6">
              <Input
                label="Customer Part No. *"
                placeholder="PART-001"
                value={draftItem.customerPartNumber}
                error={draftItemFieldErrors.customerPartNumber}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftItem((prev) => ({ ...prev, customerPartNumber: val }));
                  if (draftItemFieldErrors.customerPartNumber && val.trim()) {
                    setDraftItemFieldErrors((prev) => ({ ...prev, customerPartNumber: undefined }));
                  }
                }}
              />
              <Input
                label="Part Name *"
                placeholder="Bracket Stamping"
                value={draftItem.partName}
                error={draftItemFieldErrors.partName}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftItem((prev) => ({ ...prev, partName: val }));
                  if (draftItemFieldErrors.partName && val.trim()) {
                    setDraftItemFieldErrors((prev) => ({ ...prev, partName: undefined }));
                  }
                }}
              />
              <Input
                label="Quantity *"
                placeholder="100.000"
                value={draftItem.quantity}
                error={draftItemFieldErrors.quantity}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftItem((prev) => ({ ...prev, quantity: val }));
                  if (draftItemFieldErrors.quantity && val.trim()) {
                    setDraftItemFieldErrors((prev) => ({ ...prev, quantity: undefined }));
                  }
                }}
              />
              <Input
                label="UOM *"
                placeholder="NOS"
                value={draftItem.uom}
                error={draftItemFieldErrors.uom}
                onChange={(e) => {
                  const val = e.target.value;
                  setDraftItem((prev) => ({ ...prev, uom: val }));
                  if (draftItemFieldErrors.uom && val.trim()) {
                    setDraftItemFieldErrors((prev) => ({ ...prev, uom: undefined }));
                  }
                }}
              />
              <Input
                label="Material Spec"
                placeholder="IS 513 CR1"
                value={draftItem.materialSpec}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, materialSpec: e.target.value }))}
              />
              <Input
                label="Target Price"
                placeholder="Optional"
                value={draftItem.targetPrice}
                error={draftItemFieldErrors.targetPrice}
                onChange={(e) => setDraftItem((prev) => ({ ...prev, targetPrice: e.target.value }))}
              />
            </div>

            <div className="flex justify-end">
              <Button
                type="button"
                size="sm"
                variant="outline"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={handleAddStagedItem}
              >
                Add Line Item
              </Button>
            </div>

            {stagedItems.length > 0 && (
              <div className="divide-y divide-[#E5E2DA] rounded-md border border-[#E5E2DA]">
                {stagedItems.map((item, idx) => (
                  <div
                    key={`${item.customerPartNumber}-${idx}`}
                    className="flex flex-wrap items-center justify-between gap-2 p-3 text-xs"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge tone="neutral">Line {idx + 1}</Badge>
                      <span className="font-mono font-semibold text-[#1E1F22]">
                        {item.customerPartNumber}
                      </span>
                      <span className="font-medium text-[#1E1F22]">{item.partName}</span>
                      <span className="text-[#5C5F66]">
                        Qty: {item.quantity} {item.uom}
                      </span>
                      {item.materialSpec && (
                        <span className="text-[#5C5F66]">• {item.materialSpec}</span>
                      )}
                      {item.targetPrice && (
                        <span className="text-[#5C5F66]">• Target: {item.targetPrice}</span>
                      )}
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      leftIcon={<Trash2 className="h-3.5 w-3.5 text-rose-600" />}
                      onClick={() =>
                        setStagedItems((prev) => prev.filter((_, itemIdx) => itemIdx !== idx))
                      }
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </Card>
      )}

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
