import { useState } from 'react';
import { Button, Input, Modal } from '@/components/ui';

function ModalTextarea({
  label,
  rows = 3,
  value,
  required,
  placeholder,
  onChange,
}: {
  label: string;
  rows?: number;
  value: string;
  required?: boolean;
  placeholder?: string;
  onChange: (e: React.ChangeEvent<HTMLTextAreaElement>) => void;
}) {
  return (
    <div>
      <label className="mb-1 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
        {label}
      </label>
      <textarea
        rows={rows}
        value={value}
        required={required}
        placeholder={placeholder}
        onChange={onChange}
        className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
      />
    </div>
  );
}

export type QuotationLifecycleActionType =
  | 'submit'
  | 'approve'
  | 'reject'
  | 'returnToDraft'
  | 'issue'
  | 'send'
  | 'accept'
  | 'expire'
  | 'cancel';

interface QuotationTransitionModalProps {
  action: QuotationLifecycleActionType | null;
  displayNumber: string;
  defaultRecipientEmail?: string | null;
  isSelfApprovalRisk?: boolean;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (payload: {
    action: QuotationLifecycleActionType;
    text1: string;
    text2: string;
    dateValue: string;
  }) => Promise<void>;
}

const ACTION_CONFIG: Record<
  QuotationLifecycleActionType,
  {
    title: string;
    description: string;
    confirmLabel: string;
    variant: 'primary' | 'danger';
  }
> = {
  submit: {
    title: 'Submit Quotation for Approval',
    description:
      'Requires at least one PAYMENT clause and one DELIVERY clause. Locks financial fields from draft editing.',
    confirmLabel: 'Submit for Approval',
    variant: 'primary',
  },
  approve: {
    title: 'Approve Quotation',
    description:
      'Commercial approval authorizes issuing the official customer PDF. Note: the user who submitted cannot approve their own quotation.',
    confirmLabel: 'Approve Quotation',
    variant: 'primary',
  },
  reject: {
    title: 'Reject Quotation',
    description:
      'Rejects the submitted quotation with a documented reason so the estimator can revise or return it to DRAFT.',
    confirmLabel: 'Reject Quotation',
    variant: 'danger',
  },
  returnToDraft: {
    title: 'Return Quotation to DRAFT',
    description: 'Reopens this quotation in DRAFT so commercial lines or terms can be modified.',
    confirmLabel: 'Return to DRAFT',
    variant: 'primary',
  },
  issue: {
    title: 'Issue Official Quotation & Generate PDF',
    description:
      'Locks commercial parameters permanently for this revision, assigns issue/validity dates, and persists the official issued PDF copy.',
    confirmLabel: 'Issue Quotation',
    variant: 'primary',
  },
  send: {
    title: 'Record Quotation Delivery',
    description:
      'Records external delivery metadata (recipient email and timestamp) on this issued quotation. This ERP does not dispatch automated email.',
    confirmLabel: 'Record Sent Delivery',
    variant: 'primary',
  },
  accept: {
    title: 'Record Customer Acceptance',
    description:
      'Marks the quotation as ACCEPTED using the customer purchase order reference and acceptance date (between issue date and valid-until date).',
    confirmLabel: 'Mark as Accepted',
    variant: 'primary',
  },
  expire: {
    title: 'Mark Quotation as EXPIRED',
    description:
      'Marks an issued/sent quotation as EXPIRED when evaluated on a date strictly after its Valid Until date.',
    confirmLabel: 'Mark Expired',
    variant: 'danger',
  },
  cancel: {
    title: 'Cancel Quotation',
    description: 'Permanently cancels this quotation revision with an audit reason.',
    confirmLabel: 'Cancel Quotation',
    variant: 'danger',
  },
};

function todayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export function QuotationTransitionModal({
  action,
  displayNumber,
  defaultRecipientEmail,
  isSelfApprovalRisk,
  isPending,
  serverError,
  onClose,
  onConfirm,
}: QuotationTransitionModalProps) {
  const [text1, setText1] = useState(() =>
    action === 'send' ? (defaultRecipientEmail ?? '') : '',
  );
  const [text2, setText2] = useState('');
  const [dateValue, setDateValue] = useState(() => todayIsoDate());
  const [validationError, setValidationError] = useState<string | null>(null);

  if (!action) return null;
  const cfg = ACTION_CONFIG[action];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);

    if ((action === 'reject' || action === 'returnToDraft' || action === 'cancel') && !text1.trim()) {
      setValidationError('Reason is required.');
      return;
    }
    if (action === 'send') {
      if (!text1.trim() || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text1.trim())) {
        setValidationError('A valid recipient email address is required.');
        return;
      }
    }
    if (action === 'accept') {
      if (!text1.trim()) {
        setValidationError('Customer PO reference is required.');
        return;
      }
      if (!/^\d{4}-\d{2}-\d{2}$/.test(dateValue.trim())) {
        setValidationError('Customer acceptance date (YYYY-MM-DD) is required.');
        return;
      }
    }

    await onConfirm({
      action,
      text1: text1.trim(),
      text2: text2.trim(),
      dateValue: dateValue.trim(),
    });
  };

  return (
    <Modal open={Boolean(action)} title={`${cfg.title} — ${displayNumber}`} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <p className="text-sm text-[#5C5F66]">{cfg.description}</p>

        {action === 'approve' && isSelfApprovalRisk && (
          <div className="rounded-md border border-[#E5C148] bg-[#FFFDF6] px-3 py-2 text-xs text-[#9A7400]">
            Self-approval restriction: you submitted this quotation, so backend policy will reject approval with 403 Forbidden.
          </div>
        )}

        {(validationError || serverError) && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {validationError ?? serverError}
          </div>
        )}

        {(action === 'submit' || action === 'approve') && (
          <ModalTextarea
            label={action === 'approve' ? 'Approval Notes (Optional)' : 'Submission Remarks (Optional)'}
            rows={3}
            value={text2}
            onChange={(e) => setText2(e.target.value)}
            placeholder="Optional context for audit log..."
          />
        )}

        {(action === 'reject' || action === 'returnToDraft' || action === 'cancel') && (
          <>
            <ModalTextarea
              label="Reason"
              required
              rows={3}
              value={text1}
              onChange={(e) => setText1(e.target.value)}
              placeholder="Provide explicit commercial or technical reason..."
            />
            <ModalTextarea
              label="Additional Remarks (Optional)"
              rows={2}
              value={text2}
              onChange={(e) => setText2(e.target.value)}
            />
          </>
        )}

        {action === 'issue' && (
          <>
            <Input
              label="Issue Date (YYYY-MM-DD)"
              type="date"
              value={dateValue}
              onChange={(e) => setDateValue(e.target.value)}
            />
            <ModalTextarea
              label="Issuance Remarks (Optional)"
              rows={2}
              value={text2}
              onChange={(e) => setText2(e.target.value)}
            />
          </>
        )}

        {action === 'send' && (
          <>
            <Input
              label="Recipient Email"
              required
              type="email"
              value={text1}
              onChange={(e) => setText1(e.target.value)}
              placeholder="buyer@customer.com"
            />
            <ModalTextarea
              label="Delivery Remarks (Optional)"
              rows={2}
              value={text2}
              onChange={(e) => setText2(e.target.value)}
              placeholder="e.g., Shared via official portal / manual email with PDF attached"
            />
          </>
        )}

        {action === 'accept' && (
          <>
            <Input
              label="Customer PO Reference"
              required
              value={text1}
              onChange={(e) => setText1(e.target.value)}
              placeholder="e.g., PO-CUST-2026-0412"
            />
            <Input
              label="Customer Acceptance Date"
              required
              type="date"
              value={dateValue}
              onChange={(e) => setDateValue(e.target.value)}
            />
            <ModalTextarea
              label="Acceptance Remarks (Optional)"
              rows={2}
              value={text2}
              onChange={(e) => setText2(e.target.value)}
            />
          </>
        )}

        {action === 'expire' && (
          <>
            <Input
              label="Evaluation Date (As Of Date)"
              type="date"
              value={dateValue}
              onChange={(e) => setDateValue(e.target.value)}
            />
            <ModalTextarea
              label="Expiry Reason (Optional)"
              rows={2}
              value={text1}
              onChange={(e) => setText1(e.target.value)}
            />
          </>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant={cfg.variant} isLoading={isPending}>
            {cfg.confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface ReviseQuotationModalProps {
  open: boolean;
  displayNumber: string;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (reason: string) => Promise<void>;
}

export function ReviseQuotationModal({
  open,
  displayNumber,
  isPending,
  serverError,
  onClose,
  onConfirm,
}: ReviseQuotationModalProps) {
  const [reason, setReason] = useState('');
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!reason.trim()) {
      setValidationError('Revision reason is required.');
      return;
    }
    setValidationError(null);
    await onConfirm(reason.trim());
  };

  return (
    <Modal open={open} title={`Create New Revision — ${displayNumber}`} onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <p className="text-sm text-[#5C5F66]">
          Creates a new DRAFT revision carrying forward existing lines, commercial charges, and terms while marking {displayNumber} as SUPERSEDED once finalized.
        </p>

        {(validationError || serverError) && (
          <div
            role="alert"
            className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
          >
            {validationError ?? serverError}
          </div>
        )}

        <ModalTextarea
          label="Revision Reason"
          required
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Explain why a new commercial revision is required..."
        />

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" isLoading={isPending}>
            Create Draft Revision
          </Button>
        </div>
      </form>
    </Modal>
  );
}
