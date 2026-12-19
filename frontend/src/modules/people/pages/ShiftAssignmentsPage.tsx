import { CalendarCheck2, Plus, RefreshCw, ShieldAlert, Users } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasAnyPermission, hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { OperationalEmployeeSelector } from '../components/OperationalEmployeeSelector';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import {
  useMyShiftAssignmentsQuery,
  useOperationalEmployeesListQuery,
  useShiftAssignmentMutations,
  useShiftAssignmentResolveQuery,
  useShiftAssignmentsListQuery,
  useShiftCalendarsListQuery,
  useShiftsListQuery,
} from '../hooks/usePeople';
import { shiftAssignmentFormSchema } from '../schemas/people.schema';
import {
  EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES,
  type EmployeeShiftAssignment,
  type EmployeeShiftAssignmentStatus,
} from '../types/people.types';

export function ShiftAssignmentsPage() {
  const user = useAuthStore((s) => s.user);
  const canReadAll = hasPermission(user, 'people.shift_assignments.read');
  const canReadSelf = hasAnyPermission(user, [
    'people.shift_assignments.read',
    'people.shift_assignments.read_self',
  ]);
  const canManage = hasPermission(user, 'people.shift_assignments.manage');
  const canReadOpsEmployees = hasPermission(user, 'people.operational_directory.read');

  const [searchInput, setSearchInput] = useState('');
  const debouncedSearch = useDebounce(searchInput, 250);
  const [statusFilter, setStatusFilter] = useState<EmployeeShiftAssignmentStatus | ''>('');
  const [asOfDateFilter, setAsOfDateFilter] = useState('');

  const allQuery = useShiftAssignmentsListQuery(
    {
      limit: 30,
      search: debouncedSearch || undefined,
      status: statusFilter || undefined,
      asOfDate: asOfDateFilter || undefined,
    },
    { enabled: canReadAll },
  );
  const myQuery = useMyShiftAssignmentsQuery({}, { enabled: !canReadAll && canReadSelf });

  const shiftsQuery = useShiftsListQuery(
    { isActive: true, limit: 100 },
    { enabled: canManage },
  );
  const calendarsQuery = useShiftCalendarsListQuery(
    { isActive: true, limit: 50 },
    { enabled: canManage },
  );
  const opsEmpsQuery = useOperationalEmployeesListQuery(
    { limit: 100 },
    { enabled: canManage && canReadOpsEmployees },
  );

  const muts = useShiftAssignmentMutations();

  // Single assign modal state
  const [assignOpen, setAssignOpen] = useState(false);
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [shiftId, setShiftId] = useState('');
  const [calId, setCalId] = useState('');
  const [effFrom, setEffFrom] = useState(new Date().toISOString().slice(0, 10));
  const [effTo, setEffTo] = useState('');
  const [assignReason, setAssignReason] = useState('');
  const [assignErr, setAssignErr] = useState<string | null>(null);

  // Bulk assign modal state
  const [bulkOpen, setBulkOpen] = useState(false);
  const [bulkEmpIds, setBulkEmpIds] = useState<string[]>([]);
  const [bulkShiftId, setBulkShiftId] = useState('');
  const [bulkFrom, setBulkFrom] = useState(new Date().toISOString().slice(0, 10));
  const [bulkTo, setBulkTo] = useState('');
  const [bulkReason, setBulkReason] = useState('');
  const [bulkErr, setBulkErr] = useState<string | null>(null);

  // Supersede modal state
  const [superseding, setSuperseding] = useState<EmployeeShiftAssignment | null>(null);
  const [supShiftId, setSupShiftId] = useState('');
  const [supFrom, setSupFrom] = useState(new Date().toISOString().slice(0, 10));
  const [supReason, setSupReason] = useState('');
  const [supErr, setSupErr] = useState<string | null>(null);

  const [actionErr, setActionErr] = useState<string | null>(null);

  // Resolution preview
  const [previewEmpId, setPreviewEmpId] = useState('');
  const [previewDate, setPreviewDate] = useState(new Date().toISOString().slice(0, 10));

  const effectivePreviewEmpId =
    previewEmpId || (canReadAll ? allQuery.data?.data?.[0]?.employeeId ?? '' : '');
  const resolveQuery = useShiftAssignmentResolveQuery(
    canReadAll
      ? { employeeId: effectivePreviewEmpId, date: previewDate }
      : { date: previewDate, selfOnly: true },
    { enabled: canReadSelf && (canReadAll ? Boolean(effectivePreviewEmpId) : true) },
  );

  if (!canReadSelf) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader title="Employee Shift Assignments" breadcrumbs={[{ label: 'People', to: ROUTES.PEOPLE }]} />
        <PeopleWorkspaceNav />

      {actionErr && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {actionErr}
        </div>
      )}
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600" />
            <span>
              Viewing shift assignments requires <code>people.shift_assignments.read</code> permission.
            </span>
          </div>
        </Card>
      </div>
    );
  }

  const handleAssignSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = shiftAssignmentFormSchema.safeParse({
      employeeId: selectedEmpId,
      shiftDefinitionId: shiftId,
      calendarId: calId,
      effectiveFrom: effFrom,
      effectiveTo: effTo,
      assignmentReason: assignReason,
    });
    if (!parsed.success) {
      setAssignErr(parsed.error.issues[0]?.message ?? 'Invalid shift assignment fields.');
      return;
    }
    setAssignErr(null);
    try {
      await muts.createAssignment.mutateAsync({
        employeeId: parsed.data.employeeId,
        shiftDefinitionId: parsed.data.shiftDefinitionId,
        calendarId: parsed.data.calendarId || undefined,
        effectiveFrom: parsed.data.effectiveFrom,
        effectiveTo: parsed.data.effectiveTo || null,
        assignmentReason: parsed.data.assignmentReason,
      });
      setAssignOpen(false);
    } catch (err) {
      setAssignErr(err instanceof Error ? err.message : 'Failed creating shift assignment.');
    }
  };

  const handleBulkSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (bulkEmpIds.length === 0 || !bulkShiftId || bulkReason.trim().length < 3) {
      setBulkErr('Select at least one employee, an active shift, and a reason (>= 3 chars).');
      return;
    }
    setBulkErr(null);
    try {
      await muts.bulkAssign.mutateAsync({
        employeeIds: bulkEmpIds,
        shiftDefinitionId: bulkShiftId,
        effectiveFrom: bulkFrom,
        effectiveTo: bulkTo || null,
        assignmentReason: bulkReason.trim(),
      });
      setBulkOpen(false);
    } catch (err) {
      setBulkErr(err instanceof Error ? err.message : 'Bulk assignment failed.');
    }
  };

  const handleSupersedeSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!superseding) return;
    if (!supShiftId || supReason.trim().length < 3) {
      setSupErr('Select target shift and enter a reason (>= 3 chars).');
      return;
    }
    setSupErr(null);
    try {
      await muts.supersedeAssignment.mutateAsync({
        assignmentId: superseding.id,
        payload: {
          shiftDefinitionId: supShiftId,
          effectiveFrom: supFrom,
          reason: supReason.trim(),
        },
      });
      setSuperseding(null);
    } catch (err) {
      setSupErr(err instanceof Error ? err.message : 'Failed superseding assignment.');
    }
  };

  const assignments = canReadAll
    ? (allQuery.data?.data ?? [])
    : (myQuery.data?.data.items ?? []);

  const columns: TableColumn<EmployeeShiftAssignment>[] = [
    {
      key: 'employee',
      header: 'Employee',
      render: (a) => (
        <div>
          <p className="font-mono text-xs font-bold text-[#1E1F22]">
            {a.employee.employeeCode} — {a.employee.firstName} {a.employee.lastName}
          </p>
          <p className="text-[11px] text-[#5C5F66]">{a.employee.department || '—'}</p>
        </div>
      ),
    },
    {
      key: 'shift',
      header: 'Shift & Calendar',
      render: (a) => (
        <div className="text-xs">
          <Link
            to={ROUTES.peopleShiftDetail(a.shiftDefinitionId)}
            className="font-semibold text-[#1E1F22] hover:text-[#B8860B] hover:underline"
          >
            {a.shift.shiftCode} — {a.shift.shiftName}
          </Link>
          <p className="text-[11px] text-[#5C5F66]">Calendar: {a.calendar.calendarCode}</p>
        </div>
      ),
    },
    {
      key: 'dates',
      header: 'Effective Dates',
      render: (a) => (
        <span className="font-mono text-xs">
          {a.effectiveFrom} → {a.effectiveTo ?? 'Open'}
        </span>
      ),
    },
    {
      key: 'status',
      header: 'Status',
      render: (a) => (
        <Badge tone={a.status === 'ACTIVE' ? 'success' : a.status === 'CLOSED' ? 'neutral' : 'danger'}>
          {a.status}
        </Badge>
      ),
    },
    { key: 'reason', header: 'Reason', render: (a) => <span className="text-xs">{a.assignmentReason}</span> },
    {
      key: 'actions',
      header: 'Actions',
      render: (a) =>
        canManage && a.status === 'ACTIVE' ? (
          <div className="flex flex-wrap gap-1.5">
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setSupErr(null);
                setSupShiftId(a.shiftDefinitionId);
                setSupReason('');
                setSuperseding(a);
              }}
            >
              Supersede
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActionErr(null);
                void muts.closeAssignment
                  .mutateAsync({
                    assignmentId: a.id,
                    effectiveTo: new Date().toISOString().slice(0, 10),
                    reason: 'Closed assignment period',
                  })
                  .catch((err) =>
                    setActionErr(
                      err instanceof Error ? err.message : 'Failed closing shift assignment.',
                    ),
                  );
              }}
            >
              Close
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setActionErr(null);
                void muts.cancelAssignment
                  .mutateAsync({
                    assignmentId: a.id,
                    reason: 'Cancelled before effective deployment',
                  })
                  .catch((err) =>
                    setActionErr(
                      err instanceof Error ? err.message : 'Failed cancelling shift assignment.',
                    ),
                  );
              }}
            >
              Cancel
            </Button>
          </div>
        ) : null,
    },
  ];

  const activeShifts = shiftsQuery.data?.data ?? [];
  const activeCalendars = calendarsQuery.data?.data ?? [];
  const opsEmployees = opsEmpsQuery.data?.data ?? [];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Employee Shift Assignments"
        description="Effective-dated employee shift assignments connected to plant calendars with overlap prevention and historical date resolution."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People', to: ROUTES.PEOPLE },
          { label: 'Shift Assignments' },
        ]}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void (canReadAll ? allQuery.refetch() : myQuery.refetch())}
            >
              Refresh
            </Button>
            {canManage && (
              <>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<Users className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setBulkErr(null);
                    setBulkOpen(true);
                  }}
                >
                  Bulk Assign
                </Button>
                <Button
                  size="sm"
                  variant="primary"
                  leftIcon={<Plus className="h-3.5 w-3.5" />}
                  onClick={() => {
                    setAssignErr(null);
                    setAssignOpen(true);
                  }}
                >
                  Assign Shift
                </Button>
              </>
            )}
          </div>
        }
      />

      <PeopleWorkspaceNav />

      {actionErr && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {actionErr}
        </div>
      )}

      {canReadAll && (
        <Card className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Input
            label="Search Employee or Shift"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Code, name, or shift..."
          />
          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value as EmployeeShiftAssignmentStatus | '')}
            options={[
              { value: '', label: 'All Statuses' },
              ...EMPLOYEE_SHIFT_ASSIGNMENT_STATUSES.map((s) => ({ value: s, label: s })),
            ]}
          />
          <Input
            label="Effective As-Of Date"
            type="date"
            value={asOfDateFilter}
            onChange={(e) => setAsOfDateFilter(e.target.value)}
          />
        </Card>
      )}

      <Card>
        {(canReadAll ? allQuery.isLoading : myQuery.isLoading) ? (
          <LoadingState label="Loading shift assignments..." />
        ) : (canReadAll ? allQuery.isError : myQuery.isError) ? (
          <ErrorState
            title="Unable to load shift assignments"
            message="Failed retrieving shift assignments."
            onRetry={() => void (canReadAll ? allQuery.refetch() : myQuery.refetch())}
          />
        ) : assignments.length === 0 ? (
          <EmptyState
            title="No shift assignments found"
            description="Assign active employees to scheduled shifts with effective dates and mandatory reason codes."
          />
        ) : (
          <Table columns={columns} data={assignments} rowKey={(a) => a.id} />
        )}
      </Card>

      <Card className="space-y-3">
        <div className="flex items-center gap-2">
          <CalendarCheck2 className="h-4 w-4 text-[#5C5F66]" />
          <h2 className="text-sm font-semibold text-[#1E1F22]">
            Production-Date Assignment &amp; Calendar Resolution
          </h2>
        </div>
        <div className="grid grid-cols-1 items-end gap-3 sm:grid-cols-3">
          {canReadAll && (
            <Select
              label="Employee"
              value={effectivePreviewEmpId}
              onChange={(e) => setPreviewEmpId(e.target.value)}
              options={[
                { value: '', label: 'Select employee...' },
                ...Array.from(
                  new Map(
                    assignments.map((a) => [a.employeeId, a.employee] as const),
                  ).values(),
                ).map((emp) => ({
                  value: emp.id,
                  label: `${emp.employeeCode} — ${emp.firstName} ${emp.lastName}`,
                })),
              ]}
            />
          )}
          <Input
            label="Production Date"
            type="date"
            value={previewDate}
            onChange={(e) => setPreviewDate(e.target.value)}
          />
        </div>
        {resolveQuery.data?.days?.[0] && (
          <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
            {(() => {
              const d = resolveQuery.data.days[0]!;
              return (
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-mono font-bold text-[#1E1F22]">{d.productionDate}</span>
                    <Badge tone={d.isWorking ? 'success' : 'warning'}>{d.assignmentStatus}</Badge>
                    <Badge tone="neutral">{d.winningCalendarRule}</Badge>
                    {d.shiftDefinition && (
                      <span className="font-semibold">
                        Shift: {d.shiftDefinition.shiftCode} ({d.shiftDefinition.shiftName})
                      </span>
                    )}
                  </div>
                  <p className="text-[#5C5F66]">{d.explanation}</p>
                  {d.startsAtUtc && d.endsAtUtc && (
                    <p className="font-mono text-[11px] text-[#1E1F22]">
                      UTC Window: {d.startsAtUtc} → {d.endsAtUtc} (Local End: {d.endLocalDate})
                    </p>
                  )}
                </div>
              );
            })()}
          </div>
        )}
      </Card>

      <Modal open={assignOpen} onClose={() => setAssignOpen(false)} title="Assign Employee to Shift">
        <form onSubmit={handleAssignSubmit} className="space-y-4">
          <OperationalEmployeeSelector
            enabled={assignOpen && canReadOpsEmployees}
            selectedEmployeeId={selectedEmpId}
            onSelect={(emp) => setSelectedEmpId(emp.id)}
          />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="Active Shift *"
              value={shiftId}
              onChange={(e) => setShiftId(e.target.value)}
              options={[
                { value: '', label: 'Select scheduled shift...' },
                ...activeShifts.map((s) => ({ value: s.id, label: `${s.shiftCode} — ${s.shiftName}` })),
              ]}
            />
            <Select
              label="Calendar (Default if omitted)"
              value={calId}
              onChange={(e) => setCalId(e.target.value)}
              options={[
                { value: '', label: 'Active Default Calendar' },
                ...activeCalendars.map((c) => ({ value: c.id, label: `${c.calendarCode} — ${c.calendarName}` })),
              ]}
            />
            <Input label="Effective From *" type="date" value={effFrom} onChange={(e) => setEffFrom(e.target.value)} />
            <Input label="Effective To (Optional)" type="date" value={effTo} onChange={(e) => setEffTo(e.target.value)} />
          </div>
          <Input label="Mandatory Assignment Reason *" value={assignReason} onChange={(e) => setAssignReason(e.target.value)} placeholder="Line rotation or primary shift staffing..." />
          {assignErr && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {assignErr}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setAssignOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.createAssignment.isPending}>
              Create Assignment
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={bulkOpen} onClose={() => setBulkOpen(false)} title="Bulk Assign Shift to Employees">
        <form onSubmit={handleBulkSubmit} className="space-y-4">
          <div className="max-h-44 space-y-1.5 overflow-y-auto rounded border border-[#E5E2DA] p-2.5 text-xs">
            {opsEmployees.map((emp) => (
              <label key={emp.id} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={bulkEmpIds.includes(emp.id)}
                  onChange={(e) =>
                    setBulkEmpIds((prev) =>
                      e.target.checked ? [...prev, emp.id] : prev.filter((id) => id !== emp.id),
                    )
                  }
                />
                <span className="font-mono font-semibold">{emp.employeeCode}</span>
                <span>
                  {emp.firstName} {emp.lastName}
                </span>
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Select
              label="Shift *"
              value={bulkShiftId}
              onChange={(e) => setBulkShiftId(e.target.value)}
              options={[
                { value: '', label: 'Select shift...' },
                ...activeShifts.map((s) => ({ value: s.id, label: s.shiftCode })),
              ]}
            />
            <Input label="Effective From *" type="date" value={bulkFrom} onChange={(e) => setBulkFrom(e.target.value)} />
            <Input label="Effective To (Optional)" type="date" value={bulkTo} onChange={(e) => setBulkTo(e.target.value)} />
          </div>
          <Input label="Mandatory Batch Reason *" value={bulkReason} onChange={(e) => setBulkReason(e.target.value)} placeholder="Monthly shift roster allocation..." />
          {bulkErr && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {bulkErr}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setBulkOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.bulkAssign.isPending}>
              Assign Batch ({bulkEmpIds.length})
            </Button>
          </div>
        </form>
      </Modal>

      <Modal open={Boolean(superseding)} onClose={() => setSuperseding(null)} title="Supersede Shift Assignment">
        <form onSubmit={handleSupersedeSubmit} className="space-y-4">
          <p className="text-xs text-[#5C5F66]">
            Closes the prior assignment before the new effective date without deleting history.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Select
              label="New Shift *"
              value={supShiftId}
              onChange={(e) => setSupShiftId(e.target.value)}
              options={activeShifts.map((s) => ({ value: s.id, label: `${s.shiftCode} — ${s.shiftName}` }))}
            />
            <Input label="New Effective From *" type="date" value={supFrom} onChange={(e) => setSupFrom(e.target.value)} />
          </div>
          <Input label="Mandatory Rotation Reason *" value={supReason} onChange={(e) => setSupReason(e.target.value)} placeholder="Shift transfer approval..." />
          {supErr && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {supErr}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setSuperseding(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.supersedeAssignment.isPending}>
              Confirm Supersede
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
