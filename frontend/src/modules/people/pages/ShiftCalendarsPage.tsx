import { Plus, Power, RefreshCw, ShieldAlert, XCircle } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select, Table, type TableColumn } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import {
  useShiftCalendarDetailQuery,
  useShiftCalendarMutations,
  useShiftCalendarResolveQuery,
  useShiftCalendarsListQuery,
  useShiftsListQuery,
} from '../hooks/usePeople';
import { calendarFormSchema } from '../schemas/people.schema';
import {
  SHIFT_CALENDAR_EXCEPTION_TYPES,
  SHIFT_HOLIDAY_TYPES,
  type ShiftCalendarException,
  type ShiftCalendarExceptionType,
  type ShiftCalendarHoliday,
  type ShiftCalendarSchedule,
  type ShiftHolidayType,
  type WeeklyOffRule,
} from '../types/people.types';

const WEEKDAY_NAMES: Record<number, string> = {
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
  7: 'Sunday',
};

type CalendarTab = 'weekly-offs' | 'schedules' | 'holidays' | 'exceptions' | 'resolver';

export function ShiftCalendarsPage() {
  const user = useAuthStore((s) => s.user);
  const canRead = hasPermission(user, 'people.shift_calendars.read');
  const canManage = hasPermission(user, 'people.shift_calendars.manage');
  const canReadShifts = hasPermission(user, 'people.shifts.read');

  const calendarsQuery = useShiftCalendarsListQuery({ limit: 50 }, { enabled: canRead });
  const shiftsQuery = useShiftsListQuery({ limit: 100, isActive: true }, { enabled: canRead && canReadShifts });

  const calendars = calendarsQuery.data?.data ?? [];
  const [selectedId, setSelectedId] = useState<string>('');
  const effectiveCalendarId = selectedId || calendars[0]?.id || '';

  const detailQuery = useShiftCalendarDetailQuery(effectiveCalendarId, {
    enabled: canRead && Boolean(effectiveCalendarId),
  });

  const [tab, setTab] = useState<CalendarTab>('weekly-offs');
  const [createOpen, setCreateOpen] = useState(false);
  const [calCode, setCalCode] = useState('');
  const [calName, setCalName] = useState('');
  const [calDefault, setCalDefault] = useState(true);
  const [calTz, setCalTz] = useState('Asia/Kolkata');
  const [calFrom, setCalFrom] = useState(new Date().toISOString().slice(0, 10));
  const [calTo, setCalTo] = useState('');
  const [calErr, setCalErr] = useState<string | null>(null);

  // Sub-modals & forms
  const [woWeekday, setWoWeekday] = useState('7');
  const [woFrom, setWoFrom] = useState(new Date().toISOString().slice(0, 10));
  const [woReason, setWoReason] = useState('');

  const [schedShiftId, setSchedShiftId] = useState('');
  const [schedFrom, setSchedFrom] = useState(new Date().toISOString().slice(0, 10));
  const [schedWeekday, setSchedWeekday] = useState('');
  const [schedReason, setSchedReason] = useState('');

  const [holDate, setHolDate] = useState('');
  const [holName, setHolName] = useState('');
  const [holType, setHolType] = useState<ShiftHolidayType>('PUBLIC_HOLIDAY');

  const [excDate, setExcDate] = useState('');
  const [excType, setExcType] = useState<ShiftCalendarExceptionType>('WORKING_DAY_OVERRIDE');
  const [excTargetShiftId, setExcTargetShiftId] = useState('');
  const [excSubShiftId, setExcSubShiftId] = useState('');
  const [excReason, setExcReason] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);

  // Resolution preview state
  const todayIso = new Date().toISOString().slice(0, 10);
  const [resMode, setResMode] = useState<'single' | 'range'>('single');
  const [resDate, setResDate] = useState(todayIso);
  const [resFrom, setResFrom] = useState(todayIso);
  const [resTo, setResTo] = useState(todayIso);
  const [resShiftId, setResShiftId] = useState('');

  const resolveQuery = useShiftCalendarResolveQuery(
    effectiveCalendarId,
    resMode === 'single'
      ? { date: resDate, shiftId: resShiftId || undefined }
      : { from: resFrom, to: resTo, shiftId: resShiftId || undefined },
    { enabled: canRead && tab === 'resolver' && Boolean(effectiveCalendarId) },
  );

  const muts = useShiftCalendarMutations(effectiveCalendarId);

  if (!canRead) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader title="Shift Calendars" breadcrumbs={[{ label: 'People', to: ROUTES.PEOPLE }]} />
        <PeopleWorkspaceNav />
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 text-amber-600" />
            <span>
              Viewing shift calendars requires <code>people.shift_calendars.read</code> permission.
            </span>
          </div>
        </Card>
      </div>
    );
  }

  const handleCreateCalendar = async (e: FormEvent) => {
    e.preventDefault();
    const parsed = calendarFormSchema.safeParse({
      calendarCode: calCode,
      calendarName: calName,
      isDefault: calDefault,
      timezone: calTz,
      effectiveFrom: calFrom,
      effectiveTo: calTo,
    });
    if (!parsed.success) {
      setCalErr(parsed.error.issues[0]?.message ?? 'Invalid calendar details.');
      return;
    }
    setCalErr(null);
    try {
      const created = await muts.createCalendar.mutateAsync({
        calendarCode: parsed.data.calendarCode,
        calendarName: parsed.data.calendarName,
        isDefault: parsed.data.isDefault,
        timezone: parsed.data.timezone,
        effectiveFrom: parsed.data.effectiveFrom,
        effectiveTo: parsed.data.effectiveTo || null,
      });
      setSelectedId(created.id);
      setCreateOpen(false);
    } catch (err) {
      setCalErr(err instanceof Error ? err.message : 'Failed creating calendar.');
    }
  };

  const detail = detailQuery.data;
  const activeShifts = shiftsQuery.data?.data ?? [];

  const woCols: TableColumn<WeeklyOffRule>[] = [
    { key: 'day', header: 'Weekday', render: (r) => WEEKDAY_NAMES[r.isoWeekday] ?? `Day ${r.isoWeekday}` },
    { key: 'scope', header: 'Scope', render: (r) => (r.shift ? `${r.shift.shiftCode}` : 'Calendar-wide') },
    { key: 'window', header: 'Effective', render: (r) => `${r.effectiveFrom} -> ${r.effectiveTo ?? 'Open'}` },
    { key: 'reason', header: 'Reason', render: (r) => r.reason },
    { key: 'status', header: 'Status', render: (r) => <Badge tone={r.isActive ? 'success' : 'neutral'}>{r.isActive ? 'ACTIVE' : 'CLOSED'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (r) =>
        canManage && r.isActive ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setActionError(null);
              void muts.closeWeeklyOff
                .mutateAsync({
                  calId: effectiveCalendarId,
                  ruleId: r.id,
                  payload: { effectiveTo: todayIso, reason: 'Closed from calendar workspace' },
                })
                .catch((err) =>
                  setActionError(
                    err instanceof Error ? err.message : 'Failed closing weekly-off rule.',
                  ),
                );
            }}
          >
            Close Today
          </Button>
        ) : null,
    },
  ];

  const schedCols: TableColumn<ShiftCalendarSchedule>[] = [
    { key: 'shift', header: 'Shift', render: (s) => s.shift ? `${s.shift.shiftCode} — ${s.shift.shiftName}` : s.shiftDefinitionId },
    { key: 'weekday', header: 'Weekday', render: (s) => s.isoWeekday ? WEEKDAY_NAMES[s.isoWeekday] : 'All Scheduled Days' },
    { key: 'window', header: 'Effective', render: (s) => `${s.effectiveFrom} -> ${s.effectiveTo ?? 'Open'}` },
    { key: 'reason', header: 'Reason', render: (s) => s.reason },
    { key: 'status', header: 'Status', render: (s) => <Badge tone={s.isActive ? 'success' : 'neutral'}>{s.isActive ? 'ACTIVE' : 'CLOSED'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (s) =>
        canManage && s.isActive ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setActionError(null);
              void muts.closeSchedule
                .mutateAsync({
                  calId: effectiveCalendarId,
                  scheduleId: s.id,
                  payload: { effectiveTo: todayIso, reason: 'Closed from calendar workspace' },
                })
                .catch((err) =>
                  setActionError(
                    err instanceof Error ? err.message : 'Failed closing shift schedule.',
                  ),
                );
            }}
          >
            Close Today
          </Button>
        ) : null,
    },
  ];

  const holCols: TableColumn<ShiftCalendarHoliday>[] = [
    { key: 'date', header: 'Date', render: (h) => <span className="font-mono text-xs">{h.holidayDate}</span> },
    { key: 'name', header: 'Holiday', render: (h) => <span className="font-medium">{h.holidayName}</span> },
    { key: 'type', header: 'Type', render: (h) => <Badge tone="info">{h.holidayType}</Badge> },
    { key: 'scope', header: 'Scope', render: (h) => (h.shift ? h.shift.shiftCode : 'Plant-wide') },
    { key: 'status', header: 'Status', render: (h) => <Badge tone={h.isActive ? 'warning' : 'neutral'}>{h.isActive ? 'ACTIVE' : 'CANCELLED'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (h) =>
        canManage && h.isActive ? (
          <Button
            size="sm"
            variant="outline"
            leftIcon={<XCircle className="h-3 w-3" />}
            onClick={() => {
              setActionError(null);
              void muts.cancelHoliday
                .mutateAsync({
                  calId: effectiveCalendarId,
                  holidayId: h.id,
                  reason: 'Cancelled from calendar workspace',
                })
                .catch((err) =>
                  setActionError(err instanceof Error ? err.message : 'Failed cancelling holiday.'),
                );
            }}
          >
            Cancel
          </Button>
        ) : null,
    },
  ];

  const excCols: TableColumn<ShiftCalendarException>[] = [
    { key: 'date', header: 'Date', render: (e) => <span className="font-mono text-xs">{e.exceptionDate}</span> },
    { key: 'type', header: 'Exception Type', render: (e) => <Badge tone="info">{e.exceptionType}</Badge> },
    {
      key: 'target',
      header: 'Target / Substitute',
      render: (e) =>
        e.targetShift
          ? `${e.targetShift.shiftCode}${e.substituteShift ? ` -> ${e.substituteShift.shiftCode}` : ''}`
          : 'Calendar-wide',
    },
    { key: 'reason', header: 'Reason', render: (e) => e.reason },
    { key: 'status', header: 'Status', render: (e) => <Badge tone={e.isActive ? 'success' : 'neutral'}>{e.isActive ? 'ACTIVE' : 'REVOKED'}</Badge> },
    {
      key: 'actions',
      header: 'Actions',
      render: (e) =>
        canManage && e.isActive ? (
          <Button
            size="sm"
            variant="outline"
            onClick={() => {
              setActionError(null);
              void muts.revokeException
                .mutateAsync({
                  calId: effectiveCalendarId,
                  exceptionId: e.id,
                  reason: 'Revoked from calendar workspace',
                })
                .catch((err) =>
                  setActionError(err instanceof Error ? err.message : 'Failed revoking exception.'),
                );
            }}
          >
            Revoke
          </Button>
        ) : null,
    },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Shift Calendars & Exception Resolution"
        description="Single-location plant calendar (Asia/Kolkata), weekly-off rules, scheduled shifts, explicit holidays, exceptions, and deterministic precedence resolution."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People', to: ROUTES.PEOPLE },
          { label: 'Shift Calendars' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void calendarsQuery.refetch()}
            >
              Refresh
            </Button>
            {canManage && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setCalErr(null);
                  setCreateOpen(true);
                }}
              >
                New Calendar
              </Button>
            )}
          </div>
        }
      />

      <PeopleWorkspaceNav />

      {calendarsQuery.isLoading ? (
        <LoadingState label="Loading shift calendars..." />
      ) : calendarsQuery.isError ? (
        <ErrorState
          title="Unable to load shift calendars"
          message={calendarsQuery.error instanceof Error ? calendarsQuery.error.message : 'Error loading calendars'}
          onRetry={() => void calendarsQuery.refetch()}
        />
      ) : calendars.length === 0 ? (
        <EmptyState
          title="No shift calendars created"
          description="Create your default plant calendar (Asia/Kolkata) to configure weekly offs, shift schedules, holidays, and exceptions."
        />
      ) : (
        <>
          <Card className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-3">
              <Select
                label="Active Workspace Calendar"
                value={effectiveCalendarId}
                onChange={(e) => setSelectedId(e.target.value)}
                options={calendars.map((c) => ({
                  value: c.id,
                  label: `${c.calendarCode} — ${c.calendarName}${c.isDefault ? ' (Default)' : ''} [${c.isActive ? 'ACTIVE' : 'INACTIVE'}]`,
                }))}
              />
              {detail && (
                <div className="flex flex-wrap items-center gap-2 pt-5 text-xs text-[#5C5F66]">
                  <Badge tone={detail.isActive ? 'success' : 'neutral'}>
                    {detail.isActive ? 'ACTIVE' : 'INACTIVE'}
                  </Badge>
                  <span>TZ: {detail.timezone}</span>
                  <span>Window: {detail.effectiveFrom} → {detail.effectiveTo ?? 'Open'}</span>
                </div>
              )}
            </div>
            {canManage && detail && (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Power className="h-3.5 w-3.5" />}
                onClick={() => {
                  setActionError(null);
                  void (detail.isActive
                    ? muts.deactivateCalendar.mutateAsync({
                        id: detail.id,
                        reason: 'Deactivated from calendar console',
                      })
                    : muts.activateCalendar.mutateAsync({ id: detail.id })
                  ).catch((err) =>
                    setActionError(
                      err instanceof Error ? err.message : 'Failed updating calendar state.',
                    ),
                  );
                }}
              >
                {detail.isActive ? 'Deactivate' : 'Activate'}
              </Button>
            )}
          </Card>

          <div className="flex flex-wrap gap-1.5 border-b border-[#E5E2DA] pb-2">
            {(
              [
                ['weekly-offs', `Weekly Offs (${detail?.weeklyOffRules.length ?? 0})`],
                ['schedules', `Shift Schedules (${detail?.shiftSchedules.length ?? 0})`],
                ['holidays', `Holidays (${detail?.holidays.length ?? 0})`],
                ['exceptions', `Exceptions (${detail?.exceptions.length ?? 0})`],
                ['resolver', 'Resolution Preview'],
              ] as Array<[CalendarTab, string]>
            ).map(([k, lbl]) => (
              <Button
                key={k}
                size="sm"
                variant={tab === k ? 'primary' : 'outline'}
                onClick={() => {
                  setActionError(null);
                  setTab(k);
                }}
              >
                {lbl}
              </Button>
            ))}
          </div>

          {actionError && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {actionError}
            </div>
          )}

          {detailQuery.isLoading ? (
            <LoadingState label="Loading calendar rules..." />
          ) : (
            detail && (
              <Card className="space-y-4">
                {tab === 'weekly-offs' && (
                  <>
                    {canManage && detail.isActive && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setActionError(null);
                          try {
                            await muts.createWeeklyOff.mutateAsync({
                              id: detail.id,
                              payload: {
                                isoWeekday: Number(woWeekday),
                                effectiveFrom: woFrom,
                                reason: woReason.trim() || 'Weekly off policy',
                              },
                            });
                            setWoReason('');
                          } catch (err) {
                            setActionError(err instanceof Error ? err.message : 'Failed adding weekly off');
                          }
                        }}
                        className="grid grid-cols-1 items-end gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 sm:grid-cols-4"
                      >
                        <Select
                          label="ISO Weekday"
                          value={woWeekday}
                          onChange={(e) => setWoWeekday(e.target.value)}
                          options={Object.entries(WEEKDAY_NAMES).map(([k, v]) => ({ value: k, label: v }))}
                        />
                        <Input label="Effective From" type="date" value={woFrom} onChange={(e) => setWoFrom(e.target.value)} />
                        <Input label="Reason *" value={woReason} onChange={(e) => setWoReason(e.target.value)} placeholder="Standard Sunday plant weekly off" />
                        <Button type="submit" size="sm" variant="primary" isLoading={muts.createWeeklyOff.isPending}>
                          Add Weekly Off
                        </Button>
                      </form>
                    )}
                    <Table columns={woCols} data={detail.weeklyOffRules} rowKey={(r) => r.id} />
                  </>
                )}

                {tab === 'schedules' && (
                  <>
                    {canManage && detail.isActive && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setActionError(null);
                          try {
                            await muts.createSchedule.mutateAsync({
                              id: detail.id,
                              payload: {
                                shiftDefinitionId: schedShiftId,
                                isoWeekday: schedWeekday ? Number(schedWeekday) : null,
                                effectiveFrom: schedFrom,
                                reason: schedReason.trim() || 'Operating shift schedule',
                              },
                            });
                            setSchedReason('');
                          } catch (err) {
                            setActionError(err instanceof Error ? err.message : 'Failed binding shift schedule');
                          }
                        }}
                        className="grid grid-cols-1 items-end gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 sm:grid-cols-5"
                      >
                        <Select
                          label="Active Shift *"
                          value={schedShiftId}
                          onChange={(e) => setSchedShiftId(e.target.value)}
                          options={[
                            { value: '', label: 'Select shift...' },
                            ...activeShifts.map((s) => ({
                              value: s.id,
                              label: `${s.shiftCode} — ${s.shiftName}`,
                            })),
                          ]}
                        />
                        <Select
                          label="Weekday (Optional)"
                          value={schedWeekday}
                          onChange={(e) => setSchedWeekday(e.target.value)}
                          options={[
                            { value: '', label: 'All Days' },
                            ...Object.entries(WEEKDAY_NAMES).map(([k, v]) => ({ value: k, label: v })),
                          ]}
                        />
                        <Input label="Effective From" type="date" value={schedFrom} onChange={(e) => setSchedFrom(e.target.value)} />
                        <Input label="Reason *" value={schedReason} onChange={(e) => setSchedReason(e.target.value)} placeholder="Standard operating shift" />
                        <Button type="submit" size="sm" variant="primary" isLoading={muts.createSchedule.isPending}>
                          Bind Shift
                        </Button>
                      </form>
                    )}
                    <Table columns={schedCols} data={detail.shiftSchedules} rowKey={(s) => s.id} />
                  </>
                )}

                {tab === 'holidays' && (
                  <>
                    {canManage && detail.isActive && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setActionError(null);
                          try {
                            await muts.createHoliday.mutateAsync({
                              id: detail.id,
                              payload: {
                                holidayDate: holDate,
                                holidayName: holName,
                                holidayType: holType,
                              },
                            });
                            setHolName('');
                          } catch (err) {
                            setActionError(err instanceof Error ? err.message : 'Failed adding holiday');
                          }
                        }}
                        className="grid grid-cols-1 items-end gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 sm:grid-cols-4"
                      >
                        <Input label="Holiday Date *" type="date" value={holDate} onChange={(e) => setHolDate(e.target.value)} />
                        <Input label="Holiday Name *" value={holName} onChange={(e) => setHolName(e.target.value)} placeholder="Republic Day" />
                        <Select
                          label="Type *"
                          value={holType}
                          onChange={(e) => setHolType(e.target.value as ShiftHolidayType)}
                          options={SHIFT_HOLIDAY_TYPES.map((t) => ({ value: t, label: t }))}
                        />
                        <Button type="submit" size="sm" variant="primary" isLoading={muts.createHoliday.isPending}>
                          Add Holiday
                        </Button>
                      </form>
                    )}
                    <Table columns={holCols} data={detail.holidays} rowKey={(h) => h.id} />
                  </>
                )}

                {tab === 'exceptions' && (
                  <>
                    {canManage && detail.isActive && (
                      <form
                        onSubmit={async (e) => {
                          e.preventDefault();
                          setActionError(null);
                          try {
                            await muts.createException.mutateAsync({
                              id: detail.id,
                              payload: {
                                exceptionDate: excDate,
                                exceptionType: excType,
                                targetShiftDefinitionId: excTargetShiftId || null,
                                substituteShiftDefinitionId: excType === 'SHIFT_SUBSTITUTION' ? (excSubShiftId || null) : null,
                                reason: excReason,
                              },
                            });
                            setExcReason('');
                          } catch (err) {
                            setActionError(err instanceof Error ? err.message : 'Failed creating exception');
                          }
                        }}
                        className="grid grid-cols-1 items-end gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 sm:grid-cols-6"
                      >
                        <Input label="Date *" type="date" value={excDate} onChange={(e) => setExcDate(e.target.value)} />
                        <Select
                          label="Exception Type *"
                          value={excType}
                          onChange={(e) => setExcType(e.target.value as ShiftCalendarExceptionType)}
                          options={SHIFT_CALENDAR_EXCEPTION_TYPES.map((t) => ({ value: t, label: t }))}
                        />
                        <Select
                          label="Target Shift"
                          value={excTargetShiftId}
                          onChange={(e) => setExcTargetShiftId(e.target.value)}
                          options={[
                            { value: '', label: 'Calendar-wide' },
                            ...activeShifts.map((s) => ({ value: s.id, label: s.shiftCode })),
                          ]}
                        />
                        {excType === 'SHIFT_SUBSTITUTION' && (
                          <Select
                            label="Substitute Shift *"
                            value={excSubShiftId}
                            onChange={(e) => setExcSubShiftId(e.target.value)}
                            options={[
                              { value: '', label: 'Select substitute...' },
                              ...activeShifts.map((s) => ({ value: s.id, label: s.shiftCode })),
                            ]}
                          />
                        )}
                        <Input label="Mandatory Reason *" value={excReason} onChange={(e) => setExcReason(e.target.value)} placeholder="Customer dispatch overtime..." />
                        <Button type="submit" size="sm" variant="primary" isLoading={muts.createException.isPending}>
                          Add Exception
                        </Button>
                      </form>
                    )}
                    <Table columns={excCols} data={detail.exceptions} rowKey={(e) => e.id} />
                  </>
                )}

                {tab === 'resolver' && (
                  <div className="space-y-4">
                    <div className="grid grid-cols-1 items-end gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 sm:grid-cols-5">
                      <Select
                        label="Mode"
                        value={resMode}
                        onChange={(e) => setResMode(e.target.value as 'single' | 'range')}
                        options={[
                          { value: 'single', label: 'Single Date' },
                          { value: 'range', label: 'Date Range (<= 62d)' },
                        ]}
                      />
                      {resMode === 'single' ? (
                        <Input label="Production Date" type="date" value={resDate} onChange={(e) => setResDate(e.target.value)} />
                      ) : (
                        <>
                          <Input label="From Date" type="date" value={resFrom} onChange={(e) => setResFrom(e.target.value)} />
                          <Input label="To Date" type="date" value={resTo} onChange={(e) => setResTo(e.target.value)} />
                        </>
                      )}
                      <Select
                        label="Filter Shift (Optional)"
                        value={resShiftId}
                        onChange={(e) => setResShiftId(e.target.value)}
                        options={[
                          { value: '', label: 'All Scheduled Shifts' },
                          ...activeShifts.map((s) => ({ value: s.id, label: `${s.shiftCode} — ${s.shiftName}` })),
                        ]}
                      />
                    </div>

                    {resolveQuery.isLoading ? (
                      <LoadingState label="Resolving calendar dates..." />
                    ) : resolveQuery.isError ? (
                      <ErrorState
                        title="Resolution failed"
                        message={resolveQuery.error instanceof Error ? resolveQuery.error.message : 'Unable to resolve'}
                        onRetry={() => void resolveQuery.refetch()}
                      />
                    ) : (
                      <div className="space-y-2">
                        {(resolveQuery.data?.days ?? []).map((day) => (
                          <div key={day.productionDate} className="rounded-md border border-[#E5E2DA] p-3 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <div className="flex items-center gap-2">
                                <span className="font-mono font-bold text-[#1E1F22]">{day.productionDate}</span>
                                <Badge tone={day.isWorking ? 'success' : day.calendarStatus === 'NON_WORKING' ? 'warning' : 'neutral'}>
                                  {day.calendarStatus}
                                </Badge>
                                <Badge tone="neutral">{day.winningRule}</Badge>
                              </div>
                              <span className="text-[#5C5F66]">{day.explanation}</span>
                            </div>
                            {day.shifts.length > 0 && (
                              <div className="mt-2 grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                                {day.shifts.map((s) => (
                                  <div key={s.shiftDefinitionId} className="flex items-center justify-between rounded bg-[#FAF9F5] px-2.5 py-1.5">
                                    <span>
                                      <strong>{s.originalShift?.shiftCode ?? s.shiftDefinitionId}</strong>
                                      {s.substituteShift ? ` -> ${s.substituteShift.shiftCode}` : ''}
                                      {s.resolvedWindow ? ` (${s.resolvedWindow.productionDate} -> ${s.resolvedWindow.endLocalDate})` : ''}
                                    </span>
                                    <Badge tone={s.isWorking ? 'success' : 'neutral'}>
                                      {s.isWorking ? 'WORKING' : s.calendarStatus}
                                    </Badge>
                                  </div>
                                ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </Card>
            )
          )}
        </>
      )}

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Create Shift Calendar">
        <form onSubmit={handleCreateCalendar} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Calendar Code *" value={calCode} onChange={(e) => setCalCode(e.target.value.toUpperCase())} placeholder="ROLLAMO-MAIN" />
            <Input label="Calendar Name *" value={calName} onChange={(e) => setCalName(e.target.value)} placeholder="Main Plant Calendar" />
            <Input label="IANA Timezone *" value={calTz} onChange={(e) => setCalTz(e.target.value)} />
            <Input label="Effective From *" type="date" value={calFrom} onChange={(e) => setCalFrom(e.target.value)} />
            <Input label="Effective To (Optional)" type="date" value={calTo} onChange={(e) => setCalTo(e.target.value)} />
            <label className="flex items-center gap-2 pt-5 text-xs font-medium text-[#1E1F22]">
              <input type="checkbox" checked={calDefault} onChange={(e) => setCalDefault(e.target.checked)} />
              Set as Active Default Plant Calendar
            </label>
          </div>
          {calErr && (
            <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
              {calErr}
            </div>
          )}
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setCreateOpen(false)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="primary" isLoading={muts.createCalendar.isPending}>
              Create Calendar
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
