import { useState } from 'react';
import { CheckCircle2, Edit3, PackageCheck, Send, XCircle } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MrStatusBadge } from '../components/MrStatusBadge';
import {
  useMaterialRequestActionMutation,
  useMaterialRequestDetailQuery,
} from '../hooks/useMaterialRequests';

export function MaterialRequestDetailPage() {
  const { id = '' } = useParams<{ id: string }>();
  const user = useAuthStore((s) => s.user);
  const canUpdate = hasPermission(user, 'material_requests.records.update');
  const canSubmit = hasPermission(user, 'material_requests.records.submit');
  const canApprove = hasPermission(user, 'material_requests.records.approve');
  const canCancel = hasPermission(user, 'material_requests.records.cancel');
  const canFulfill = hasPermission(user, 'material_requests.records.fulfill');

  const { data, isLoading, isError, error, refetch } = useMaterialRequestDetailQuery(id);
  const actions = useMaterialRequestActionMutation(id);

  const [actionError, setActionError] = useState<string | null>(null);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);

  // Draft edit state
  const [showEdit, setShowEdit] = useState(false);
  const [editDept, setEditDept] = useState('');
  const [editDate, setEditDate] = useState('');
  const [editPurpose, setEditPurpose] = useState('');
  const [editRemarks, setEditRemarks] = useState('');

  // Per-line review state
  const [showReview, setShowReview] = useState(false);
  const [reviewNotes, setReviewNotes] = useState('');
  const [lineDecisions, setLineDecisions] = useState<
    Record<string, { decision: 'APPROVE' | 'REJECT'; approvedQty: string }>
  >({});

  // Fulfilment state
  const [showFulfill, setShowFulfill] = useState(false);
  const [fulfillNotes, setFulfillNotes] = useState('');
  const [fulfillInputs, setFulfillInputs] = useState<
    Record<string, { fulfillQty: string; inventoryIssueId: string; inventoryReservationId: string }>
  >({});

  if (isLoading) return <LoadingState label="Loading material request..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load material request"
        message={error?.message ?? 'Failed to fetch request detail.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const { request, lines, history } = data;
  const isBusy =
    actions.updateDraft.isPending ||
    actions.submit.isPending ||
    actions.review.isPending ||
    actions.cancel.isPending ||
    actions.fulfill.isPending;

  const openEditPanel = () => {
    setEditDept(request.requestingDepartment);
    setEditDate(request.requiredByDate);
    setEditPurpose(request.purpose);
    setEditRemarks(request.remarks ?? '');
    setShowEdit((v) => !v);
    setActionError(null);
  };

  const openReviewPanel = () => {
    const init: Record<string, { decision: 'APPROVE' | 'REJECT'; approvedQty: string }> = {};
    for (const l of lines) {
      init[l.id] = { decision: 'APPROVE', approvedQty: l.requestedQty };
    }
    setLineDecisions(init);
    setShowReview((v) => !v);
    setActionError(null);
  };

  const openFulfillPanel = () => {
    const init: Record<
      string,
      { fulfillQty: string; inventoryIssueId: string; inventoryReservationId: string }
    > = {};
    for (const l of lines) {
      const rem = Math.max(0, Number(l.approvedQty) - Number(l.fulfilledQty));
      init[l.id] = {
        fulfillQty: rem > 0 ? rem.toFixed(4) : '',
        inventoryIssueId: '',
        inventoryReservationId: '',
      };
    }
    setFulfillInputs(init);
    setShowFulfill((v) => !v);
    setActionError(null);
  };

  const handleSaveDraft = async () => {
    setActionError(null);
    if (!editDept.trim() || !editDate || !editPurpose.trim()) {
      setActionError('Department, required-by date, and purpose are required.');
      return;
    }
    try {
      await actions.updateDraft.mutateAsync({
        requestingDepartment: editDept.trim(),
        requiredByDate: editDate,
        purpose: editPurpose.trim(),
        remarks: editRemarks.trim() || null,
      });
      setShowEdit(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Failed updating draft request.');
    }
  };

  const handleSubmit = async () => {
    setActionError(null);
    try {
      await actions.submit.mutateAsync('Submitted for approval');
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Submit failed.');
    }
  };

  const handleSubmitReview = async () => {
    setActionError(null);
    const payload = lines.map((l) => {
      const entry = lineDecisions[l.id] ?? { decision: 'APPROVE', approvedQty: l.requestedQty };
      return {
        lineId: l.id,
        decision: entry.decision,
        approvedQty: entry.decision === 'REJECT' ? '0.0000' : entry.approvedQty.trim(),
      };
    });
    for (const p of payload) {
      const line = lines.find((l) => l.id === p.lineId)!;
      const num = Number(p.approvedQty);
      if (Number.isNaN(num) || num < 0 || num > Number(line.requestedQty)) {
        setActionError(
          `Approved qty on line ${line.lineNumber} must be between 0 and ${line.requestedQty}.`,
        );
        return;
      }
    }
    try {
      await actions.review.mutateAsync({
        notes: reviewNotes.trim() || 'Reviewed via workspace',
        lineDecisions: payload,
      });
      setShowReview(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Review failed.');
    }
  };

  const handleRejectAll = async () => {
    setActionError(null);
    try {
      await actions.review.mutateAsync({
        notes: 'Rejected via workspace',
        lineDecisions: lines.map((l) => ({
          lineId: l.id,
          approvedQty: '0.0000',
          decision: 'REJECT',
        })),
      });
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Rejection failed.');
    }
  };

  const handleSubmitFulfill = async () => {
    setActionError(null);
    const entries = lines
      .map((l) => {
        const inp = fulfillInputs[l.id];
        if (!inp || !inp.fulfillQty.trim() || Number(inp.fulfillQty) <= 0) return null;
        return {
          lineId: l.id,
          fulfillQty: inp.fulfillQty.trim(),
          inventoryIssueId: inp.inventoryIssueId.trim() || null,
          inventoryReservationId: inp.inventoryReservationId.trim() || null,
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    if (entries.length === 0) {
      setActionError('Enter a positive fulfil quantity for at least one line.');
      return;
    }
    if (entries.some((e) => !e.inventoryIssueId && !e.inventoryReservationId)) {
      setActionError('Each fulfilled line must reference an Inventory Issue or Reservation ID.');
      return;
    }
    try {
      await actions.fulfill.mutateAsync({
        notes: fulfillNotes.trim() || null,
        lines: entries,
      });
      setShowFulfill(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Fulfilment failed.');
    }
  };

  const handleCancel = async () => {
    if (!cancelReason.trim()) {
      setActionError('Cancellation reason is required.');
      return;
    }
    setActionError(null);
    try {
      await actions.cancel.mutateAsync(cancelReason.trim());
      setShowCancel(false);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Cancellation failed.');
    }
  };

  const canRecordFulfill =
    canFulfill &&
    ['APPROVED', 'PARTIALLY_APPROVED', 'PARTIALLY_FULFILLED'].includes(request.status);

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${request.requestNumber} — ${request.requestingDepartment}`}
        description={`${request.purpose} · Required by ${request.requiredByDate}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Material Requests', to: ROUTES.MATERIAL_REQUESTS },
          { label: request.requestNumber },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            {canUpdate && request.status === 'DRAFT' && (
              <Button variant="secondary" size="sm" disabled={isBusy} onClick={openEditPanel}>
                <Edit3 className="mr-1.5 h-3.5 w-3.5" />
                Edit Draft
              </Button>
            )}
            {canSubmit && request.status === 'DRAFT' && (
              <Button
                variant="primary"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleSubmit()}
              >
                <Send className="mr-1.5 h-3.5 w-3.5" />
                Submit for Approval
              </Button>
            )}
            {canApprove && request.status === 'SUBMITTED' && (
              <>
                <Button variant="primary" size="sm" disabled={isBusy} onClick={openReviewPanel}>
                  <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />
                  Review / Approve
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={isBusy}
                  onClick={() => void handleRejectAll()}
                >
                  <XCircle className="mr-1.5 h-3.5 w-3.5" />
                  Reject All
                </Button>
              </>
            )}
            {canRecordFulfill && (
              <Button variant="primary" size="sm" disabled={isBusy} onClick={openFulfillPanel}>
                <PackageCheck className="mr-1.5 h-3.5 w-3.5" />
                Record Fulfilment
              </Button>
            )}
            {canCancel && !['FULFILLED', 'CANCELLED', 'REJECTED'].includes(request.status) && (
              <Button
                variant="secondary"
                size="sm"
                disabled={isBusy}
                onClick={() => setShowCancel((v) => !v)}
              >
                Cancel Request
              </Button>
            )}
          </div>
        }
      />

      {actionError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {actionError}
        </div>
      )}

      {showEdit && (
        <Card title="Edit Draft Material Request">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label htmlFor="mr-edit-dept" className="block text-xs font-medium text-[#1E1F22]">
                Department *
              </label>
              <input
                id="mr-edit-dept"
                type="text"
                value={editDept}
                onChange={(e) => setEditDept(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div>
              <label htmlFor="mr-edit-date" className="block text-xs font-medium text-[#1E1F22]">
                Required-By Date *
              </label>
              <input
                id="mr-edit-date"
                type="date"
                value={editDate}
                onChange={(e) => setEditDate(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="mr-edit-purpose" className="block text-xs font-medium text-[#1E1F22]">
                Purpose *
              </label>
              <input
                id="mr-edit-purpose"
                type="text"
                value={editPurpose}
                onChange={(e) => setEditPurpose(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="mr-edit-remarks" className="block text-xs font-medium text-[#1E1F22]">
                Remarks
              </label>
              <input
                id="mr-edit-remarks"
                type="text"
                value={editRemarks}
                onChange={(e) => setEditRemarks(e.target.value)}
                className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
              />
            </div>
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowEdit(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleSaveDraft()}
            >
              Save Changes
            </Button>
          </div>
        </Card>
      )}

      {showReview && (
        <Card title="Per-Line Approval / Rejection Review">
          <p className="mb-3 text-xs text-[#5C5F66]">
            Every line must receive an explicit Approve or Reject decision. Enter a partial quantity
            below requested quantity for partial approval.
          </p>
          <div className="space-y-2">
            {lines.map((l) => {
              const entry = lineDecisions[l.id] ?? {
                decision: 'APPROVE',
                approvedQty: l.requestedQty,
              };
              return (
                <div
                  key={l.id}
                  className="grid grid-cols-1 items-center gap-2 rounded border border-[#E5E2DA] p-2 text-xs md:grid-cols-4"
                >
                  <div className="font-semibold">
                    #{l.lineNumber} {l.itemCodeSnapshot} (Req: {l.requestedQty} {l.uom})
                  </div>
                  <select
                    aria-label={`Review decision line ${l.lineNumber}`}
                    value={entry.decision}
                    onChange={(e) =>
                      setLineDecisions((prev) => ({
                        ...prev,
                        [l.id]: {
                          ...entry,
                          decision: e.target.value as 'APPROVE' | 'REJECT',
                          approvedQty:
                            e.target.value === 'REJECT' ? '0.0000' : l.requestedQty,
                        },
                      }))
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  >
                    <option value="APPROVE">Approve</option>
                    <option value="REJECT">Reject</option>
                  </select>
                  <input
                    type="text"
                    aria-label={`Approved quantity line ${l.lineNumber}`}
                    disabled={entry.decision === 'REJECT'}
                    value={entry.approvedQty}
                    onChange={(e) =>
                      setLineDecisions((prev) => ({
                        ...prev,
                        [l.id]: { ...entry, approvedQty: e.target.value },
                      }))
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  />
                  <span className="text-[#5C5F66]">{l.uom}</span>
                </div>
              );
            })}
            <input
              type="text"
              placeholder="Review notes (optional)"
              aria-label="Review notes"
              value={reviewNotes}
              onChange={(e) => setReviewNotes(e.target.value)}
              className="w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowReview(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleSubmitReview()}
            >
              Submit Review Decision
            </Button>
          </div>
        </Card>
      )}

      {showFulfill && (
        <Card title="Record Fulfilment from Inventory">
          <p className="mb-3 text-xs text-[#5C5F66]">
            Link fulfilment quantities to existing authoritative Inventory Issues or Reservations.
            This action never creates duplicate stock movements.
          </p>
          <div className="space-y-2">
            {lines
              .filter((l) => Number(l.approvedQty) > Number(l.fulfilledQty))
              .map((l) => {
                const inp = fulfillInputs[l.id] ?? {
                  fulfillQty: '',
                  inventoryIssueId: '',
                  inventoryReservationId: '',
                };
                return (
                  <div
                    key={l.id}
                    className="grid grid-cols-1 items-center gap-2 rounded border border-[#E5E2DA] p-2 text-xs md:grid-cols-4"
                  >
                    <div className="font-semibold">
                      #{l.lineNumber} {l.itemCodeSnapshot} (Rem:{' '}
                      {(Number(l.approvedQty) - Number(l.fulfilledQty)).toFixed(4)} {l.uom})
                    </div>
                    <input
                      type="text"
                      placeholder="Fulfil Qty"
                      aria-label={`Fulfil quantity line ${l.lineNumber}`}
                      value={inp.fulfillQty}
                      onChange={(e) =>
                        setFulfillInputs((prev) => ({
                          ...prev,
                          [l.id]: { ...inp, fulfillQty: e.target.value },
                        }))
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1"
                    />
                    <input
                      type="text"
                      placeholder="Inventory Issue UUID"
                      aria-label={`Inventory issue ID line ${l.lineNumber}`}
                      value={inp.inventoryIssueId}
                      onChange={(e) =>
                        setFulfillInputs((prev) => ({
                          ...prev,
                          [l.id]: { ...inp, inventoryIssueId: e.target.value },
                        }))
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1"
                    />
                    <input
                      type="text"
                      placeholder="Or Reservation UUID"
                      aria-label={`Inventory reservation ID line ${l.lineNumber}`}
                      value={inp.inventoryReservationId}
                      onChange={(e) =>
                        setFulfillInputs((prev) => ({
                          ...prev,
                          [l.id]: { ...inp, inventoryReservationId: e.target.value },
                        }))
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1"
                    />
                  </div>
                );
              })}
            <input
              type="text"
              placeholder="Fulfilment notes (optional)"
              aria-label="Fulfilment notes"
              value={fulfillNotes}
              onChange={(e) => setFulfillNotes(e.target.value)}
              className="w-full rounded border border-[#E5E2DA] px-3 py-1.5 text-sm"
            />
          </div>
          <div className="mt-3 flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setShowFulfill(false)}>
              Close
            </Button>
            <Button
              variant="primary"
              size="sm"
              disabled={isBusy}
              onClick={() => void handleSubmitFulfill()}
            >
              Confirm Fulfilment
            </Button>
          </div>
        </Card>
      )}

      {showCancel && (
        <Card title="Cancel Material Request">
          <div className="space-y-2">
            <input
              type="text"
              value={cancelReason}
              onChange={(e) => setCancelReason(e.target.value)}
              placeholder="Enter cancellation reason..."
              aria-label="Cancellation reason"
              className="w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setShowCancel(false)}>
                Close
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={isBusy}
                onClick={() => void handleCancel()}
              >
                Confirm Cancel
              </Button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Status</div>
          <div className="mt-1">
            <MrStatusBadge status={request.status} />
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Source</div>
          <div className="mt-1 text-sm font-semibold">{request.sourceType.replace(/_/g, ' ')}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Required By</div>
          <div className="mt-1 text-sm font-semibold">{request.requiredByDate}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Procurement (Module 15)</div>
          <div className="mt-1 text-xs font-medium text-[#5C5F66]">
            {request.procurementIntegrationStatus}
          </div>
        </Card>
      </div>

      <Card title={`Requested Lines (${lines.length})`}>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
              <tr>
                <th className="px-3 py-2 font-medium">#</th>
                <th className="px-3 py-2 font-medium">Item</th>
                <th className="px-3 py-2 font-medium">Avail. Snapshot</th>
                <th className="px-3 py-2 font-medium">Requested</th>
                <th className="px-3 py-2 font-medium">Approved</th>
                <th className="px-3 py-2 font-medium">Fulfilled</th>
                <th className="px-3 py-2 font-medium">Line Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEECE6]">
              {lines.map((l) => (
                <tr key={l.id}>
                  <td className="px-3 py-2">{l.lineNumber}</td>
                  <td className="px-3 py-2">
                    <div className="font-semibold text-[#1E1F22]">{l.itemCodeSnapshot}</div>
                    <div className="text-[11px] text-[#5C5F66]">{l.itemNameSnapshot}</div>
                  </td>
                  <td className="px-3 py-2 text-emerald-700">
                    {l.availableQtySnapshot} {l.uom}
                  </td>
                  <td className="px-3 py-2 font-semibold">
                    {l.requestedQty} {l.uom}
                  </td>
                  <td className="px-3 py-2">{l.approvedQty}</td>
                  <td className="px-3 py-2">{l.fulfilledQty}</td>
                  <td className="px-3 py-2">
                    <MrStatusBadge status={l.lineStatus} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>

      <Card title={`Lifecycle History (${history.length})`}>
        <ul className="space-y-2 text-xs">
          {history.map((h) => (
            <li
              key={h.id}
              className="flex flex-wrap items-center justify-between rounded border border-[#EEECE6] bg-[#FAF9F5] px-3 py-2"
            >
              <span>
                <strong>{h.action}</strong>{' '}
                {h.fromStatus ? `${h.fromStatus} → ${h.toStatus}` : h.toStatus}
                {h.notes ? ` — ${h.notes}` : ''}
              </span>
              <span className="text-[#5C5F66]">
                {new Date(h.createdAt).toLocaleString('en-IN')}
              </span>
            </li>
          ))}
        </ul>
      </Card>
    </div>
  );
}
