import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Edit2,
  PauseCircle,
  PlayCircle,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission, isSuperAdminUser } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { SalesOrderAmendmentsSection } from '../components/SalesOrderAmendmentsSection';
import { SalesOrderStatusBadge } from '../components/SalesOrderBadges';
import { SalesOrderCommercialSummaryCard } from '../components/SalesOrderCommercialSummaryCard';
import { SalesOrderDeliverySchedulesSection } from '../components/SalesOrderDeliverySchedulesSection';
import { SalesOrderDocumentsSection } from '../components/SalesOrderDocumentsSection';
import { SalesOrderItemsSection } from '../components/SalesOrderItemsSection';
import {
  EditDraftSalesOrderModal,
  SalesOrderTransitionModal,
  type SalesOrderLifecycleActionType,
} from '../components/SalesOrderLifecycleModals';
import { SalesOrderRevisionsHistorySection } from '../components/SalesOrderRevisionsHistorySection';
import { useSalesOrderDetailQuery, useSalesOrderMutations } from '../hooks/useSalesOrders';
import { TERMINAL_SALES_ORDER_STATUSES } from '../schemas/salesOrder.schema';
import { getSafeSalesOrderErrorMessage } from '../utils/salesOrderApiError';
import {
  formatAddressLines,
  formatSalesOrderDate,
  formatSalesOrderLabel,
  formatSalesOrderTimestamp,
} from '../utils/salesOrderFormat';

type WorkspaceTab =
  | 'overview'
  | 'items'
  | 'schedules'
  | 'documents'
  | 'amendments'
  | 'revisions';

