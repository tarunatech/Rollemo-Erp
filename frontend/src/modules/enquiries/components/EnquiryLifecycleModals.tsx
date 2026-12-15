import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import { useEnquiryAssigneeUsersQuery } from '../hooks/useEnquiries';
import {
  closeEnquiryFormSchema,
  convertEnquiryToRfqFormSchema,
  ENQUIRY_CLOSE_TRANSITIONS,
  toConvertEnquiryToRfqPayload,
  type CloseEnquiryFormValues,
  type ConvertEnquiryToRfqFormValues,
} from '../schemas/enquiry.schema';
import type {
  EnquiryDetailRecord,
  EnquiryTerminalStatus,
  LinkedRfqSummary,
} from '../types/enquiries.types';
import { getSafeEnquiryErrorMessage } from '../utils/enquiryApiError';

export function MarkInReviewModal({
  open,
  enquiry,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  enquiry: EnquiryDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (reason: string | null) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setError(null);
    try {
      await onConfirm(reason.trim() || null);
      setReason('');
      onClose();
    } catch (err) {
      setError(getSafeEnquiryErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Move Enquiry to Review"
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" isLoading={isPending} onClick={() => void handleConfirm()}>
            Confirm In Review
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}
        <p className="text-sm text-[#1E1F22]">
          Transition <span className="font-mono font-semibold">{enquiry.enquiryNumber}</span> (
          {enquiry.subject}) from <span className="font-semibold">NEW</span> to{' '}
          <span className="font-semibold">IN REVIEW</span>?
        </p>
        <Input
          label="Review Note (Optional)"
          placeholder="e.g. Initial commercial scope verified"
          maxLength={1000}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </Modal>
  );
}

const assignUuidSchema = z.string().trim().uuid('Enter a valid active user UUID');

export function AssignEnquiryModal({
  open,
  enquiry,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  enquiry: EnquiryDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (assignedToUserId: string | null) => Promise<void>;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const canReadUsers = hasAnyPermission(currentUser, ['admin.users.view', 'settings.users.read']);
  const { data: usersPage } = useEnquiryAssigneeUsersQuery(open && canReadUsers);

  const [selectedUserId, setSelectedUserId] = useState(enquiry.assignedToUserId ?? '');
  const [manualUserId, setManualUserId] = useState(enquiry.assignedToUserId ?? '');
  const [error, setError] = useState<string | null>(null);

  const activeUsers = usersPage?.data ?? [];

  const handleSave = async () => {
    setError(null);
    const candidate = canReadUsers ? selectedUserId : manualUserId;
    const trimmed = candidate.trim();

    if (trimmed.length > 0 && !assignUuidSchema.safeParse(trimmed).success) {
      setError('Enter a valid User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm(trimmed.length > 0 ? trimmed : null);
      onClose();
    } catch (err) {
      setError(getSafeEnquiryErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign ${enquiry.enquiryNumber}`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button variant="primary" size="sm" isLoading={isPending} onClick={() => void handleSave()}>
            Save Assignment
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {error}
          </div>
        )}

        {canReadUsers ? (
          <Select
            label="Assigned User"
            value={selectedUserId}
            onChange={(e) => setSelectedUserId(e.target.value)}
            options={[
              { value: '', label: 'Unassigned' },
              ...(currentUser
                ? [{ value: currentUser.id, label: `${currentUser.email} (Me)` }]
                : []),
              ...activeUsers
                .filter((u) => u.id !== currentUser?.id)
                .map((u) => {
                  const fullName = u.employeeProfile
                    ? `${u.employeeProfile.firstName} ${u.employeeProfile.lastName}`.trim()
                    : '';
                  return {
                    value: u.id,
                    label: fullName ? `${fullName} (${u.email})` : u.email,
                  };
                }),
            ]}
          />
        ) : (
          <div className="space-y-3">
            <Input
              label="Assignee User ID (UUID)"
              placeholder="Leave blank to unassign"
              value={manualUserId}
              onChange={(e) => setManualUserId(e.target.value)}
              hint="Assign admin.users.view to pick users by name or email."
            />
            {currentUser && (
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setManualUserId(currentUser.id)}
                >
                  Assign to Me
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setManualUserId('')}
                >
                  Unassign
                </Button>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function CloseEnquiryModal({
  open,
  enquiry,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  enquiry: EnquiryDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: { status: EnquiryTerminalStatus; closureReason: string | null }) => Promise<void>;
}) {
  const allowedStatuses = ENQUIRY_CLOSE_TRANSITIONS[enquiry.status];
  const defaultStatus: EnquiryTerminalStatus = allowedStatuses[0] ?? 'CLOSED';
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<CloseEnquiryFormValues>({
    resolver: zodResolver(closeEnquiryFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      status: defaultStatus,
      closureReason: '',
    },
  });

  const selectedStatus = useWatch({ control, name: 'status' });
  const requiresReason = selectedStatus === 'LOST' || selectedStatus === 'CANCELLED';

  const submitClose = async (values: CloseEnquiryFormValues) => {
    setServerError(null);
    try {
      await onConfirm({
        status: values.status,
        closureReason: values.closureReason.trim() || null,
      });
      onClose();
    } catch (err) {
      setServerError(getSafeEnquiryErrorMessage(err));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Close Enquiry ${enquiry.enquiryNumber}`}>
      <form onSubmit={(e) => void handleSubmit(submitClose)(e)} className="space-y-4" noValidate>
        {serverError && (
          <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {serverError}
          </div>
        )}

        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Closing an enquiry moves it into a terminal state. Terminal enquiries are read-only and
          cannot be reopened or modified.
        </div>

        <Select
          label="Closure Outcome *"
          error={errors.status?.message}
          options={allowedStatuses.map((status) => ({
            value: status,
            label: status,
          }))}
          {...register('status')}
        />

        <div className="flex flex-col gap-1">
          <label
            htmlFor="closureReason"
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Closure Reason {requiresReason ? '*' : '(Optional)'}
          </label>
          <textarea
            id="closureReason"
            rows={3}
            maxLength={2000}
            placeholder={
              requiresReason
                ? 'Required explanation (e.g. Lost on pricing, customer shelved program)...'
                : 'Optional commercial summary or closure note...'
            }
            className={cn(
              'w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]',
              errors.closureReason ? 'border-rose-500' : 'border-[#E5E2DA]',
            )}
            {...register('closureReason')}
          />
          {errors.closureReason && (
            <span className="text-xs text-rose-600">{errors.closureReason.message}</span>
          )}
        </div>

        <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="danger" size="sm" isLoading={isPending}>
            Confirm Closure
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ConvertToRfqModal({
  open,
  enquiry,
  isPending,
  onClose,
  onConverted,
  onConfirm,
}: {
  open: boolean;
  enquiry: EnquiryDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConverted: (rfq: LinkedRfqSummary) => void;
  onConfirm: (payload: ReturnType<typeof toConvertEnquiryToRfqPayload>) => Promise<LinkedRfqSummary>;
}) {
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm<ConvertEnquiryToRfqFormValues>({
    resolver: zodResolver(convertEnquiryToRfqFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      customerRfqRef: '',
      submissionDeadline: '',
      currency: '',
      commercialTerms: '',
      deliveryExpectations: '',
    },
  });

  const handleConvert = async (values: ConvertEnquiryToRfqFormValues) => {
    setServerError(null);
    try {
      const createdRfq = await onConfirm(toConvertEnquiryToRfqPayload(values));
      onConverted(createdRfq);
      onClose();
    } catch (err) {
      setServerError(getSafeEnquiryErrorMessage(err));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Convert ${enquiry.enquiryNumber} to RFQ`}>
      <form onSubmit={(e) => void handleSubmit(handleConvert)(e)} className="space-y-4" noValidate>
        {serverError && (
          <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {serverError}
          </div>
        )}

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs text-[#1E1F22]">
          <p>
            <span className="font-semibold">Enquiry:</span> {enquiry.enquiryNumber} —{' '}
            {enquiry.subject}
          </p>
          <p className="mt-1">
            <span className="font-semibold">Customer:</span>{' '}
            {enquiry.customer
              ? `${enquiry.customer.customerCode} — ${enquiry.customer.name}`
              : enquiry.customerId}
          </p>
          <p className="mt-1 text-[#5C5F66]">
            Creates a formal RFQ in status <span className="font-semibold">RECEIVED</span> and marks
            this enquiry as <span className="font-semibold">RFQ CREATED</span>.
          </p>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Customer RFQ Reference"
            placeholder="Optional customer RFQ no."
            maxLength={120}
            error={errors.customerRfqRef?.message}
            {...register('customerRfqRef')}
          />
          <Input
            label="Submission Deadline"
            type="date"
            error={errors.submissionDeadline?.message}
            {...register('submissionDeadline')}
          />
          <Input
            label="Currency Override"
            placeholder="Blank uses customer default"
            maxLength={3}
            error={errors.currency?.message}
            {...register('currency')}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="convertCommercialTerms"
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Commercial Terms (Optional)
          </label>
          <textarea
            id="convertCommercialTerms"
            rows={2}
            maxLength={8000}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            {...register('commercialTerms')}
          />
        </div>

        <div className="flex flex-col gap-1">
          <label
            htmlFor="convertDeliveryExpectations"
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Delivery Expectations (Optional)
          </label>
          <textarea
            id="convertDeliveryExpectations"
            rows={2}
            maxLength={4000}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            {...register('deliveryExpectations')}
          />
        </div>

        <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            Convert to RFQ
          </Button>
        </div>
      </form>
    </Modal>
  );
}
