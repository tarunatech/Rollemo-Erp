import {
  AlertOctagon,
  Archive,
  ArrowLeft,
  Edit2,
  Power,
  PowerOff,
  RefreshCw,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MachineActiveBadge, MachineStatusBadge } from '../components/MachineBadges';
import { MachineDowntimeSection } from '../components/MachineDowntimeSection';
import {
  MachineDeactivateModal,
  MachineReactivateModal,
  MachineRetireModal,
  MachineStatusTransitionModal,
} from '../components/MachineLifecycleModals';
import { MachineMaintenanceSection } from '../components/MachineMaintenanceSection';
import { MachineOutcomesSection } from '../components/MachineOutcomesSection';
import { MachineOverviewSection } from '../components/MachineOverviewSection';
import { MachineSpecificationsSection } from '../components/MachineSpecificationsSection';
import { MachineStatusHistorySection } from '../components/MachineStatusHistorySection';
import { CreateBreakdownModal } from '../components/MaintenanceOrderModals';
import { useMachineDetailQuery, useMachineMutations } from '../hooks/useMachines';
import {
  useMaintenanceMutations,
  useMaintenanceOrdersListQuery,
} from '../hooks/useMaintenance';
import {
  ALLOWED_MACHINE_STATUS_TRANSITIONS,
  type MachineOperationalStatus,
} from '../types/machines.types';
import type { CreateCorrectiveOrderInput } from '../types/maintenance.types';
import { getSafeMachineErrorMessage, isConflictApiError } from '../utils/machineApiError';

type WorkspaceTab =
  | 'overview'
  | 'outcomes'
  | 'downtime'
  | 'specifications'
  | 'maintenance'
  | 'history';

