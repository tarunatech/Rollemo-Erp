import {
  ArrowLeft,
  Calculator,
  CheckCircle2,
  ClipboardCheck,
  MessageSquareWarning,
  Play,
  RefreshCw,
  RotateCcw,
  Send,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasAllPermissions, hasPermission } from '@/modules/auth/utils/permissions';
import { RfqItemStatusBadge, RfqStatusBadge } from '@/modules/rfqs/components/RfqBadges';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import {
  DfmAssessmentForm,
  type DfmAssessmentFormHandle,
} from '../components/DfmAssessmentForm';
import { DfmCostingReadinessCard } from '../components/DfmCostingReadinessCard';
import {
  AssignDfmEngineerModal,
  DfmTransitionModal,
  ReopenDfmReviewModal,
  StartDfmReviewModal,
  type DfmTransitionActionType,
} from '../components/DfmLifecycleModals';
import { DfmObservationsSection } from '../components/DfmObservationsSection';
import { DrawingRevisionsSection } from '../components/DrawingRevisionsSection';
import {
  DfmFeasibilityBadge,
  DfmReviewStatusBadge,
  DfmRiskBadge,
} from '../components/EngineeringBadges';
import {
  useDfmLifecycleMutations,
  useEngineeringItemContextQuery,
} from '../hooks/useEngineering';
import type { DfmReviewDetailRecord } from '../types/engineering.types';
import { getSafeEngineeringErrorMessage } from '../utils/engineeringApiError';
import {
  formatEngineeringDate,
  formatEngineeringLabel,
  formatEngineeringTimestamp,
} from '../utils/engineeringFormat';

type EngineeringTab = 'overview' | 'assessment' | 'revisions' | 'observations' | 'history';

const ELIGIBLE_RFQ_FOR_DFM = new Set(['UNDER_REVIEW', 'FEASIBILITY_PENDING']);
const BLOCKED_RFQ_FOR_REOPEN = new Set(['QUOTED', 'CLOSED', 'CANCELLED']);

function InfoField({
  label,
  value,
  mono = false,
}: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div>
      <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">{label}</dt>
      <dd className={cn('mt-0.5 text-sm text-[#1E1F22]', mono && 'font-mono')}>{value}</dd>
    </div>
  );
}

