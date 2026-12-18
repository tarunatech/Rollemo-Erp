import { AlertTriangle, CalendarPlus, Plus, RefreshCw } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Select, Table, type TableColumn } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MachineActiveBadge } from '../components/MachineBadges';
import {
  MaintenanceHoldBadge,
  MaintenanceOrderStatusBadge,
  MaintenanceSeverityBadge,
  MaintenanceTypeBadge,
} from '../components/MaintenanceBadges';
import { CreateBreakdownModal } from '../components/MaintenanceOrderModals';
import { MaintenanceOverviewPanel } from '../components/MaintenanceOverviewPanel';
import {
  GenerateSchedulesModal,
  MaintenancePlanFormModal,
} from '../components/MaintenancePlanModals';
import { useMachineCategoriesQuery, useMachinesListQuery } from '../hooks/useMachines';
import {
  useMaintenanceMutations,
  useMaintenanceOrdersListQuery,
  useMaintenancePlansListQuery,
} from '../hooks/useMaintenance';
import {
  MAINTENANCE_ORDER_STATUSES,
  MAINTENANCE_SEVERITIES,
  MAINTENANCE_TYPES,
  type CreateCorrectiveOrderInput,
  type CreateMaintenancePlanInput,
  type GeneratePmSchedulesResponse,
  type MaintenanceOrderStatus,
  type MaintenanceOrderSummaryRecord,
  type MaintenancePlanSummaryRecord,
  type MaintenanceSeverity,
  type MaintenanceType,
} from '../types/maintenance.types';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import {
  formatMaintenanceOrderStatusLabel,
  formatMaintenanceSeverityLabel,
  formatMaintenanceTypeLabel,
  formatPmRecurrenceLabel,
} from '../utils/maintenanceFormat';

type ConsoleTab = 'overview' | 'orders' | 'plans';

