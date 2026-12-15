import { AlertTriangle, CheckCircle2, FileWarning } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Badge, Button, Input, Modal } from '@/components/ui';
import type {
  SalesOrderDetailRecord,
  UpdateDraftSalesOrderPayload,
} from '../types/salesOrders.types';

export type SalesOrderLifecycleActionType =
  | 'submit'
  | 'approve'
  | 'reject'
  | 'confirm'
  | 'hold'
  | 'resume'
  | 'cancel';

interface SalesOrderTransitionModalProps {
  action: SalesOrderLifecycleActionType | null;
  detail: SalesOrderDetailRecord;
  isSelfApprovalRisk: boolean;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onConfirm: (payload: {
    action: SalesOrderLifecycleActionType;
    text?: string;
    committedDeliveryDate?: string | null;
  }) => Promise<void>;
}

const ACTION_CONFIG: Record<
  SalesOrderLifecycleActionType,
  {
    title: string;
    description: string;
    requiresText: boolean;
    textLabel: string;
    textPlaceholder: string;
    confirmLabel: string;
  }
> = {
  submit: {
    title: 'Submit Sales Order for Approval',
    description:
      'Submitting freezes draft editing and moves the sales order to PENDING_APPROVAL for management review.',
    requiresText: false,
    textLabel: 'Submission Remarks (Optional)',
    textPlaceholder: 'Notes for the commercial approver...',
    confirmLabel: 'Submit for Approval',
  },
  approve: {
    title: 'Approve Sales Order',
    description:
      'Approval confirms commercial terms and marks internal approval metadata before formal customer confirmation.',
    requiresText: false,
    textLabel: 'Approval Notes (Optional)',
    textPlaceholder: 'Commercial review remarks...',
    confirmLabel: 'Approve Sales Order',
  },
  reject: {
    title: 'Reject & Return Sales Order to Draft',
    description:
      'Rejecting returns the sales order to DRAFT so PO metadata or draft item quantities can be corrected.',
    requiresText: true,
    textLabel: 'Rejection Reason (Required, min 3 chars)',
    textPlaceholder: 'Explain what must be revised before resubmission...',
    confirmLabel: 'Return to Draft',
  },
  confirm: {
    title: 'Confirm Sales Order & Issue Official PDF',
    description:
      'Confirming freezes the baseline commercial snapshot (R01) and archives an immutable official SO Confirmation PDF.',
    requiresText: false,
    textLabel: 'Confirmation Remarks (Optional)',
    textPlaceholder: 'Customer commitment confirmation notes...',
    confirmLabel: 'Confirm Sales Order',
  },
  hold: {
    title: 'Place Sales Order on Hold',
    description:
      'Placing the order on hold temporarily suspends downstream commercial progression until resumed.',
    requiresText: true,
    textLabel: 'Hold Reason (Required, min 3 chars)',
    textPlaceholder: 'e.g. Awaiting customer revised drawing or payment clearance...',
    confirmLabel: 'Place On Hold',
  },
  resume: {
    title: 'Resume Held Sales Order',
    description:
      'Resuming restores the sales order to its pre-hold status (CONFIRMED or PARTIALLY_COMPLETED).',
    requiresText: false,
    textLabel: 'Resume Remarks (Optional)',
    textPlaceholder: 'Reason for releasing hold...',
    confirmLabel: 'Resume Sales Order',
  },
  cancel: {
    title: 'Cancel Sales Order',
    description:
      'Cancelling permanently terminates this sales order. Orders with any dispatched quantities cannot be cancelled.',
    requiresText: true,
    textLabel: 'Cancellation Reason (Required, min 3 chars)',
    textPlaceholder: 'Reason for permanent cancellation...',
    confirmLabel: 'Cancel Sales Order',
  },
};

