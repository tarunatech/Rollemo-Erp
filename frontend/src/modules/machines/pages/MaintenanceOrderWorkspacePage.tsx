import {
  ArrowLeft,
  CheckCircle2,
  LockOpen,
  Play,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { adminService } from '@/modules/admin/services/admin.service';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { useQuery } from '@tanstack/react-query';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { MachineStatusBadge } from '../components/MachineBadges';
import {
  MaintenanceHoldBadge,
  MaintenanceOrderStatusBadge,
  MaintenanceSeverityBadge,
  MaintenanceTypeBadge,
} from '../components/MaintenanceBadges';
import { MaintenanceDocumentSection } from '../components/MaintenanceDocumentSection';
import {
  AssignTechnicianModal,
  CancelOrderModal,
  CloseOrderModal,
  CompleteOrderModal,
  ReleaseOrderModal,
  StartOrderModal,
  VerifyOrderModal,
} from '../components/MaintenanceOrderModals';
import {
  useMaintenanceMutations,
  useMaintenanceOrderDetailQuery,
} from '../hooks/useMaintenance';
import {
  CANCELLABLE_MAINTENANCE_ORDER_STATUSES,
  EDITABLE_MAINTENANCE_ORDER_STATUSES,
  STARTABLE_MAINTENANCE_ORDER_STATUSES,
  type CompleteMaintenanceOrderInput,
} from '../types/maintenance.types';
import { getSafeMachineErrorMessage, isConflictApiError } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { formatDowntimeMinutes } from '../utils/maintenanceFormat';

type OrderTab = 'details' | 'documents' | 'timeline';

function Field({ label, value }: { label: string; value: string | null | undefined }) {
  return (
    <div className="space-y-0.5">
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">{label}</dt>
      <dd className="break-words text-sm text-[#1E1F22]">{value?.trim() ? value : '—'}</dd>
    </div>
  );
}

export function MaintenanceOrderWorkspacePage() {
  const { orderId = '' } = useParams<{ orderId: string }>();
  const user = useAuthStore((s) => s.user);

  const canAssign = hasPermission(user, 'machines.maintenance.assign');
  const canManage = hasPermission(user, 'machines.maintenance.manage');
  const canVerify = hasPermission(user, 'machines.maintenance.verify');
  const canRelease = hasPermission(user, 'machines.maintenance.release');
  const canCancel = hasPermission(user, 'machines.maintenance.cancel');
  const canViewEmployees = hasAnyPermission(user, [
    'admin.employees.view',
    'employees.profiles.read',
  ]);

  const [activeTab, setActiveTab] = useState<OrderTab>('details');
  const [assignOpen, setAssignOpen] = useState(false);
  const [startOpen, setStartOpen] = useState(false);
  const [completeOpen, setCompleteOpen] = useState(false);
  const [verifyOpen, setVerifyOpen] = useState(false);
  const [releaseOpen, setReleaseOpen] = useState(false);
  const [closeOpen, setCloseOpen] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);

  const detailQuery = useMaintenanceOrderDetailQuery(orderId);
  const employeesQuery = useQuery({
    queryKey: QUERY_KEYS.admin.employees.list({ employmentStatus: 'ACTIVE', limit: 100 }),
    queryFn: () => adminService.listEmployees({ page: 1, limit: 100, employmentStatus: 'ACTIVE' }),
    enabled: canAssign && canViewEmployees,
  });

  const {
    assignOrder,
    startOrder,
    completeOrder,
    verifyOrder,
    releaseOrder,
    closeOrder,
    cancelOrder,
    uploadOrderDocument,
  } = useMaintenanceMutations({ orderId });

  if (detailQuery.isLoading) {
    return <LoadingState label="Loading maintenance order workspace..." />;
  }

  const order = detailQuery.data;
  if (detailQuery.isError || !order) {
    return (
      <div className="space-y-4">
        <PageHeader
          title="Maintenance Order"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'Maintenance', to: ROUTES.MACHINES_MAINTENANCE },
            { label: 'Ticket' },
          ]}
          actions={
            <Link to={ROUTES.machinesMaintenance({ tab: 'orders' })}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Orders
              </Button>
            </Link>
          }
        />
        <ErrorState
          title="Unable to load maintenance order"
          message={getSafeMachineErrorMessage(
            detailQuery.error,
            'The requested maintenance order could not be loaded.',
          )}
          onRetry={() => void detailQuery.refetch()}
        />
      </div>
    );
  }

  const currentUserId = user?.id ?? '';
  const isCompleterSelf = order.completedByUserId === currentUserId;
  const canDoAssign =
    canAssign && EDITABLE_MAINTENANCE_ORDER_STATUSES.has(order.status) && order.machine.isActive;
  const canDoStart =
    canManage && STARTABLE_MAINTENANCE_ORDER_STATUSES.has(order.status) && order.machine.isActive;
  const canDoComplete = canManage && order.status === 'IN_PROGRESS';
  const canDoVerify =
    canVerify && order.status === 'WORK_COMPLETED' && order.requiresVerification;
  const canDoRelease =
    canRelease &&
    ((order.requiresVerification && order.status === 'VERIFIED') ||
      (!order.requiresVerification &&
        (order.status === 'WORK_COMPLETED' || order.status === 'VERIFIED')));
  const canDoClose = canRelease && order.status === 'RELEASED';
  const canDoCancel = canCancel && CANCELLABLE_MAINTENANCE_ORDER_STATUSES.has(order.status);

  const runAction = async (fn: () => Promise<unknown>, closeModal: () => void, fallbackMsg: string) => {
    setModalError(null);
    try {
      await fn();
      closeModal();
    } catch (error) {
      if (isConflictApiError(error)) {
        await detailQuery.refetch();
      }
      setModalError(getSafeMachineErrorMessage(error, fallbackMsg));
    }
  };

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title={`${order.ticketNumber} — ${order.title}`}
        description={`${order.machine.machineCode} (${order.machine.machineName}) • Reported ${formatMachineTimestamp(order.reportedAt)}`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Maintenance', to: ROUTES.machinesMaintenance({ tab: 'orders' }) },
          { label: order.ticketNumber },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <MaintenanceTypeBadge maintenanceType={order.maintenanceType} />
            <MaintenanceSeverityBadge severity={order.severity} />
            <MaintenanceOrderStatusBadge status={order.status} />
            <MaintenanceHoldBadge active={order.blockingHoldActive} />
            <Link to={ROUTES.machineDetail(order.machine.id)}>
              <Button size="sm" variant="outline">
                Machine Workspace
              </Button>
            </Link>
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void detailQuery.refetch()}
            >
              Refresh
            </Button>
            {canDoAssign && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<UserCheck className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setAssignOpen(true);
                }}
              >
                Assign Technician
              </Button>
            )}
            {canDoStart && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Play className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setStartOpen(true);
                }}
              >
                Start Work
              </Button>
            )}
            {canDoComplete && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setCompleteOpen(true);
                }}
              >
                Complete Work
              </Button>
            )}
            {canDoVerify && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<ShieldCheck className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setVerifyOpen(true);
                }}
              >
                Verify Repair
              </Button>
            )}
            {canDoRelease && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<LockOpen className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setReleaseOpen(true);
                }}
              >
                Release Hold
              </Button>
            )}
            {canDoClose && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setCloseOpen(true);
                }}
              >
                Close Ticket
              </Button>
            )}
            {canDoCancel && (
              <Button
                size="sm"
                variant="danger"
                leftIcon={<XCircle className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setCancelOpen(true);
                }}
              >
                Cancel Order
              </Button>
            )}
          </div>
        }
      />

      {isCompleterSelf && (order.status === 'WORK_COMPLETED' || order.status === 'VERIFIED') && (
        <div
          role="status"
          className="flex items-start gap-3 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3 text-xs text-amber-900"
        >
          <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
          <p>
            <strong>Segregation of duties active:</strong> you completed work on this order, so
            independent verification and return-to-service release must be performed by another
            authorized user (applies to all roles including SUPER_ADMIN).
          </p>
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3" role="tablist">
        {(
          [
            { id: 'details', label: 'Execution & Details' },
            { id: 'documents', label: `Evidence Vault (${order.documents.length})` },
            { id: 'timeline', label: `Lifecycle Timeline (${order.events.length})` },
          ] as const
        ).map((tab) => {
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

      {activeTab === 'details' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
          <Card title="Machine & Scope">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div className="space-y-0.5">
                <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
                  Machine Operational Status
                </dt>
                <dd>
                  <MachineStatusBadge status={order.machine.status} />
                </dd>
              </div>
              <Field
                label="Assigned Technician"
                value={
                  order.assignedEmployee
                    ? `${order.assignedEmployee.employeeCode} — ${order.assignedEmployee.firstName} ${order.assignedEmployee.lastName}`
                    : 'Unassigned'
                }
              />
              <Field label="Due Date" value={order.dueDate} />
              <Field label="Nominal Scheduled Date" value={order.nominalScheduledDate} />
              <Field label="Occurrence Key" value={order.occurrenceKey} />
              <Field
                label="Verification Policy"
                value={order.requiresVerification ? 'Independent Verification Required' : 'Direct Release Permitted'}
              />
              {order.plan && (
                <div className="sm:col-span-2 space-y-0.5">
                  <dt className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
                    Preventive Maintenance Plan
                  </dt>
                  <dd>
                    <Link
                      to={ROUTES.maintenancePlanDetail(order.plan.id)}
                      className="font-mono text-sm font-semibold text-[#B45309] hover:underline"
                    >
                      {order.plan.planCode} — {order.plan.planName}
                    </Link>
                  </dd>
                </div>
              )}
              <div className="sm:col-span-2">
                <Field label="Problem / Scope Description" value={order.problemDescription} />
              </div>
            </dl>
          </Card>

          <Card title="Execution, Verification, Release & Closure">
            <dl className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <Field label="Downtime Start" value={formatMachineTimestamp(order.downtimeStartedAt)} />
              <Field label="Downtime End" value={formatMachineTimestamp(order.downtimeEndedAt)} />
              <Field label="Recorded Downtime" value={formatDowntimeMinutes(order.downtimeMinutes)} />
              <Field label="Work Completed At" value={formatMachineTimestamp(order.completedAt)} />
              <Field label="Verified At" value={formatMachineTimestamp(order.verifiedAt)} />
              <Field label="Released At" value={formatMachineTimestamp(order.releasedAt)} />
              <Field label="Closed At" value={formatMachineTimestamp(order.closedAt)} />
              <Field label="Cancelled At" value={formatMachineTimestamp(order.cancelledAt)} />
              <div className="sm:col-span-2">
                <Field label="Diagnosis Summary" value={order.diagnosisSummary} />
              </div>
              <div className="sm:col-span-2">
                <Field label="Work Notes" value={order.workNotes} />
              </div>
              <div className="sm:col-span-2">
                <Field label="Verification Notes" value={order.verificationNotes} />
              </div>
              <div className="sm:col-span-2">
                <Field label="Release Notes" value={order.releaseNotes} />
              </div>
              <div className="sm:col-span-2">
                <Field label="Closure Notes" value={order.closureNotes} />
              </div>
            </dl>
          </Card>

          {order.checklistExecutionJson.length > 0 && (
            <div className="lg:col-span-2">
              <Card title={`Execution Checklist (${order.checklistExecutionJson.length})`}>
                <div className="space-y-2">
                  {order.checklistExecutionJson.map((step) => (
                    <div
                      key={step.stepKey}
                      className="flex flex-wrap items-center justify-between gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs"
                    >
                      <div>
                        <span className="font-semibold text-[#1E1F22]">{step.label}</span>
                        {step.notes && <p className="text-[#5C5F66]">{step.notes}</p>}
                      </div>
                      <span
                        className={`font-semibold ${step.completed ? 'text-emerald-700' : 'text-[#5C5F66]'}`}
                      >
                        {step.completed ? 'Completed' : step.isRequired ? 'Pending (Required)' : 'Pending'}
                      </span>
                    </div>
                  ))}
                </div>
              </Card>
            </div>
          )}
        </div>
      )}

      {activeTab === 'documents' && (
        <MaintenanceDocumentSection
          order={order}
          isUploading={uploadOrderDocument.isPending}
          onUpload={async (payload) => {
            await uploadOrderDocument.mutateAsync({ targetOrderId: order.id, ...payload });
          }}
        />
      )}

      {activeTab === 'timeline' && (
        <Card
          title="Append-Only Lifecycle Events"
          subtitle="Distinct events for breakdown reporting, execution, verification, hold release, and administrative closure"
        >
          {order.events.length === 0 ? (
            <p className="text-sm text-[#5C5F66]">No timeline events recorded.</p>
          ) : (
            <div className="space-y-3">
              {order.events.map((ev) => (
                <div
                  key={ev.id}
                  className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-3 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono font-bold text-[#1E1F22]">
                      {ev.eventType} ({ev.fromStatus ?? 'INIT'} → {ev.toStatus})
                    </span>
                    <span className="text-[#5C5F66]">{formatMachineTimestamp(ev.occurredAt)}</span>
                  </div>
                  {ev.machineStatusTo && (
                    <p className="mt-1 text-[#5C5F66]">
                      Machine status: {ev.machineStatusFrom ?? '—'} → {ev.machineStatusTo}
                    </p>
                  )}
                  {ev.summary && <p className="mt-1 text-[#1E1F22]">{ev.summary}</p>}
                </div>
              ))}
            </div>
          )}
        </Card>
      )}

      <AssignTechnicianModal
        open={assignOpen}
        onClose={() => {
          setModalError(null);
          setAssignOpen(false);
        }}
        employees={employeesQuery.data?.data ?? []}
        currentEmployeeId={order.assignedEmployeeId}
        isPending={assignOrder.isPending}
        errorMessage={modalError}
        onSubmit={(assignedEmployeeId) =>
          runAction(
            () => assignOrder.mutateAsync({ targetOrderId: order.id, assignedEmployeeId }),
            () => setAssignOpen(false),
            'Failed assigning technician.',
          )
        }
      />

      <StartOrderModal
        open={startOpen}
        onClose={() => {
          setModalError(null);
          setStartOpen(false);
        }}
        order={order}
        isPending={startOrder.isPending}
        errorMessage={modalError}
        onSubmit={(payload) =>
          runAction(
            () => startOrder.mutateAsync({ targetOrderId: order.id, payload }),
            () => setStartOpen(false),
            'Failed starting maintenance work.',
          )
        }
      />

      <CompleteOrderModal
        open={completeOpen}
        onClose={() => {
          setModalError(null);
          setCompleteOpen(false);
        }}
        order={order}
        isPending={completeOrder.isPending}
        errorMessage={modalError}
        onSubmit={(payload: CompleteMaintenanceOrderInput) =>
          runAction(
            () => completeOrder.mutateAsync({ targetOrderId: order.id, payload }),
            () => setCompleteOpen(false),
            'Failed completing maintenance work.',
          )
        }
      />

      <VerifyOrderModal
        open={verifyOpen}
        onClose={() => {
          setModalError(null);
          setVerifyOpen(false);
        }}
        order={order}
        currentUserId={currentUserId}
        isPending={verifyOrder.isPending}
        errorMessage={modalError}
        onSubmit={(verificationNotes) =>
          runAction(
            () => verifyOrder.mutateAsync({ targetOrderId: order.id, verificationNotes }),
            () => setVerifyOpen(false),
            'Failed verifying maintenance order.',
          )
        }
      />

      <ReleaseOrderModal
        open={releaseOpen}
        onClose={() => {
          setModalError(null);
          setReleaseOpen(false);
        }}
        order={order}
        currentUserId={currentUserId}
        isPending={releaseOrder.isPending}
        errorMessage={modalError}
        onSubmit={(releaseNotes) =>
          runAction(
            () => releaseOrder.mutateAsync({ targetOrderId: order.id, releaseNotes }),
            () => setReleaseOpen(false),
            'Failed releasing blocking hold.',
          )
        }
      />

      <CloseOrderModal
        open={closeOpen}
        onClose={() => {
          setModalError(null);
          setCloseOpen(false);
        }}
        order={order}
        isPending={closeOrder.isPending}
        errorMessage={modalError}
        onSubmit={(closureNotes) =>
          runAction(
            () => closeOrder.mutateAsync({ targetOrderId: order.id, closureNotes }),
            () => setCloseOpen(false),
            'Failed closing maintenance order.',
          )
        }
      />

      <CancelOrderModal
        open={cancelOpen}
        onClose={() => {
          setModalError(null);
          setCancelOpen(false);
        }}
        order={order}
        isPending={cancelOrder.isPending}
        errorMessage={modalError}
        onSubmit={(reason) =>
          runAction(
            () => cancelOrder.mutateAsync({ targetOrderId: order.id, reason }),
            () => setCancelOpen(false),
            'Failed cancelling maintenance order.',
          )
        }
      />
    </div>
  );
}