export function SalesOrderWorkspacePage() {
  const { salesOrderId = '' } = useParams<{ salesOrderId: string }>();
  const user = useAuthStore((s) => s.user);

  const canUpdate = hasPermission(user, 'sales_orders.records.update');
  const canSubmit = hasPermission(user, 'sales_orders.records.submit');
  const canApprove = hasPermission(user, 'sales_orders.records.approve');
  const canConfirm = hasPermission(user, 'sales_orders.records.confirm');
  const canHold = hasPermission(user, 'sales_orders.records.hold');
  const canCancel = hasPermission(user, 'sales_orders.records.cancel');
  const canAmend = hasPermission(user, 'sales_orders.records.amend');
  const canManageSchedules = hasPermission(user, 'sales_orders.delivery_schedules.manage');
  const canUploadDocs = hasPermission(user, 'sales_orders.documents.upload');
  const canDeleteDocs = hasPermission(user, 'sales_orders.documents.delete');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadQuotations = hasPermission(user, 'quotations.records.read');

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [transitionAction, setTransitionAction] = useState<SalesOrderLifecycleActionType | null>(
    null,
  );
  const [editDraftOpen, setEditDraftOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const detailQuery = useSalesOrderDetailQuery(salesOrderId);
  const detail = detailQuery.data;
  const mutations = useSalesOrderMutations(salesOrderId);

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading sales order workspace..." />;
  }

  if (detailQuery.isError || !detail) {
    return (
      <ErrorState
        message={getSafeSalesOrderErrorMessage(detailQuery.error, 'Failed to load sales order')}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const h = detail.header;
  const isDraft = h.status === 'DRAFT';
  const isTerminal = TERMINAL_SALES_ORDER_STATUSES.has(h.status);
  const isSelfApprovalRisk = Boolean(
    user?.id &&
      (user.id === h.createdBy || user.id === h.submittedBy) &&
      !isSuperAdminUser(user),
  );

  // Exact backend lifecycle preconditions verified in salesOrder.service.ts
  const canDoEditDraft = isDraft && canUpdate;
  const canDoSubmit = isDraft && canSubmit;
  const canDoApprove = h.status === 'PENDING_APPROVAL' && h.approvedAt === null && canApprove;
  const canDoReject = h.status === 'PENDING_APPROVAL' && canApprove;
  const canDoConfirm = h.status === 'PENDING_APPROVAL' && h.approvedAt !== null && canConfirm;
  const canDoHold =
    (h.status === 'CONFIRMED' || h.status === 'PARTIALLY_COMPLETED') && canHold;
  const canDoResume = h.status === 'ON_HOLD' && canHold;
  const canDoCancel = !isTerminal && canCancel;

  const transitionPending =
    mutations.submitSalesOrder.isPending ||
    mutations.approveSalesOrder.isPending ||
    mutations.rejectSalesOrder.isPending ||
    mutations.confirmSalesOrder.isPending ||
    mutations.holdSalesOrder.isPending ||
    mutations.resumeSalesOrder.isPending ||
    mutations.cancelSalesOrder.isPending;

  const handleLifecycleConfirm = async ({
    action,
    text,
    committedDeliveryDate,
  }: {
    action: SalesOrderLifecycleActionType;
    text?: string;
    committedDeliveryDate?: string | null;
  }) => {
    setModalError(null);
    try {
      switch (action) {
        case 'submit':
          await mutations.submitSalesOrder.mutateAsync(text ?? null);
          break;
        case 'approve':
          await mutations.approveSalesOrder.mutateAsync(text ?? null);
          break;
        case 'reject':
          await mutations.rejectSalesOrder.mutateAsync(text ?? '');
          break;
        case 'confirm':
          await mutations.confirmSalesOrder.mutateAsync({
            remarks: text ?? null,
            committedDeliveryDate: committedDeliveryDate ?? undefined,
          });
          break;
        case 'hold':
          await mutations.holdSalesOrder.mutateAsync(text ?? '');
          break;
        case 'resume':
          await mutations.resumeSalesOrder.mutateAsync(text ?? null);
          break;
        case 'cancel':
          await mutations.cancelSalesOrder.mutateAsync(text ?? '');
          break;
      }
      setTransitionAction(null);
    } catch (err) {
      setModalError(getSafeSalesOrderErrorMessage(err, 'Unable to update sales order lifecycle.'));
    }
  };

  const tabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'items', label: `Items & Commercial (${detail.items.length})` },
    { id: 'schedules', label: `Delivery Schedules (${detail.deliverySchedules.length})` },
    { id: 'documents', label: `Customer PO & Documents (${detail.documents.length})` },
    { id: 'amendments', label: `Amendments (${detail.amendments.length})` },
    {
      id: 'revisions',
      label: `Revisions & History (${detail.revisions.length}/${detail.statusHistory.length})`,
    },
  ];

  return (
    <div className="space-y-5">
      <PageHeader
        title={`${h.displayNumber} — ${h.customerNameSnapshot}`}
        description={`Source Quotation: ${h.quotationDisplayNumberSnapshot} • Customer PO: ${h.customerPoNumber || 'Pending PO'} • Order Date: ${formatSalesOrderDate(h.orderDate)}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.HOME },
          { label: 'Commercial' },
          { label: 'Sales Orders', to: ROUTES.SALES_ORDERS },
          { label: h.displayNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <SalesOrderStatusBadge status={h.status} />
            <Badge tone="gold">Rev R{String(h.currentRevisionNumber).padStart(2, '0')}</Badge>
            {h.status === 'PENDING_APPROVAL' && (
              <Badge tone={h.approvedAt ? 'success' : 'warning'}>
                {h.approvedAt ? 'Approved — Ready to Confirm' : 'Awaiting Internal Approval'}
              </Badge>
            )}
            <Link to={ROUTES.SALES_ORDERS}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Register
              </Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              isLoading={detailQuery.isFetching}
              onClick={() => void detailQuery.refetch()}
            >
              Refresh
            </Button>
          </div>
        }
      />

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5F66]">
            {canReadCustomers && (
              <Link
                to={ROUTES.customerDetail(h.customerId)}
                className="font-semibold text-[#9A7400] hover:underline"
              >
                Open Customer Profile
              </Link>
            )}
            {canReadCustomers && canReadQuotations && <span>•</span>}
            {canReadQuotations && (
              <Link
                to={ROUTES.quotationDetail(h.quotationId)}
                className="font-semibold text-[#9A7400] hover:underline"
              >
                Open Source Quotation ({h.quotationDisplayNumberSnapshot})
              </Link>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {canDoEditDraft && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setEditDraftOpen(true);
                }}
              >
                Edit Draft Details
              </Button>
            )}
            {canDoSubmit && (
              <Button
                size="sm"
                leftIcon={<Send className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('submit');
                }}
              >
                Submit for Approval
              </Button>
            )}
            {canDoApprove && (
              <Button
                size="sm"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('approve');
                }}
              >
                Approve Order
              </Button>
            )}
            {canDoConfirm && (
              <Button
                size="sm"
                leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('confirm');
                }}
              >
                Confirm Sales Order
              </Button>
            )}
            {canDoReject && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('reject');
                }}
              >
                Return to Draft
              </Button>
            )}
            {canDoHold && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<PauseCircle className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('hold');
                }}
              >
                Hold Order
              </Button>
            )}
            {canDoResume && (
              <Button
                size="sm"
                leftIcon={<PlayCircle className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('resume');
                }}
              >
                Resume Order
              </Button>
            )}
            {canDoCancel && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Ban className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('cancel');
                }}
              >
                Cancel Order
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-2">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTab(tab.id)}
            className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors ${
              activeTab === tab.id
                ? 'bg-[#1E1F22] text-white'
                : 'bg-[#F5F4F0] text-[#5C5F66] hover:bg-[#E5E2DA] hover:text-[#1E1F22]'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {activeTab === 'overview' && (
        <div className="grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2 space-y-5">
            <Card
              title="Order Metadata, Customer PO & Delivery Dates"
              subtitle="Frozen commercial provenance and customer PO references"
            >
              <dl className="grid gap-4 sm:grid-cols-2 text-xs">
                <div>
                  <dt className="text-[#5C5F66]">Sales Order Display Number</dt>
                  <dd className="mt-0.5 font-mono font-bold text-[#1E1F22]">{h.displayNumber}</dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Source Accepted Quotation</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#1E1F22]">
                    {h.quotationDisplayNumberSnapshot}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Customer PO Number</dt>
                  <dd className="mt-0.5 font-mono font-semibold text-[#1E1F22]">
                    {h.customerPoNumber || 'Pending Customer PO'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Customer PO Date</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {formatSalesOrderDate(h.customerPoDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Order Date</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">{formatSalesOrderDate(h.orderDate)}</dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Requested / Committed Delivery</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {formatSalesOrderDate(h.requestedDeliveryDate)} →{' '}
                    {formatSalesOrderDate(h.committedDeliveryDate)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Customer & Commercial References</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {h.customerReference || '—'} / {h.commercialReference || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Approval / Confirmation / Hold Audit</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {h.confirmedAt
                      ? `Confirmed ${formatSalesOrderTimestamp(h.confirmedAt)}`
                      : h.approvedAt
                        ? `Approved ${formatSalesOrderTimestamp(h.approvedAt)}`
                        : h.submittedAt
                          ? `Submitted ${formatSalesOrderTimestamp(h.submittedAt)}`
                          : 'Draft'}
                  </dd>
                </div>
                {h.holdReason && (
                  <div className="sm:col-span-2 rounded border border-amber-200 bg-amber-50 p-2.5 text-amber-900">
                    <strong>Hold Reason:</strong> {h.holdReason}
                  </div>
                )}
                {h.cancellationReason && (
                  <div className="sm:col-span-2 rounded border border-rose-200 bg-rose-50 p-2.5 text-rose-900">
                    <strong>Cancellation Reason:</strong> {h.cancellationReason}
                  </div>
                )}
                <div className="sm:col-span-2">
                  <dt className="text-[#5C5F66]">Customer Instructions</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">{h.customerInstructions || '—'}</dd>
                </div>
                <div className="sm:col-span-2">
                  <dt className="text-[#5C5F66]">Internal Notes</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">{h.internalNotes || '—'}</dd>
                </div>
              </dl>
            </Card>

            <div className="grid gap-5 md:grid-cols-2">
              <Card title="Customer & Address Snapshots">
                <dl className="space-y-2.5 text-xs">
                  <div>
                    <dt className="text-[#5C5F66]">Legal Name & GSTIN</dt>
                    <dd className="mt-0.5 font-semibold text-[#1E1F22]">
                      {h.customerNameSnapshot}{' '}
                      <span className="font-mono font-normal text-[#5C5F66]">
                        {h.customerGstinSnapshot || ''}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C5F66]">Contact Snapshot</dt>
                    <dd className="mt-0.5 text-[#1E1F22]">
                      {h.contactNameSnapshot || '—'}
                      {h.contactEmailSnapshot ? ` (${h.contactEmailSnapshot})` : ''}
                      {h.contactPhoneSnapshot ? ` • ${h.contactPhoneSnapshot}` : ''}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C5F66]">Billing Address</dt>
                    <dd className="mt-0.5 text-[#1E1F22]">
                      {formatAddressLines(h.billingAddressSnapshot)}
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C5F66]">Shipping Address</dt>
                    <dd className="mt-0.5 text-[#1E1F22]">
                      {formatAddressLines(h.shippingAddressSnapshot)}
                    </dd>
                  </div>
                </dl>
              </Card>

              <Card title="Issuer & Frozen Commercial Terms">
                <dl className="space-y-2.5 text-xs">
                  <div>
                    <dt className="text-[#5C5F66]">Issuer Legal Entity</dt>
                    <dd className="mt-0.5 font-semibold text-[#1E1F22]">
                      {h.issuerLegalNameSnapshot}{' '}
                      <span className="font-mono font-normal text-[#5C5F66]">
                        {h.issuerGstinSnapshot || ''}
                      </span>
                    </dd>
                  </div>
                  <div>
                    <dt className="text-[#5C5F66]">Payment Terms Snapshot</dt>
                    <dd className="mt-0.5 text-[#1E1F22]">{h.paymentTermsSnapshot || '—'}</dd>
                  </div>
                  <div>
                    <dt className="text-[#5C5F66]">Delivery Terms Snapshot</dt>
                    <dd className="mt-0.5 text-[#1E1F22]">{h.deliveryTermsSnapshot || '—'}</dd>
                  </div>
                  {detail.terms.length > 0 && (
                    <div>
                      <dt className="text-[#5C5F66]">Frozen Commercial Clauses ({detail.terms.length})</dt>
                      <dd className="mt-1 space-y-1">
                        {detail.terms.map((term) => (
                          <div
                            key={term.id}
                            className="rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2"
                          >
                            <div className="font-semibold text-[#1E1F22]">
                              {term.clauseOrder}. [{formatSalesOrderLabel(term.category)}] {term.title}
                            </div>
                            <div className="text-[#5C5F66]">{term.body}</div>
                          </div>
                        ))}
                      </dd>
                    </div>
                  )}
                </dl>
              </Card>
            </div>
          </div>

          <SalesOrderCommercialSummaryCard header={h} />
        </div>
      )}

      {activeTab === 'items' && (
        <SalesOrderItemsSection
          detail={detail}
          isDraft={isDraft}
          canUpdate={canUpdate}
          isSaving={mutations.updateDraft.isPending}
          onUpdateDraft={async (payload) => {
            await mutations.updateDraft.mutateAsync({ id: h.id, payload });
          }}
        />
      )}

      {activeTab === 'schedules' && (
        <SalesOrderDeliverySchedulesSection
          detail={detail}
          canManageSchedules={canManageSchedules}
          isSaving={mutations.upsertDeliverySchedules.isPending}
          onSaveSchedules={(itemId, payload) =>
            mutations.upsertDeliverySchedules.mutateAsync({ itemId, payload })
          }
        />
      )}

      {activeTab === 'documents' && (
        <SalesOrderDocumentsSection
          detail={detail}
          canUploadDocuments={canUploadDocs}
          canDeleteDocuments={canDeleteDocs}
          isUploading={mutations.uploadDocument.isPending}
          isDeleting={mutations.deleteDocument.isPending}
          onUploadDocument={(payload) => mutations.uploadDocument.mutateAsync(payload)}
          onDeleteDocument={(documentId) => mutations.deleteDocument.mutateAsync(documentId)}
        />
      )}

      {activeTab === 'amendments' && (
        <SalesOrderAmendmentsSection
          detail={detail}
          currentUserId={user?.id ?? null}
          isSuperAdmin={isSuperAdminUser(user)}
          canAmend={canAmend}
          canApprove={canApprove}
          isRequesting={mutations.requestAmendment.isPending}
          isReviewing={
            mutations.approveAmendment.isPending || mutations.rejectAmendment.isPending
          }
          onRequestAmendment={(payload) => mutations.requestAmendment.mutateAsync(payload)}
          onApproveAmendment={(payload) => mutations.approveAmendment.mutateAsync(payload)}
          onRejectAmendment={(payload) => mutations.rejectAmendment.mutateAsync(payload)}
        />
      )}

      {activeTab === 'revisions' && <SalesOrderRevisionsHistorySection detail={detail} />}

      <SalesOrderTransitionModal
        key={transitionAction ?? 'closed'}
        action={transitionAction}
        detail={detail}
        isSelfApprovalRisk={isSelfApprovalRisk}
        isPending={transitionPending}
        serverError={modalError}
        onClose={() => {
          setModalError(null);
          setTransitionAction(null);
        }}
        onConfirm={handleLifecycleConfirm}
      />

      <EditDraftSalesOrderModal
        key={`${h.id}-${h.updatedAt}-${editDraftOpen ? 'open' : 'closed'}`}
        open={editDraftOpen}
        detail={detail}
        isSaving={mutations.updateDraft.isPending}
        serverError={modalError}
        onClose={() => {
          setModalError(null);
          setEditDraftOpen(false);
        }}
        onSave={async (payload) => {
          setModalError(null);
          try {
            await mutations.updateDraft.mutateAsync({ id: h.id, payload });
            setEditDraftOpen(false);
          } catch (err) {
            setModalError(
              getSafeSalesOrderErrorMessage(err, 'Failed to update draft sales order metadata.'),
            );
          }
        }}
      />
    </div>
  );
}
