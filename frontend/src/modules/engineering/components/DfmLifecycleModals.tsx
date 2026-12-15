import { useState } from 'react';
import { z } from 'zod';
import { Button, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission, isSuperAdminUser } from '@/modules/auth/utils/permissions';
import { useEnquiryAssigneeUsersQuery } from '@/modules/enquiries/hooks/useEnquiries';
import { useAuthStore } from '@/store/auth.store';
import type {
  DfmReviewDetailRecord,
  DrawingRevisionRecord,
  ReopenDfmReviewPayload,
  StartDfmReviewPayload,
} from '../types/engineering.types';
import { getSafeEngineeringErrorMessage } from '../utils/engineeringApiError';

const uuidSchema = z.string().trim().uuid('Enter a valid active user UUID.');

function EngineerPicker({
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
          { value: '__custom__', label: 'Enter Engineer User UUID...' },
        ]}
      />
      {showCustomUuid && (
        <Input
          label="Engineer User UUID"
          placeholder="00000000-0000-0000-0000-000000000000"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          hint="Full user directory requires admin.users.view or settings.users.read permission."
        />
      )}
    </div>
  );
}

export function StartDfmReviewModal({
  open,
  revisions,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  revisions: DrawingRevisionRecord[];
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: StartDfmReviewPayload) => Promise<void>;
}) {
  const activeRevisions = revisions.filter((r) => r.status === 'ACTIVE');
  const [targetRevisionId, setTargetRevisionId] = useState(activeRevisions[0]?.id ?? '');
  const [waiverReason, setWaiverReason] = useState('');
  const [assignedEngineerId, setAssignedEngineerId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setError(null);
    const rev = targetRevisionId.trim();
    const waiver = waiverReason.trim();
    const eng = assignedEngineerId.trim();

    if (eng && !uuidSchema.safeParse(eng).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }
    if (!rev && waiver && waiver.length < 5) {
      setError('No-drawing waiver rationale must be at least 5 characters.');
      return;
    }

    try {
      await onConfirm({
        assignedEngineerId: eng || null,
        targetRevisionId: rev || null,
        noDrawingWaiverReason: rev ? null : waiver || null,
      });
      onClose();
    } catch (err) {
      setError(getSafeEngineeringErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Initiate DFM Review Cycle"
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
            Start DFM Review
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

        <Select
          label="Target Active Drawing Revision (Optional)"
          value={targetRevisionId}
          onChange={(e) => {
            setTargetRevisionId(e.target.value);
            if (e.target.value) setWaiverReason('');
          }}
          options={[
            { value: '', label: 'Proceed without revision yet (Optional)' },
            ...activeRevisions.map((r) => ({
              value: r.id,
              label: `${r.seriesKey} ${r.revisionCode} (#${r.revisionNumber})`,
            })),
          ]}
        />

        {!targetRevisionId && (
          <Input
            label="No-Drawing Waiver Rationale (Optional at creation)"
            value={waiverReason}
            onChange={(e) => setWaiverReason(e.target.value)}
            placeholder="e.g. Standard catalog blank without separate drawing"
          />
        )}

        <EngineerPicker
          open={open}
          label="Assigned Engineer (Optional)"
          value={assignedEngineerId}
          onChange={setAssignedEngineerId}
        />
      </div>
    </Modal>
  );
}

export function AssignDfmEngineerModal({
  open,
  review,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  review: DfmReviewDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (assignedEngineerId: string | null) => Promise<void>;
}) {
  const [selectedEngineerId, setSelectedEngineerId] = useState(review.assignedEngineerId ?? '');
  const [error, setError] = useState<string | null>(null);

  const handleSave = async () => {
    setError(null);
    const trimmed = selectedEngineerId.trim();
    if (trimmed && !uuidSchema.safeParse(trimmed).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm(trimmed || null);
      onClose();
    } catch (err) {
      setError(getSafeEngineeringErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Assign Engineer — ${review.dfmNumber}`}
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
        <EngineerPicker
          open={open}
          label="Assigned Engineer"
          value={selectedEngineerId}
          onChange={setSelectedEngineerId}
        />
      </div>
    </Modal>
  );
}

export type DfmTransitionActionType =
  | 'start-review'
  | 'request-clarification'
  | 'resume-review'
  | 'submit'
  | 'approve'
  | 'reject'
  | 'cancel';

const TRANSITION_CONFIG: Record<
  DfmTransitionActionType,
  {
    title: string;
    confirmLabel: string;
    requiresReason: boolean;
    variant: 'primary' | 'danger';
    helper: string;
  }
> = {
  'start-review': {
    title: 'Move DFM Review to In Review',
    confirmLabel: 'Start Execution',
    requiresReason: false,
    variant: 'primary',
    helper: 'Marks review cycle active for technical evaluation.',
  },
  'request-clarification': {
    title: 'Request Customer Clarification',
    confirmLabel: 'Request Clarification',
    requiresReason: true,
    variant: 'primary',
    helper: 'Records a commercial clarification activity and notifies the commercial owner.',
  },
  'resume-review': {
    title: 'Resume DFM Review',
    confirmLabel: 'Resume Review',
    requiresReason: false,
    variant: 'primary',
    helper: 'Returns the review to In Review after clarification details have been received.',
  },
  submit: {
    title: 'Submit DFM Review for Approval',
    confirmLabel: 'Submit for Approval',
    requiresReason: false,
    variant: 'primary',
    helper:
      'Requires feasibility outcome, recommended material & process, risk level, engineering summary, and active target revision or waiver.',
  },
  approve: {
    title: 'Approve DFM Review',
    confirmLabel: 'Approve DFM Review',
    requiresReason: false,
    variant: 'primary',
    helper:
      'Marks this RFQ line item DFM_APPROVED and unlocks Costing. If all active items are approved, the RFQ automatically advances to COSTING_READY.',
  },
  reject: {
    title: 'Reject DFM Review',
    confirmLabel: 'Reject DFM Review',
    requiresReason: true,
    variant: 'danger',
    helper: 'Rejects the DFM review and returns the line item to PENDING_REVIEW.',
  },
  cancel: {
    title: 'Cancel DFM Review',
    confirmLabel: 'Cancel DFM Review',
    requiresReason: true,
    variant: 'danger',
    helper: 'Cancels the active DFM review cycle and returns the line item to PENDING_REVIEW.',
  },
};

export function DfmTransitionModal({
  open,
  action,
  review,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  action: DfmTransitionActionType;
  review: DfmReviewDetailRecord;
  isPending: boolean;
  onClose: () => void;
  onConfirm: (text: string) => Promise<void>;
}) {
  const currentUser = useAuthStore((s) => s.user);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);
  const cfg = TRANSITION_CONFIG[action];

  const isSameUserApproval =
    action === 'approve' &&
    currentUser?.id &&
    review.submittedBy === currentUser.id &&
    !isSuperAdminUser(currentUser);

  const handleConfirm = async () => {
    setError(null);
    const trimmed = text.trim();
    if (cfg.requiresReason && trimmed.length < 3) {
      const msg = 'Provide a reason (minimum 3 characters) to proceed.';
      setReasonError(msg);
      setError(msg);
      return;
    }
    setReasonError(null);
    try {
      await onConfirm(trimmed);
      onClose();
    } catch (err) {
      setError(getSafeEngineeringErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`${cfg.title} (${review.dfmNumber})`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant={cfg.variant}
            size="sm"
            isLoading={isPending}
            onClick={() => void handleConfirm()}
          >
            {cfg.confirmLabel}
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
            Notice: You submitted this review. Unless self-approval override is enabled on the
            server, backend policy requires a different engineering approver and will return a 409
            conflict.
          </div>
        )}

        <p className="text-xs text-[#5C5F66]">{cfg.helper}</p>

        <div>
          <label
            htmlFor="dfm-transition-notes"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            {cfg.requiresReason ? (
              <>
                Reason
                <span className="ml-0.5 text-rose-600" aria-hidden="true">
                  *
                </span>
              </>
            ) : (
              'Notes (Optional)'
            )}
          </label>
          <textarea
            id="dfm-transition-notes"
            rows={3}
            value={text}
            onBlur={() => {
              if (cfg.requiresReason && text.trim().length < 3) {
                setReasonError('Provide a reason (minimum 3 characters) to proceed.');
              }
            }}
            onChange={(e) => {
              const val = e.target.value;
              setText(val);
              if (reasonError && (!cfg.requiresReason || val.trim().length >= 3)) {
                setReasonError(null);
              }
            }}
            placeholder={
              cfg.requiresReason
                ? 'Provide technical justification or decision reason...'
                : 'Optional transition notes...'
            }
            className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none ${
              reasonError ? 'border-rose-500' : 'border-[#E5E2DA]'
            }`}
          />
          {reasonError && <p className="mt-1 text-xs text-rose-600">{reasonError}</p>}
        </div>
      </div>
    </Modal>
  );
}

export function ReopenDfmReviewModal({
  open,
  review,
  revisions,
  isPending,
  onClose,
  onConfirm,
}: {
  open: boolean;
  review: DfmReviewDetailRecord;
  revisions: DrawingRevisionRecord[];
  isPending: boolean;
  onClose: () => void;
  onConfirm: (payload: ReopenDfmReviewPayload) => Promise<void>;
}) {
  const eligibleRevisions = revisions.filter(
    (rev) => rev.status === 'ACTIVE' && rev.id !== review.targetRevisionId,
  );
  const [targetRevisionId, setTargetRevisionId] = useState(eligibleRevisions[0]?.id ?? '');
  const [reason, setReason] = useState('');
  const [assignedEngineerId, setAssignedEngineerId] = useState(review.assignedEngineerId ?? '');
  const [error, setError] = useState<string | null>(null);
  const [reasonError, setReasonError] = useState<string | null>(null);

  const handleConfirm = async () => {
    setError(null);
    if (!targetRevisionId) {
      setError(
        'Upload or register a new active drawing revision different from the approved revision before reopening.',
      );
      return;
    }
    if (reason.trim().length < 3) {
      const msg = 'Reopen reason must be at least 3 characters.';
      setReasonError(msg);
      setError(msg);
      return;
    }
    setReasonError(null);
    const eng = assignedEngineerId.trim();
    if (eng && !uuidSchema.safeParse(eng).success) {
      setError('Enter a valid active User UUID or choose Unassigned.');
      return;
    }

    try {
      await onConfirm({
        targetRevisionId,
        reason: reason.trim(),
        assignedEngineerId: eng || null,
      });
      onClose();
    } catch (err) {
      setError(getSafeEngineeringErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={`Reopen Approved DFM (${review.dfmNumber})`}
      footer={
        <>
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            isLoading={isPending}
            disabled={eligibleRevisions.length === 0}
            onClick={() => void handleConfirm()}
          >
            Reopen Engineering Cycle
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

        <div className="rounded border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Reopening marks <span className="font-mono font-semibold">{review.dfmNumber}</span> as{' '}
          <strong>SUPERSEDED</strong>, returns the item to <strong>DFM_IN_PROGRESS</strong>, moves a{' '}
          <strong>COSTING_READY</strong> RFQ back to <strong>FEASIBILITY_PENDING</strong>, and logs
          downstream Costing engineering invalidation events.
        </div>

        {eligibleRevisions.length === 0 ? (
          <div className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs text-[#5C5F66]">
            No newly active drawing revision is available yet. Upload or register a new active
            drawing revision first, then reopen this approved DFM review.
          </div>
        ) : (
          <Select
            label="New Target Active Drawing Revision *"
            value={targetRevisionId}
            onChange={(e) => setTargetRevisionId(e.target.value)}
            options={eligibleRevisions.map((r) => ({
              value: r.id,
              label: `${r.seriesKey} ${r.revisionCode} (#${r.revisionNumber})`,
            }))}
          />
        )}

        <div>
          <label
            htmlFor="reopen-dfm-reason"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Reopen Reason
            <span className="ml-0.5 text-rose-600" aria-hidden="true">
              *
            </span>
          </label>
          <textarea
            id="reopen-dfm-reason"
            rows={3}
            value={reason}
            onBlur={() => {
              if (reason.trim().length < 3) {
                setReasonError('Reopen reason must be at least 3 characters.');
              }
            }}
            onChange={(e) => {
              const val = e.target.value;
              setReason(val);
              if (reasonError && val.trim().length >= 3) {
                setReasonError(null);
              }
            }}
            placeholder="e.g. Customer issued revised drawing Rev B modifying hole pattern"
            className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none ${
              reasonError ? 'border-rose-500' : 'border-[#E5E2DA]'
            }`}
          />
          {reasonError && <p className="mt-1 text-xs text-rose-600">{reasonError}</p>}
        </div>

        <EngineerPicker
          open={open}
          label="Assigned Engineer"
          value={assignedEngineerId}
          onChange={setAssignedEngineerId}
        />
      </div>
    </Modal>
  );
}
