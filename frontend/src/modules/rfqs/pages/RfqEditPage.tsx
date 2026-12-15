import { useState } from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { RfqMasterForm } from '../components/RfqMasterForm';
import { useRfqDetailQuery, useUpdateRfqMutation } from '../hooks/useRfqs';
import {
  isEditableRfqStatus,
  mapRfqToFormValues,
  toUpdateRfqPayload,
  type RfqMasterFormValues,
} from '../schemas/rfq.schema';
import type { CreateRfqItemPayload } from '../types/rfqs.types';
import {
  applyRfqApiFieldErrors,
  getSafeRfqErrorMessage,
  RFQ_FORM_ALLOWED_FIELDS,
} from '../utils/rfqApiError';

export function RfqEditPage() {
  const { rfqId = '' } = useParams<{ rfqId: string }>();
  const navigate = useNavigate();

  const { data: rfq, isLoading, isError, error, refetch } = useRfqDetailQuery(rfqId);
  const updateMutation = useUpdateRfqMutation(rfqId);
  const [serverError, setServerError] = useState<string | null>(null);

  if (isLoading) {
    return <LoadingState label="Loading RFQ for editing..." />;
  }

  if (isError || !rfq) {
    return (
      <ErrorState
        message={getSafeRfqErrorMessage(error, 'RFQ record not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  if (!isEditableRfqStatus(rfq.status)) {
    return (
      <div className="space-y-6">
        <PageHeader
          title={`RFQ ${rfq.rfqNumber}`}
          description="This RFQ is locked and cannot be edited."
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'RFQs', to: ROUTES.RFQS },
            { label: rfq.rfqNumber, to: ROUTES.rfqDetail(rfq.id) },
            { label: 'Edit' },
          ]}
        />
        <Card title="Editing Not Permitted">
          <div className="space-y-4">
            <p className="text-sm text-[#1E1F22]">
              RFQs in status <span className="font-semibold">{rfq.status}</span> are locked for
              commercial, engineering, or terminal audit integrity and cannot be modified.
            </p>
            <Link to={ROUTES.rfqDetail(rfq.id)}>
              <Button variant="primary" size="sm">
                Back to RFQ Detail
              </Button>
            </Link>
          </div>
        </Card>
      </div>
    );
  }

  const handleSubmit = async (
    values: RfqMasterFormValues,
    _initialItems: CreateRfqItemPayload[],
    setError: UseFormSetError<RfqMasterFormValues>,
  ) => {
    setServerError(null);
    try {
      await updateMutation.mutateAsync(toUpdateRfqPayload(values));
      navigate(ROUTES.rfqDetail(rfqId), { replace: true });
    } catch (err) {
      const message = applyRfqApiFieldErrors(err, setError, RFQ_FORM_ALLOWED_FIELDS);
      setServerError(message);
    }
  };

  const handleCancel = (isDirty: boolean) => {
    if (isDirty && !window.confirm('Discard unsaved RFQ changes?')) {
      return;
    }
    navigate(ROUTES.rfqDetail(rfqId));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit ${rfq.rfqNumber}`}
        description={`Status: ${rfq.status} • Reassignment and line items are managed on the RFQ Detail screen`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'RFQs', to: ROUTES.RFQS },
          { label: rfq.rfqNumber, to: ROUTES.rfqDetail(rfq.id) },
          { label: 'Edit' },
        ]}
      />

      <RfqMasterForm
        key={`${rfq.id}:${rfq.updatedAt}`}
        mode="edit"
        initialValues={mapRfqToFormValues(rfq)}
        lockedCustomer={rfq.customer}
        lockedEnquiry={rfq.enquiry}
        isSubmitting={updateMutation.isPending}
        serverError={serverError}
        submitLabel="Save Changes"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </div>
  );
}
