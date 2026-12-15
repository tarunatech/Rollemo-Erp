import {
  ArrowLeft,
  Ban,
  CheckCircle2,
  Clock,
  FileCheck2,
  GitBranch,
  RefreshCw,
  RotateCcw,
  Send,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasPermission, isSuperAdminUser } from '@/modules/auth/utils/permissions';
import { SalesOrderStatusBadge } from '@/modules/sales-orders/components/SalesOrderBadges';
import { useSalesOrdersByQuotationQuery } from '@/modules/sales-orders/hooks/useSalesOrders';
import { useAuthStore } from '@/store/auth.store';
import { QuotationStatusBadge, QuotationTaxRegimeBadge } from '../components/QuotationBadges';
import { QuotationCommercialSummaryCard } from '../components/QuotationCommercialSummaryCard';
import { QuotationDocumentsSection } from '../components/QuotationDocumentsSection';
import { QuotationHeaderEditorCard } from '../components/QuotationHeaderEditorCard';
import { QuotationHistorySection } from '../components/QuotationHistorySection';
import { QuotationItemsSection } from '../components/QuotationItemsSection';
import {
  QuotationTransitionModal,
  ReviseQuotationModal,
  type QuotationLifecycleActionType,
} from '../components/QuotationLifecycleModals';
import { QuotationTermsSection } from '../components/QuotationTermsSection';
import { useQuotationDetailQuery, useQuotationMutations } from '../hooks/useQuotations';
import { QUOTATION_REVISABLE_STATUSES } from '../schemas/quotation.schema';
import type { QuotationLineCommandPayload } from '../types/quotations.types';
import { getSafeQuotationErrorMessage } from '../utils/quotationApiError';
import { formatQuotationDate, formatQuotationTimestamp } from '../utils/quotationFormat';

type WorkspaceTab = 'overview' | 'items' | 'parameters' | 'terms' | 'documents' | 'history';

