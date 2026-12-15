import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, useWatch } from 'react-hook-form';
import { z } from 'zod';
import { Button, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useEnquiryAssigneeUsersQuery } from '@/modules/enquiries/hooks/useEnquiries';
import { useAuthStore } from '@/store/auth.store';
import {
  RFQ_STATUS_TRANSITIONS,
  transitionRfqStatusFormSchema,
  type TransitionRfqStatusFormValues,
} from '../schemas/rfq.schema';
import type { RfqDetailRecord, RfqStatus } from '../types/rfqs.types';
import { getSafeRfqErrorMessage } from '../utils/rfqApiError';
import { formatRfqStatusLabel } from '../utils/rfqFormat';

const assignUuidSchema = z.string().trim().uuid('Enter a valid active user UUID');

export function AssignRfqModal({
  open,
  rfq,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  rfq: RfqDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (assignedToUserId: string | null) => Promise<void>;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const canReadUsers = hasAnyPermission(currentUser, ['admin.users.view', 'settings.users.read']);
  const { data: usersPage } = useEnquiryAssigneeUsersQuery(open && canReadUsers);

  const [selectedUserId, setSelectedUserId] = useState(rfq.assignedToUserId ?? '');
  const [showCustomUuid, setShowCustomUuid] = useState(false);
  const [customUserId, setCustomUserId] = useState(rfq.assignedToUserId ?? '');
  const [error, setError] = useState<string | null>(null);

  const activeUsers = usersPage?.data ?? [];

  const handleSave = async () => {
    setError(null);
    const candidate = canReadUsers || showCustomUuid ? (canReadUsers ? selectedUserId : customUserId) : selectedUserId;
    const trimmed = candidate.trim();

    if (trimmed.length > 0 && !assignUuidSchema.safeParse(trimmed).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm(trimmed.length > 0 ? trimmed : null);
      onClose();
    } catch (err) {
      setError(getSafeRfqErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign ${rfq.rfqNumber}`}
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
                ? [{ value: currentUser.id, label: `${currentUser.email} (Assign to Me)` }]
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
            <p className="text-xs text-[#5C5F66]">
              Choose self-assignment, keep current owner, or unassign this RFQ.
            </p>
            <div className="flex flex-wrap gap-2">
              {currentUser && (
                <Button
                  type="button"
                  size="sm"
                  variant={selectedUserId === currentUser.id && !showCustomUuid ? 'primary' : 'outline'}
                  onClick={() => {
                    setShowCustomUuid(false);
                    setSelectedUserId(currentUser.id);
                  }}
                >
                  Assign to Me ({currentUser.email})
                </Button>
              )}
              {rfq.assignedTo && rfq.assignedTo.id !== currentUser?.id && (
                <Button
                  type="button"
                  size="sm"
                  variant={selectedUserId === rfq.assignedTo.id && !showCustomUuid ? 'secondary' : 'outline'}
                  onClick={() => {
                    setShowCustomUuid(false);
                    setSelectedUserId(rfq.assignedTo!.id);
                  }}
                >
                  Keep {rfq.assignedTo.email}
                </Button>
              )}
              <Button
                type="button"
                size="sm"
                variant={!selectedUserId && !showCustomUuid ? 'secondary' : 'outline'}
                onClick={() => {
                  setShowCustomUuid(false);
                  setSelectedUserId('');
                }}
              >
                Unassign
              </Button>
            </div>

            <button
              type="button"
              onClick={() => setShowCustomUuid((prev) => !prev)}
              className="text-xs font-medium text-[#5C5F66] underline hover:text-[#1E1F22]"
            >
              {showCustomUuid ? 'Hide custom user ID input' : 'Assign another user by ID'}
            </button>

            {showCustomUuid && (
              <Input
                label="Target User UUID"
                placeholder="Active user UUID"
                value={customUserId}
                onChange={(e) => setCustomUserId(e.target.value)}
              />
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

export function TransitionRfqStatusModal({
  open,
  rfq,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  rfq: RfqDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: { status: RfqStatus; reason: string | null }) => Promise<void>;
}) {
  const allowedNext = RFQ_STATUS_TRANSITIONS[rfq.status];
  const activeItemCount = rfq.items.filter((i) => i.status !== 'CANCELLED').length;
  const defaultTarget = allowedNext[0] ?? rfq.status;
  const [serverError, setServerError] = useState<string | null>(null);

  const {
    register,
    control,
    handleSubmit,
    formState: { errors },
  } = useForm<TransitionRfqStatusFormValues>({
    resolver: zodResolver(transitionRfqStatusFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: {
      status: defaultTarget,
      reason: '',
    },
  });

  const selectedStatus = useWatch({ control, name: 'status' });
  const needsActiveItemsWarning =
    selectedStatus === 'FEASIBILITY_PENDING' && activeItemCount === 0;
  const isDestructive = selectedStatus === 'CANCELLED' || selectedStatus === 'CLOSED';

  const submitTransition = async (values: TransitionRfqStatusFormValues) => {
    setServerError(null);
    try {
      await onConfirm({
        status: values.status,
        reason: values.reason.trim() || null,
      });
      onClose();
    } catch (err) {
      setServerError(getSafeRfqErrorMessage(err));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Update Status for ${rfq.rfqNumber}`}>
      <form
        onSubmit={(e) => void handleSubmit(submitTransition)(e)}
        className="space-y-4"
        noValidate
      >
        {serverError && (
          <div role="alert" className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {serverError}
          </div>
        )}

        <p className="text-xs text-[#5C5F66]">
          Current status:{' '}
          <span className="font-semibold text-[#1E1F22]">
            {formatRfqStatusLabel(rfq.status)}
          </span>
          . Only transitions allowed by backend lifecycle rules are shown.
        </p>

        <Select
          name="status"
          label="Next Status *"
          error={errors.status?.message}
          options={allowedNext.map((s) => ({
            value: s,
            label: formatRfqStatusLabel(s),
          }))}
          {...register('status')}
        />

        {needsActiveItemsWarning && (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Cannot submit to Feasibility Pending without at least one active RFQ item. Add a line
            item first before confirming.
          </div>
        )}

        {isDestructive && (
          <div className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
            Transitioning to <span className="font-semibold">{selectedStatus}</span> is terminal;
            the RFQ and its items will become read-only.
          </div>
        )}

        <Input
          label="Transition Note / Reason (Optional)"
          placeholder="Optional note for commercial activity history"
          maxLength={1000}
          error={errors.reason?.message}
          {...register('reason')}
        />

        <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            type="submit"
            variant={isDestructive ? 'danger' : 'primary'}
            size="sm"
            isLoading={isPending}
            disabled={allowedNext.length === 0 || needsActiveItemsWarning}
          >
            Confirm Transition
          </Button>
        </div>
      </form>
    </Modal>
  );
}
