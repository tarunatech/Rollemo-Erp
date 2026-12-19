import { Edit2, Moon, Plus, Power, RefreshCw, Search, ShieldAlert, Sun, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select, Table, type TableColumn } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { PeopleWorkspaceNav } from '../components/PeopleWorkspaceNav';
import { useShiftMutations, useShiftsListQuery } from '../hooks/usePeople';
import { shiftFormSchema } from '../schemas/people.schema';
import {
  SHIFT_CATEGORIES,
  type ShiftBreakInput,
  type ShiftCategory,
  type ShiftDefinition,
} from '../types/people.types';

function formatMinutesAsHours(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${h}h ${String(m).padStart(2, '0')}m`;
}

interface ShiftFormModalProps {
  open: boolean;
  editing: ShiftDefinition | null;
  isPending: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (payload: {
    isEdit: boolean;
    values: {
      shiftCode: string;
      shiftName: string;
      category: ShiftCategory;
      description?: string;
      startTime: string;
      endTime: string;
      timezone: string;
      effectiveFrom: string;
      effectiveTo?: string;
      changeReason?: string;
      breaks: ShiftBreakInput[];
    };
  }) => Promise<void>;
}

function ShiftFormBody({ editing, isPending, errorMessage, onClose, onSubmit }: Omit<ShiftFormModalProps, 'open'>) {
  const rev = editing?.currentRevision;
  const [shiftCode, setShiftCode] = useState(editing?.shiftCode ?? '');
  const [shiftName, setShiftName] = useState(editing?.shiftName ?? '');
  const [category, setCategory] = useState<ShiftCategory>(editing?.category ?? 'GENERAL');
  const [description, setDescription] = useState(editing?.description ?? '');
  const [startTime, setStartTime] = useState(rev?.startTime ?? '09:00');
  const [endTime, setEndTime] = useState(rev?.endTime ?? '17:30');
  const [timezone, setTimezone] = useState(rev?.timezone ?? 'Asia/Kolkata');
  const [effectiveFrom, setEffectiveFrom] = useState(
    editing ? '' : new Date().toISOString().slice(0, 10),
  );
  const [effectiveTo, setEffectiveTo] = useState(rev?.effectiveTo ?? '');
  const [changeReason, setChangeReason] = useState('');
  const [breaks, setBreaks] = useState<ShiftBreakInput[]>(
    rev?.breaks.map((b) => ({
      breakName: b.breakName,
      startTime: b.startTime,
      endTime: b.endTime,
      isPaid: b.isPaid,
      displayOrder: b.displayOrder,
    })) ?? [],
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const addBreakRow = () => {
    setBreaks((prev) => [
      ...prev,
      {
        breakName: `Break ${prev.length + 1}`,
        startTime: '13:00',
        endTime: '13:30',
        isPaid: false,
        displayOrder: prev.length + 1,
      },
    ]);
  };

  const removeBreakRow = (idx: number) => {
    setBreaks((prev) =>
      prev
        .filter((_, i) => i !== idx)
        .map((b, i) => ({ ...b, displayOrder: i + 1 })),
    );
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const serializeBreaks = (list: ShiftBreakInput[]) =>
      JSON.stringify(
        list.map((b, i) => ({
          breakName: b.breakName.trim(),
          startTime: b.startTime,
          endTime: b.endTime,
          isPaid: b.isPaid,
          displayOrder: i + 1,
        })),
      );

    const hasTimingEdit = Boolean(
      editing &&
        (startTime !== (rev?.startTime ?? '') ||
          endTime !== (rev?.endTime ?? '') ||
          timezone !== (rev?.timezone ?? '') ||
          (effectiveTo || '') !== (rev?.effectiveTo ?? '') ||
          serializeBreaks(breaks) !==
            serializeBreaks(
              (rev?.breaks ?? []).map((b) => ({
                breakName: b.breakName,
                startTime: b.startTime,
                endTime: b.endTime,
                isPaid: b.isPaid,
                displayOrder: b.displayOrder,
              })),
            )),
    );

    if (editing && hasTimingEdit && !effectiveFrom.trim()) {
      setFieldErrors({
        effectiveFrom: `New Effective From (> ${rev?.effectiveFrom ?? 'current'}) is required when modifying timings or breaks`,
      });
      return;
    }

    if (editing && effectiveFrom.trim() && rev?.effectiveFrom && effectiveFrom <= rev.effectiveFrom) {
      setFieldErrors({
        effectiveFrom: `New Effective From must be strictly after ${rev.effectiveFrom}`,
      });
      return;
    }

    const effectiveDateToCheck = effectiveFrom || rev?.effectiveFrom || '';
    const parsed = shiftFormSchema.safeParse({
      shiftCode: editing ? editing.shiftCode : shiftCode,
      shiftName,
      category,
      description,
      startTime,
      endTime,
      timezone,
      effectiveFrom: effectiveDateToCheck,
      effectiveTo,
      changeReason,
      breaks: breaks.map((b, i) => ({ ...b, displayOrder: i + 1 })),
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? 'form');
        if (!next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }

    setFieldErrors({});
    await onSubmit({
      isEdit: Boolean(editing),
      values: {
        shiftCode: parsed.data.shiftCode,
        shiftName: parsed.data.shiftName,
        category: parsed.data.category,
        description: parsed.data.description,
        startTime: parsed.data.startTime,
        endTime: parsed.data.endTime,
        timezone: parsed.data.timezone,
        effectiveFrom: effectiveFrom.trim(),
        effectiveTo: parsed.data.effectiveTo,
        changeReason: parsed.data.changeReason,
        breaks: parsed.data.breaks,
      },
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      {editing && (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          Metadata-only updates preserve the current revision. Modifying timings or breaks requires
          an <strong>Effective From</strong> date strictly later than{' '}
          <code>{rev?.effectiveFrom}</code> to create an immutable revision.
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          name="shiftCode"
          label="Shift Code *"
          value={shiftCode}
          disabled={Boolean(editing)}
          onChange={(e) => setShiftCode(e.target.value.toUpperCase())}
          placeholder="SHIFT-MRN"
          error={fieldErrors.shiftCode}
        />
        <Input
          name="shiftName"
          label="Shift Name *"
          value={shiftName}
          onChange={(e) => setShiftName(e.target.value)}
          placeholder="Morning Shift"
          error={fieldErrors.shiftName}
        />
        <Select
          name="category"
          label="Category *"
          value={category}
          onChange={(e) => setCategory(e.target.value as ShiftCategory)}
          options={SHIFT_CATEGORIES.map((c) => ({ value: c, label: c }))}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-4">
        <Input
          name="startTime"
          label="Start Time (24h) *"
          value={startTime}
          onChange={(e) => setStartTime(e.target.value)}
          placeholder="06:00"
          error={fieldErrors.startTime}
        />
        <Input
          name="endTime"
          label="End Time (24h) *"
          value={endTime}
          onChange={(e) => setEndTime(e.target.value)}
          placeholder="14:30"
          error={fieldErrors.endTime}
        />
        <Input
          name="timezone"
          label="IANA Timezone *"
          value={timezone}
          onChange={(e) => setTimezone(e.target.value)}
          placeholder="Asia/Kolkata"
          error={fieldErrors.timezone}
        />
        <Input
          name="effectiveFrom"
          type="date"
          label={editing ? 'New Effective From (for timing edit)' : 'Effective From *'}
          value={effectiveFrom}
          onChange={(e) => setEffectiveFrom(e.target.value)}
          error={fieldErrors.effectiveFrom}
        />
      </div>

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="effectiveTo"
          type="date"
          label="Effective To (Optional)"
          value={effectiveTo}
          onChange={(e) => setEffectiveTo(e.target.value)}
          error={fieldErrors.effectiveTo}
        />
        <Input
          name="changeReason"
          label="Change / Revision Reason"
          value={changeReason}
          onChange={(e) => setChangeReason(e.target.value)}
          placeholder="Standard operating shift timing..."
        />
      </div>

      <Input
        name="description"
        label="Description"
        value={description}
        onChange={(e) => setDescription(e.target.value)}
        placeholder="Production line applicability notes..."
      />

      <div className="space-y-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3">
        <div className="flex items-center justify-between">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Ordered Break Intervals ({breaks.length})
          </span>
          <Button type="button" size="sm" variant="outline" onClick={addBreakRow}>
            Add Break
          </Button>
        </div>

        {breaks.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">No break intervals configured.</p>
        ) : (
          <div className="space-y-2">
            {breaks.map((brk, idx) => (
              <div key={idx} className="grid grid-cols-1 items-end gap-2 sm:grid-cols-12">
                <div className="sm:col-span-4">
                  <Input
                    label={`#${idx + 1} Name`}
                    value={brk.breakName}
                    onChange={(e) =>
                      setBreaks((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, breakName: e.target.value } : item,
                        ),
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="Start"
                    value={brk.startTime}
                    onChange={(e) =>
                      setBreaks((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, startTime: e.target.value } : item,
                        ),
                      )
                    }
                  />
                </div>
                <div className="sm:col-span-3">
                  <Input
                    label="End"
                    value={brk.endTime}
                    onChange={(e) =>
                      setBreaks((prev) =>
                        prev.map((item, i) =>
                          i === idx ? { ...item, endTime: e.target.value } : item,
                        ),
                      )
                    }
                  />
                </div>
                <div className="flex items-center gap-2 pb-1.5 sm:col-span-2">
                  <label className="flex items-center gap-1 text-xs text-[#1E1F22]">
                    <input
                      type="checkbox"
                      checked={brk.isPaid}
                      onChange={(e) =>
                        setBreaks((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, isPaid: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Paid
                  </label>
                  <button
                    type="button"
                    aria-label="Remove break"
                    onClick={() => removeBreakRow(idx)}
                    className="rounded p-1 text-rose-600 hover:bg-rose-50"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
        {fieldErrors.breaks && <p className="text-xs text-rose-600">{fieldErrors.breaks}</p>}
      </div>

      {errorMessage && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {errorMessage}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
          {editing ? 'Save Shift Revision' : 'Create Shift Definition'}
        </Button>
      </div>
    </form>
  );
}

export function ShiftDefinitionsPage() {
  const user = useAuthStore((s) => s.user);
  const canRead = hasPermission(user, 'people.shifts.read');
  const canManage = hasPermission(user, 'people.shifts.manage');

  const [searchParams, setSearchParams] = useSearchParams();
  const page = Math.max(1, Number(searchParams.get('page') || '1') || 1);
  const categoryFilter = (searchParams.get('category') || '') as ShiftCategory | '';
  const activeFilter = searchParams.get('isActive') || '';
  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const debouncedSearch = useDebounce(searchInput, 250);

  const [formOpen, setFormOpen] = useState(false);
  const [editingShift, setEditingShift] = useState<ShiftDefinition | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const [deactivatingShift, setDeactivatingShift] = useState<ShiftDefinition | null>(null);
  const [deactReason, setDeactReason] = useState('');
  const [deactError, setDeactError] = useState<string | null>(null);

  const shiftsQuery = useShiftsListQuery(
    {
      page,
      limit: 20,
      search: debouncedSearch || undefined,
      category: categoryFilter || undefined,
      isActive: activeFilter === '' ? undefined : activeFilter === 'true',
    },
    { enabled: canRead },
  );

  const { createShift, updateShift, activateShift, deactivateShift } = useShiftMutations();

  if (!canRead) {
    return (
      <div className="min-w-0 space-y-6">
        <PageHeader
          title="Shift Definitions & Break Management"
          breadcrumbs={[
            { label: 'Dashboard', to: ROUTES.DASHBOARD },
            { label: 'People', to: ROUTES.PEOPLE },
            { label: 'Shifts' },
          ]}
        />
        <PeopleWorkspaceNav />
        <Card>
          <div className="flex items-start gap-3 py-4 text-sm text-[#5C5F66]" role="alert">
            <ShieldAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
            <div>
              <p className="font-semibold text-[#1E1F22]">Access Denied</p>
              <p className="mt-1">
                Viewing shift definitions requires <code>people.shifts.read</code> permission.
              </p>
            </div>
          </div>
        </Card>
      </div>
    );
  }

  const updateUrlParam = (key: string, value: string) => {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== 'page') next.set('page', '1');
    setSearchParams(next, { replace: true });
  };

  const handleFormSubmit: ShiftFormModalProps['onSubmit'] = async ({ isEdit, values }) => {
    setFormError(null);
    try {
      if (isEdit && editingShift) {
        const rev = editingShift.currentRevision;
        const breaksChanged =
          JSON.stringify(
            values.breaks.map((b) => ({
              breakName: b.breakName,
              startTime: b.startTime,
              endTime: b.endTime,
              isPaid: b.isPaid,
              displayOrder: b.displayOrder,
            })),
          ) !==
          JSON.stringify(
            (rev?.breaks ?? []).map((b) => ({
              breakName: b.breakName,
              startTime: b.startTime,
              endTime: b.endTime,
              isPaid: b.isPaid,
              displayOrder: b.displayOrder,
            })),
          );
        const timingChanged =
          values.startTime !== rev?.startTime ||
          values.endTime !== rev?.endTime ||
          values.timezone !== rev?.timezone ||
          (values.effectiveTo || '') !== (rev?.effectiveTo ?? '') ||
          breaksChanged ||
          Boolean(values.effectiveFrom);

        await updateShift.mutateAsync({
          targetId: editingShift.id,
          payload: {
            shiftName: values.shiftName,
            category: values.category,
            description: values.description || null,
            ...(timingChanged
              ? {
                  startTime: values.startTime,
                  endTime: values.endTime,
                  timezone: values.timezone,
                  effectiveFrom: values.effectiveFrom,
                  effectiveTo: values.effectiveTo || null,
                  breaks: values.breaks,
                  changeReason: values.changeReason || null,
                  expectedRevisionNumber: rev?.revisionNumber,
                }
              : {}),
          },
        });
      } else {
        await createShift.mutateAsync({
          shiftCode: values.shiftCode,
          shiftName: values.shiftName,
          category: values.category,
          description: values.description || null,
          startTime: values.startTime,
          endTime: values.endTime,
          timezone: values.timezone,
          effectiveFrom: values.effectiveFrom,
          effectiveTo: values.effectiveTo || null,
          breaks: values.breaks,
          changeReason: values.changeReason || null,
        });
      }
      setFormOpen(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed saving shift definition.');
    }
  };

  const handleDeactivateConfirm = async (e: FormEvent) => {
    e.preventDefault();
    if (!deactivatingShift) return;
    if (deactReason.trim().length < 3) {
      setDeactError('Reason must be at least 3 characters.');
      return;
    }
    setDeactError(null);
    try {
      await deactivateShift.mutateAsync({
        targetId: deactivatingShift.id,
        reason: deactReason.trim(),
      });
      setDeactivatingShift(null);
      setDeactReason('');
    } catch (err) {
      setDeactError(err instanceof Error ? err.message : 'Failed deactivating shift.');
    }
  };

  const rows = shiftsQuery.data?.data ?? [];
  const meta = shiftsQuery.data?.meta;

  const columns: TableColumn<ShiftDefinition>[] = [
    {
      key: 'code',
      header: 'Shift',
      render: (row) => (
        <div className="space-y-0.5">
          <Link
            to={ROUTES.peopleShiftDetail(row.id)}
            className="font-mono text-xs font-bold text-[#1E1F22] hover:text-[#B8860B] hover:underline"
          >
            {row.shiftCode}
          </Link>
          <p className="text-xs text-[#5C5F66]">{row.shiftName}</p>
        </div>
      ),
    },
    {
      key: 'category',
      header: 'Category',
      render: (row) => <Badge tone="neutral">{row.category}</Badge>,
    },
    {
      key: 'window',
      header: 'Timing & Anchor',
      render: (row) => {
        const rev = row.currentRevision;
        if (!rev) return '—';
        return (
          <div className="space-y-0.5 text-xs">
            <div className="flex items-center gap-1.5 font-medium text-[#1E1F22]">
              {rev.isOvernight ? (
                <Moon className="h-3.5 w-3.5 text-indigo-600" />
              ) : (
                <Sun className="h-3.5 w-3.5 text-amber-600" />
              )}
              <span>
                {rev.startTime} – {rev.endTime}
              </span>
              {rev.isOvernight && <Badge tone="info">Overnight</Badge>}
            </div>
            <p className="text-[11px] text-[#5C5F66]">
              {rev.timezone} • Rev {rev.revisionNumber} (from {rev.effectiveFrom})
            </p>
          </div>
        );
      },
    },
    {
      key: 'durations',
      header: 'Net / Gross / Breaks',
      render: (row) => {
        const rev = row.currentRevision;
        if (!rev) return '—';
        return (
          <div className="space-y-0.5 text-xs">
            <p className="font-semibold text-[#1E1F22]">
              Net {formatMinutesAsHours(rev.netWorkingMinutes)} ({rev.netWorkingMinutes}m)
            </p>
            <p className="text-[11px] text-[#5C5F66]">
              Gross {rev.grossDurationMinutes}m • Paid brk {rev.paidBreakMinutes}m • Unpaid{' '}
              {rev.unpaidBreakMinutes}m ({rev.breaks.length})
            </p>
          </div>
        );
      },
    },
    {
      key: 'status',
      header: 'Status',
      render: (row) => (
        <Badge tone={row.isActive ? 'success' : 'neutral'}>
          {row.isActive ? 'ACTIVE' : 'INACTIVE'}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'Actions',
      render: (row) => (
        <div className="flex flex-wrap items-center gap-1.5">
          <Link to={ROUTES.peopleShiftDetail(row.id)}>
            <Button size="sm" variant="outline">
              Workspace
            </Button>
          </Link>
          {canManage && row.isActive && (
            <Button
              size="sm"
              variant="outline"
              leftIcon={<Edit2 className="h-3 w-3" />}
              onClick={() => {
                setFormError(null);
                setEditingShift(row);
                setFormOpen(true);
              }}
            >
              Revise
            </Button>
          )}
          {canManage &&
            (row.isActive ? (
              <Button
                size="sm"
                variant="outline"
                leftIcon={<Power className="h-3 w-3" />}
                onClick={() => {
                  setDeactReason('');
                  setDeactError(null);
                  setDeactivatingShift(row);
                }}
              >
                Deactivate
              </Button>
            ) : (
              <Button
                size="sm"
                variant="outline"
                onClick={() => void activateShift.mutateAsync({ targetId: row.id })}
                isLoading={activateShift.isPending}
              >
                Activate
              </Button>
            ))}
        </div>
      ),
    },
  ];

  return (
    <div className="min-w-0 space-y-5">
      <PageHeader
        title="Shift Definitions & Break Management"
        description="Configurable shift timings, overnight anchors (SHIFT_START_DATE), paid/unpaid breaks, and immutable effective-dated revisions."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'People', to: ROUTES.PEOPLE },
          { label: 'Shifts & Breaks' },
        ]}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="sm"
              variant="outline"
              leftIcon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void shiftsQuery.refetch()}
              isLoading={shiftsQuery.isFetching}
            >
              Refresh
            </Button>
            {canManage && (
              <Button
                size="sm"
                variant="primary"
                leftIcon={<Plus className="h-3.5 w-3.5" />}
                onClick={() => {
                  setFormError(null);
                  setEditingShift(null);
                  setFormOpen(true);
                }}
              >
                New Shift
              </Button>
            )}
          </div>
        }
      />

      <PeopleWorkspaceNav />

      <Card>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <div className="relative">
            <Search className="pointer-events-none absolute left-2.5 top-2.5 h-4 w-4 text-[#8E929B]" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => {
                setSearchInput(e.target.value);
                updateUrlParam('search', e.target.value);
              }}
              placeholder="Search code or shift name..."
              className="h-9 w-full rounded-md border border-[#E5E2DA] bg-white pl-8 pr-3 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
            />
          </div>
          <Select
            value={categoryFilter}
            onChange={(e) => updateUrlParam('category', e.target.value)}
            options={[
              { value: '', label: 'All Categories' },
              ...SHIFT_CATEGORIES.map((c) => ({ value: c, label: c })),
            ]}
          />
          <Select
            value={activeFilter}
            onChange={(e) => updateUrlParam('isActive', e.target.value)}
            options={[
              { value: '', label: 'All States' },
              { value: 'true', label: 'Active Only' },
              { value: 'false', label: 'Inactive Only' },
            ]}
          />
        </div>
      </Card>

      <Card>
        {shiftsQuery.isLoading ? (
          <LoadingState label="Loading shift definitions..." />
        ) : shiftsQuery.isError ? (
          <ErrorState
            title="Unable to load shift definitions"
            message={
              shiftsQuery.error instanceof Error
                ? shiftsQuery.error.message
                : 'Failed retrieving shifts.'
            }
            onRetry={() => void shiftsQuery.refetch()}
          />
        ) : rows.length === 0 ? (
          <EmptyState
            title="No shift definitions configured"
            description="No shift timings are invented by default. Create your plant shifts (General, Morning, Evening, Custom) when authorized."
          />
        ) : (
          <div className="space-y-4">
            <Table columns={columns} data={rows} rowKey={(r) => r.id} />
            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between border-t border-[#E5E2DA] pt-3 text-xs text-[#5C5F66]">
                <span>
                  Page {meta.page} of {meta.totalPages} ({meta.total} shifts)
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => updateUrlParam('page', String(page - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= meta.totalPages}
                    onClick={() => updateUrlParam('page', String(page + 1))}
                  >
                    Next
                  </Button>
                </div>
              </div>
            )}
          </div>
        )}
      </Card>

      <Modal
        open={formOpen}
        onClose={() => setFormOpen(false)}
        title={editingShift ? `Revise Shift — ${editingShift.shiftCode}` : 'Create Shift Definition'}
      >
        {formOpen ? (
          <ShiftFormBody
            editing={editingShift}
            isPending={createShift.isPending || updateShift.isPending}
            errorMessage={formError}
            onClose={() => setFormOpen(false)}
            onSubmit={handleFormSubmit}
          />
        ) : null}
      </Modal>

      <Modal
        open={Boolean(deactivatingShift)}
        onClose={() => setDeactivatingShift(null)}
        title={`Deactivate Shift — ${deactivatingShift?.shiftCode ?? ''}`}
      >
        <form onSubmit={handleDeactivateConfirm} className="space-y-4">
          <p className="text-xs text-[#5C5F66]">
            Deactivating prevents new schedule bindings or assignments going forward while preserving
            historical resolution validity prior to today&apos;s effective deactivation date.
          </p>
          <Input
            label="Mandatory Deactivation Reason *"
            value={deactReason}
            onChange={(e) => setDeactReason(e.target.value)}
            placeholder="Shift retired after winter production schedule..."
            error={deactError ?? undefined}
          />
          <div className="flex justify-end gap-2 border-t border-[#E5E2DA] pt-3">
            <Button type="button" size="sm" variant="outline" onClick={() => setDeactivatingShift(null)}>
              Cancel
            </Button>
            <Button type="submit" size="sm" variant="danger" isLoading={deactivateShift.isPending}>
              Deactivate Shift
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
