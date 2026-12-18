import { AlertTriangle, CalendarClock, Lock, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { Button, Card } from '@/components/ui';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import {
  useMaintenanceOrdersListQuery,
  useMaintenancePlansListQuery,
} from '../hooks/useMaintenance';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { MachineStatusBadge } from './MachineBadges';
import {
  MaintenanceHoldBadge,
  MaintenanceOrderStatusBadge,
  MaintenanceSeverityBadge,
  MaintenanceTypeBadge,
} from './MaintenanceBadges';

interface MaintenanceOverviewPanelProps {
  selectedMachineId?: string;
  onSelectOrdersTab: () => void;
  onSelectPlansTab: () => void;
}

export function MaintenanceOverviewPanel({
  selectedMachineId,
  onSelectOrdersTab,
  onSelectPlansTab,
}: MaintenanceOverviewPanelProps) {
  const duePmQuery = useMaintenanceOrdersListQuery({
    machineId: selectedMachineId || undefined,
    maintenanceType: 'PREVENTIVE',
    status: 'DUE',
    page: 1,
    limit: 5,
  });
  const overduePmQuery = useMaintenanceOrdersListQuery({
    machineId: selectedMachineId || undefined,
    maintenanceType: 'PREVENTIVE',
    status: 'OVERDUE',
    page: 1,
    limit: 5,
  });
  const activeHoldsQuery = useMaintenanceOrdersListQuery({
    machineId: selectedMachineId || undefined,
    blockingHoldActive: true,
    page: 1,
    limit: 20,
  });
  const openCorrectiveReported = useMaintenanceOrdersListQuery({
    machineId: selectedMachineId || undefined,
    maintenanceType: 'CORRECTIVE',
    blockingHoldActive: true,
    page: 1,
    limit: 1,
  });
  const releasedPendingCloseQuery = useMaintenanceOrdersListQuery({
    machineId: selectedMachineId || undefined,
    status: 'RELEASED',
    page: 1,
    limit: 10,
  });
  const activePlansQuery = useMaintenancePlansListQuery({
    machineId: selectedMachineId || undefined,
    isActive: true,
    page: 1,
    limit: 1,
  });

  const dueCount = duePmQuery.data?.meta?.total ?? 0;
  const overdueCount = overduePmQuery.data?.meta?.total ?? 0;
  const activeHoldOrders = activeHoldsQuery.data?.data ?? [];
  const activeHoldsCount = activeHoldsQuery.data?.meta?.total ?? activeHoldOrders.length;
  const openCorrectiveCount = openCorrectiveReported.data?.meta?.total ?? 0;
  const activePlansCount = activePlansQuery.data?.meta?.total ?? 0;
  const releasedAwaitingClosure = releasedPendingCloseQuery.data?.data ?? [];

  if (activeHoldsQuery.isLoading || duePmQuery.isLoading || overduePmQuery.isLoading) {
    return <LoadingState label="Loading shop-floor maintenance overview..." />;
  }

  if (activeHoldsQuery.isError) {
    return (
      <ErrorState
        title="Unable to load maintenance overview"
        message={getSafeMachineErrorMessage(activeHoldsQuery.error)}
        onRetry={() => {
          void activeHoldsQuery.refetch();
          void duePmQuery.refetch();
          void overduePmQuery.refetch();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="border-amber-200 bg-white">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Due Preventive PM
              </p>
              <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{dueCount}</p>
            </div>
            <CalendarClock className="h-5 w-5 text-amber-600" />
          </div>
          <p className="mt-2 text-xs text-[#5C5F66]">Active schedules in DUE status</p>
        </Card>

        <Card className={overdueCount > 0 ? 'border-rose-300 bg-rose-50/40' : 'bg-white'}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Overdue PM
              </p>
              <p className="mt-1 text-2xl font-bold text-rose-700">{overdueCount}</p>
            </div>
            <AlertTriangle className="h-5 w-5 text-rose-600" />
          </div>
          <p className="mt-2 text-xs text-[#5C5F66]">Past nominal/revised due date</p>
        </Card>

        <Card className={activeHoldsCount > 0 ? 'border-rose-300 bg-rose-50/40' : 'bg-white'}>
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Active Blocking Holds
              </p>
              <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{activeHoldsCount}</p>
            </div>
            <Lock className="h-5 w-5 text-rose-600" />
          </div>
          <p className="mt-2 text-xs text-[#5C5F66]">
            {openCorrectiveCount} active corrective hold(s)
          </p>
        </Card>

        <Card className="bg-white">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                Active PM Plans
              </p>
              <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{activePlansCount}</p>
            </div>
            <Wrench className="h-5 w-5 text-[#5C5F66]" />
          </div>
          <button
            type="button"
            onClick={onSelectPlansTab}
            className="mt-2 text-xs font-semibold text-[#B45309] hover:underline cursor-pointer"
          >
            Manage PM Plans →
          </button>
        </Card>
      </div>

      <Card
        title={`Machines Held Out of Production (${activeHoldOrders.length})`}
        subtitle="Blocking holds prevent transitioning a machine back to RUNNING until verified and released"
        actions={
          <Button size="sm" variant="outline" onClick={onSelectOrdersTab}>
            All Maintenance Orders
          </Button>
        }
      >
        {activeHoldOrders.length === 0 ? (
          <EmptyState
            title="No active blocking maintenance holds"
            description="All machines are currently free of active breakdown or in-progress maintenance holds."
          />
        ) : (
          <div className="space-y-3">
            {activeHoldOrders.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-rose-200 bg-rose-50/40 px-4 py-3"
              >
                <div className="min-w-0 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <Link
                      to={ROUTES.maintenanceOrderDetail(order.id)}
                      className="font-mono text-sm font-bold text-[#1E1F22] hover:text-[#B45309] hover:underline"
                    >
                      {order.ticketNumber}
                    </Link>
                    <MaintenanceTypeBadge maintenanceType={order.maintenanceType} />
                    <MaintenanceSeverityBadge severity={order.severity} />
                    <MaintenanceOrderStatusBadge status={order.status} />
                    <MaintenanceHoldBadge active={order.blockingHoldActive} />
                  </div>
                  <p className="text-sm font-medium text-[#1E1F22]">{order.title}</p>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#5C5F66]">
                    <Link
                      to={ROUTES.machineDetail(order.machine.id)}
                      className="font-semibold text-[#1E1F22] hover:underline"
                    >
                      {order.machine.machineCode} — {order.machine.machineName}
                    </Link>
                    <MachineStatusBadge status={order.machine.status} />
                    <span>• Reported {formatMachineTimestamp(order.reportedAt)}</span>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Link to={ROUTES.machineDetail(order.machine.id)}>
                    <Button size="sm" variant="outline">
                      Machine Workspace
                    </Button>
                  </Link>
                  <Link to={ROUTES.maintenanceOrderDetail(order.id)}>
                    <Button size="sm" variant="primary">
                      Open Ticket
                    </Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {releasedAwaitingClosure.length > 0 && (
        <Card
          title={`Released & Awaiting Ticket Closure (${releasedAwaitingClosure.length})`}
          subtitle="Return-to-service hold cleared; formal administrative closure remains pending"
        >
          <div className="space-y-2">
            {releasedAwaitingClosure.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-amber-200 bg-amber-50/40 px-4 py-2.5 text-sm"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#1E1F22]">{order.ticketNumber}</span>
                    <MaintenanceOrderStatusBadge status={order.status} />
                    <span className="text-xs text-[#5C5F66]">
                      {order.machine.machineCode} — {order.title}
                    </span>
                  </div>
                </div>
                <Link to={ROUTES.maintenanceOrderDetail(order.id)}>
                  <Button size="sm" variant="outline">
                    Close Ticket
                  </Button>
                </Link>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