export function QuotationWorkspacePage() {
  const { quotationId = '' } = useParams<{ quotationId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const canUpdate = hasPermission(user, 'quotations.records.update');
  const canSubmit = hasPermission(user, 'quotations.records.submit');
  const canApprove = hasPermission(user, 'quotations.records.approve');
  const canIssue = hasPermission(user, 'quotations.records.issue');
  const canSend = hasPermission(user, 'quotations.records.send');
  const canAccept = hasPermission(user, 'quotations.records.accept');
  const canCancel = hasPermission(user, 'quotations.records.cancel');
  const canRevise = hasPermission(user, 'quotations.records.revise');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadSalesOrders = hasPermission(user, 'sales_orders.records.read');
  const canCreateSalesOrder = hasPermission(user, 'sales_orders.records.create');

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [transitionAction, setTransitionAction] = useState<QuotationLifecycleActionType | null>(
    null,
  );
  const [reviseOpen, setReviseOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [itemsError, setItemsError] = useState<string | null>(null);

  const detailQuery = useQuotationDetailQuery(quotationId);
  const detail = detailQuery.data;
  const mutations = useQuotationMutations(quotationId);
  const linkedSalesOrdersQuery = useSalesOrdersByQuotationQuery(
    quotationId,
    canReadSalesOrders && Boolean(quotationId),
  );

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading quotation workspace..." />;
  }

  if (detailQuery.isError || !detail) {
    return (
      <ErrorState
        message={getSafeQuotationErrorMessage(detailQuery.error, 'Failed to load quotation details')}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const h = detail.header;
  const isDraft = h.status === 'DRAFT';
  const isSelfApprovalRisk = Boolean(
    user?.id && h.submittedBy && user.id === h.submittedBy && !isSuperAdminUser(user),
  );
  const termCategories = new Set(detail.terms.map((t) => t.category));
  const missingRequiredTerms =
    !termCategories.has('PAYMENT') || !termCategories.has('DELIVERY');

  const canDoSubmit = isDraft && canSubmit;
  const canDoApprove = h.status === 'SUBMITTED_FOR_APPROVAL' && canApprove;
  const canDoReject = h.status === 'SUBMITTED_FOR_APPROVAL' && canApprove;
  // quotation.routes.ts L129 strictly enforces quotations.records.approve on POST /:quotationId/return-to-draft.
  const canDoReturnToDraft =
    (h.status === 'SUBMITTED_FOR_APPROVAL' || h.status === 'APPROVED' || h.status === 'REJECTED') &&
    canApprove;
  const canDoIssue = h.status === 'APPROVED' && canIssue;
  const canDoSend = h.status === 'ISSUED' && canSend;
  const canDoAccept = (h.status === 'ISSUED' || h.status === 'SENT') && canAccept;
  const canDoExpire =
    (h.status === 'ISSUED' || h.status === 'SENT') &&
    (canIssue || canCancel || canUpdate);
  const canDoCancel =
    h.status !== 'ACCEPTED' &&
    h.status !== 'EXPIRED' &&
    h.status !== 'CANCELLED' &&
    h.status !== 'SUPERSEDED' &&
    canCancel;
  const canDoRevise =
    QUOTATION_REVISABLE_STATUSES.includes(h.status) && canRevise && !h.supersededBy;
  const canGenerateAnnexure = canUpdate || canIssue;

  const transitionPending =
    mutations.submitQuotation.isPending ||
    mutations.approveQuotation.isPending ||
    mutations.rejectQuotation.isPending ||
    mutations.returnToDraft.isPending ||
    mutations.issueQuotation.isPending ||
    mutations.recordSent.isPending ||
    mutations.acceptQuotation.isPending ||
    mutations.expireQuotation.isPending ||
    mutations.cancelQuotation.isPending;

  const handleLifecycleConfirm = async ({
    action,
    text1,
    text2,
    dateValue,
  }: {
    action: QuotationLifecycleActionType;
    text1: string;
    text2: string;
    dateValue: string;
  }) => {
    setModalError(null);
    try {
      switch (action) {
        case 'submit':
          await mutations.submitQuotation.mutateAsync(text2 || null);
          break;
        case 'approve':
          await mutations.approveQuotation.mutateAsync(text2 || null);
          break;
        case 'reject':
          await mutations.rejectQuotation.mutateAsync({
            reason: text1,
            remarks: text2 || null,
          });
          break;
        case 'returnToDraft':
          await mutations.returnToDraft.mutateAsync({
            reason: text1,
            remarks: text2 || null,
          });
          break;
        case 'issue':
          await mutations.issueQuotation.mutateAsync({
            issueDate: dateValue || undefined,
            remarks: text2 || null,
          });
          break;
        case 'send':
          await mutations.recordSent.mutateAsync({
            recipientEmail: text1,
            remarks: text2 || null,
          });
          break;
        case 'accept':
          await mutations.acceptQuotation.mutateAsync({
            customerPoReference: text1,
            customerAcceptanceDate: dateValue,
            acceptanceRemarks: text2 || null,
          });
          break;
        case 'expire':
          await mutations.expireQuotation.mutateAsync({
            asOfDate: dateValue || undefined,
            reason: text1 || null,
          });
          break;
        case 'cancel':
          await mutations.cancelQuotation.mutateAsync({
            reason: text1,
            remarks: text2 || null,
          });
          break;
      }
      setTransitionAction(null);
    } catch (err) {
      setModalError(getSafeQuotationErrorMessage(err));
    }
  };

  const handleReviseConfirm = async (reason: string) => {
    setModalError(null);
    try {
      const revised = await mutations.reviseQuotation.mutateAsync({
        id: h.id,
        payload: { reason },
      });
      setReviseOpen(false);
      navigate(ROUTES.quotationDetail(revised.header.id));
    } catch (err) {
      setModalError(getSafeQuotationErrorMessage(err));
    }
  };

  const handleReplaceItems = async (nextItems: QuotationLineCommandPayload[]) => {
    setItemsError(null);
    try {
      await mutations.updateDraft.mutateAsync({
        id: h.id,
        payload: { items: nextItems },
      });
    } catch (err) {
      setItemsError(getSafeQuotationErrorMessage(err, 'Failed to save quotation line items.'));
      throw err;
    }
  };

  const tabs: Array<{ id: WorkspaceTab; label: string }> = [
    { id: 'overview', label: 'Summary & Parties' },
    { id: 'items', label: `Line Items (${detail.items.length})` },
    { id: 'parameters', label: 'Header & Tax' },
    { id: 'terms', label: `Terms (${detail.terms.length})` },
    { id: 'documents', label: `PDFs & Annexures (${detail.documents.length})` },
    { id: 'history', label: `Revisions & Timeline (${detail.revisions.length})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Quotation ${h.displayNumber || h.quotationNumber}`}
        description={`${h.customerNameSnapshot} • ${h.currencyCode} ${h.grandTotal} • Valid ${h.validityDays} days`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Quotations', to: ROUTES.QUOTATIONS },
          { label: h.displayNumber || h.quotationNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <QuotationStatusBadge status={h.status} />
            <QuotationTaxRegimeBadge taxRegime={h.taxRegime} gstSupplyType={h.gstSupplyType} />

            <Link to={ROUTES.QUOTATIONS}>
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Register
              </Button>
            </Link>

            {canReadCustomers && (
              <Link to={ROUTES.customerDetail(h.customerId)}>
                <Button variant="outline" size="sm">
                  Customer
                </Button>
              </Link>
            )}

            {canReadRfqs && h.primaryRfqId && (
              <Link to={ROUTES.rfqDetail(h.primaryRfqId)}>
                <Button variant="outline" size="sm">
                  Primary RFQ
                </Button>
              </Link>
            )}

            <Button
              variant="outline"
              size="sm"
              isLoading={detailQuery.isFetching}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void detailQuery.refetch()}
            >
              Refresh
            </Button>

            {canDoSubmit && (
              <Button
                variant="primary"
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
                variant="primary"
                size="sm"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('approve');
                }}
              >
                Approve
              </Button>
            )}

            {canDoReject && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('reject');
                }}
              >
                Reject
              </Button>
            )}

            {canDoReturnToDraft && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('returnToDraft');
                }}
              >
                Return to DRAFT
              </Button>
            )}

            {canDoIssue && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<FileCheck2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('issue');
                }}
              >
                Issue Official Quotation
              </Button>
            )}

            {canDoSend && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Send className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('send');
                }}
              >
                Record Delivery
              </Button>
            )}

            {canDoAccept && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('accept');
                }}
              >
                Record Acceptance
              </Button>
            )}

            {canDoExpire && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<Clock className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('expire');
                }}
              >
                Mark Expired
              </Button>
            )}

            {canDoRevise && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<GitBranch className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setReviseOpen(true);
                }}
              >
                Create Revision
              </Button>
            )}

            {h.status === 'ACCEPTED' && canCreateSalesOrder && (
              <Link
                to={ROUTES.salesOrderCreate({
                  quotationId: h.id,
                  customerId: h.customerId,
                })}
              >
                <Button variant="primary" size="sm">
                  Convert to Sales Order
                </Button>
              </Link>
            )}

            {canDoCancel && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<Ban className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setTransitionAction('cancel');
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        }
      />

      {isDraft && missingRequiredTerms && (
        <div className="rounded-md border border-[#E5C148] bg-[#FFFDF6] px-4 py-2.5 text-xs text-[#9A7400]">
          Pre-submission check: ensure both <strong>PAYMENT</strong> and <strong>DELIVERY</strong> commercial clauses are added in the Terms tab before submitting or approving.
        </div>
      )}

      {h.supersededBy && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-2.5 text-xs text-[#5C5F66]">
          <span>
            This revision is <strong className="text-[#1E1F22]">SUPERSEDED</strong> by a newer revision.
          </span>
          <Link
            to={ROUTES.quotationDetail(h.supersededBy)}
            className="font-semibold text-[#9A7400] hover:underline"
          >
            Open Latest Revision →
          </Link>
        </div>
      )}

      {/* Navigation Tabs */}
      <div className="flex flex-wrap gap-1 border-b border-[#E5E2DA]">
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`border-b-2 px-4 py-2.5 text-xs font-semibold transition-colors ${
                active
                  ? 'border-[#F5B800] text-[#1E1F22]'
                  : 'border-transparent text-[#5C5F66] hover:text-[#1E1F22]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-5">
          <QuotationCommercialSummaryCard header={h} />

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card
              title="Customer Snapshot"
              subtitle="Commercial counterparty details frozen for this quotation"
            >
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[#5C5F66]">Customer</dt>
                  <dd className="mt-0.5 font-semibold text-[#1E1F22]">
                    {h.customerNameSnapshot}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Customer GSTIN</dt>
                  <dd className="mt-0.5 font-mono text-[#1E1F22]">
                    {h.customerGstinSnapshot || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">State / Country</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {[h.customerStateSnapshot, h.customerCountrySnapshot].filter(Boolean).join(', ') ||
                      '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Contact Snapshot</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {h.contactNameSnapshot || '—'}
                    {h.contactEmailSnapshot ? ` (${h.contactEmailSnapshot})` : ''}
                  </dd>
                </div>
              </dl>
            </Card>

            <Card
              title="Issuer & Lifecycle Metadata"
              subtitle="Legal issuer snapshot, delivery, PO acceptance, and expiry dates"
            >
              <dl className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <dt className="text-[#5C5F66]">Issuer Legal Name</dt>
                  <dd className="mt-0.5 font-semibold text-[#1E1F22]">
                    {h.issuerLegalNameSnapshot}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Issuer GSTIN</dt>
                  <dd className="mt-0.5 font-mono text-[#1E1F22]">
                    {h.issuerGstinSnapshot || '—'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Issue / Valid Until</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {formatQuotationDate(h.issueDate)} → {formatQuotationDate(h.validUntil)}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Delivery Record</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {h.sentRecipientEmail
                      ? `${h.sentRecipientEmail} (${formatQuotationTimestamp(h.sentAt)})`
                      : 'Not recorded'}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Customer PO Acceptance</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">
                    {h.customerPoReference ? (
                      <Badge tone="success">
                        PO {h.customerPoReference} • {formatQuotationDate(h.customerAcceptanceDate)}
                      </Badge>
                    ) : (
                      'Pending customer PO'
                    )}
                  </dd>
                </div>
                <div>
                  <dt className="text-[#5C5F66]">Revision Reason</dt>
                  <dd className="mt-0.5 text-[#1E1F22]">{h.revisionReason || 'Original R01'}</dd>
                </div>
              </dl>
            </Card>
          </div>

          {(canReadSalesOrders || (h.status === 'ACCEPTED' && canCreateSalesOrder)) && (
            <Card
              title={`Linked Sales Orders (${linkedSalesOrdersQuery.data?.meta?.total ?? linkedSalesOrdersQuery.data?.data.length ?? 0})`}
              subtitle="Downstream customer sales orders created from this quotation"
              actions={
                h.status === 'ACCEPTED' && canCreateSalesOrder ? (
                  <Link
                    to={ROUTES.salesOrderCreate({
                      quotationId: h.id,
                      customerId: h.customerId,
                    })}
                  >
                    <Button size="sm" variant="outline">
                      Convert to Sales Order
                    </Button>
                  </Link>
                ) : undefined
              }
            >
              {!canReadSalesOrders ? (
                <p className="text-xs text-[#5C5F66]">
                  Assign <span className="font-mono">sales_orders.records.read</span> to view linked sales orders.
                </p>
              ) : linkedSalesOrdersQuery.isLoading ? (
                <p className="text-xs text-[#5C5F66]">Loading linked sales orders...</p>
              ) : (linkedSalesOrdersQuery.data?.data ?? []).length === 0 ? (
                <p className="text-xs text-[#5C5F66]">
                  No sales orders have been converted from this quotation yet.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                        <th className="px-3 py-2">Sales Order</th>
                        <th className="px-3 py-2">Customer PO</th>
                        <th className="px-3 py-2">Order Date</th>
                        <th className="px-3 py-2">Grand Total</th>
                        <th className="px-3 py-2">Status</th>
                        <th className="px-3 py-2 text-right">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E5E2DA]">
                      {(linkedSalesOrdersQuery.data?.data ?? []).map((so) => (
                        <tr key={so.id}>
                          <td className="px-3 py-2 font-mono font-semibold">
                            <Link
                              to={ROUTES.salesOrderDetail(so.id)}
                              className="text-[#9A7400] hover:underline"
                            >
                              {so.displayNumber}
                            </Link>
                          </td>
                          <td className="px-3 py-2 font-mono text-[#5C5F66]">
                            {so.customerPoNumber || 'Pending PO'}
                          </td>
                          <td className="px-3 py-2 text-[#1E1F22]">{so.orderDate}</td>
                          <td className="px-3 py-2 font-mono font-semibold text-[#1E1F22]">
                            {so.currencyCode} {so.grandTotal}
                          </td>
                          <td className="px-3 py-2">
                            <SalesOrderStatusBadge status={so.status} />
                          </td>
                          <td className="px-3 py-2 text-right">
                            <Link to={ROUTES.salesOrderDetail(so.id)}>
                              <Button size="sm" variant="outline">
                                Open Order
                              </Button>
                            </Link>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}
        </div>
      )}

      {activeTab === 'items' && (
        <QuotationItemsSection
          detail={detail}
          isDraft={isDraft}
          canUpdate={canUpdate}
          isSaving={mutations.updateDraft.isPending}
          serverError={itemsError}
          onReplaceItems={handleReplaceItems}
        />
      )}

      {activeTab === 'parameters' && (
        <QuotationHeaderEditorCard
          key={`${h.id}-${h.updatedAt}`}
          detail={detail}
          canUpdate={canUpdate}
          isSaving={mutations.updateDraft.isPending}
          onSave={async (payload) => {
            await mutations.updateDraft.mutateAsync({ id: h.id, payload });
          }}
        />
      )}

      {activeTab === 'terms' && (
        <QuotationTermsSection
          detail={detail}
          canUpdate={canUpdate}
          isSaving={mutations.updateDraft.isPending}
          onUpdateDraft={async (payload) => {
            await mutations.updateDraft.mutateAsync({ id: h.id, payload });
          }}
        />
      )}

      {activeTab === 'documents' && (
        <QuotationDocumentsSection
          detail={detail}
          canGenerateAnnexure={canGenerateAnnexure}
          isGeneratingAnnexure={mutations.generateAnnexure.isPending}
          onGenerateAnnexure={async () => {
            await mutations.generateAnnexure.mutateAsync(null);
          }}
        />
      )}

      {activeTab === 'history' && <QuotationHistorySection detail={detail} />}

      <QuotationTransitionModal
        key={transitionAction ?? 'closed'}
        action={transitionAction}
        displayNumber={h.displayNumber || h.quotationNumber}
        defaultRecipientEmail={h.contactEmailSnapshot}
        isSelfApprovalRisk={isSelfApprovalRisk}
        isPending={transitionPending}
        serverError={modalError}
        onClose={() => {
          setModalError(null);
          setTransitionAction(null);
        }}
        onConfirm={handleLifecycleConfirm}
      />

      <ReviseQuotationModal
        key={reviseOpen ? 'revise-open' : 'revise-closed'}
        open={reviseOpen}
        displayNumber={h.displayNumber || h.quotationNumber}
        isPending={mutations.reviseQuotation.isPending}
        serverError={modalError}
        onClose={() => {
          setModalError(null);
          setReviseOpen(false);
        }}
        onConfirm={handleReviseConfirm}
      />
    </div>
  );
}
