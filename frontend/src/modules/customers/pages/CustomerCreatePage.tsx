import { useState } from 'react';
import type { UseFormSetError } from 'react-hook-form';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { CustomerMasterForm } from '../components/CustomerMasterForm';
import { useCreateCustomerMutation } from '../hooks/useCustomers';
import {
  getDefaultCustomerFormValues,
  toCreateCustomerPayload,
  toOptionalPrimaryContactPayload,
  type CustomerMasterFormValues,
} from '../schemas/customer.schema';
import {
  applyCustomerApiFieldErrors,
  CUSTOMER_FORM_ALLOWED_FIELDS,
} from '../utils/customerApiError';

export function CustomerCreatePage() {
  const navigate = useNavigate();
  const createMutation = useCreateCustomerMutation();
  const [serverError, setServerError] = useState<string | null>(null);

  const handleSubmit = async (
    values: CustomerMasterFormValues,
    setError: UseFormSetError<CustomerMasterFormValues>,
  ) => {
    setServerError(null);
    try {
      const result = await createMutation.mutateAsync({
        customer: toCreateCustomerPayload(values),
        primaryContact: toOptionalPrimaryContactPayload(values),
      });
      navigate(ROUTES.customerDetail(result.customer.id), { replace: true });
    } catch (err) {
      const message = applyCustomerApiFieldErrors(err, setError, CUSTOMER_FORM_ALLOWED_FIELDS);
      setServerError(message);
    }
  };

  const handleCancel = (isDirty: boolean) => {
    if (isDirty && !window.confirm('Discard unsaved customer information?')) {
      return;
    }
    navigate(ROUTES.CUSTOMERS);
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Customer"
        description="Register a new prospect or active customer in the Rollamo commercial master."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Customers', to: ROUTES.CUSTOMERS },
          { label: 'New Customer' },
        ]}
      />

      <CustomerMasterForm
        mode="create"
        initialValues={getDefaultCustomerFormValues()}
        isSubmitting={createMutation.isPending}
        serverError={serverError}
        submitLabel="Create Customer"
        onSubmit={handleSubmit}
        onCancel={handleCancel}
      />
    </div>
  );
}
