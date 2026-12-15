import { useState } from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { CustomerMasterForm } from '../components/CustomerMasterForm';
import { useCustomerDetailQuery, useUpdateCustomerMutation } from '../hooks/useCustomers';
import {
  mapCustomerToFormValues,
  toUpdateCustomerPayload,
  type CustomerMasterFormValues,
} from '../schemas/customer.schema';
import {
  applyCustomerApiFieldErrors,
  CUSTOMER_FORM_ALLOWED_FIELDS,
  getSafeCustomerErrorMessage,
} from '../utils/customerApiError';

export function CustomerEditPage() {
  const { customerId = '' } = useParams<{ customerId: string }>();
  const navigate = useNavigate();

  const { data: customer, isLoading, isError, error, refetch } = useCustomerDetailQuery(customerId);
  const updateMutation = useUpdateCustomerMutation(customerId);
  const [serverError, setServerError] = useState<string | null>(null);

  if (isLoading) {
    return <LoadingState label="Loading customer for editing..." />;
  }

  if (isError || !customer) {
    return (
      <ErrorState
        message={getSafeCustomerErrorMessage(error, 'Customer record not found')}
        onRetry={() => void refetch()}
      />
    );
  }

  const handleSubmit = async (
    values: CustomerMasterFormValues,
    setError: UseFormSetError<CustomerMasterFormValues>,
  ) => {
    setServerError(null);
    try {
      await updateMutation.mutateAsync(toUpdateCustomerPayload(values));
      navigate(ROUTES.customerDetail(customerId), { replace: true });
    } catch (err) {
      const message = applyCustomerApiFieldErrors(err, setError, CUSTOMER_FORM_ALLOWED_FIELDS);
      setServerError(message);
    }
  };

  const handleCancel = (isDirty: boolean) => {
    if (isDirty && !window.confirm('Discard unsaved customer changes?')) {
      return;
    }
    navigate(ROUTES.customerDetail(customerId));
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit ${customer.name}`}
        description={`Customer Code: ${customer.customerCode}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Customers', to: ROUTES.CUSTOMERS },
          { label: customer.customerCode, to: ROUTES.customerDetail(customer.id) },
          { label: 'Edit' },
        ]}
      />

      <CustomerMasterForm
        key={`${customer.id}:${customer.updatedAt}`}
        mode="edit"
        initialValues={mapCustomerToFormValues(customer)}
        isSubmitting={updateMutation.isPending}
        serverError={serverError}
        submitLabel="Save Changes"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </div>
  );
}