export function EngineeringItemDetailPage() {
  const { rfqItemId = '' } = useParams<{ rfqItemId: string }>();
  const user = useAuthStore((s) => s.user);

  const canCreate = hasPermission(user, 'engineering.dfm.create');
  const canUpdate = hasPermission(user, 'engineering.dfm.update');
  const canAssign = hasPermission(user, 'engineering.dfm.assign');
  const canApprove = hasPermission(user, 'engineering.dfm.approve');
  const canReadDocs = hasAllPermissions(user, ['engineering.dfm.read', 'documents.files.read']);
  const canUploadDocs = hasAllPermissions(user, [
    'engineering.dfm.update',
    'documents.files.upload',
  ]);
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadCosting = hasPermission(user, 'costing.sheets.read');

  const [activeTab, setActiveTab] = useState<EngineeringTab>('overview');
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null);
  const [startModalOpen, setStartModalOpen] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [transitionAction, setTransitionAction] = useState<DfmTransitionActionType | null>(null);
  const [reopenModalOpen, setReopenModalOpen] = useState(false);
  const [submitGuardError, setSubmitGuardError] = useState<string | null>(null);
  const assessmentFormRef = useRef<DfmAssessmentFormHandle | null>(null);

  const focusFirstInvalidField = () => {
    window.requestAnimationFrame(() => {
      const invalidEl = document.querySelector<HTMLElement>(
        '[aria-invalid="true"], .border-rose-500',
      );
      if (invalidEl) {
        invalidEl.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        invalidEl.focus?.();
      }
    });
  };

  const handlePrepareSubmitForApproval = async () => {
    setSubmitGuardError(null);
    if (assessmentFormRef.current) {
      const check = assessmentFormRef.current.validateForSubmit();
      if (!check.valid) {
        const message = `Please fill required fields before submitting: ${check.missingFields.join(', ')}.`;
        setSubmitGuardError(message);
        toast.error(message);
        setActiveTab('assessment');
        focusFirstInvalidField();
        return;
      }
      const saveResult = await assessmentFormRef.current.saveIfDirty();
      if (!saveResult.ok) {
        const message =
          saveResult.error ?? 'Please save valid assessment fields before submitting.';
        setSubmitGuardError(message);
        toast.error(message);
        setActiveTab('assessment');
        focusFirstInvalidField();
        return;
      }
    }
    setTransitionAction('submit');
  };

  const { data: context, isLoading, isFetching, isError, error, refetch } =
    useEngineeringItemContextQuery(rfqItemId);

  const lifecycle = useDfmLifecycleMutations(rfqItemId, context?.rfq.id);

  if (isLoading) {
    return <LoadingState label="Loading Engineering / DFM item workspace..." />;
  }

  if (isError || !context) {
    return (
      <ErrorState
        message={getSafeEngineeringErrorMessage(error, 'RFQ line item not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  const { rfq, item, activeReview } = context;
  const revisions = context.revisions ?? [];
  const reviews = context.reviews ?? [];

  const selectedReview: DfmReviewDetailRecord | null =
    (selectedReviewId ? reviews.find((r) => r.id === selectedReviewId) : null) ??
    activeReview ??
    reviews[0] ??
    null;

  const isRfqEligibleForDfm = ELIGIBLE_RFQ_FOR_DFM.has(rfq.status);
  const canInitiateNewReview =
    canCreate &&
    !activeReview &&
    isRfqEligibleForDfm &&
    item.status !== 'CANCELLED' &&
    item.status !== 'DFM_APPROVED' &&
    item.status !== 'QUOTED' &&
    !reviews.some((r) => r.status === 'APPROVED');

  const canReopenSelected =
    canApprove &&
    selectedReview?.status === 'APPROVED' &&
    !activeReview &&
    !BLOCKED_RFQ_FOR_REOPEN.has(rfq.status) &&
    item.status !== 'CANCELLED' &&
    item.status !== 'QUOTED';

  const handleTransitionConfirm = async (notesOrReason: string) => {
    if (!selectedReview || !transitionAction) return;
    switch (transitionAction) {
      case 'start-review':
        await lifecycle.startExecution.mutateAsync({
          reviewId: selectedReview.id,
          notes: notesOrReason || null,
        });
        break;
      case 'request-clarification':
        await lifecycle.requestClarification.mutateAsync({
          reviewId: selectedReview.id,
          reason: notesOrReason,
        });
        break;
      case 'resume-review':
        await lifecycle.resumeReview.mutateAsync({
          reviewId: selectedReview.id,
          notes: notesOrReason || null,
        });
        break;
      case 'submit':
        await lifecycle.submitReview.mutateAsync({
          reviewId: selectedReview.id,
          notes: notesOrReason || null,
        });
        break;
      case 'approve':
        await lifecycle.approveReview.mutateAsync({
          reviewId: selectedReview.id,
          notes: notesOrReason || null,
        });
        break;
      case 'reject':
        await lifecycle.rejectReview.mutateAsync({
          reviewId: selectedReview.id,
          reason: notesOrReason,
        });
        break;
      case 'cancel':
        await lifecycle.cancelReview.mutateAsync({
          reviewId: selectedReview.id,
          reason: notesOrReason,
        });
        break;
    }
  };

  const transitionIsPending =
    lifecycle.startExecution.isPending ||
    lifecycle.requestClarification.isPending ||
    lifecycle.resumeReview.isPending ||
    lifecycle.submitReview.isPending ||
    lifecycle.approveReview.isPending ||
    lifecycle.rejectReview.isPending ||
    lifecycle.cancelReview.isPending;

  const tabs: Array<{ id: EngineeringTab; label: string }> = [
    { id: 'overview', label: 'Overview & Readiness' },
    { id: 'assessment', label: 'DFM Assessment' },
    { id: 'revisions', label: `Drawing Revisions (${revisions.length})` },
    {
      id: 'observations',
      label: `Observations (${selectedReview?.observations?.length ?? 0})`,
    },
    { id: 'history', label: `Review Cycles (${reviews.length})` },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Line #${item.lineNumber}: ${item.customerPartNumber}`}
        description={`${item.partName} — RFQ ${rfq.rfqNumber} (${rfq.customerName})`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Engineering Queue', to: ROUTES.ENGINEERING_QUEUE },
          { label: `${rfq.rfqNumber} #${item.lineNumber}` },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <RfqItemStatusBadge status={item.status} />
            {selectedReview && <DfmReviewStatusBadge status={selectedReview.status} />}

            <Link to={ROUTES.ENGINEERING_QUEUE}>
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Queue
              </Button>
            </Link>

            {canReadRfqs && (
              <Link to={ROUTES.rfqDetail(rfq.id)}>
                <Button variant="outline" size="sm">
                  View RFQ
                </Button>
              </Link>
            )}

            {canReadCosting &&
              (item.status === 'DFM_APPROVED' ||
                item.status === 'COSTED' ||
                item.status === 'QUOTED') && (
                <Link to={ROUTES.costingItemWorkspace(item.id)}>
                  <Button
                    variant="outline"
                    size="sm"
                    leftIcon={<Calculator className="h-3.5 w-3.5" />}
                  >
                    Open Costing
                  </Button>
                </Link>
              )}

            <Button
              variant="outline"
              size="sm"
              isLoading={isFetching && !isLoading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>

            {canInitiateNewReview && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                onClick={() => setStartModalOpen(true)}
              >
                Start DFM Review
              </Button>
            )}

            {selectedReview &&
              canAssign &&
              (selectedReview.status === 'DRAFT' ||
                selectedReview.status === 'IN_REVIEW' ||
                selectedReview.status === 'CLARIFICATION_REQUIRED') && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                  onClick={() => setAssignModalOpen(true)}
                >
                  {selectedReview.assignedEngineer ? 'Reassign Engineer' : 'Assign Engineer'}
                </Button>
              )}

            {selectedReview?.status === 'DRAFT' && canUpdate && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => setTransitionAction('start-review')}
              >
                Start Execution
              </Button>
            )}

            {selectedReview?.status === 'IN_REVIEW' && canUpdate && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<MessageSquareWarning className="h-3.5 w-3.5" />}
                  onClick={() => setTransitionAction('request-clarification')}
                >
                  Request Clarification
                </Button>
                <Button
                  variant="primary"
                  size="sm"
                  isLoading={lifecycle.updateAssessment.isPending}
                  leftIcon={<Send className="h-3.5 w-3.5" />}
                  onClick={() => void handlePrepareSubmitForApproval()}
                >
                  Submit for Approval
                </Button>
              </>
            )}

            {selectedReview?.status === 'CLARIFICATION_REQUIRED' && canUpdate && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => setTransitionAction('resume-review')}
              >
                Resume Review
              </Button>
            )}

            {selectedReview?.status === 'SUBMITTED_FOR_APPROVAL' && canApprove && (
              <>
                <Button
                  variant="primary"
                  size="sm"
                  leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                  onClick={() => setTransitionAction('approve')}
                >
                  Approve DFM
                </Button>
                <Button
                  variant="danger"
                  size="sm"
                  leftIcon={<XCircle className="h-3.5 w-3.5" />}
                  onClick={() => setTransitionAction('reject')}
                >
                  Reject DFM
                </Button>
              </>
            )}

            {selectedReview &&
              canUpdate &&
              (selectedReview.status === 'DRAFT' ||
                selectedReview.status === 'IN_REVIEW' ||
                selectedReview.status === 'CLARIFICATION_REQUIRED') && (
                <Button
                  variant="outline"
                  size="sm"
                  leftIcon={<XCircle className="h-3.5 w-3.5" />}
                  onClick={() => setTransitionAction('cancel')}
                >
                  Cancel Cycle
                </Button>
              )}

            {canReopenSelected && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                onClick={() => setReopenModalOpen(true)}
              >
                Reopen DFM
              </Button>
            )}
          </div>
        }
      />

      {submitGuardError && (
        <div
          role="alert"
          className="rounded-md border border-rose-300 bg-rose-50 px-4 py-2.5 text-xs font-medium text-rose-800"
        >
          {submitGuardError}
        </div>
      )}

      {!isRfqEligibleForDfm && !selectedReview && (
        <div className="rounded-md border border-amber-300 bg-amber-50 px-4 py-2.5 text-xs text-amber-900">
          Parent RFQ <span className="font-mono font-semibold">{rfq.rfqNumber}</span> is in status{' '}
          <span className="font-semibold">{formatEngineeringLabel(rfq.status)}</span>. Move the
          parent RFQ to <strong>UNDER REVIEW</strong> or <strong>FEASIBILITY PENDING</strong>{' '}
          before starting a DFM review cycle.
        </div>
      )}

      {selectedReview && selectedReview.id !== activeReview?.id && reviews.length > 1 && (
        <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-2 text-xs text-[#5C5F66]">
          <span>
            Viewing historical/selected cycle{' '}
            <strong className="font-mono text-[#1E1F22]">{selectedReview.dfmNumber}</strong> (Cycle
            #{selectedReview.reviewCycleNumber} — {formatEngineeringLabel(selectedReview.status)}).
          </span>
          {activeReview && (
            <Button size="sm" variant="outline" onClick={() => setSelectedReviewId(activeReview.id)}>
              Jump to Active Cycle ({activeReview.dfmNumber})
            </Button>
          )}
        </div>
      )}

      <div
        role="tablist"
        aria-label="Engineering item sections"
        className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3"
      >
        {tabs.map((tab) => {
          const selected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              onClick={() => setActiveTab(tab.id)}
              className={cn(
                'rounded-md px-3 py-1.5 text-sm font-medium transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-[#F5B800]',
                selected
                  ? 'bg-[#1E1F22] text-white'
                  : 'bg-[#F5F4F0] text-[#5C5F66] hover:text-[#1E1F22]',
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card title="RFQ & Line Item Technical Context">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    RFQ Number & Status
                  </dt>
                  <dd className="mt-1 flex flex-wrap items-center gap-2">
                    {canReadRfqs ? (
                      <Link
                        to={ROUTES.rfqDetail(rfq.id)}
                        className="font-mono text-sm font-semibold text-[#1E1F22] underline-offset-2 hover:text-[#B58300] hover:underline"
                      >
                        {rfq.rfqNumber}
                      </Link>
                    ) : (
                      <span className="font-mono text-sm font-semibold">{rfq.rfqNumber}</span>
                    )}
                    <RfqStatusBadge status={rfq.status} />
                  </dd>
                </div>

                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Customer
                  </dt>
                  <dd className="mt-1 text-sm text-[#1E1F22]">
                    {canReadCustomers ? (
                      <Link
                        to={ROUTES.customerDetail(rfq.customerId)}
                        className="underline-offset-2 hover:text-[#B58300] hover:underline"
                      >
                        {rfq.customerCode} — {rfq.customerName}
                      </Link>
                    ) : (
                      `${rfq.customerCode} — ${rfq.customerName}`
                    )}
                  </dd>
                </div>

                <InfoField label="Customer Part Number" value={item.customerPartNumber} mono />
                <InfoField label="Part Name" value={item.partName} />
                <InfoField label="Quantity" value={`${item.quantity} ${item.uom}`} mono />
                <InfoField label="Submission Deadline" value={formatEngineeringDate(rfq.submissionDeadline)} />
                <InfoField label="Material Spec (RFQ)" value={item.materialSpec || '—'} />
                <InfoField label="Requested Tooling Type" value={item.toolingType || '—'} />
                <InfoField label="Target Price" value={item.targetPrice ?? '—'} mono />
                <InfoField label="Active Drawing Revisions" value={`${revisions.filter((r) => r.status === 'ACTIVE').length}`} />
              </dl>

              {(item.description || item.technicalNotes) && (
                <div className="mt-4 space-y-2 border-t border-[#E5E2DA] pt-3 text-xs">
                  {item.description && (
                    <div>
                      <span className="font-semibold uppercase text-[#5C5F66]">Description:</span>{' '}
                      <span className="whitespace-pre-wrap text-[#1E1F22]">{item.description}</span>
                    </div>
                  )}
                  {item.technicalNotes && (
                    <div>
                      <span className="font-semibold uppercase text-[#5C5F66]">
                        Commercial Technical Notes:
                      </span>{' '}
                      <span className="whitespace-pre-wrap text-[#1E1F22]">
                        {item.technicalNotes}
                      </span>
                    </div>
                  )}
                </div>
              )}
            </Card>

            <Card title="Selected DFM Review Summary">
              {selectedReview ? (
                <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                  <InfoField
                    label="DFM Number & Cycle"
                    value={`${selectedReview.dfmNumber} (Cycle #${selectedReview.reviewCycleNumber})`}
                    mono
                  />
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                      Workflow Status
                    </dt>
                    <dd className="mt-1">
                      <DfmReviewStatusBadge status={selectedReview.status} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                      Feasibility Outcome
                    </dt>
                    <dd className="mt-1">
                      <DfmFeasibilityBadge outcome={selectedReview.feasibilityOutcome} />
                    </dd>
                  </div>
                  <div>
                    <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                      Risk Level
                    </dt>
                    <dd className="mt-1">
                      <DfmRiskBadge risk={selectedReview.riskLevel} />
                    </dd>
                  </div>
                  <InfoField
                    label="Assigned Engineer"
                    value={selectedReview.assignedEngineer?.email ?? 'Unassigned'}
                  />
                  <InfoField
                    label="Target Revision / Waiver"
                    value={
                      selectedReview.targetRevision
                        ? `${selectedReview.targetRevision.seriesKey} ${selectedReview.targetRevision.revisionCode} (#${selectedReview.targetRevision.revisionNumber})`
                        : selectedReview.noDrawingWaiverReason
                          ? 'No-Drawing Waiver Recorded'
                          : 'Not linked yet'
                    }
                  />
                  <InfoField
                    label="Submitted At"
                    value={formatEngineeringTimestamp(selectedReview.submittedAt)}
                  />
                  <InfoField
                    label="Approved At"
                    value={formatEngineeringTimestamp(selectedReview.approvedAt)}
                  />
                  {selectedReview.clarificationReason && (
                    <div className="sm:col-span-2 rounded border border-amber-300 bg-amber-50 p-2.5 text-xs text-amber-900">
                      <strong>Clarification Reason:</strong> {selectedReview.clarificationReason}
                    </div>
                  )}
                  {selectedReview.rejectionReason && (
                    <div className="sm:col-span-2 rounded border border-rose-300 bg-rose-50 p-2.5 text-xs text-rose-800">
                      <strong>Rejection Reason:</strong> {selectedReview.rejectionReason}
                    </div>
                  )}
                  {selectedReview.cancellationReason && (
                    <div className="sm:col-span-2 rounded border border-rose-300 bg-rose-50 p-2.5 text-xs text-rose-800">
                      <strong>Cancellation Reason:</strong> {selectedReview.cancellationReason}
                    </div>
                  )}
                </dl>
              ) : (
                <EmptyState
                  title="No DFM review started yet"
                  description="Start a DFM review cycle once the RFQ enters UNDER_REVIEW or FEASIBILITY_PENDING."
                />
              )}
            </Card>
          </div>

          <DfmCostingReadinessCard
            rfqItemId={rfqItemId}
            rfqStatus={rfq.status}
            itemStatus={item.status}
            reviews={reviews}
            canReadCosting={canReadCosting}
          />
        </div>
      )}

      {selectedReview ? (
        <div className={activeTab === 'assessment' ? '' : 'hidden'}>
          <DfmAssessmentForm
            formRef={assessmentFormRef}
            review={selectedReview}
            revisions={revisions}
            canUpdate={canUpdate}
            isSaving={lifecycle.updateAssessment.isPending}
            onSave={async (payload) => {
              await lifecycle.updateAssessment.mutateAsync({
                reviewId: selectedReview.id,
                payload,
              });
            }}
          />
        </div>
      ) : (
        activeTab === 'assessment' && (
          <Card title="Technical DFM Assessment">
            <EmptyState
              title="Initiate a DFM review first"
              description="Start a DFM review cycle before entering technical material, press tonnage, tooling, and feasibility assessments."
            />
          </Card>
        )
      )}

      {activeTab === 'revisions' && (
        <DrawingRevisionsSection
          rfqItemId={rfqItemId}
          rfqId={rfq.id}
          rfqStatus={rfq.status}
          revisions={revisions}
          canUpdateDfm={canUpdate}
          canReadDocs={canReadDocs}
          canUploadDocs={canUploadDocs}
        />
      )}

      {activeTab === 'observations' &&
        (selectedReview ? (
          <DfmObservationsSection
            review={selectedReview}
            revisions={revisions}
            canUpdate={canUpdate}
          />
        ) : (
          <Card title="DFM Observations">
            <EmptyState
              title="Initiate a DFM review first"
              description="Start a DFM review cycle to log geometry, tolerance, tooling, or customer clarification observations."
            />
          </Card>
        ))}

      {activeTab === 'history' && (
        <Card
          title={`DFM Review Cycles (${reviews.length})`}
          subtitle="Immutable historical and active engineering evaluation cycles for this RFQ line item"
        >
          {reviews.length === 0 ? (
            <EmptyState
              title="No DFM review cycles yet"
              description="All initiated, approved, rejected, cancelled, and superseded DFM cycles appear here."
            />
          ) : (
            <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    <th className="px-3 py-2.5">DFM Number</th>
                    <th className="px-3 py-2.5">Status</th>
                    <th className="px-3 py-2.5">Outcome / Risk</th>
                    <th className="px-3 py-2.5">Target Revision</th>
                    <th className="px-3 py-2.5">Engineer</th>
                    <th className="px-3 py-2.5">Created</th>
                    <th className="px-3 py-2.5 text-right">Inspect</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA]">
                  {reviews.map((rev) => {
                    const isSelected = selectedReview?.id === rev.id;
                    return (
                      <tr
                        key={rev.id}
                        className={cn('hover:bg-[#FAF9F5]', isSelected && 'bg-[#FFFDF5]')}
                      >
                        <td className="px-3 py-2.5 font-mono text-xs font-semibold text-[#1E1F22]">
                          {rev.dfmNumber} (Cycle #{rev.reviewCycleNumber})
                        </td>
                        <td className="px-3 py-2.5">
                          <DfmReviewStatusBadge status={rev.status} />
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <DfmFeasibilityBadge outcome={rev.feasibilityOutcome} />
                            <DfmRiskBadge risk={rev.riskLevel} />
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono text-xs text-[#5C5F66]">
                          {rev.targetRevision
                            ? `${rev.targetRevision.seriesKey} ${rev.targetRevision.revisionCode}`
                            : rev.noDrawingWaiverReason
                              ? 'Waiver'
                              : '—'}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                          {rev.assignedEngineer?.email ?? 'Unassigned'}
                        </td>
                        <td className="px-3 py-2.5 text-xs text-[#5C5F66]">
                          {formatEngineeringTimestamp(rev.createdAt)}
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <Button
                            size="sm"
                            variant={isSelected ? 'primary' : 'outline'}
                            onClick={() => {
                              setSelectedReviewId(rev.id);
                              setActiveTab('assessment');
                            }}
                          >
                            {isSelected ? 'Selected' : 'View Cycle'}
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {startModalOpen && (
        <StartDfmReviewModal
          key={`start:${rfqItemId}:${revisions.length}`}
          open
          revisions={revisions}
          isPending={lifecycle.startDfmReview.isPending}
          onClose={() => setStartModalOpen(false)}
          onConfirm={async (payload) => {
            const created = await lifecycle.startDfmReview.mutateAsync(payload);
            setSelectedReviewId(created.id);
            setActiveTab('assessment');
          }}
        />
      )}

      {assignModalOpen && selectedReview && (
        <AssignDfmEngineerModal
          key={`assign:${selectedReview.id}:${selectedReview.assignedEngineerId ?? 'none'}`}
          open
          review={selectedReview}
          isPending={lifecycle.assignReview.isPending}
          onClose={() => setAssignModalOpen(false)}
          onConfirm={async (assignedEngineerId) => {
            await lifecycle.assignReview.mutateAsync({
              reviewId: selectedReview.id,
              assignedEngineerId,
            });
          }}
        />
      )}

      {transitionAction && selectedReview && (
        <DfmTransitionModal
          key={`transition:${selectedReview.id}:${transitionAction}`}
          open
          action={transitionAction}
          review={selectedReview}
          isPending={transitionIsPending}
          onClose={() => setTransitionAction(null)}
          onConfirm={handleTransitionConfirm}
        />
      )}

      {reopenModalOpen && selectedReview && (
        <ReopenDfmReviewModal
          key={`reopen:${selectedReview.id}:${revisions.length}`}
          open
          review={selectedReview}
          revisions={revisions}
          isPending={lifecycle.reopenReview.isPending}
          onClose={() => setReopenModalOpen(false)}
          onConfirm={async (payload) => {
            const created = await lifecycle.reopenReview.mutateAsync({
              reviewId: selectedReview.id,
              payload,
            });
            setSelectedReviewId(created.id);
            setActiveTab('assessment');
          }}
        />
      )}
    </div>
  );
}
