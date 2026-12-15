import { useState } from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EnquiryMasterForm } from '../components/EnquiryMasterForm';
import { useCreateEnquiryMutation } from '../hooks/useEnquiries';
import {
  getDefaultEnquiryFormValues,
  toCreateEnquiryPayload,
  type EnquiryMasterFormValues,
} from '../schemas/enquiry.schema';
import {
  applyEnquiryApiFieldErrors,
  ENQUIRY_FORM_ALLOWED_FIELDS,
} from '../utils/enquiryApiError';

export function EnquiryCreatePage() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const preselectedCustomerId = searchParams.get('customerId') || '';
  const createMutation = useCreateEnquiryMutation();
  const [serverError, setServerError] = useState<string | null>(null);

  const handleSubmit = async (
    values: EnquiryMasterFormValues,
    setError: UseFormSetError<EnquiryMasterFormValues>,
  ) => {
    setServerError(null);
    try {
      const created = await createMutation.mutateAsync(toCreateEnquiryPayload(values));
      navigate(ROUTES.enquiryDetail(created.id), { replace: true });
    } catch (err) {
      const message = applyEnquiryApiFieldErrors(err, setError, ENQUIRY_FORM_ALLOWED_FIELDS);
      setServerError(message);
    }
  };

  const handleCancel = (isDirty: boolean) => {
    if (isDirty && !window.confirm('Discard unsaved enquiry details?')) {
      return;
    }
    navigate(ROUTES.ENQUIRIES);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Enquiry"
        description="Log a new customer commercial or tooling enquiry for feasibility review."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Enquiries', to: ROUTES.ENQUIRIES },
          { label: 'New Enquiry' },
        ]}
      />

      <EnquiryMasterForm
        mode="create"
        initialValues={getDefaultEnquiryFormValues(preselectedCustomerId)}
        canEditCustomer
        isSubmitting={createMutation.isPending}
        serverError={serverError}
        submitLabel="Create Enquiry"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </div>
  );
}
