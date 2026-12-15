import { zodResolver } from '@hookform/resolvers/zod';
import { useState } from 'react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { z } from 'zod';
import { Button, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission, isSuperAdminUser } from '@/modules/auth/utils/permissions';
import { useEnquiryAssigneeUsersQuery } from '@/modules/enquiries/hooks/useEnquiries';
import { useAuthStore } from '@/store/auth.store';
import {
  COSTING_PRICING_METHODS,
  costingHeaderFormSchema,
  getDefaultCreateSheetFormValues,
  toCreateSheetPayload,
  type CostingHeaderFormValues,
} from '../schemas/costing.schema';
import type {
  CostingSheetDetailRecord,
  CreateCostingSheetPayload,
  ReviseCostingSheetPayload,
} from '../types/costing.types';
import {
  applyCostingApiFieldErrors,
  COSTING_HEADER_ALLOWED_FIELDS,
  getSafeCostingErrorMessage,
} from '../utils/costingApiError';
import { formatCostingLabel } from '../utils/costingFormat';

const uuidSchema = z.string().trim().uuid('Enter a valid active user UUID.');

function CostingAssigneePicker({
  open,
  label,
  value,
  onChange,
}: {
  open: boolean;
  label: string;
  value: string;
  onChange: (nextUserId: string) => void;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const canReadUsers = hasAnyPermission(currentUser, ['admin.users.view', 'settings.users.read']);
  const { data: usersPage } = useEnquiryAssigneeUsersQuery(open && canReadUsers);
  const [showCustomUuid, setShowCustomUuid] = useState(false);

  const activeUsers = usersPage?.data ?? [];

  if (canReadUsers) {
    return (
      <Select
        label={label}
        value={value}
        onChange={(e) => onChange(e.target.value)}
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
    );
  }

  return (
    <div className="space-y-2">
      <Select
        label={label}
        value={showCustomUuid ? '__custom__' : value}
        onChange={(e) => {
          if (e.target.value === '__custom__') {
            setShowCustomUuid(true);
            return;
          }
          setShowCustomUuid(false);
          onChange(e.target.value);
        }}
        options={[
          { value: '', label: 'Unassigned' },
          ...(currentUser
            ? [{ value: currentUser.id, label: `${currentUser.email} (Assign to Me)` }]
            : []),
          { value: '__custom__', label: 'Enter User UUID...' },
        ]}
      />
      {showCustomUuid && (
        <Input
          label="Estimator User UUID"
          placeholder="00000000-0000-0000-0000-000000000000"
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
      )}
    </div>
  );
}

export function CreateCostingSheetModal({
  open,
  defaultQty,
  defaultUom,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  defaultQty: string;
  defaultUom: string;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: CreateCostingSheetPayload) => Promise<void>;
}) {
  const [assignedToUserId, setAssignedToUserId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const {
    register,
    handleSubmit,
    setError: setFieldError,
    formState: { errors },
  } = useForm<CostingHeaderFormValues>({
    resolver: zodResolver(costingHeaderFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: getDefaultCreateSheetFormValues(defaultQty, defaultUom),
  });

  const submitForm = async (
    values: CostingHeaderFormValues,
    formSetError: UseFormSetError<CostingHeaderFormValues>,
  ) => {
    setError(null);
    const trimmedAssignee = assignedToUserId.trim();
    if (trimmedAssignee && !uuidSchema.safeParse(trimmedAssignee).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm(toCreateSheetPayload(values, trimmedAssignee || null));
      onClose();
    } catch (err) {
      setError(applyCostingApiFieldErrors(err, formSetError, COSTING_HEADER_ALLOWED_FIELDS));
    }
  };

  return (
    <Modal open={open} onClose={onClose} title="Create Initial Costing Sheet">
      <form
        onSubmit={(e) => void handleSubmit((v) => submitForm(v, setFieldError))(e)}
        className="space-y-4"
        noValidate
      >
        {error && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Currency Code *"
            maxLength={3}
            error={errors.currencyCode?.message}
            {...register('currencyCode')}
          />
          <Input
            label="Exchange Rate to INR *"
            error={errors.exchangeRateToInr?.message}
            {...register('exchangeRateToInr')}
          />
          <Input
            label="Base Batch Quantity *"
            error={errors.baseQuantity?.message}
            {...register('baseQuantity')}
          />
          <Input
            label="Unit of Measure *"
            maxLength={30}
            error={errors.unitOfMeasure?.message}
            {...register('unitOfMeasure')}
          />
          <Select
            label="Pricing Method *"
            error={errors.pricingMethod?.message}
            options={COSTING_PRICING_METHODS.map((m) => ({
              value: m,
              label: formatCostingLabel(m),
            }))}
            {...register('pricingMethod')}
          />
          <Input
            label="Target Margin / Markup % *"
            error={errors.targetMarginOrMarkupPct?.message}
            {...register('targetMarginOrMarkupPct')}
          />
          <Input
            label="Contingency % *"
            error={errors.contingencyPct?.message}
            {...register('contingencyPct')}
          />
          <Input
            label="Validity (Days) *"
            error={errors.validityDays?.message}
            {...register('validityDays')}
          />
        </div>

        <CostingAssigneePicker
          open={open}
          label="Assigned Costing Engineer (Optional)"
          value={assignedToUserId}
          onChange={setAssignedToUserId}
        />

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            Create Draft Costing
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ReviseCostingSheetModal({
  open,
  sourceSheet,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  sourceSheet: CostingSheetDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: ReviseCostingSheetPayload) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [copyChildren, setCopyChildren] = useState(true);
  const [assignedToUserId, setAssignedToUserId] = useState(sourceSheet.assignedToUserId ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setError(null);
    const trimmed = reason.trim();
    if (trimmed.length < 3) {
      setError('Revision reason is required (minimum 3 characters).');
      return;
    }
    const trimmedAssignee = assignedToUserId.trim();
    if (trimmedAssignee && !uuidSchema.safeParse(trimmedAssignee).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm({
        reason: trimmed,
        copyChildren,
        assignedToUserId: trimmedAssignee || null,
      });
      onClose();
    } catch (err) {
      setError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Revise ${sourceSheet.costingNumber} (v${sourceSheet.versionNumber})`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={isPending}
            onClick={() => void handleConfirm()}
          >
            Create Draft Revision
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        <p className="text-xs text-[#5C5F66]">
          Creates a new editable <strong>DRAFT</strong> revision linked to the latest approved DFM
          baseline while preserving <span className="font-mono">{sourceSheet.costingNumber}</span>{' '}
          immutably.
        </p>

        <div>
          <label
            htmlFor="revise-costing-reason"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Revision Reason *
          </label>
          <textarea
            id="revise-costing-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Updated material RM price and incorporated revised DFM Rev B cycle"
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
          />
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
            checked={copyChildren}
            onChange={(e) => setCopyChildren(e.target.checked)}
          />
          Copy existing materials, operations, charges, and quantity breaks into new draft
        </label>

        <CostingAssigneePicker
          open={open}
          label="Assigned Costing Engineer"
          value={assignedToUserId}
          onChange={setAssignedToUserId}
        />
      </div>
    </Modal>
  );
}

export function AssignCostingSheetModal({
  open,
  sheet,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  sheet: CostingSheetDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (assignedToUserId: string | null) => Promise<void>;
}) {
  const [assignedToUserId, setAssignedToUserId] = useState(sheet.assignedToUserId ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    const trimmed = assignedToUserId.trim();
    if (trimmed && !uuidSchema.safeParse(trimmed).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm(trimmed || null);
      onClose();
    } catch (err) {
      setError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign ${sheet.costingNumber}`}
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
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}
        <CostingAssigneePicker
          open={open}
          label="Assigned Costing Engineer"
          value={assignedToUserId}
          onChange={setAssignedToUserId}
        />
      </div>
    </Modal>
  );
}

export type CostingTransitionActionType = 'submit' | 'approve' | 'reject' | 'cancel';

const COSTING_TRANSITION_META: Record<
  CostingTransitionActionType,
  {
    title: string;
    confirmLabel: string;
    requiresReason: boolean;
    variant: 'primary' | 'danger';
    helper: string;
  }
> = {
  submit: {
    title: 'Submit Costing Sheet for Approval',
    confirmLabel: 'Submit for Approval',
    requiresReason: false,
    variant: 'primary',
    helper:
      'Requires valid approved engineering baseline, at least one material or process line, and an up-to-date calculation hash.',
  },
  approve: {
    title: 'Approve Costing Sheet Snapshot',
    confirmLabel: 'Approve Costing',
    requiresReason: false,
    variant: 'primary',
    helper:
      'Freezes this costing sheet as APPROVED, supersedes any older approved version on this item, and marks the RFQ item COSTED.',
  },
  reject: {
    title: 'Reject Costing Sheet',
    confirmLabel: 'Reject Costing',
    requiresReason: true,
    variant: 'danger',
    helper:
      'Moves this submitted sheet to REJECTED. To revise figures afterward, create a new revision copying child lines.',
  },
  cancel: {
    title: 'Cancel Costing Sheet',
    confirmLabel: 'Cancel Costing',
    requiresReason: true,
    variant: 'danger',
    helper: 'Marks this active draft/submitted costing sheet as CANCELLED.',
  },
};

export function CostingTransitionModal({
  open,
  action,
  sheet,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  action: CostingTransitionActionType;
  sheet: CostingSheetDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (text: string) => Promise<void>;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const meta = COSTING_TRANSITION_META[action];

  const isSameUserApproval =
    action === 'approve' &&
    Boolean(currentUser?.id) &&
    sheet.submittedBy === currentUser?.id &&
    !isSuperAdminUser(currentUser);

  const handleConfirm = async () => {
    setError(null);
    const trimmed = text.trim();
    if (meta.requiresReason && trimmed.length < 3) {
      setError('Provide a reason (minimum 3 characters) to proceed.');
      return;
    }

    try {
      await onConfirm(trimmed);
      onClose();
    } catch (err) {
      setError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${meta.title} (${sheet.costingNumber})`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant={meta.variant}
            size="sm"
            isLoading={isPending}
            onClick={() => void handleConfirm()}
          >
            {meta.confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {error}
          </div>
        )}

        {isSameUserApproval && (
          <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            Notice: You submitted this costing sheet. Unless self-approval override is enabled on
            the server, backend policy enforces segregation of duties and will return 403 Forbidden.
          </div>
        )}

        <p className="text-xs text-[#5C5F66]">{meta.helper}</p>

        <div>
          <label
            htmlFor="costing-transition-text"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            {meta.requiresReason ? 'Reason *' : 'Notes (Optional)'}
          </label>
          <textarea
            id="costing-transition-text"
            rows={3}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder={
              meta.requiresReason
                ? 'Provide commercial or technical reason...'
                : 'Optional approval or submission notes...'
            }
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
          />
        </div>
      </div>
    </Modal>
  );
}