export function MachineWorkspacePage() {
  const navigate = useNavigate();
  const { machineId = '' } = useParams<{ machineId: string }>();
  const user = useAuthStore((s) => s.user);
  const canUpdate = hasPermission(user, 'machines.master.update');
  const canManageStatus = hasAnyPermission(user, ['machines.status.manage', 'machines.master.update']);
  const canActivate = hasAnyPermission(user, ['machines.master.activate', 'machines.master.update']);
  const canRetire = hasAnyPermission(user, ['machines.master.retire', 'machines.master.update']);
  const canReadOutcomes = hasAnyPermission(user, ['machines.outcomes.read', 'machines.master.read']);
  const canReadDowntime = hasAnyPermission(user, ['machines.downtime.read', 'machines.master.read']);
  const canReadMaintenance = hasPermission(user, 'machines.maintenance.read');
  const canReportMaintenance = hasPermission(user, 'machines.maintenance.report');

  const [activeTab, setActiveTab] = useState<WorkspaceTab>('overview');
  const [statusModalOpen, setStatusModalOpen] = useState(false);
  const [deactivateModalOpen, setDeactivateModalOpen] = useState(false);
  const [reactivateModalOpen, setReactivateModalOpen] = useState(false);
  const [retireModalOpen, setRetireModalOpen] = useState(false);
  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const detailQuery = useMachineDetailQuery(machineId);
  const blockingHoldsQuery = useMaintenanceOrdersListQuery(
    { machineId, blockingHoldActive: true, page: 1, limit: 10 },
    { enabled: canReadMaintenance && Boolean(machineId) },
  );
  const machine = detailQuery.data;
  const activeBlockingHolds = canReadMaintenance ? (blockingHoldsQuery.data?.data ?? []) : [];
  const { changeStatus, deactivateMachine, reactivateMachine, retireMachine } =
    useMachineMutations(machineId);
  const { createCorrectiveOrder } = useMaintenanceMutations({ machineId });

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading machine workspace..." />;
  }

  if (detailQuery.isError || !machine) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Machine Workspace"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'Machine Master', to: ROUTES.MACHINES },
            { label: 'Detail' },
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
          title="Unable to load machine record"
          message={getSafeMachineErrorMessage(
            detailQuery.error,
            'The requested machine record could not be loaded.',
          )}
          onRetry={() => {
            void detailQuery.refetch();
          }}
        />
      </div>
    );
  }

  const isRetired = machine.status === 'RETIRED';
  const allowedNextStatuses = ALLOWED_MACHINE_STATUS_TRANSITIONS[machine.status];
  const canEditMachine = canUpdate && !isRetired;
  const canTransitionStatus = canManageStatus && machine.isActive && allowedNextStatuses.length > 0;
  const canDeactivateMachine = canActivate && machine.isActive;
  const canReactivateMachine = canActivate && !machine.isActive && !isRetired;
  const canRetireMachine = canRetire && !isRetired;

  const handleStatusSubmit = async (payload: {
    status: MachineOperationalStatus;
    expectedCurrentStatus: MachineOperationalStatus;
    reason: string;
  }) => {
    setModalError(null);
    try {
      await changeStatus.mutateAsync({
        targetId: machine.id,
        payload,
      });
      setStatusModalOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) {
        await detailQuery.refetch();
      }
      setModalError(
        getSafeMachineErrorMessage(error, 'Failed to change machine operational status.'),
      );
    }
  };

  const handleDeactivateSubmit = async (payload: { reason: string }) => {
    setModalError(null);
    try {
      await deactivateMachine.mutateAsync({
        targetId: machine.id,
        payload,
      });
      setDeactivateModalOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) {
        await detailQuery.refetch();
      }
      setModalError(
        getSafeMachineErrorMessage(error, 'Failed to deactivate machine record.'),
      );
    }
  };

  const handleReactivateSubmit = async (payload: { reason: string }) => {
    setModalError(null);
    try {
      await reactivateMachine.mutateAsync({
        targetId: machine.id,
        payload,
      });
      setReactivateModalOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) {
        await detailQuery.refetch();
      }
      setModalError(
        getSafeMachineErrorMessage(error, 'Failed to reactivate machine record.'),
      );
    }
  };

  const handleRetireSubmit = async (payload: { reason: string }) => {
    setModalError(null);
    try {
      await retireMachine.mutateAsync({
        targetId: machine.id,
        payload,
      });
      setRetireModalOpen(false);
    } catch (error) {
      if (isConflictApiError(error)) {
        await detailQuery.refetch();
      }
      setModalError(
        getSafeMachineErrorMessage(error, 'Failed to retire machine record.'),
      );
    }
  };

  const handleBreakdownSubmit = async (payload: CreateCorrectiveOrderInput) => {
    setModalError(null);
    try {
      const created = await createCorrectiveOrder.mutateAsync(payload);
      setBreakdownModalOpen(false);
      navigate(ROUTES.maintenanceOrderDetail(created.id));
    } catch (error) {
      if (isConflictApiError(error)) {
        await detailQuery.refetch();
      }
      setModalError(getSafeMachineErrorMessage(error, 'Failed to report corrective breakdown.'));
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${machine.machineCode} — ${machine.machineName}`}
        description={`${machine.category.name}${machine.locationDescription ? ` • ${machine.locationDescription}` : ''}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Machine Master', to: ROUTES.MACHINES },
          { label: machine.machineCode },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MachineStatusBadge status={machine.status} />
            <MachineActiveBadge isActive={machine.isActive} />
            <Link to={ROUTES.MACHINES}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Register
              </Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                void detailQuery.refetch();
              }}
            >
              Refresh
            </Button>
            {canReadMaintenance && (
              <Link to={ROUTES.machinesMaintenance({ machineId: machine.id, tab: 'orders' })}>
                <Button size="sm" variant="outline" leftIcon={<Wrench className="h-3.5 w-3.5" />}>
                  Maintenance Orders
                </Button>
              </Link>
            )}
            {canReportMaintenance && machine.isActive && !isRetired && (
              <Button
                size="sm"
                variant="danger"
                onClick={() => {
                  setModalError(null);
                  setBreakdownModalOpen(true);
                }}
              >
                Report Breakdown
              </Button>
            )}
            {canEditMachine && (
              <Link to={ROUTES.machineEdit(machine.id)}>
                <Button size="sm" variant="outline" leftIcon={<Edit2 className="h-3.5 w-3.5" />}>
                  Edit Machine
                </Button>
              </Link>
            )}
            {canTransitionStatus && (
              <Button
                size="sm"
                variant="primary"
                onClick={() => {
                  setModalError(null);
                  setStatusModalOpen(true);
                }}
              >
                Change Status
              </Button>
            )}
            {canDeactivateMachine && (
              <Button
                size="sm"
                variant="danger"
                leftIcon={<PowerOff className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setDeactivateModalOpen(true);
                }}
              >
                Deactivate
              </Button>
            )}
            {canReactivateMachine && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Power className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setReactivateModalOpen(true);
                }}
              >
                Reactivate
              </Button>
            )}
            {canRetireMachine && machine.status !== 'RUNNING' && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Archive className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setRetireModalOpen(true);
                }}
              >
                Retire
              </Button>
            )}
          </div>
        }
      />

      {isRetired && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            This machine is permanently <strong>RETIRED</strong>. Master details and operational
            status cannot be edited or transitioned.
          </p>
        </div>
      )}

      {!machine.isActive && !isRetired && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-xs text-slate-700"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-slate-500" />
          <p>
            This machine record is <strong>INACTIVE</strong>. Operational status transitions and
            repeated deactivation are disabled while inactive.
          </p>
        </div>
      )}

      {activeBlockingHolds.length > 0 && (
        <div
          role="alert"
          className="flex flex-wrap items-start justify-between gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900"
        >
          <div className="flex items-start gap-3">
            <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
            <div className="space-y-1">
              <p className="font-semibold">
                Machine cannot transition to RUNNING or IDLE: {activeBlockingHolds.length} active
                blocking maintenance hold(s)
              </p>
              <p>
                Blocking ticket(s):{' '}
                {activeBlockingHolds.map((h, idx) => (
                  <span key={h.id}>
                    {idx > 0 ? ', ' : ''}
                    <Link
                      to={ROUTES.maintenanceOrderDetail(h.id)}
                      className="font-mono font-bold underline hover:text-rose-950"
                    >
                      {h.ticketNumber}
                    </Link>
                  </span>
                ))}
              </p>
            </div>
          </div>
          <Button
            size="sm"
            variant="outline"
            onClick={() => setActiveTab('maintenance')}
          >
            View Holds & Orders
          </Button>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3" role="tablist">
        {(
          [
            { id: 'overview', label: 'Overview', visible: true },
            { id: 'outcomes', label: 'Outcomes & Variance', visible: canReadOutcomes },
            { id: 'downtime', label: 'Downtime Logs', visible: canReadDowntime },
            { id: 'specifications', label: 'Specifications', visible: true },
            {
              id: 'maintenance',
              label:
                activeBlockingHolds.length > 0
                  ? `Maintenance & Holds (${activeBlockingHolds.length} Hold)`
                  : 'Maintenance & Holds',
              visible: true,
            },
            { id: 'history', label: `Status History (${machine.statusHistory.length})`, visible: true },
          ] as const
        )
          .filter((tab) => tab.visible)
          .map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => setActiveTab(tab.id)}
              className={`rounded-md px-3.5 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                isSelected
                  ? 'bg-[#1E1F22] text-white'
                  : 'bg-white text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22] border border-[#E5E2DA]'
              }`}
            >
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === 'overview' && <MachineOverviewSection machine={machine} />}
      {activeTab === 'outcomes' && <MachineOutcomesSection machine={machine} />}
      {activeTab === 'downtime' && <MachineDowntimeSection machine={machine} />}
      {activeTab === 'specifications' && (
        <MachineSpecificationsSection specifications={machine.specificationsJson} />
      )}
      {activeTab === 'maintenance' && (
        <MachineMaintenanceSection
          machine={machine}
          onReportBreakdown={() => {
            setModalError(null);
            setBreakdownModalOpen(true);
          }}
        />
      )}
      {activeTab === 'history' && (
        <MachineStatusHistorySection history={machine.statusHistory} />
      )}

      <MachineStatusTransitionModal
        open={statusModalOpen}
        onClose={() => {
          setModalError(null);
          setStatusModalOpen(false);
        }}
        machine={machine}
        isPending={changeStatus.isPending}
        errorMessage={modalError}
        onSubmit={handleStatusSubmit}
      />

      <MachineDeactivateModal
        open={deactivateModalOpen}
        onClose={() => {
          setModalError(null);
          setDeactivateModalOpen(false);
        }}
        machine={machine}
        isPending={deactivateMachine.isPending}
        errorMessage={modalError}
        onSubmit={handleDeactivateSubmit}
      />

      <MachineReactivateModal
        open={reactivateModalOpen}
        onClose={() => {
          setModalError(null);
          setReactivateModalOpen(false);
        }}
        machine={machine}
        isPending={reactivateMachine.isPending}
        errorMessage={modalError}
        onSubmit={handleReactivateSubmit}
      />

      <MachineRetireModal
        open={retireModalOpen}
        onClose={() => {
          setModalError(null);
          setRetireModalOpen(false);
        }}
        machine={machine}
        isPending={retireMachine.isPending}
        errorMessage={modalError}
        onSubmit={handleRetireSubmit}
      />

      <CreateBreakdownModal
        open={breakdownModalOpen}
        onClose={() => {
          setModalError(null);
          setBreakdownModalOpen(false);
        }}
        machines={[machine]}
        defaultMachineId={machine.id}
        isPending={createCorrectiveOrder.isPending}
        errorMessage={modalError}
        onSubmit={handleBreakdownSubmit}
      />
    </div>
  );
}
