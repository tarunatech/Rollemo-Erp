import { ArrowLeft } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui';
import { MachineForm } from '../components/MachineForm';
import { useMachineCategoriesQuery, useMachineMutations } from '../hooks/useMachines';
import type { ValidatedMachineFormPayload } from '../schemas/machines.schema';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';

export function MachineCreatePage() {
  const navigate = useNavigate();
  const categoriesQuery = useMachineCategoriesQuery();
  const { createMachine } = useMachineMutations();
  const [submitError, setSubmitError] = useState<string | null>(null);

  const handleSubmit = async (payload: ValidatedMachineFormPayload) => {
    setSubmitError(null);
    try {
      const created = await createMachine.mutateAsync({
        machineCode: payload.machineCode,
        machineName: payload.machineName,
        categoryId: payload.categoryId,
        manufacturer: payload.manufacturer,
        model: payload.model,
        serialNumber: payload.serialNumber,
        assetTag: payload.assetTag,
        commissioningDate: payload.commissioningDate,
        locationDescription: payload.locationDescription,
        notes: payload.notes,
        specifications: payload.specifications,
        initialStatus: payload.initialStatus,
        statusReason: payload.statusReason,
      });
      navigate(ROUTES.machineDetail(created.id));
    } catch (error) {
      setSubmitError(
        getSafeMachineErrorMessage(error, 'Failed to create machine record.'),
      );
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Create Machine"
        description="Register a new machine master record, engineering category, and validated specifications."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Machine Master', to: ROUTES.MACHINES },
          { label: 'Create Machine' },
        ]}
        actions={
          <Link to={ROUTES.MACHINES}>
            <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              Back to Register
            </Button>
          </Link>
        }
      />

      {categoriesQuery.isLoading ? (
        <LoadingState label="Loading machine categories..." />
      ) : categoriesQuery.isError ? (
        <ErrorState
          title="Unable to load machine categories"
          message={getSafeMachineErrorMessage(categoriesQuery.error)}
          onRetry={() => {
            void categoriesQuery.refetch();
          }}
        />
      ) : (
        <MachineForm
          mode="create"
          categories={categoriesQuery.data ?? []}
          isSubmitting={createMachine.isPending}
          apiErrorMessage={submitError}
          submitLabel="Create Machine"
          onCancel={() => navigate(ROUTES.MACHINES)}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
