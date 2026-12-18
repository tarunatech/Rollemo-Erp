import { ArrowLeft, CalendarClock, CalendarPlus, Edit2, PowerOff, RefreshCw } from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MachineActiveBadge } from '../components/MachineBadges';
import {
  DeactivatePlanModal,
  GenerateSchedulesModal,
  MaintenancePlanFormModal,
  PostponePlanModal,
} from '../components/MaintenancePlanModals';
import { useMachinesListQuery } from '../hooks/useMachines';
import {
  useMaintenanceMutations,
  useMaintenanceOrdersListQuery,
  useMaintenancePlanDetailQuery,
} from '../hooks/useMaintenance';
import type { GeneratePmSchedulesResponse, UpdateMaintenancePlanInput } from '../types/maintenance.types';
import { getSafeMachineErrorMessage, isConflictApiError } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { formatPmRecurrenceLabel } from '../utils/maintenanceFormat';
import { MaintenanceOrderStatusBadge } from '../components/MaintenanceBadges';

export function MaintenancePlanDetailPage() {
  const { planId = '' } = useParams<{ planId: string }>();
  const user = useAuthStore((s) => s.user);
  const canManagePlans = hasPermission(user, 'machines.maintenance_plans.manage');
  const canPostpone = hasPermission(user, 'machines.maintenance.postpone');
  const canReadMachines = hasPermission(user, 'machines.master.read');

  const [editOpen, setEditOpen] = useState(false);
  const [postponeOpen, setPostponeOpen] = useState(false);
  const [deactivateOpen, setDeactivateOpen] = useState(false);
  const [generateOpen, setGenerateOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [genResult, setGenResult] = useState<GeneratePmSchedulesResponse | null>(null);

  const planQuery = useMaintenancePlanDetailQuery(planId);
  const planOrdersQuery = useMaintenanceOrdersListQuery(
    { planId, page: 1, limit: 25 },
    { enabled: Boolean(planId) },
  );
  const machinesQuery = useMachinesListQuery(
    { page: 1, limit: 25 },
    { enabled: canReadMachines && canManagePlans },
  );

  const { updatePlan, postponePlan, deactivatePlan, generateSchedules } = useMaintenanceMutations({
    planId,
  });

  if (planQuery.isLoading) {
    return <LoadingState label="Loading PM plan details..." />;
  }

  const plan = planQuery.data;
  if (planQuery.isError || !plan) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Preventive Maintenance Plan"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'Maintenance', to: ROUTES.machinesMaintenance({ tab: 'plans' }) },
            { label: 'Plan Detail' },
          ]}
          actions={
            <Link to={ROUTES.machinesMaintenance({ tab: 'plans' })}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Plans
              </Button>
            </Link>
          }
        />
        <ErrorState
          title="Unable to load maintenance plan"
          message={getSafeMachineErrorMessage(planQuery.error)}
          onRetry={() => void planQuery.refetch()}
        />
      </div>
    );
  }

  const handleEdit = async (payload: UpdateMaintenancePlanInput) => {
    setModalError(null);
    try {
      await updatePlan.mutateAsync({ targetPlanId: plan.id, payload });
      setEditOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) await planQuery.refetch();
      setModalError(getSafeMachineErrorMessage(error, 'Failed updating PM plan.'));
    }
  };

  const handlePostpone = async (payload: { revisedDueDate: string; reason: string }) => {
    setModalError(null);
    try {
      await postponePlan.mutateAsync({ targetPlanId: plan.id, payload });
      setPostponeOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) await planQuery.refetch();
      setModalError(getSafeMachineErrorMessage(error, 'Failed postponing PM plan.'));
    }
  };

  const handleDeactivate = async (reason: string) => {
    setModalError(null);
    try {
      await deactivatePlan.mutateAsync({ targetPlanId: plan.id, reason });
      setDeactivateOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) await planQuery.refetch();
      setModalError(getSafeMachineErrorMessage(error, 'Failed deactivating PM plan.'));
    }
  };

  const handleGenerate = async (payload: { asOfDate?: string; regenerateCancelled?: boolean }) => {
    setModalError(null);
    try {
      const res = await generateSchedules.mutateAsync({ ...payload, planId: plan.id });
      setGenResult(res);
    } catch (error) {
      setModalError(getSafeMachineErrorMessage(error, 'Failed evaluating PM plan schedule.'));
    }
  };

  const generatedOrders = planOrdersQuery.data?.data ?? [];

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title={`${plan.planCode} — ${plan.planName}`}
        description={`${plan.machine.machineCode} (${plan.machine.machineName}) • ${formatPmRecurrenceLabel(plan.recurrenceUnit, plan.intervalValue)}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Maintenance', to: ROUTES.machinesMaintenance({ tab: 'plans' }) },
          { label: plan.planCode },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MachineActiveBadge isActive={plan.isActive} />
            <Link to={ROUTES.machineDetail(plan.machine.id)}>
              <Button size="sm" variant="outline">
                Machine Workspace
              </Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                void planQuery.refetch();
                void planOrdersQuery.refetch();
              }}
            >
              Refresh
            </Button>
            {canManagePlans && plan.isActive && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setModalError(null);
                    setEditOpen(true);
                  }}
                >
                  Edit Plan
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<CalendarPlus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setModalError(null);
                    setGenResult(null);
                    setGenerateOpen(true);
                  }}
                >
                  Evaluate Schedule
                </Button>
              </>
            )}
            {canPostpone && plan.isActive && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<CalendarClock className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setPostponeOpen(true);
                }}
              >
                Postpone Due Date
              </Button>
            )}
            {canManagePlans && plan.isActive && (
              <Button
                size="sm"
                variant="danger"
                leftIcon={<PowerOff className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setDeactivateOpen(true);
                }}
              >
                Deactivate
              </Button>
            )}
          </div>
        }
      />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Recurrence & Schedule Anchor"
          subtitle="Fixed-calendar anchor vs. approved revised due date"
        >
          <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2 text-sm">
            <div>
              <dt className="text-[11px] font-semibold uppercase text-[#5C5F66]">Anchor Date</dt>
              <dd className="font-mono font-semibold text-[#1E1F22]">{plan.anchorDate}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                Next Nominal Date
              </dt>
              <dd className="font-mono font-semibold text-[#1E1F22]">{plan.nextNominalDate}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                Current Effective Due Date
              </dt>
              <dd className="font-mono font-bold text-[#B45309]">{plan.nextDueDate}</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase text-[#5C5F66]">Lead Window</dt>
              <dd className="text-[#1E1F22]">{plan.leadTimeDays} day(s) before due date</dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                Verification Gate
              </dt>
              <dd className="text-[#1E1F22]">
                {plan.requiresVerification ? 'Independent Verification Required' : 'Direct Release Permitted'}
              </dd>
            </div>
            <div>
              <dt className="text-[11px] font-semibold uppercase text-[#5C5F66]">
                Postponement Policy Limits
              </dt>
              <dd className="text-[#1E1F22]">
                {plan.maxPostponementsPerCycle ?? 'Unlimited'} cycle /{' '}
                {plan.maxPostponementExtensionDays ?? 'Unlimited'} ext. days
              </dd>
            </div>
          </dl>
        </Card>

        <Card title={`Checklist Template (${plan.checklistTemplateJson.length})`}>
          {plan.checklistTemplateJson.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No checklist steps defined for this PM plan.</p>
          ) : (
            <div className="space-y-2">
              {plan.checklistTemplateJson.map((step) => (
                <div
                  key={step.stepKey}
                  className="flex items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs"
                >
                  <div>
                    <span className="font-semibold text-[#1E1F22]">{step.label}</span>
                    <span className="ml-2 font-mono text-[#5C5F66]">({step.stepKey})</span>
                  </div>
                  <span className="font-medium text-[#5C5F66]">
                    {step.isRequired ? 'Required' : 'Optional'}
                  </span>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>

      <Card
        title={`Append-Only Postponement History (${plan.postponements.length})`}
        subtitle="Audit log preserving every original nominal scheduled date and revised due date"
      >
        {plan.postponements.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No postponements have been recorded on this plan.</p>
        ) : (
          <div className="space-y-2.5">
            {plan.postponements.map((p) => (
              <div
                key={p.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-2.5 text-xs"
              >
                <div className="space-y-0.5">
                  <p className="font-mono font-semibold text-[#1E1F22]">
                    {p.previousDueDate} → {p.revisedDueDate}{' '}
                    <span className="font-normal text-[#5C5F66]">
                      (Nominal: {p.nominalScheduledDate})
                    </span>
                  </p>
                  <p className="text-[#1E1F22]">{p.reason}</p>
                </div>
                <span className="text-[#5C5F66]">{formatMachineTimestamp(p.approvedAt)}</span>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title={`Generated Maintenance Orders (${generatedOrders.length})`}>
        {generatedOrders.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No PM tickets generated from this plan yet.</p>
        ) : (
          <div className="space-y-2">
            {generatedOrders.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2.5 text-xs"
              >
                <div className="flex flex-wrap items-center gap-2">
                  <Link
                    to={ROUTES.maintenanceOrderDetail(order.id)}
                    className="font-mono font-bold text-[#1E1F22] hover:text-[#B45309] hover:underline"
                  >
                    {order.ticketNumber}
                  </Link>
                  <MaintenanceOrderStatusBadge status={order.status} />
                  <span className="text-[#5C5F66]">
                    Nominal {order.nominalScheduledDate} • Due {order.dueDate}
                  </span>
                </div>
                <Link to={ROUTES.maintenanceOrderDetail(order.id)}>
                  <Button size="sm" variant="outline">
                    Open Ticket
                  </Button>
                </Link>
              </div>
            ))}
          </div>
        )}
      </Card>

      <MaintenancePlanFormModal
        open={editOpen}
        onClose={() => {
          setModalError(null);
          setEditOpen(false);
        }}
        mode="edit"
        machines={machinesQuery.data?.data ?? []}
        existingPlan={plan}
        isPending={updatePlan.isPending}
        errorMessage={modalError}
        onUpdate={handleEdit}
      />

      <PostponePlanModal
        open={postponeOpen}
        onClose={() => {
          setModalError(null);
          setPostponeOpen(false);
        }}
        plan={plan}
        isPending={postponePlan.isPending}
        errorMessage={modalError}
        onSubmit={handlePostpone}
      />

      <DeactivatePlanModal
        open={deactivateOpen}
        onClose={() => {
          setModalError(null);
          setDeactivateOpen(false);
        }}
        planCode={plan.planCode}
        isPending={deactivatePlan.isPending}
        errorMessage={modalError}
        onSubmit={handleDeactivate}
      />

      <GenerateSchedulesModal
        open={generateOpen}
        onClose={() => {
          setModalError(null);
          setGenerateOpen(false);
        }}
        planId={plan.id}
        planLabel={plan.planCode}
        isPending={generateSchedules.isPending}
        errorMessage={modalError}
        lastResult={genResult}
        onSubmit={handleGenerate}
      />
    </div>
  );
}