export function SalesOrderTransitionModal({
  action,
  detail,
  isSelfApprovalRisk,
  isPending,
  serverError,
  onClose,
  onConfirm,
}: SalesOrderTransitionModalProps) {
  const [text, setText] = useState('');
  const [committedDeliveryDate, setCommittedDeliveryDate] = useState(
    detail.header.committedDeliveryDate ?? '',
  );
  const [localError, setLocalError] = useState<string | null>(null);

  if (!action) return null;

  const cfg = ACTION_CONFIG[action];
  const h = detail.header;
  const hasCustomerPoNumber = Boolean(h.customerPoNumber && h.customerPoNumber.trim().length > 0);
  const hasCustomerPoDate = Boolean(h.customerPoDate);
  const hasCustomerPoDocument = detail.documents.some(
    (d) => d.documentKind === 'CUSTOMER_PO' && d.isActive,
  );
  const missingPoRequirements =
    !hasCustomerPoNumber || !hasCustomerPoDate || !hasCustomerPoDocument;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (cfg.requiresText && text.trim().length < 3) {
      setLocalError('Please enter at least 3 characters.');
      return;
    }

    await onConfirm({
      action,
      text: text.trim() || undefined,
      committedDeliveryDate:
        action === 'confirm' ? committedDeliveryDate.trim() || undefined : undefined,
    });
  };

  return (
    <Modal open={Boolean(action)} onClose={onClose} title={`${cfg.title} — ${h.displayNumber}`}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <p className="text-xs text-[#5C5F66]">{cfg.description}</p>

        {action === 'approve' && isSelfApprovalRisk && (
          <div className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <span>
              Segregation of duties: you submitted this sales order for approval. The backend will
              reject self-approval unless performed by a different authorized approver.
            </span>
          </div>
        )}

        {(action === 'submit' || action === 'confirm') && (
          <div
            className={`rounded-md border p-3 text-xs ${
              missingPoRequirements
                ? 'border-amber-200 bg-amber-50 text-amber-900'
                : 'border-emerald-200 bg-emerald-50 text-emerald-900'
            }`}
          >
            <div className="flex items-center gap-1.5 font-semibold">
              {missingPoRequirements ? (
                <FileWarning className="h-4 w-4" />
              ) : (
                <CheckCircle2 className="h-4 w-4" />
              )}
              Customer PO Confirmation Readiness
            </div>
            <ul className="mt-1.5 space-y-1">
              <li>
                Customer PO Number:{' '}
                <Badge tone={hasCustomerPoNumber ? 'success' : 'warning'}>
                  {hasCustomerPoNumber ? h.customerPoNumber : 'Missing'}
                </Badge>
              </li>
              <li>
                Customer PO Date:{' '}
                <Badge tone={hasCustomerPoDate ? 'success' : 'warning'}>
                  {hasCustomerPoDate ? h.customerPoDate : 'Missing'}
                </Badge>
              </li>
              <li>
                Customer PO Attachment:{' '}
                <Badge tone={hasCustomerPoDocument ? 'success' : 'warning'}>
                  {hasCustomerPoDocument ? 'Uploaded' : 'Not Uploaded'}
                </Badge>
              </li>
            </ul>
            {action === 'confirm' && missingPoRequirements && (
              <p className="mt-1.5 font-medium">
                Note: Backend confirmation requires Customer PO number, PO date, internal approval,
                and an uploaded Customer PO document.
              </p>
            )}
          </div>
        )}

        {(localError || serverError) && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {localError || serverError}
          </div>
        )}

        {action === 'confirm' && (
          <Input
            type="date"
            label="Committed Delivery Date (Optional Override)"
            value={committedDeliveryDate}
            onChange={(e) => setCommittedDeliveryDate(e.target.value)}
          />
        )}

        <Input
          label={cfg.textLabel}
          required={cfg.requiresText}
          value={text}
          onChange={(e) => setText(e.target.value)}
          placeholder={cfg.textPlaceholder}
        />

        <div className="flex justify-end gap-2">
          <Button type="button" variant="outline" disabled={isPending} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isPending}>
            {cfg.confirmLabel}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface EditDraftSalesOrderModalProps {
  open: boolean;
  detail: SalesOrderDetailRecord;
  isSaving: boolean;
  serverError: string | null;
  onClose: () => void;
  onSave: (payload: UpdateDraftSalesOrderPayload) => Promise<void>;
}

export function EditDraftSalesOrderModal({
  open,
  detail,
  isSaving,
  serverError,
  onClose,
  onSave,
}: EditDraftSalesOrderModalProps) {
  const h = detail.header;
  const [customerPoNumber, setCustomerPoNumber] = useState(h.customerPoNumber ?? '');
  const [customerPoDate, setCustomerPoDate] = useState(h.customerPoDate ?? '');
  const [orderDate, setOrderDate] = useState(h.orderDate);
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(
    h.requestedDeliveryDate ?? '',
  );
  const [committedDeliveryDate, setCommittedDeliveryDate] = useState(
    h.committedDeliveryDate ?? '',
  );
  const [customerReference, setCustomerReference] = useState(h.customerReference ?? '');
  const [commercialReference, setCommercialReference] = useState(h.commercialReference ?? '');
  const [customerInstructions, setCustomerInstructions] = useState(h.customerInstructions ?? '');
  const [internalNotes, setInternalNotes] = useState(h.internalNotes ?? '');

  if (!open) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await onSave({
      orderDate: orderDate.trim() || undefined,
      customerPoNumber: customerPoNumber.trim() || null,
      customerPoDate: customerPoDate.trim() || null,
      requestedDeliveryDate: requestedDeliveryDate.trim() || null,
      committedDeliveryDate: committedDeliveryDate.trim() || null,
      customerReference: customerReference.trim() || null,
      commercialReference: commercialReference.trim() || null,
      customerInstructions: customerInstructions.trim() || null,
      internalNotes: internalNotes.trim() || null,
    });
  };

  return (
    <Modal open={open} onClose={onClose} title={`Edit Draft Details — ${h.displayNumber}`}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-3">
        {serverError && (
          <div
            role="alert"
            className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {serverError}
          </div>
        )}

        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Customer PO Number"
            value={customerPoNumber}
            onChange={(e) => setCustomerPoNumber(e.target.value)}
            placeholder="e.g. PO/BHARAT/2026-089"
          />
          <Input
            type="date"
            label="Customer PO Date"
            value={customerPoDate}
            onChange={(e) => setCustomerPoDate(e.target.value)}
          />
          <Input
            type="date"
            label="Order Date"
            required
            value={orderDate}
            onChange={(e) => setOrderDate(e.target.value)}
          />
          <Input
            type="date"
            label="Requested Delivery Date"
            value={requestedDeliveryDate}
            onChange={(e) => setRequestedDeliveryDate(e.target.value)}
          />
          <Input
            type="date"
            label="Committed Delivery Date"
            value={committedDeliveryDate}
            onChange={(e) => setCommittedDeliveryDate(e.target.value)}
          />
          <Input
            label="Customer Reference"
            value={customerReference}
            onChange={(e) => setCustomerReference(e.target.value)}
          />
          <div className="sm:col-span-2">
            <Input
              label="Commercial Reference"
              value={commercialReference}
              onChange={(e) => setCommercialReference(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Input
              label="Customer Instructions"
              value={customerInstructions}
              onChange={(e) => setCustomerInstructions(e.target.value)}
            />
          </div>
          <div className="sm:col-span-2">
            <Input
              label="Internal Commercial Notes"
              value={internalNotes}
              onChange={(e) => setInternalNotes(e.target.value)}
            />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="outline" disabled={isSaving} onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" isLoading={isSaving}>
            Save Draft Header
          </Button>
        </div>
      </form>
    </Modal>
  );
}
