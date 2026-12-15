import { useState } from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { EnquiryMasterForm } from '../components/EnquiryMasterForm';
import {
  useEnquiryDetailQuery,
  useEnquiryLinkedRfqsQuery,
  useUpdateEnquiryMutation,
} from '../hooks/useEnquiries';
import {
  isCustomerEditableEnquiryStatus,
  isTerminalEnquiryStatus,
  mapEnquiryToFormValues,
  toUpdateEnquiryPayload,
  type EnquiryMasterFormValues,
} from '../schemas/enquiry.schema';
import {
  applyEnquiryApiFieldErrors,
  ENQUIRY_FORM_ALLOWED_FIELDS,
  getSafeEnquiryErrorMessage,
} from '../utils/enquiryApiError';

export function EnquiryEditPage() {
  const { enquiryId = '' } = useParams<{ enquiryId: string }>();
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const canReadRfqs = hasPermission(user, 'rfqs.records.read');

  const { data: enquiry, isLoading, isError, error, refetch } = useEnquiryDetailQuery(enquiryId);
  const { data: linkedRfqsPage } = useEnquiryLinkedRfqsQuery(enquiryId, canReadRfqs);
  const updateMutation = useUpdateEnquiryMutation(enquiryId);
  const [serverError, setServerError] = useState<string | null>(null);

  if (isLoading) {
    return <LoadingState label="Loading enquiry for editing..." />;
  }

  if (isError || !enquiry) {
    return (
      <ErrorState
        message={getSafeEnquiryErrorMessage(error, 'Enquiry record not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  if (isTerminalEnquiryStatus(enquiry.status)) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={`Enquiry ${enquiry.enquiryNumber}`}
          description="This enquiry is in a closed/terminal state and cannot be edited."
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'Enquiries', to: ROUTES.ENQUIRIES },
            { label: enquiry.enquiryNumber, to: ROUTES.enquiryDetail(enquiry.id) },
            { label: 'Edit' },
          ]}
        />
        <Card title="Editing Not Permitted">
          <div className="space-y-4">
            <p className="text-sm text-[#1E1F22]">
              Enquiries in terminal status <span className="font-semibold">{enquiry.status}</span>{' '}
              are read-only per commercial governance rules.
            </p>
            <Link to={ROUTES.enquiryDetail(enquiry.id)}>
              <Button variant="primary" size="sm">
                Back to Enquiry Detail
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const hasLinkedRfqs = (linkedRfqsPage?.data?.length ?? 0) > 0;
  const canEditCustomer = isCustomerEditableEnquiryStatus(enquiry.status) && !hasLinkedRfqs;
  const customerLockReason = hasLinkedRfqs
    ? 'Customer cannot be changed once an RFQ has been linked to this enquiry.'
    : !isCustomerEditableEnquiryStatus(enquiry.status)
      ? `Customer cannot be reassigned after lifecycle progression to ${enquiry.status}.`
      : null;

  const handleSubmit = async (
    values: EnquiryMasterFormValues,
    setError: UseFormSetError<EnquiryMasterFormValues>,
  ) => {
    setServerError(null);
    try {
      await updateMutation.mutateAsync(toUpdateEnquiryPayload(values, canEditCustomer));
      navigate(ROUTES.enquiryDetail(enquiryId), { replace: true });
    } catch (err) {
      const message = applyEnquiryApiFieldErrors(err, setError, ENQUIRY_FORM_ALLOWED_FIELDS);
      setServerError(message);
    }
  };

  const handleCancel = (isDirty: boolean) => {
    if (isDirty && !window.confirm('Discard unsaved enquiry changes?')) {
      return;
    }
    navigate(ROUTES.enquiryDetail(enquiryId));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit ${enquiry.enquiryNumber}`}
        description={`Current Status: ${enquiry.status} • Reassignment is managed on the Detail screen`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Enquiries', to: ROUTES.ENQUIRIES },
          { label: enquiry.enquiryNumber, to: ROUTES.enquiryDetail(enquiry.id) },
          { label: 'Edit' },
        ]}
      />

      <EnquiryMasterForm
        key={`${enquiry.id}:${enquiry.updatedAt}`}
        mode="edit"
        initialValues={mapEnquiryToFormValues(enquiry)}
        initialCustomer={enquiry.customer}
        canEditCustomer={canEditCustomer}
        customerLockReason={customerLockReason}
        isSubmitting={updateMutation.isPending}
        serverError={serverError}
        submitLabel="Save Changes"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </div>
  );
}
