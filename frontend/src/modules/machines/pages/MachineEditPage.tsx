import { ArrowLeft, ShieldAlert } from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui';
import { MachineForm } from '../components/MachineForm';
import {
  useMachineCategoriesQuery,
  useMachineDetailQuery,
  useMachineMutations,
} from '../hooks/useMachines';
import type { ValidatedMachineFormPayload } from '../schemas/machines.schema';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';

export function MachineEditPage() {
  const { machineId = '' } = useParams<{ machineId: string }>();
  const navigate = useNavigate();

  const detailQuery = useMachineDetailQuery(machineId);
  const categoriesQuery = useMachineCategoriesQuery();
  const { updateMachine } = useMachineMutations(machineId);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const machine = detailQuery.data;

  const handleSubmit = async (payload: ValidatedMachineFormPayload) => {
    if (!machine) {
      return;
    }

    setSubmitError(null);
    try {
      const updated = await updateMachine.mutateAsync({
        targetId: machine.id,
        payload: {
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
        },
      });
      navigate(ROUTES.machineDetail(updated.id));
    } catch (error) {
      setSubmitError(
        getSafeMachineErrorMessage(error, 'Failed to update machine record.'),
      );
    }
  };

  if (detailQuery.isLoading || categoriesQuery.isLoading) {
    return <LoadingState label="Loading machine editor..." />;
  }

  if (detailQuery.isError || categoriesQuery.isError || !machine) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Edit Machine"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'Machine Master', to: ROUTES.MACHINES },
            { label: 'Edit' },
          ]}
          actions={
            <Link to={ROUTES.MACHINES}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Register
              </Button>
            </Link>
          }
        />
        <ErrorState
          title="Unable to load machine for editing"
          message={getSafeMachineErrorMessage(
            detailQuery.error ?? categoriesQuery.error,
            'The requested machine record or category reference data could not be loaded.',
          )}
          onRetry={() => {
            void detailQuery.refetch();
            void categoriesQuery.refetch();
          }}
        />
      </div>
    );
  }

  const isRetired = machine.status === 'RETIRED';

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Edit Machine — ${machine.machineCode}`}
        description="Update master identification, category assignment, asset details, and structured specifications. Operational status and active state are managed through dedicated lifecycle actions."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Machine Master', to: ROUTES.MACHINES },
          { label: machine.machineCode, to: ROUTES.machineDetail(machine.id) },
          { label: 'Edit' },
        ]}
        actions={
          <Link to={ROUTES.machineDetail(machine.id)}>
            <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
              Back to Workspace
            </Button>
          </Link>
        }
      />

      {isRetired ? (
        <div
          role="alert"
          className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-5 text-sm text-amber-950"
        >
          <div className="flex items-center gap-2 font-bold">
            <ShieldAlert className="h-5 w-5 text-amber-700" />
            <span>Retired Machine Cannot Be Edited</span>
          </div>
          <p className="text-xs text-amber-900">
            Machine <strong>{machine.machineCode}</strong> is in terminal status{' '}
            <strong>RETIRED</strong>. Retired machine master records are locked and cannot be
            modified.
          </p>
          <div>
            <Link to={ROUTES.machineDetail(machine.id)}>
              <Button size="sm" variant="outline">
                Return to Machine Workspace
              </Button>
            </Link>
          </div>
        </div>
      ) : (
        <MachineForm
          key={`${machine.id}:${machine.updatedAt}`}
          mode="edit"
          categories={categoriesQuery.data ?? []}
          initialMachine={machine}
          isSubmitting={updateMachine.isPending}
          apiErrorMessage={submitError}
          submitLabel="Save Changes"
          onCancel={() => navigate(ROUTES.machineDetail(machine.id))}
          onSubmit={handleSubmit}
        />
      )}
    </div>
  );
}
