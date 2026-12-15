import {
  ArrowLeft,
  ArrowRightCircle,
  CheckCircle2,
  ClipboardCheck,
  Edit2,
  RefreshCw,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import { hasAllPermissions, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import { EnquiryActivitiesSection } from '../components/EnquiryActivitiesSection';
import { EnquiryPriorityBadge, EnquiryStatusBadge } from '../components/EnquiryBadges';
import { EnquiryDocumentsSection } from '../components/EnquiryDocumentsSection';
import {
  AssignEnquiryModal,
  CloseEnquiryModal,
  ConvertToRfqModal,
  MarkInReviewModal,
} from '../components/EnquiryLifecycleModals';
import {
  useEnquiryDetailQuery,
  useEnquiryLifecycleMutations,
  useEnquiryLinkedRfqsQuery,
} from '../hooks/useEnquiries';
import {
  isEnquiryConvertibleStatus,
  isTerminalEnquiryStatus,
} from '../schemas/enquiry.schema';
import type { LinkedRfqSummary } from '../types/enquiries.types';
import { getSafeEnquiryErrorMessage } from '../utils/enquiryApiError';
import {
  formatEnquiryDate,
  formatEnquirySourceLabel,
  formatEnquiryTimestamp,
} from '../utils/enquiryFormat';

type DetailTab = 'overview' | 'documents' | 'activities';

function DetailField({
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

export function EnquiryDetailPage() {
  const { enquiryId = '' } = useParams<{ enquiryId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);

  const canUpdate = hasPermission(user, 'enquiries.records.update');
  const canAssign = hasPermission(user, 'enquiries.records.assign');
  const canClose = hasPermission(user, 'enquiries.records.close');
  const canConvertToRfq = hasAllPermissions(user, [
    'enquiries.records.update',
    'rfqs.records.create',
  ]);
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');
  const canReadDocs = hasAllPermissions(user, ['enquiries.records.read', 'documents.files.read']);
  const canUploadDocs = hasAllPermissions(user, [
    'enquiries.records.read',
    'documents.files.upload',
  ]);
  const canDeleteDocs = hasAllPermissions(user, [
    'enquiries.records.read',
    'documents.files.delete',
  ]);

  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [reviewModalOpen, setReviewModalOpen] = useState(false);
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [closeModalOpen, setCloseModalOpen] = useState(false);
  const [convertModalOpen, setConvertModalOpen] = useState(false);
  const [justConvertedRfq, setJustConvertedRfq] = useState<LinkedRfqSummary | null>(null);

  const {
    data: enquiry,
    isLoading,
    isFetching,
    isError,
    error,
    refetch,
  } = useEnquiryDetailQuery(enquiryId);
  const { data: linkedRfqsPage } = useEnquiryLinkedRfqsQuery(enquiryId, canReadRfqs);
  const { assignEnquiry, transitionStatus, closeEnquiry, convertToRfq } =
    useEnquiryLifecycleMutations(enquiryId);

  if (isLoading) {
    return <LoadingState label="Loading enquiry details..." />;
  }

  if (isError || !enquiry) {
    return (
      <ErrorState
        message={getSafeEnquiryErrorMessage(error, 'Enquiry record not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  const isTerminal = isTerminalEnquiryStatus(enquiry.status);
  const linkedRfqs = linkedRfqsPage?.data ?? [];
  const activeLinkedRfq =
    linkedRfqs.find((r) => r.status !== 'CANCELLED') ??
    (justConvertedRfq && justConvertedRfq.status !== 'CANCELLED' ? justConvertedRfq : null);

  const canShowConvertAction =
    canConvertToRfq && isEnquiryConvertibleStatus(enquiry.status) && !activeLinkedRfq;
  const canShowMarkInReview = canUpdate && enquiry.status === 'NEW';

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'documents', label: 'Documents' },
    { id: 'activities', label: 'Activity History' },
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${enquiry.enquiryNumber} — ${enquiry.subject}`}
        description={
          enquiry.customer
            ? `Customer: ${enquiry.customer.customerCode} — ${enquiry.customer.name}`
            : `Customer ID: ${enquiry.customerId}`
        }
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Enquiries', to: ROUTES.ENQUIRIES },
          { label: enquiry.enquiryNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <EnquiryPriorityBadge priority={enquiry.priority} />
            <EnquiryStatusBadge status={enquiry.status} />
            <Link to={ROUTES.ENQUIRIES}>
              <Button variant="outline" size="sm" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back
              </Button>
            </Link>
            <Button
              variant="outline"
              size="sm"
              isLoading={isFetching && !isLoading}
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void refetch()}
            >
              Refresh
            </Button>
            {canUpdate && !isTerminal && (
              <Link to={ROUTES.enquiryEdit(enquiry.id)}>
                <Button variant="outline" size="sm" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                  Edit
                </Button>
              </Link>
            )}
            {canAssign && !isTerminal && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                onClick={() => setAssignModalOpen(true)}
              >
                {enquiry.assignedTo ? 'Reassign' : 'Assign'}
              </Button>
            )}
            {canShowMarkInReview && (
              <Button
                variant="secondary"
                size="sm"
                leftIcon={<ClipboardCheck className="h-3.5 w-3.5" />}
                onClick={() => setReviewModalOpen(true)}
              >
                Mark In Review
              </Button>
            )}
            {canShowConvertAction && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<ArrowRightCircle className="h-3.5 w-3.5" />}
                onClick={() => setConvertModalOpen(true)}
              >
                Convert to RFQ
              </Button>
            )}
            {canClose && !isTerminal && (
              <Button
                variant="danger"
                size="sm"
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                onClick={() => setCloseModalOpen(true)}
              >
                Close Enquiry
              </Button>
            )}
          </div>
        }
      />

      {activeLinkedRfq && (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900"
        >
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold">
                Linked RFQ Created:{' '}
                <span className="font-mono">{activeLinkedRfq.rfqNumber}</span> (
                {activeLinkedRfq.status})
              </p>
              <p className="text-xs text-emerald-800">
                Linked RFQ identifier: <span className="font-mono">{activeLinkedRfq.id}</span>
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Badge tone="success">Converted</Badge>
            {canReadRfqs && (
              <Link to={ROUTES.rfqDetail(activeLinkedRfq.id)}>
                <Button size="sm" variant="primary">
                  Open RFQ
                </Button>
              </Link>
            )}
          </div>
        </div>
      )}

      {!isTerminal &&
        isEnquiryConvertibleStatus(enquiry.status) &&
        !activeLinkedRfq &&
        !canConvertToRfq && (
          <div
            role="status"
            className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-950"
          >
            <p className="font-semibold">Convert to RFQ is hidden by RBAC permissions</p>
            <p className="mt-0.5 text-amber-900">
              Converting this enquiry requires{' '}
              <span className="font-mono font-medium">enquiries.records.update</span> and{' '}
              <span className="font-mono font-medium">rfqs.records.create</span>
              {(!canAssign || !canClose) && (
                <>
                  {' '}
                  (and <span className="font-mono font-medium">enquiries.records.assign</span> /{' '}
                  <span className="font-mono font-medium">enquiries.records.close</span> for
                  assignment and closure)
                </>
              )}
              . Grant these permissions in Administration → Roles (or run{' '}
              <span className="font-mono font-medium">npm run db:seed</span> in{' '}
              <span className="font-mono font-medium">backend/</span>), then sign out and sign in
              again.
            </p>
          </div>
        )}

      <div
        role="tablist"
        aria-label="Enquiry detail sections"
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
            <Card title="Enquiry Overview">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField label="Enquiry Number" value={enquiry.enquiryNumber} mono />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Current Status
                  </dt>
                  <dd className="mt-1">
                    <EnquiryStatusBadge status={enquiry.status} />
                  </dd>
                </div>
                <div className="sm:col-span-2">
                  <DetailField label="Subject" value={enquiry.subject} />
                </div>
                <DetailField label="Source Channel" value={formatEnquirySourceLabel(enquiry.source)} />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Priority
                  </dt>
                  <dd className="mt-1">
                    <EnquiryPriorityBadge priority={enquiry.priority} />
                  </dd>
                </div>
                <DetailField label="Received Date" value={formatEnquiryDate(enquiry.receivedAt)} />
                <DetailField
                  label="Target Quote Date"
                  value={formatEnquiryDate(enquiry.targetQuoteDate)}
                />
                <DetailField
                  label="Assigned Owner"
                  value={enquiry.assignedTo ? enquiry.assignedTo.email : 'Unassigned'}
                />
                <DetailField
                  label="Last Updated"
                  value={formatEnquiryTimestamp(enquiry.updatedAt)}
                />
              </dl>
            </Card>

            <Card
              title="Customer & Contact"
              actions={
                canReadCustomers ? (
                  <Link to={ROUTES.customerDetail(enquiry.customerId)}>
                    <Button size="sm" variant="outline">
                      Open Customer
                    </Button>
                  </Link>
                ) : undefined
              }
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField
                  label="Customer Code"
                  value={enquiry.customer?.customerCode ?? '—'}
                  mono
                />
                <DetailField
                  label="Customer Name"
                  value={enquiry.customer?.name ?? enquiry.customerId}
                />
                <DetailField
                  label="Contact Person"
                  value={enquiry.contact?.name ?? 'No contact selected'}
                />
                <DetailField label="Designation" value={enquiry.contact?.designation ?? '—'} />
                <DetailField label="Contact Email" value={enquiry.contact?.email ?? '—'} />
                <DetailField label="Contact Phone" value={enquiry.contact?.phone ?? '—'} />
              </dl>
            </Card>
          </div>

          {isTerminal && (
            <Card title="Closure Summary">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Outcome
                  </dt>
                  <dd className="mt-1">
                    <EnquiryStatusBadge status={enquiry.status} />
                  </dd>
                </div>
                <DetailField label="Closed At" value={formatEnquiryTimestamp(enquiry.closedAt)} />
                <div className="sm:col-span-3">
                  <DetailField
                    label="Closure Reason"
                    value={enquiry.closureReason || 'No reason recorded'}
                  />
                </div>
              </dl>
            </Card>
          )}

          <Card
            title="Technical Requirements & Scope Notes"
            subtitle="Detailed part/line-item schedules are structured in the RFQ module upon conversion."
          >
            <p className="whitespace-pre-wrap text-sm text-[#1E1F22]">
              {enquiry.description || 'No additional description or technical requirements recorded.'}
            </p>
          </Card>

          {linkedRfqs.length > 0 && (
            <Card title={`Linked RFQs (${linkedRfqs.length})`}>
              <div className="divide-y divide-[#E5E2DA] rounded-md border border-[#E5E2DA]">
                {linkedRfqs.map((rfq) => (
                  <div key={rfq.id} className="flex flex-wrap items-center justify-between gap-2 p-3 text-sm">
                    <div>
                      {canReadRfqs ? (
                        <Link
                          to={ROUTES.rfqDetail(rfq.id)}
                          className="font-mono font-semibold text-[#1E1F22] hover:underline"
                        >
                          {rfq.rfqNumber}
                        </Link>
                      ) : (
                        <span className="font-mono font-semibold text-[#1E1F22]">{rfq.rfqNumber}</span>
                      )}
                      {rfq.customerRfqRef && (
                        <span className="ml-2 text-xs text-[#5C5F66]">
                          (Ref: {rfq.customerRfqRef})
                        </span>
                      )}
                      <div className="text-xs text-[#5C5F66]">
                        RFQ Date: {formatEnquiryDate(rfq.rfqDate)}
                        {rfq.submissionDeadline
                          ? ` • Deadline: ${formatEnquiryDate(rfq.submissionDeadline)}`
                          : ''}
                      </div>
                    </div>
                    <Badge tone={rfq.status === 'CANCELLED' ? 'danger' : 'success'}>
                      {rfq.status}
                    </Badge>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </div>
      )}

      {activeTab === 'documents' && (
        <EnquiryDocumentsSection
          enquiryId={enquiry.id}
          isTerminalStatus={isTerminal}
          canReadDocuments={canReadDocs}
          canUploadDocuments={canUploadDocs}
          canDeleteDocuments={canDeleteDocs}
        />
      )}

      {activeTab === 'activities' && <EnquiryActivitiesSection enquiryId={enquiry.id} />}

      <MarkInReviewModal
        open={reviewModalOpen}
        enquiry={enquiry}
        isPending={transitionStatus.isPending}
        onClose={() => setReviewModalOpen(false)}
        onConfirm={async (reason) => {
          await transitionStatus.mutateAsync({ status: 'IN_REVIEW', reason });
        }}
      />

      <AssignEnquiryModal
        key={`assign:${enquiry.id}:${enquiry.assignedToUserId ?? 'none'}`}
        open={assignModalOpen}
        enquiry={enquiry}
        isPending={assignEnquiry.isPending}
        onClose={() => setAssignModalOpen(false)}
        onConfirm={async (assignedToUserId) => {
          await assignEnquiry.mutateAsync({ assignedToUserId });
        }}
      />

      {!isTerminal && (
        <CloseEnquiryModal
          key={`close:${enquiry.id}:${enquiry.status}`}
          open={closeModalOpen}
          enquiry={enquiry}
          isPending={closeEnquiry.isPending}
          onClose={() => setCloseModalOpen(false)}
          onConfirm={async (payload) => {
            await closeEnquiry.mutateAsync(payload);
          }}
        />
      )}

      {canShowConvertAction && (
        <ConvertToRfqModal
          key={`convert:${enquiry.id}:${enquiry.status}`}
          open={convertModalOpen}
          enquiry={enquiry}
          isPending={convertToRfq.isPending}
          onClose={() => setConvertModalOpen(false)}
          onConverted={(rfq) => {
            setJustConvertedRfq(rfq);
            if (rfq.id) {
              navigate(ROUTES.rfqDetail(rfq.id));
            }
          }}
          onConfirm={(payload) => convertToRfq.mutateAsync(payload)}
        />
      )}
    </div>
  );
}
