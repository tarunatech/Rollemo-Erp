import { ArrowLeft, Clock, Moon, RefreshCw, ShieldAlert, Sun } from 'lucide-react';
import { Link, useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Table, type TableColumn } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import {
  useShiftAssignmentsListQuery,
  useShiftDetailQuery,
  useShiftRevisionsQuery,
} from '../hooks/usePeople';
import type { EmployeeShiftAssignment, ShiftBreakInterval, ShiftRevision } from '../types/people.types';

export function ShiftDetailPage() {
  const { shiftId = '' } = useParams<{ shiftId: string }>();
  const user = useAuthStore((s) => s.user);
  const canRead = hasPermission(user, 'people.shifts.read');
  const canReadAssignments = hasPermission(user, 'people.shift_assignments.read');

  const detailQuery = useShiftDetailQuery(shiftId, { enabled: canRead });
  const revisionsQuery = useShiftRevisionsQuery(shiftId, { enabled: canRead });
  const rosterQuery = useShiftAssignmentsListQuery(
    { shiftDefinitionId: shiftId, status: 'ACTIVE', limit: 25 },
    { enabled: canRead && canReadAssignments && Boolean(shiftId) },
  );

  if (!canRead) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader title="Shift Workspace" breadcrumbs={[{ label: 'People', to: ROUTES.PEOPLE }]} />
        <PeopleWorkspaceNav />
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600" />
            <span>
              Viewing shift workspace requires <code>people.shifts.read</code> permission.
            </span>
          </div>
        </Card>
      </div>
    );
  }

  if (detailQuery.isLoading) return <LoadingState label="Loading shift workspace..." />;
  if (detailQuery.isError || !detailQuery.data) {
    return (
      <ErrorState
        title="Unable to load shift definition"
        message={detailQuery.error instanceof Error ? detailQuery.error.message : 'Shift not found.'}
        onRetry={() => void detailQuery.refetch()}
      />
    );
  }

  const shift = detailQuery.data;
  const rev = shift.currentRevision;

  const breakCols: TableColumn<ShiftBreakInterval>[] = [
    { key: 'order', header: '#', render: (b) => b.displayOrder },
    { key: 'name', header: 'Break Name', render: (b) => <span className="font-medium">{b.breakName}</span> },
    { key: 'window', header: 'Window', render: (b) => `${b.startTime} – ${b.endTime}` },
    { key: 'duration', header: 'Duration', render: (b) => `${b.durationMinutes} min` },
    {
      key: 'paid',
      header: 'Pay Type',
      render: (b) => (
        <Badge tone={b.isPaid ? 'success' : 'neutral'}>{b.isPaid ? 'Paid' : 'Unpaid'}</Badge>
      ),
    },
  ];

  const revCols: TableColumn<ShiftRevision>[] = [
    { key: 'rev', header: 'Rev', render: (r) => `R${r.revisionNumber}` },
    {
      key: 'status',
      header: 'Status',
      render: (r) => (
        <Badge tone={r.status === 'ACTIVE' ? 'success' : 'neutral'}>{r.status}</Badge>
      ),
    },
    { key: 'time', header: 'Timing', render: (r) => `${r.startTime} – ${r.endTime} (${r.timezone})` },
    {
      key: 'effective',
      header: 'Effective Window',
      render: (r) => `${r.effectiveFrom} -> ${r.effectiveTo ?? 'Open'}`,
    },
    {
      key: 'net',
      header: 'Net / Gross',
      render: (r) => `${r.netWorkingMinutes}m / ${r.grossDurationMinutes}m (${r.breaks.length} breaks)`,
    },
    { key: 'reason', header: 'Reason', render: (r) => r.changeReason || '—' },
  ];

  const rosterCols: TableColumn<EmployeeShiftAssignment>[] = [
    {
      key: 'emp',
      header: 'Employee',
      render: (a) => (
        <span>
          <strong className="font-mono">{a.employee.employeeCode}</strong> — {a.employee.firstName}{' '}
          {a.employee.lastName}
        </span>
      ),
    },
    { key: 'dept', header: 'Department', render: (a) => a.employee.department || '—' },
    {
      key: 'window',
      header: 'Effective Dates',
      render: (a) => `${a.effectiveFrom} -> ${a.effectiveTo ?? 'Open'}`,
    },
    { key: 'cal', header: 'Calendar', render: (a) => a.calendar.calendarCode },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title={`${shift.shiftCode} — ${shift.shiftName}`}
        description={shift.description || 'Operational shift definition and immutable revision history.'}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People', to: ROUTES.PEOPLE },
          { label: 'Shifts', to: ROUTES.PEOPLE_SHIFTS },
          { label: shift.shiftCode },
        ]}
        actions={
          <div className="flex gap-2">
            <Link to={ROUTES.PEOPLE_SHIFTS}>
              <Button size="sm" variant="outline" leftIcon={<ArrowLeft className="h-3.5 w-3.5" />}>
                Back to Shifts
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
          </div>
        }
      />

      <PeopleWorkspaceNav />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        <Card className="space-y-3">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-[#1E1F22]">Current Revision</h2>
            <Badge tone={shift.isActive ? 'success' : 'neutral'}>
              {shift.isActive ? 'ACTIVE' : 'INACTIVE'}
            </Badge>
          </div>
          {rev ? (
            <dl className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <dt className="text-[#5C5F66]">Timing</dt>
                <dd className="mt-0.5 flex items-center gap-1 font-semibold text-[#1E1F22]">
                  {rev.isOvernight ? <Moon className="h-3.5 w-3.5 text-indigo-600" /> : <Sun className="h-3.5 w-3.5 text-amber-600" />}
                  {rev.startTime} – {rev.endTime}
                </dd>
              </div>
              <div>
                <dt className="text-[#5C5F66]">Anchor / TZ</dt>
                <dd className="mt-0.5 font-medium text-[#1E1F22]">
                  {rev.productionDateAnchor} ({rev.timezone})
                </dd>
              </div>
              <div>
                <dt className="text-[#5C5F66]">Gross / Net</dt>
                <dd className="mt-0.5 font-semibold text-[#1E1F22]">
                  {rev.grossDurationMinutes}m / {rev.netWorkingMinutes}m
                </dd>
              </div>
              <div>
                <dt className="text-[#5C5F66]">Breaks</dt>
                <dd className="mt-0.5 text-[#1E1F22]">
                  Paid {rev.paidBreakMinutes}m / Unpaid {rev.unpaidBreakMinutes}m
                </dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-[#5C5F66]">No active revision configured.</p>
          )}
        </Card>

        <Card className="lg:col-span-2">
          <div className="mb-3 flex items-center gap-2">
            <Clock className="h-4 w-4 text-[#5C5F66]" />
            <h2 className="text-sm font-semibold text-[#1E1F22]">
              Current Ordered Break Schedule ({rev?.breaks.length ?? 0})
            </h2>
          </div>
          {rev && rev.breaks.length > 0 ? (
            <Table columns={breakCols} data={rev.breaks} rowKey={(b) => b.id} />
          ) : (
            <p className="text-xs text-[#5C5F66]">No break intervals defined on the current revision.</p>
          )}
        </Card>
      </div>

      <Card>
        <h2 className="mb-3 text-sm font-semibold text-[#1E1F22]">
          Immutable Revision History ({revisionsQuery.data?.length ?? 0})
        </h2>
        <Table
          columns={revCols}
          data={revisionsQuery.data ?? []}
          rowKey={(r) => r.id}
        />
      </Card>

      {canReadAssignments && (
        <Card>
          <h2 className="mb-3 text-sm font-semibold text-[#1E1F22]">
            Active Assigned Employees ({rosterQuery.data?.meta.total ?? 0})
          </h2>
          {rosterQuery.data && rosterQuery.data.data.length > 0 ? (
            <Table columns={rosterCols} data={rosterQuery.data.data} rowKey={(a) => a.id} />
          ) : (
            <p className="text-xs text-[#5C5F66]">No employees currently assigned to this shift.</p>
          )}
        </Card>
      )}
    </div>
  );
}
