import { AlertOctagon, Plus, Wrench } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import {
  useMaintenanceOrdersListQuery,
  useMaintenancePlansListQuery,
} from '../hooks/useMaintenance';
import type { MachineDetailRecord } from '../types/machines.types';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { formatPmRecurrenceLabel } from '../utils/maintenanceFormat';
import {
  MaintenanceHoldBadge,
  MaintenanceOrderStatusBadge,
  MaintenanceSeverityBadge,
  MaintenanceTypeBadge,
} from './MaintenanceBadges';

interface MachineMaintenanceSectionProps {
  machine: MachineDetailRecord;
  onReportBreakdown: () => void;
}

export function MachineMaintenanceSection({
  machine,
  onReportBreakdown,
}: MachineMaintenanceSectionProps) {
  const user = useAuthStore((s) => s.user);
  const canReadMaintenance = hasPermission(user, 'machines.maintenance.read');
  const canReport = hasPermission(user, 'machines.maintenance.report');

  const ordersQuery = useMaintenanceOrdersListQuery(
    { machineId: machine.id, page: 1, limit: 25 },
    { enabled: canReadMaintenance },
  );
  const plansQuery = useMaintenancePlansListQuery(
    { machineId: machine.id, page: 1, limit: 25 },
    { enabled: canReadMaintenance },
  );

  if (!canReadMaintenance) {
    return (
      <Card title="Maintenance & Holds">
        <p className="text-sm text-[#5C5F66]">
          Maintenance history requires <code>machines.maintenance.read</code> permission.
        </p>
      </Card>
    );
  }

  if (ordersQuery.isLoading || plansQuery.isLoading) {
    return <LoadingState label="Loading machine maintenance orders & PM plans..." />;
  }

  if (ordersQuery.isError) {
    return (
      <ErrorState
        title="Unable to load machine maintenance history"
        message={getSafeMachineErrorMessage(ordersQuery.error)}
        onRetry={() => {
          void ordersQuery.refetch();
          void plansQuery.refetch();
        }}
      />
    );
  }

  const orders = ordersQuery.data?.data ?? [];
  const plans = plansQuery.data?.data ?? [];
  const openOrders = orders.filter((o) => o.status !== 'CLOSED' && o.status !== 'CANCELLED');
  const activeHolds = openOrders.filter((o) => o.blockingHoldActive);
  const historicalOrders = orders.filter((o) => o.status === 'CLOSED' || o.status === 'CANCELLED');

  return (
    <div className="space-y-6">
      {activeHolds.length > 0 && (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-lg border border-rose-300 bg-rose-50 px-4 py-3 text-xs text-rose-900"
        >
          <AlertOctagon className="mt-0.5 h-4 w-4 shrink-0 text-rose-700" />
          <div className="space-y-1">
            <p className="font-semibold">
              {activeHolds.length} active blocking maintenance hold(s) prevent returning{' '}
              {machine.machineCode} to RUNNING.
            </p>
            <p>
              All blocking maintenance tickets must complete repair work, pass independent
              verification (when required), and obtain authorized return-to-service release before
              production can resume.
            </p>
          </div>
        </div>
      )}

      <Card
        title={`Open Maintenance Orders (${openOrders.length})`}
        subtitle="Active corrective breakdowns, scheduled/due PM orders, and released tickets awaiting closure"
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Link to={ROUTES.machinesMaintenance({ machineId: machine.id, tab: 'orders' })}>
              <Button size="sm" variant="outline" leftIcon={<Wrench className="h-3.5 w-3.5" />}>
                Full Maintenance View
              </Button>
            </Link>
            {canReport && machine.isActive && machine.status !== 'RETIRED' && (
              <Button
                size="sm"
                variant="danger"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={onReportBreakdown}
              >
                Report Breakdown
              </Button>
            )}
          </div>
        }
      >
        {openOrders.length === 0 ? (
          <p className="text-sm text-[#5C5F66]">No open maintenance orders for this machine.</p>
        ) : (
          <div className="space-y-2.5">
            {openOrders.map((order) => (
              <div
                key={order.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-3"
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
                  <p className="text-sm text-[#1E1F22]">{order.title}</p>
                  <p className="text-xs text-[#5C5F66]">
                    Reported {formatMachineTimestamp(order.reportedAt)}
                    {order.dueDate ? ` • Due ${order.dueDate}` : ''}
                    {order.assignedEmployee
                      ? ` • Assigned: ${order.assignedEmployee.employeeCode} (${order.assignedEmployee.firstName} ${order.assignedEmployee.lastName})`
                      : ''}
                  </p>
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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title={`Preventive Maintenance Plans (${plans.length})`}
          subtitle="Fixed-calendar schedules configured for this machine"
          actions={
            <Link to={ROUTES.machinesMaintenance({ machineId: machine.id, tab: 'plans' })}>
              <Button size="sm" variant="ghost">
                Manage Plans →
              </Button>
            </Link>
          }
        >
          {plans.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No preventive maintenance plans configured.</p>
          ) : (
            <div className="space-y-2">
              {plans.map((plan) => (
                <div
                  key={plan.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <Link
                      to={ROUTES.maintenancePlanDetail(plan.id)}
                      className="font-mono font-bold text-[#1E1F22] hover:text-[#B45309] hover:underline"
                    >
                      {plan.planCode}
                    </Link>
                    <p className="font-medium text-[#1E1F22]">{plan.planName}</p>
                    <p className="text-[#5C5F66]">
                      {formatPmRecurrenceLabel(plan.recurrenceUnit, plan.intervalValue)} • Nominal:{' '}
                      {plan.nextNominalDate} • Next Due: {plan.nextDueDate}
                    </p>
                  </div>
                  <Link to={ROUTES.maintenancePlanDetail(plan.id)}>
                    <Button size="sm" variant="outline">
                      Open
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>

        <Card
          title={`Maintenance History (${historicalOrders.length})`}
          subtitle="Closed and cancelled maintenance tickets"
        >
          {historicalOrders.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No historical maintenance records yet.</p>
          ) : (
            <div className="space-y-2">
              {historicalOrders.map((order) => (
                <div
                  key={order.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2.5 text-xs"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Link
                        to={ROUTES.maintenanceOrderDetail(order.id)}
                        className="font-mono font-bold text-[#1E1F22] hover:underline"
                      >
                        {order.ticketNumber}
                      </Link>
                      <MaintenanceOrderStatusBadge status={order.status} />
                    </div>
                    <p className="text-[#1E1F22]">{order.title}</p>
                    <p className="text-[#5C5F66]">{formatMachineTimestamp(order.updatedAt)}</p>
                  </div>
                  <Link to={ROUTES.maintenanceOrderDetail(order.id)}>
                    <Button size="sm" variant="ghost">
                      View
                    </Button>
                  </Link>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
