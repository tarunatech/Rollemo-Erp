import { AlertTriangle, CheckCircle2, FilePlus2, GitCommit, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal } from '@/components/ui';
import {
  AMENDABLE_SALES_ORDER_STATUSES,
  isValidPositiveQuantityString,
  toQuantityMilliUnits,
} from '../schemas/salesOrder.schema';
import type {
  RequestAmendmentPayload,
  SalesOrderAmendmentRecord,
  SalesOrderDetailRecord,
} from '../types/salesOrders.types';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import { formatSalesOrderMoney, formatSalesOrderTimestamp } from '../utils/salesOrderFormat';
import { SalesOrderAmendmentStatusBadge } from './SalesOrderBadges';

interface SalesOrderAmendmentsSectionProps {
  detail: SalesOrderDetailRecord;
  currentUserId: string | null;
  isSuperAdmin?: boolean;
  canAmend: boolean;
  canApprove: boolean;
  isRequesting: boolean;
  isReviewing: boolean;
  onRequestAmendment: (payload: RequestAmendmentPayload) => Promise<unknown>;
  onApproveAmendment: (payload: {
    amendmentId: string;
    reviewNotes?: string | null;
  }) => Promise<unknown>;
  onRejectAmendment: (payload: {
    amendmentId: string;
    reviewNotes: string;
  }) => Promise<unknown>;
}

interface AmendmentItemDraft {
  orderedQuantity: string;
  deliveryCommitmentDate: string;
  deliveryCommitmentRef: string;
  commercialNotes: string;
}

