import { useState } from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { RfqMasterForm } from '../components/RfqMasterForm';
import {
  useConvertEnquiryToRfqFromCreateMutation,
  useCreateRfqMutation,
} from '../hooks/useRfqs';
import {
  getDefaultRfqFormValues,
  toConvertFromRfqCreatePayload,
  toStandaloneCreateRfqPayload,
  type RfqMasterFormValues,
} from '../schemas/rfq.schema';
import type { CreateRfqItemPayload } from '../types/rfqs.types';
import { applyRfqApiFieldErrors, RFQ_FORM_ALLOWED_FIELDS } from '../utils/rfqApiError';

export function RfqCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomerId = searchParams.get('customerId') || '';
  const preselectedEnquiryId = searchParams.get('enquiryId') || '';

  const createMutation = useCreateRfqMutation();
  const convertMutation = useConvertEnquiryToRfqFromCreateMutation();
  const [serverError, setServerError] = useState<string | null>(null);

  const busy = createMutation.isPending || convertMutation.isPending;

  const handleSubmit = async (
    values: RfqMasterFormValues,
    initialItems: CreateRfqItemPayload[],
    setError: UseFormSetError<RfqMasterFormValues>,
  ) => {
    setServerError(null);
    try {
      const enquiryId = values.enquiryId.trim();
      const created = enquiryId
        ? await convertMutation.mutateAsync({
            enquiryId,
            payload: toConvertFromRfqCreatePayload(values, initialItems),
          })
        : await createMutation.mutateAsync(toStandaloneCreateRfqPayload(values, initialItems));

      navigate(ROUTES.rfqDetail(created.id), { replace: true });
    } catch (err) {
      const message = applyRfqApiFieldErrors(err, setError, RFQ_FORM_ALLOWED_FIELDS);
      setServerError(message);
    }
  };

  const handleCancel = (isDirty: boolean) => {
    if (isDirty && !window.confirm('Discard unsaved RFQ details?')) {
      return;
    }
    navigate(ROUTES.RFQS);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create RFQ"
        description="Create a standalone Request for Quotation or convert an active commercial enquiry."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'RFQs', to: ROUTES.RFQS },
          { label: 'New RFQ' },
        ]}
      />

      <RfqMasterForm
        mode="create"
        initialValues={getDefaultRfqFormValues({
          customerId: preselectedCustomerId,
          enquiryId: preselectedEnquiryId,
        })}
        isSubmitting={busy}
        serverError={serverError}
        submitLabel="Create RFQ"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </div>
  );
}