export function MaintenanceConsolePage() {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const user = useAuthStore((s) => s.user);

  const canReadMachines = hasPermission(user, 'machines.master.read');
  const canManagePlans = hasPermission(user, 'machines.maintenance_plans.manage');
  const canReport = hasPermission(user, 'machines.maintenance.report');

  const initialTab = (searchParams.get('tab') as ConsoleTab | null) ?? 'overview';
  const [activeTab, setActiveTab] = useState<ConsoleTab>(
    initialTab === 'orders' || initialTab === 'plans' ? initialTab : 'overview',
  );

  // Shared machine/category lookup filters
  const [categoryIdFilter, setCategoryIdFilter] = useState('');
  const [machineIdFilter, setMachineIdFilter] = useState(searchParams.get('machineId') ?? '');

  // Orders register filters
  const [ordersPage, setOrdersPage] = useState(1);
  const [orderSearch, setOrderSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState<MaintenanceType | ''>('');
  const [severityFilter, setSeverityFilter] = useState<MaintenanceSeverity | ''>('');
  const [statusFilter, setStatusFilter] = useState<MaintenanceOrderStatus | ''>('');
  const [holdFilter, setHoldFilter] = useState<'all' | 'held' | 'clear'>('all');
  const [dueDateFilter, setDueDateFilter] = useState('');

  // Plans register filters
  const [plansPage, setPlansPage] = useState(1);
  const [planSearch, setPlanSearch] = useState('');
  const [planActiveFilter, setPlanActiveFilter] = useState<'all' | 'active' | 'inactive'>('all');

  // Modals
  const [breakdownModalOpen, setBreakdownModalOpen] = useState(false);
  const [createPlanModalOpen, setCreatePlanModalOpen] = useState(false);
  const [generateModalOpen, setGenerateModalOpen] = useState(false);
  const [modalError, setModalError] = useState<string | null>(null);
  const [lastGenResult, setLastGenResult] = useState<GeneratePmSchedulesResponse | null>(null);

  const categoriesQuery = useMachineCategoriesQuery();
  const machinesQuery = useMachinesListQuery(
    {
      page: 1,
      limit: 100,
      categoryId: categoryIdFilter || undefined,
    },
    { enabled: canReadMachines },
  );
  const allMachines = useMemo(
    () => (canReadMachines ? (machinesQuery.data?.data ?? []) : []),
    [canReadMachines, machinesQuery.data?.data],
  );
  const categories = canReadMachines ? (categoriesQuery.data ?? []) : [];

  const ordersQuery = useMaintenanceOrdersListQuery({
    page: ordersPage,
    limit: 20,
    machineId: machineIdFilter || undefined,
    maintenanceType: typeFilter || undefined,
    severity: severityFilter || undefined,
    status: statusFilter || undefined,
    blockingHoldActive:
      holdFilter === 'all' ? undefined : holdFilter === 'held',
    search: orderSearch.trim() || undefined,
  });

  const plansQuery = useMaintenancePlansListQuery({
    page: plansPage,
    limit: 20,
    machineId: machineIdFilter || undefined,
    isActive:
      planActiveFilter === 'all' ? undefined : planActiveFilter === 'active',
    search: planSearch.trim() || undefined,
  });

  const { createCorrectiveOrder, createPlan, generateSchedules } = useMaintenanceMutations();

  const orders = useMemo(() => {
    const raw = ordersQuery.data?.data ?? [];
    if (!dueDateFilter) return raw;
    return raw.filter((o) => o.dueDate === dueDateFilter || o.nominalScheduledDate === dueDateFilter);
  }, [ordersQuery.data?.data, dueDateFilter]);

  const plans = plansQuery.data?.data ?? [];

  const switchTab = (tab: ConsoleTab) => {
    setActiveTab(tab);
    const next = new URLSearchParams(searchParams);
    next.set('tab', tab);
    setSearchParams(next, { replace: true });
  };

  const handleBreakdownSubmit = async (payload: CreateCorrectiveOrderInput) => {
    setModalError(null);
    try {
      const created = await createCorrectiveOrder.mutateAsync(payload);
      setBreakdownModalOpen(false);
      navigate(ROUTES.maintenanceOrderDetail(created.id));
    } catch (error) {
      setModalError(getSafeMachineErrorMessage(error, 'Failed reporting corrective breakdown.'));
    }
  };

  const handleCreatePlanSubmit = async (payload: CreateMaintenancePlanInput) => {
    setModalError(null);
    try {
      const created = await createPlan.mutateAsync(payload);
      setCreatePlanModalOpen(false);
      navigate(ROUTES.maintenancePlanDetail(created.id));
    } catch (error) {
      setModalError(getSafeMachineErrorMessage(error, 'Failed creating PM plan.'));
    }
  };

  const handleGenerateSubmit = async (payload: {
    asOfDate?: string;
    regenerateCancelled?: boolean;
  }) => {
    setModalError(null);
    try {
      const res = await generateSchedules.mutateAsync(payload);
      setLastGenResult(res);
    } catch (error) {
      setModalError(
        getSafeMachineErrorMessage(error, 'Unable to evaluate PM schedules.'),
      );
    }
  };

  const orderColumns: readonly TableColumn<MaintenanceOrderSummaryRecord>[] = [
    {
      key: 'ticket',
      header: 'Ticket & Title',
      render: (row) => (
        <div className="min-w-0 space-y-0.5">
          <div className="flex flex-wrap items-center gap-1.5">
            <Link
              to={ROUTES.maintenanceOrderDetail(row.id)}
              className="font-mono font-bold text-[#1E1F22] hover:text-[#B45309] hover:underline"
            >
              {row.ticketNumber}
            </Link>
            <MaintenanceTypeBadge maintenanceType={row.maintenanceType} />
          </div>
          <p className="truncate text-xs text-[#5C5F66]">{row.title}</p>
        </div>
      ),
    },
    {
      key: 'machine',
      header: 'Machine',
      render: (row) => (
        <div className="min-w-0 text-xs">
          <Link
            to={ROUTES.machineDetail(row.machine.id)}
            className="font-semibold text-[#1E1F22] hover:underline"
          >
            {row.machine.machineCode}
          </Link>
          <p className="truncate text-[#5C5F66]">{row.machine.machineName}</p>
        </div>
      ),
    },
    {
      key: 'severityHold',
      header: 'Severity & Hold',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <MaintenanceSeverityBadge severity={row.severity} />
          {row.blockingHoldActive && <MaintenanceHoldBadge active />}
        </div>
      ),
    },
    {
      key: 'statusDates',
      header: 'Status & Due',
      render: (row) => (
        <div className="space-y-1 text-xs">
          <MaintenanceOrderStatusBadge status={row.status} />
          <p className="text-[#5C5F66]">
            {row.dueDate ? `Due ${row.dueDate}` : row.nominalScheduledDate ? `Nom ${row.nominalScheduledDate}` : 'Corrective'}
          </p>
        </div>
      ),
    },
    {
      key: 'actions',
      header: 'Action',
      className: 'text-right',
      render: (row) => (
        <Link to={ROUTES.maintenanceOrderDetail(row.id)}>
          <Button size="sm" variant="outline">
            Open
          </Button>
        </Link>
      ),
    },
  ];

  const planColumns: readonly TableColumn<MaintenancePlanSummaryRecord>[] = [
    {
      key: 'plan',
      header: 'Plan',
      render: (row) => (
        <div className="min-w-0 space-y-0.5">
          <Link
            to={ROUTES.maintenancePlanDetail(row.id)}
            className="font-mono font-bold text-[#1E1F22] hover:text-[#B45309] hover:underline"
          >
            {row.planCode}
          </Link>
          <p className="truncate text-xs text-[#5C5F66]">{row.planName}</p>
        </div>
      ),
    },
    {
      key: 'machine',
      header: 'Machine',
      render: (row) => (
        <Link
          to={ROUTES.machineDetail(row.machine.id)}
          className="text-xs font-semibold text-[#1E1F22] hover:underline"
        >
          {row.machine.machineCode} — {row.machine.machineName}
        </Link>
      ),
    },
    {
      key: 'recurrence',
      header: 'Recurrence',
      render: (row) => (
        <span className="text-xs text-[#5C5F66]">
          {formatPmRecurrenceLabel(row.recurrenceUnit, row.intervalValue)}
        </span>
      ),
    },
    {
      key: 'dates',
      header: 'Nominal / Current Due',
      render: (row) => (
        <div className="space-y-0.5 text-xs">
          <p className="text-[#5C5F66]">
            Nominal: <span className="font-mono font-semibold text-[#1E1F22]">{row.nextNominalDate}</span>
          </p>
          <p className="text-[#5C5F66]">
            Due: <span className="font-mono font-semibold text-[#1E1F22]">{row.nextDueDate}</span>
          </p>
        </div>
      ),
    },
    {
      key: 'state',
      header: 'State',
      render: (row) => <MachineActiveBadge isActive={row.isActive} />,
    },
    {
      key: 'actions',
      header: 'Action',
      className: 'text-right',
      render: (row) => (
        <Link to={ROUTES.maintenancePlanDetail(row.id)}>
          <Button size="sm" variant="outline">
            Open
          </Button>
        </Link>
      ),
    },
  ];

  return (
    <div className="min-w-0 space-y-6">
      <PageHeader
        title="Machine Maintenance & Breakdowns"
        description="Preventive maintenance calendar plans, corrective breakdown tickets, active blocking holds, and verified release governance."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Machine Master', to: ROUTES.MACHINES },
          { label: 'Maintenance' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => {
                void ordersQuery.refetch();
                void plansQuery.refetch();
              }}
            >
              Refresh
            </Button>
            {canManagePlans && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<CalendarPlus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setModalError(null);
                    setLastGenResult(null);
                    setGenerateModalOpen(true);
                  }}
                >
                  Generate Schedules
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setModalError(null);
                    setCreatePlanModalOpen(true);
                  }}
                >
                  Create PM Plan
                </Button>
              </>
            )}
            {canReport && (
              <Button
                size="sm"
                variant="danger"
                leftIcon={<AlertTriangle className="h-3.5 w-3.5" />}
                onClick={() => {
                  setModalError(null);
                  setBreakdownModalOpen(true);
                }}
              >
                Report Breakdown
              </Button>
            )}
          </div>
        }
      />

      {/* Shared Machine / Category Context Filter */}
      {canReadMachines && (
        <Card title="Scope Filters" subtitle="Narrow maintenance overview, tickets, and PM plans by category or machine">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              name="scopeCategory"
              label="Engineering Category"
              value={categoryIdFilter}
              onChange={(e) => {
                setCategoryIdFilter(e.target.value);
                setMachineIdFilter('');
                setOrdersPage(1);
                setPlansPage(1);
              }}
              options={[
                { value: '', label: 'All Categories' },
                ...categories.map((c) => ({ value: c.id, label: c.name })),
              ]}
            />
            <Select
              name="scopeMachine"
              label="Machine"
              value={machineIdFilter}
              onChange={(e) => {
                setMachineIdFilter(e.target.value);
                setOrdersPage(1);
                setPlansPage(1);
              }}
              options={[
                { value: '', label: 'All Machines' },
                ...allMachines.map((m) => ({
                  value: m.id,
                  label: `${m.machineCode} — ${m.machineName}`,
                })),
              ]}
            />
          </div>
        </Card>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-3" role="tablist">
        {(
          [
            { id: 'overview', label: 'Overview & Active Holds' },
            {
              id: 'orders',
              label: `Maintenance Orders (${ordersQuery.data?.meta?.total ?? 0})`,
            },
            {
              id: 'plans',
              label: `PM Plans (${plansQuery.data?.meta?.total ?? 0})`,
            },
          ] as const
        ).map((tab) => {
          const isSelected = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isSelected}
              onClick={() => switchTab(tab.id)}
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

      {activeTab === 'overview' && (
        <MaintenanceOverviewPanel
          selectedMachineId={machineIdFilter}
          onSelectOrdersTab={() => switchTab('orders')}
          onSelectPlansTab={() => switchTab('plans')}
        />
      )}

      {activeTab === 'orders' && (
        <div className="space-y-4">
          <Card title="Filter Maintenance Orders">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-6">
              <div className="sm:col-span-2">
                <Input
                  name="orderSearch"
                  label="Search"
                  placeholder="Ticket #, title, machine..."
                  value={orderSearch}
                  onChange={(e) => {
                    setOrderSearch(e.target.value);
                    setOrdersPage(1);
                  }}
                />
              </div>
              <Select
                name="orderType"
                label="Type"
                value={typeFilter}
                onChange={(e) => {
                  setTypeFilter(e.target.value as MaintenanceType | '');
                  setOrdersPage(1);
                }}
                options={[
                  { value: '', label: 'All Types' },
                  ...MAINTENANCE_TYPES.map((t) => ({
                    value: t,
                    label: formatMaintenanceTypeLabel(t),
                  })),
                ]}
              />
              <Select
                name="orderSeverity"
                label="Severity"
                value={severityFilter}
                onChange={(e) => {
                  setSeverityFilter(e.target.value as MaintenanceSeverity | '');
                  setOrdersPage(1);
                }}
                options={[
                  { value: '', label: 'All Severities' },
                  ...MAINTENANCE_SEVERITIES.map((s) => ({
                    value: s,
                    label: formatMaintenanceSeverityLabel(s),
                  })),
                ]}
              />
              <Select
                name="orderStatus"
                label="Status"
                value={statusFilter}
                onChange={(e) => {
                  setStatusFilter(e.target.value as MaintenanceOrderStatus | '');
                  setOrdersPage(1);
                }}
                options={[
                  { value: '', label: 'All Statuses' },
                  ...MAINTENANCE_ORDER_STATUSES.map((s) => ({
                    value: s,
                    label: formatMaintenanceOrderStatusLabel(s),
                  })),
                ]}
              />
              <Select
                name="orderHold"
                label="Blocking Hold"
                value={holdFilter}
                onChange={(e) => {
                  setHoldFilter(e.target.value as 'all' | 'held' | 'clear');
                  setOrdersPage(1);
                }}
                options={[
                  { value: 'all', label: 'Any Hold State' },
                  { value: 'held', label: 'Holding Machine' },
                  { value: 'clear', label: 'No Hold' },
                ]}
              />
            </div>

            <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3">
              <Input
                name="orderDueDateFilter"
                type="date"
                label="Filter Due/Nominal Date (Page)"
                value={dueDateFilter}
                onChange={(e) => setDueDateFilter(e.target.value)}
              />
            </div>
          </Card>

          {ordersQuery.isLoading ? (
            <LoadingState label="Loading maintenance orders..." />
          ) : ordersQuery.isError ? (
            <ErrorState
              title="Unable to load maintenance orders"
              message={getSafeMachineErrorMessage(ordersQuery.error)}
              onRetry={() => void ordersQuery.refetch()}
            />
          ) : orders.length === 0 ? (
            <EmptyState
              title="No matching maintenance orders"
              description="Adjust your search or status filters, or report a new corrective breakdown."
            />
          ) : (
            <Table
              columns={orderColumns}
              data={orders}
              rowKey={(row) => row.id}
              pagination={ordersQuery.data?.meta}
              onPageChange={setOrdersPage}
            />
          )}
        </div>
      )}

      {activeTab === 'plans' && (
        <div className="space-y-4">
          <Card title="Filter Preventive Maintenance Plans">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="sm:col-span-2">
                <Input
                  name="planSearch"
                  label="Search"
                  placeholder="Plan code, plan name, machine..."
                  value={planSearch}
                  onChange={(e) => {
                    setPlanSearch(e.target.value);
                    setPlansPage(1);
                  }}
                />
              </div>
              <Select
                name="planActive"
                label="Plan State"
                value={planActiveFilter}
                onChange={(e) => {
                  setPlanActiveFilter(e.target.value as 'all' | 'active' | 'inactive');
                  setPlansPage(1);
                }}
                options={[
                  { value: 'all', label: 'All Plans' },
                  { value: 'active', label: 'Active Only' },
                  { value: 'inactive', label: 'Inactive Only' },
                ]}
              />
            </div>
          </Card>

          {plansQuery.isLoading ? (
            <LoadingState label="Loading PM plans..." />
          ) : plansQuery.isError ? (
            <ErrorState
              title="Unable to load PM plans"
              message={getSafeMachineErrorMessage(plansQuery.error)}
              onRetry={() => void plansQuery.refetch()}
            />
          ) : plans.length === 0 ? (
            <EmptyState
              title="No PM plans found"
              description="Create a fixed-calendar Preventive Maintenance plan for a machine to begin automated scheduling."
            />
          ) : (
            <Table
              columns={planColumns}
              data={plans}
              rowKey={(row) => row.id}
              pagination={plansQuery.data?.meta}
              onPageChange={setPlansPage}
            />
          )}
        </div>
      )}

      <CreateBreakdownModal
        open={breakdownModalOpen}
        onClose={() => {
          setModalError(null);
          setBreakdownModalOpen(false);
        }}
        machines={allMachines}
        defaultMachineId={machineIdFilter || undefined}
        isPending={createCorrectiveOrder.isPending}
        errorMessage={modalError}
        onSubmit={handleBreakdownSubmit}
      />

      <MaintenancePlanFormModal
        open={createPlanModalOpen}
        onClose={() => {
          setModalError(null);
          setCreatePlanModalOpen(false);
        }}
        mode="create"
        machines={allMachines}
        initialMachineId={machineIdFilter || undefined}
        isPending={createPlan.isPending}
        errorMessage={modalError}
        onCreate={handleCreatePlanSubmit}
      />

      <GenerateSchedulesModal
        open={generateModalOpen}
        onClose={() => {
          setModalError(null);
          setGenerateModalOpen(false);
        }}
        isPending={generateSchedules.isPending}
        errorMessage={modalError}
        lastResult={lastGenResult}
        onSubmit={handleGenerateSubmit}
      />
    </div>
  );
}
