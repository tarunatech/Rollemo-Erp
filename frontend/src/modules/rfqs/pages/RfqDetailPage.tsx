import {
  ArrowLeft,
  ArrowRightLeft,
  Edit2,
  RefreshCw,
  UserPlus,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasAllPermissions, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { cn } from '@/utils/cn';
import { RfqActivitiesSection } from '../components/RfqActivitiesSection';
import { RfqStatusBadge } from '../components/RfqBadges';
import { RfqDocumentsSection } from '../components/RfqDocumentsSection';
import { RfqDownstreamSection } from '../components/RfqDownstreamSection';
import { RfqItemsSection } from '../components/RfqItemsSection';
import { AssignRfqModal, TransitionRfqStatusModal } from '../components/RfqLifecycleModals';
import { useRfqDetailQuery, useRfqLifecycleMutations } from '../hooks/useRfqs';
import { isEditableRfqStatus, RFQ_STATUS_TRANSITIONS } from '../schemas/rfq.schema';
import { getSafeRfqErrorMessage } from '../utils/rfqApiError';
import { formatRfqDate, formatRfqTimestamp } from '../utils/rfqFormat';

type DetailTab = 'overview' | 'items' | 'documents' | 'activities' | 'downstream';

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

export function RfqDetailPage() {
  const { rfqId = '' } = useParams<{ rfqId: string }>();
  const user = useAuthStore((s) => s.user);

  const canUpdate = hasPermission(user, 'rfqs.records.update');
  const canManage = hasPermission(user, 'rfqs.records.manage');
  const canReadCustomers = hasPermission(user, 'crm.customers.read');
  const canReadEnquiries = hasPermission(user, 'enquiries.records.read');
  const canReadDocs = hasAllPermissions(user, ['rfqs.records.read', 'documents.files.read']);
  const canUploadDocs = hasAllPermissions(user, ['rfqs.records.read', 'documents.files.upload']);
  const canDeleteDocs = hasAllPermissions(user, ['rfqs.records.read', 'documents.files.delete']);
  const canReadDfm = hasPermission(user, 'engineering.dfm.read');
  const canReadCosting = hasPermission(user, 'costing.sheets.read');
  const canReadQuotations = hasPermission(user, 'quotations.records.read');

  const [activeTab, setActiveTab] = useState<DetailTab>('overview');
  const [assignModalOpen, setAssignModalOpen] = useState(false);
  const [statusModalOpen, setStatusModalOpen] = useState(false);

  const { data: rfq, isLoading, isFetching, isError, error, refetch } = useRfqDetailQuery(rfqId);
  const { assignRfq, transitionStatus } = useRfqLifecycleMutations(rfqId);

  if (isLoading) {
    return <LoadingState label="Loading RFQ details..." />;
  }

  if (isError || !rfq) {
    return (
      <ErrorState
        message={getSafeRfqErrorMessage(error, 'RFQ record not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  const isEditable = isEditableRfqStatus(rfq.status);
  const allowedNextStatuses = RFQ_STATUS_TRANSITIONS[rfq.status];
  const hasDownstreamVisibility = canReadDfm || canReadCosting || canReadQuotations;

  const tabs: Array<{ id: DetailTab; label: string }> = [
    { id: 'overview', label: 'Overview' },
    { id: 'items', label: `RFQ Items (${rfq.items.length})` },
    { id: 'documents', label: 'Documents' },
    { id: 'activities', label: 'Activity History' },
    ...(hasDownstreamVisibility
      ? [{ id: 'downstream' as const, label: 'DFM, Costing & Quotes' }]
      : []),
  ];

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${rfq.rfqNumber}${rfq.customerRfqRef ? ` (${rfq.customerRfqRef})` : ''}`}
        description={
          rfq.customer
            ? `Customer: ${rfq.customer.customerCode} — ${rfq.customer.name}`
            : `Customer ID: ${rfq.customerId}`
        }
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'RFQs', to: ROUTES.RFQS },
          { label: rfq.rfqNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <RfqStatusBadge status={rfq.status} />
            <Link to={ROUTES.RFQS}>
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
            {canUpdate && isEditable && (
              <Link to={ROUTES.rfqEdit(rfq.id)}>
                <Button variant="outline" size="sm" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                  Edit RFQ
                </Button>
              </Link>
            )}
            {canManage && isEditable && (
              <Button
                variant="outline"
                size="sm"
                leftIcon={<UserPlus className="h-3.5 w-3.5" />}
                onClick={() => setAssignModalOpen(true)}
              >
                {rfq.assignedTo ? 'Reassign' : 'Assign'}
              </Button>
            )}
            {canManage && allowedNextStatuses.length > 0 && (
              <Button
                variant="primary"
                size="sm"
                leftIcon={<ArrowRightLeft className="h-3.5 w-3.5" />}
                onClick={() => setStatusModalOpen(true)}
              >
                Update Status
              </Button>
            )}
          </div>
        }
      />

      <div
        role="tablist"
        aria-label="RFQ detail sections"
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
            <Card title="RFQ Overview">
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField label="RFQ Number" value={rfq.rfqNumber} mono />
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Status
                  </dt>
                  <dd className="mt-1">
                    <RfqStatusBadge status={rfq.status} />
                  </dd>
                </div>
                <DetailField label="Customer RFQ Ref" value={rfq.customerRfqRef || '—'} mono />
                <DetailField label="Currency" value={rfq.currency} mono />
                <DetailField label="RFQ Date" value={formatRfqDate(rfq.rfqDate)} />
                <DetailField
                  label="Submission Deadline"
                  value={formatRfqDate(rfq.submissionDeadline)}
                />
                <DetailField
                  label="Assigned Owner"
                  value={rfq.assignedTo ? rfq.assignedTo.email : 'Unassigned'}
                />
                <DetailField label="Last Updated" value={formatRfqTimestamp(rfq.updatedAt)} />
              </dl>
            </Card>

            <Card
              title="Customer, Source Enquiry & Contact"
              actions={
                <div className="flex flex-wrap gap-2">
                  {canReadCustomers && (
                    <Link to={ROUTES.customerDetail(rfq.customerId)}>
                      <Button size="sm" variant="outline">
                        Open Customer
                      </Button>
                    </Link>
                  )}
                  {rfq.enquiry && canReadEnquiries && (
                    <Link to={ROUTES.enquiryDetail(rfq.enquiry.id)}>
                      <Button size="sm" variant="outline">
                        Open Enquiry
                      </Button>
                    </Link>
                  )}
                </div>
              }
            >
              <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <DetailField
                  label="Customer Code"
                  value={rfq.customer?.customerCode ?? '—'}
                  mono
                />
                <DetailField label="Customer Name" value={rfq.customer?.name ?? rfq.customerId} />
                <DetailField
                  label="Source Enquiry"
                  value={
                    rfq.enquiry
                      ? `${rfq.enquiry.enquiryNumber} — ${rfq.enquiry.subject}`
                      : 'Standalone RFQ'
                  }
                />
                <DetailField
                  label="Enquiry Status"
                  value={rfq.enquiry?.status ?? '—'}
                />
                <DetailField
                  label="Contact Person"
                  value={rfq.contact?.name ?? 'No contact selected'}
                />
                <DetailField
                  label="Contact Details"
                  value={
                    [rfq.contact?.designation, rfq.contact?.email, rfq.contact?.phone]
                      .filter(Boolean)
                      .join(' • ') || '—'
                  }
                />
              </dl>
            </Card>
          </div>

          <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
            <Card title="Commercial Terms">
              <p className="whitespace-pre-wrap text-sm text-[#1E1F22]">
                {rfq.commercialTerms || 'No commercial terms recorded.'}
              </p>
            </Card>

            <Card title="Delivery Expectations">
              <p className="whitespace-pre-wrap text-sm text-[#1E1F22]">
                {rfq.deliveryExpectations || 'No delivery expectations recorded.'}
              </p>
            </Card>
          </div>
        </div>
      )}

      {activeTab === 'items' && (
        <RfqItemsSection
          rfqId={rfq.id}
          rfqStatus={rfq.status}
          items={rfq.items}
          canMutateItems={canUpdate}
          canReadDfm={canReadDfm}
          canReadCosting={canReadCosting}
          isParentEditable={isEditable}
        />
      )}

      {activeTab === 'documents' && (
        <RfqDocumentsSection
          rfqId={rfq.id}
          rfqStatus={rfq.status}
          canReadDocuments={canReadDocs}
          canUploadDocuments={canUploadDocs}
          canDeleteDocuments={canDeleteDocs}
        />
      )}

      {activeTab === 'activities' && <RfqActivitiesSection rfqId={rfq.id} />}

      {activeTab === 'downstream' && hasDownstreamVisibility && (
        <RfqDownstreamSection
          rfqId={rfq.id}
          canReadDfm={canReadDfm}
          canReadCosting={canReadCosting}
          canReadQuotations={canReadQuotations}
        />
      )}

      <AssignRfqModal
        key={`assign:${rfq.id}:${rfq.assignedToUserId ?? 'none'}`}
        open={assignModalOpen}
        rfq={rfq}
        isPending={assignRfq.isPending}
        onClose={() => setAssignModalOpen(false)}
        onConfirm={(assignedToUserId) => assignRfq.mutateAsync(assignedToUserId).then(() => {})}
      />

      {allowedNextStatuses.length > 0 && (
        <TransitionRfqStatusModal
          key={`status:${rfq.id}:${rfq.status}`}
          open={statusModalOpen}
          rfq={rfq}
          isPending={transitionStatus.isPending}
          onClose={() => setStatusModalOpen(false)}
          onConfirm={(payload) => transitionStatus.mutateAsync(payload).then(() => {})}
        />
      )}
    </div>
  );
}