export function SalesOrderAmendmentsSection({
  detail,
  currentUserId,
  isSuperAdmin = false,
  canAmend,
  canApprove,
  isRequesting,
  isReviewing,
  onRequestAmendment,
  onApproveAmendment,
  onRejectAmendment,
}: SalesOrderAmendmentsSectionProps) {
  const h = detail.header;
  const pendingAmendment = detail.amendments.find((a) => a.status === 'PENDING_APPROVAL') ?? null;
  const isAmendableStatus = AMENDABLE_SALES_ORDER_STATUSES.has(h.status);
  const canOpenRequestForm = canAmend && isAmendableStatus && !pendingAmendment;

  const [formOpen, setFormOpen] = useState(false);
  const [amendmentReason, setAmendmentReason] = useState('');
  const [customerPoNumber, setCustomerPoNumber] = useState(h.customerPoNumber ?? '');
  const [customerPoDate, setCustomerPoDate] = useState(h.customerPoDate ?? '');
  const [requestedDeliveryDate, setRequestedDeliveryDate] = useState(
    h.requestedDeliveryDate ?? '',
  );
  const [committedDeliveryDate, setCommittedDeliveryDate] = useState(
    h.committedDeliveryDate ?? '',
  );
  const [customerReference, setCustomerReference] = useState(h.customerReference ?? '');
  const [commercialReference, setCommercialReference] = useState(h.commercialReference ?? '');
  const [itemDrafts, setItemDrafts] = useState<Record<string, AmendmentItemDraft>>({});
  const [formError, setFormError] = useState<string | null>(null);

  const [reviewTarget, setReviewTarget] = useState<{
    mode: 'approve' | 'reject';
    amendment: SalesOrderAmendmentRecord;
  } | null>(null);
  const [reviewNotes, setReviewNotes] = useState('');
  const [reviewError, setReviewError] = useState<string | null>(null);

  const openRequestForm = () => {
    const initialItems: Record<string, AmendmentItemDraft> = {};
    for (const item of detail.items) {
      initialItems[item.id] = {
        orderedQuantity: item.orderedQuantity,
        deliveryCommitmentDate: item.deliveryCommitmentDate ?? '',
        deliveryCommitmentRef: item.deliveryCommitmentRef ?? '',
        commercialNotes: item.commercialNotes ?? '',
      };
    }
    setItemDrafts(initialItems);
    setAmendmentReason('');
    setCustomerPoNumber(h.customerPoNumber ?? '');
    setCustomerPoDate(h.customerPoDate ?? '');
    setRequestedDeliveryDate(h.requestedDeliveryDate ?? '');
    setCommittedDeliveryDate(h.committedDeliveryDate ?? '');
    setCustomerReference(h.customerReference ?? '');
    setCommercialReference(h.commercialReference ?? '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleRequestSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (amendmentReason.trim().length < 5) {
      setFormError('Amendment reason must be at least 5 characters.');
      return;
    }

    const itemsPayload: NonNullable<RequestAmendmentPayload['items']> = [];
    for (const item of detail.items) {
      const draft = itemDrafts[item.id];
      if (!draft) continue;

      if (!isValidPositiveQuantityString(draft.orderedQuantity)) {
        setFormError(
          `Line ${item.lineNumber} (${item.customerPartNumber}): ordered quantity must be a positive decimal.`,
        );
        return;
      }

      const newMilli = toQuantityMilliUnits(draft.orderedQuantity) ?? 0n;
      const fulfilledMilli = toQuantityMilliUnits(item.fulfilledQuantity) ?? 0n;
      const sourceMilli = toQuantityMilliUnits(item.sourceQuotationQty) ?? 0n;
      if (newMilli < fulfilledMilli) {
        setFormError(
          `Line ${item.lineNumber} (${item.customerPartNumber}): ordered quantity cannot go below already fulfilled quantity (${item.fulfilledQuantity}).`,
        );
        return;
      }
      if (newMilli > sourceMilli) {
        setFormError(
          `Line ${item.lineNumber} (${item.customerPartNumber}): ordered quantity cannot exceed accepted quotation quantity (${item.sourceQuotationQty}).`,
        );
        return;
      }

      const changed =
        draft.orderedQuantity.trim() !== item.orderedQuantity ||
        (draft.deliveryCommitmentDate.trim() || null) !== item.deliveryCommitmentDate ||
        (draft.deliveryCommitmentRef.trim() || null) !== item.deliveryCommitmentRef ||
        (draft.commercialNotes.trim() || null) !== item.commercialNotes;

      if (changed) {
        itemsPayload.push({
          salesOrderItemId: item.id,
          orderedQuantity: draft.orderedQuantity.trim(),
          deliveryCommitmentDate: draft.deliveryCommitmentDate.trim() || null,
          deliveryCommitmentRef: draft.deliveryCommitmentRef.trim() || null,
          commercialNotes: draft.commercialNotes.trim() || null,
        });
      }
    }

    const payload: RequestAmendmentPayload = {
      amendmentReason: amendmentReason.trim(),
      customerPoNumber:
        customerPoNumber.trim() && customerPoNumber.trim() !== (h.customerPoNumber ?? '')
          ? customerPoNumber.trim()
          : undefined,
      customerPoDate:
        customerPoDate.trim() && customerPoDate.trim() !== (h.customerPoDate ?? '')
          ? customerPoDate.trim()
          : undefined,
      customerReference:
        (customerReference.trim() || null) !== h.customerReference
          ? customerReference.trim() || null
          : undefined,
      commercialReference:
        (commercialReference.trim() || null) !== h.commercialReference
          ? commercialReference.trim() || null
          : undefined,
      requestedDeliveryDate:
        (requestedDeliveryDate.trim() || null) !== h.requestedDeliveryDate
          ? requestedDeliveryDate.trim() || null
          : undefined,
      committedDeliveryDate:
        (committedDeliveryDate.trim() || null) !== h.committedDeliveryDate
          ? committedDeliveryDate.trim() || null
          : undefined,
      items: itemsPayload.length > 0 ? itemsPayload : undefined,
    };

    try {
      await onRequestAmendment(payload);
      setFormOpen(false);
    } catch (err) {
      setFormError(
        getSafeSalesOrderErrorMessage(err, 'Failed to submit amendment request.'),
      );
    }
  };

  const handleReviewSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!reviewTarget) return;
    setReviewError(null);
    if (reviewTarget.mode === 'reject' && reviewNotes.trim().length < 3) {
      setReviewError('Rejection notes must be at least 3 characters.');
      return;
    }

    try {
      if (reviewTarget.mode === 'approve') {
        await onApproveAmendment({
          amendmentId: reviewTarget.amendment.id,
          reviewNotes: reviewNotes.trim() || null,
        });
      } else {
        await onRejectAmendment({
          amendmentId: reviewTarget.amendment.id,
          reviewNotes: reviewNotes.trim(),
        });
      }
      setReviewTarget(null);
      setReviewNotes('');
    } catch (err) {
      setReviewError(
        getSafeSalesOrderErrorMessage(err, 'Failed to record amendment review decision.'),
      );
    }
  };

  return (
    <div className="space-y-4">
      <Card
        title={`Commercial Amendments (${detail.amendments.length})`}
        subtitle="Controlled post-confirmation amendments preserve revision snapshots R01, R02, ... and prevent silent edits to confirmed orders."
        actions={
          canOpenRequestForm ? (
            <Button
              size="sm"
              leftIcon={<FilePlus2 className="h-3.5 w-3.5" />}
              onClick={openRequestForm}
            >
              Request Amendment
            </Button>
          ) : pendingAmendment ? (
            <Badge tone="warning">Pending Amendment Active</Badge>
          ) : !isAmendableStatus ? (
            <Badge tone="neutral">Confirm order before requesting amendments</Badge>
          ) : undefined
        }
      >
        {formOpen && (
          <form
            onSubmit={(e) => void handleRequestSubmit(e)}
            className="mb-5 space-y-4 rounded-md border border-[#F5B800]/50 bg-[#FAF9F5] p-4"
          >
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-bold text-[#1E1F22]">
                New Amendment Proposal (R{String(h.currentRevisionNumber).padStart(2, '0')} → R
                {String(h.currentRevisionNumber + 1).padStart(2, '0')})
              </h4>
              <Button size="sm" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
            </div>

            {formError && (
              <div
                role="alert"
                className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
              >
                {formError}
              </div>
            )}

            <div className="grid gap-3 md:grid-cols-3">
              <div className="md:col-span-3">
                <Input
                  label="Amendment Reason (Required, min 5 chars)"
                  required
                  value={amendmentReason}
                  onChange={(e) => setAmendmentReason(e.target.value)}
                  placeholder="e.g. Customer revised PO schedule and increased Line 1 quantity"
                />
              </div>
              <Input
                label="Customer PO Number"
                value={customerPoNumber}
                onChange={(e) => setCustomerPoNumber(e.target.value)}
              />
              <Input
                type="date"
                label="Customer PO Date"
                value={customerPoDate}
                onChange={(e) => setCustomerPoDate(e.target.value)}
              />
              <Input
                label="Customer Reference"
                value={customerReference}
                onChange={(e) => setCustomerReference(e.target.value)}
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
                label="Commercial Reference"
                value={commercialReference}
                onChange={(e) => setCommercialReference(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <div className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Proposed Item Quantity & Commitment Adjustments
              </div>
              {detail.items.map((item) => {
                const draft = itemDrafts[item.id];
                if (!draft) return null;
                return (
                  <div
                    key={item.id}
                    className="grid gap-2 rounded border border-[#E5E2DA] bg-white p-3 md:grid-cols-5"
                  >
                    <div className="md:col-span-2 text-xs">
                      <div className="font-mono font-bold text-[#1E1F22]">
                        Line {item.lineNumber} — {item.customerPartNumber}
                      </div>
                      <div className="text-[#5C5F66]">
                        {item.partName} • Fulfilled: {item.fulfilledQuantity} / Quoted max:{' '}
                        {item.sourceQuotationQty}
                      </div>
                    </div>
                    <Input
                      label="New Ordered Qty"
                      aria-label={`Amend Line ${item.lineNumber} Quantity`}
                      value={draft.orderedQuantity}
                      onChange={(e) =>
                        setItemDrafts((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, orderedQuantity: e.target.value },
                        }))
                      }
                    />
                    <Input
                      type="date"
                      label="Commitment Date"
                      value={draft.deliveryCommitmentDate}
                      onChange={(e) =>
                        setItemDrafts((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, deliveryCommitmentDate: e.target.value },
                        }))
                      }
                    />
                    <Input
                      label="Commitment Ref"
                      value={draft.deliveryCommitmentRef}
                      onChange={(e) =>
                        setItemDrafts((prev) => ({
                          ...prev,
                          [item.id]: { ...draft, deliveryCommitmentRef: e.target.value },
                        }))
                      }
                    />
                  </div>
                );
              })}
            </div>

            <div className="flex justify-end gap-2">
              <Button type="submit" isLoading={isRequesting}>
                Submit Amendment Proposal
              </Button>
            </div>
          </form>
        )}

        {detail.amendments.length === 0 ? (
          <EmptyState
            title="No sales order amendments requested"
            description="Amendments appear here when confirmed sales order quantities, PO references, or delivery commitments are formally revised."
          />
        ) : (
          <div className="space-y-3">
            {detail.amendments.map((amendment) => {
              const isSelfRequester =
                Boolean(currentUserId) && amendment.requestedBy === currentUserId && !isSuperAdmin;
              const isPending = amendment.status === 'PENDING_APPROVAL';

              return (
                <div
                  key={amendment.id}
                  className="rounded-md border border-[#E5E2DA] bg-white p-4 text-xs"
                >
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <GitCommit className="h-4 w-4 text-[#9A7400]" />
                        <span className="font-mono font-bold text-[#1E1F22]">
                          R{String(amendment.fromRevisionNumber).padStart(2, '0')} → R
                          {String(amendment.toRevisionNumber).padStart(2, '0')}
                        </span>
                        <SalesOrderAmendmentStatusBadge status={amendment.status} />
                      </div>
                      <p className="mt-1 font-medium text-[#1E1F22]">{amendment.amendmentReason}</p>
                      <p className="mt-1 text-[#5C5F66]">
                        Total Impact:{' '}
                        <span className="font-mono font-semibold text-[#1E1F22]">
                          {formatSalesOrderMoney(amendment.previousGrandTotal, h.currencyCode)} →{' '}
                          {formatSalesOrderMoney(amendment.proposedGrandTotal, h.currencyCode)}
                        </span>{' '}
                        • Requested {formatSalesOrderTimestamp(amendment.requestedAt)}
                      </p>
                      {amendment.reviewedAt && (
                        <p className="mt-1 text-[#5C5F66]">
                          Reviewed {formatSalesOrderTimestamp(amendment.reviewedAt)}
                          {amendment.reviewNotes ? ` — ${amendment.reviewNotes}` : ''}
                        </p>
                      )}
                    </div>

                    {isPending && canApprove && (
                      <div className="flex flex-wrap items-center gap-2">
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<XCircle className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setReviewError(null);
                            setReviewNotes('');
                            setReviewTarget({ mode: 'reject', amendment });
                          }}
                        >
                          Reject
                        </Button>
                        <Button
                          size="sm"
                          leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setReviewError(null);
                            setReviewNotes('');
                            setReviewTarget({ mode: 'approve', amendment });
                          }}
                        >
                          Approve Amendment
                        </Button>
                      </div>
                    )}
                  </div>

                  {isPending && isSelfRequester && (
                    <div className="mt-2 flex items-center gap-1.5 rounded border border-amber-200 bg-amber-50 px-2.5 py-1.5 text-amber-800">
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                      <span>
                        Segregation of duties: another approver must review your amendment request.
                      </span>
                    </div>
                  )}

                  <details className="mt-2">
                    <summary className="cursor-pointer font-semibold text-[#9A7400] hover:underline">
                      Inspect Proposed Diff & Hash Comparison
                    </summary>
                    <div className="mt-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5 font-mono text-[11px] text-[#1E1F22]">
                      <div>Previous Hash: {amendment.previousCalculationHash}</div>
                      <div>Proposed Hash: {amendment.proposedCalculationHash}</div>
                      <pre className="mt-2 overflow-x-auto whitespace-pre-wrap">
                        {JSON.stringify(amendment.proposedChangesJson, null, 2)}
                      </pre>
                    </div>
                  </details>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      <Modal
        open={Boolean(reviewTarget)}
        onClose={() => {
          setReviewTarget(null);
          setReviewError(null);
        }}
        title={
          reviewTarget?.mode === 'approve'
            ? `Approve Amendment R${String(reviewTarget.amendment.toRevisionNumber).padStart(2, '0')}`
            : `Reject Amendment R${String(reviewTarget?.amendment.toRevisionNumber ?? 2).padStart(2, '0')}`
        }
      >
        <form onSubmit={(e) => void handleReviewSubmit(e)} className="space-y-4">
          {reviewError && (
            <div
              role="alert"
              className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              {reviewError}
            </div>
          )}
          {reviewTarget?.mode === 'approve' && (
            <p className="text-xs text-[#5C5F66]">
              Approving this amendment creates immutable revision R
              {String(reviewTarget.amendment.toRevisionNumber).padStart(2, '0')}, updates the
              active sales order totals to{' '}
              <span className="font-mono font-semibold text-[#1E1F22]">
                {formatSalesOrderMoney(reviewTarget.amendment.proposedGrandTotal, h.currencyCode)}
              </span>
              , and archives a new official confirmation PDF.
            </p>
          )}
          <Input
            label={
              reviewTarget?.mode === 'reject'
                ? 'Rejection Notes (Required, min 3 chars)'
                : 'Review Notes (Optional)'
            }
            required={reviewTarget?.mode === 'reject'}
            value={reviewNotes}
            onChange={(e) => setReviewNotes(e.target.value)}
            placeholder="Enter commercial review notes..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setReviewTarget(null)}>
              Cancel
            </Button>
            <Button type="submit" isLoading={isReviewing}>
              {reviewTarget?.mode === 'approve' ? 'Confirm Approval' : 'Confirm Rejection'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
