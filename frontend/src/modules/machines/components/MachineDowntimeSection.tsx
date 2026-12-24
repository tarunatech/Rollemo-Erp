import { Plus } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input, Modal, Select } from '@/components/ui';
import { hasAnyPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { useMachineDowntimeQuery, useMachineMutations } from '../hooks/useMachines';
import {
  createDowntimeFormSchema,
  resolveDowntimeFormSchema,
} from '../schemas/machines.schema';
import {
  MACHINE_DOWNTIME_CATEGORIES,
  MACHINE_DOWNTIME_STATUSES,
  type CreateDowntimeInput,
  type MachineDetailRecord,
  type MachineDowntimeCategory,
  type MachineDowntimeLogRecord,
  type MachineDowntimeStatus,
  type ResolveDowntimeInput,
} from '../types/machines.types';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { DowntimeCategoryBadge, DowntimeStatusBadge } from './MachineBadges';

const CATEGORY_OPTIONS = MACHINE_DOWNTIME_CATEGORIES.map((c) => ({
  value: c,
  label: c.replace('_', ' '),
}));

function LogDowntimeModalBody({
  machine,
  isPending,
  errorMessage,
  onClose,
  onSubmit,
}: {
  machine: MachineDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (payload: CreateDowntimeInput) => Promise<void>;
}) {
  const [category, setCategory] = useState<MachineDowntimeCategory>('BREAKDOWN');
  const [startedAtLocal, setStartedAtLocal] = useState('');
  const [endedAtLocal, setEndedAtLocal] = useState('');
  const [reasonDetail, setReasonDetail] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ reasonDetail?: string }>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const parsed = createDowntimeFormSchema.safeParse({
      category,
      reasonDetail,
      resolutionNotes: resolutionNotes.trim() || undefined,
    });
    if (!parsed.success) {
      setFieldErrors({
        reasonDetail:
          parsed.error.issues.find((i) => i.path[0] === 'reasonDetail')?.message ??
          'Reason is required.',
      });
      return;
    }
    setFieldErrors({});

    await onSubmit({
      category: parsed.data.category,
      workOrderId: machine.availability?.activeOperation?.workOrderId ?? null,
      operationId: machine.availability?.activeOperation?.operationId ?? null,
      startedAt: startedAtLocal ? new Date(startedAtLocal).toISOString() : undefined,
      endedAt: endedAtLocal ? new Date(endedAtLocal).toISOString() : undefined,
      reasonDetail: parsed.data.reasonDetail,
      resolutionNotes: parsed.data.resolutionNotes ?? null,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <Select
        label="Downtime Category"
        required
        value={category}
        onChange={(e) => setCategory(e.target.value as MachineDowntimeCategory)}
        options={CATEGORY_OPTIONS}
      />

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          label="Started At (Optional — defaults to now)"
          type="datetime-local"
          value={startedAtLocal}
          onChange={(e) => setStartedAtLocal(e.target.value)}
        />
        <Input
          label="Ended At (Optional — leave blank if Open)"
          type="datetime-local"
          value={endedAtLocal}
          onChange={(e) => setEndedAtLocal(e.target.value)}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label
          htmlFor="machine-downtime-reason"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Downtime Reason<span className="ml-0.5 text-rose-600">*</span>
        </label>
        <textarea
          id="machine-downtime-reason"
          rows={3}
          required
          value={reasonDetail}
          onChange={(e) => {
            setReasonDetail(e.target.value);
            setFieldErrors({});
          }}
          placeholder="Describe cause of stoppage, tool wait, or setup changeover..."
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
            fieldErrors.reasonDetail
              ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
              : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
          }`}
        />
        {fieldErrors.reasonDetail && (
          <span className="text-xs text-rose-600">{fieldErrors.reasonDetail}</span>
        )}
      </div>

      {endedAtLocal && (
        <div className="flex flex-col gap-1">
          <label
            htmlFor="machine-downtime-resolution-initial"
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Resolution Notes (Optional)
          </label>
          <textarea
            id="machine-downtime-resolution-initial"
            rows={2}
            value={resolutionNotes}
            onChange={(e) => setResolutionNotes(e.target.value)}
            placeholder="Describe action taken to clear downtime..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22]"
          />
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          {errorMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E2DA] pt-4">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isPending} disabled={isPending}>
          Record Downtime
        </Button>
      </div>
    </form>
  );
}

function ResolveDowntimeModalBody({
  downtime,
  isPending,
  errorMessage,
  onClose,
  onSubmit,
}: {
  downtime: MachineDowntimeLogRecord;
  isPending: boolean;
  errorMessage: string | null;
  onClose: () => void;
  onSubmit: (payload: ResolveDowntimeInput) => Promise<void>;
}) {
  const [endedAtLocal, setEndedAtLocal] = useState('');
  const [resolutionNotes, setResolutionNotes] = useState('');
  const [error, setError] = useState<string | undefined>();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const parsed = resolveDowntimeFormSchema.safeParse({ resolutionNotes });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Resolution notes are required.');
      return;
    }
    setError(undefined);

    await onSubmit({
      endedAt: endedAtLocal ? new Date(endedAtLocal).toISOString() : undefined,
      resolutionNotes: parsed.data.resolutionNotes,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3.5 py-2.5 text-xs text-[#5C5F66]">
        Resolving <strong className="text-[#1E1F22]">{downtime.downtimeNumber}</strong> started{' '}
        {formatMachineTimestamp(downtime.startedAt)}
      </div>

      <Input
        label="Resolved / Ended At (Optional — defaults to now)"
        type="datetime-local"
        value={endedAtLocal}
        onChange={(e) => setEndedAtLocal(e.target.value)}
      />

      <div className="flex flex-col gap-1">
        <label
          htmlFor="machine-downtime-resolve-notes"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Resolution Notes<span className="ml-0.5 text-rose-600">*</span>
        </label>
        <textarea
          id="machine-downtime-resolve-notes"
          rows={3}
          required
          value={resolutionNotes}
          onChange={(e) => {
            setResolutionNotes(e.target.value);
            setError(undefined);
          }}
          placeholder="Document corrective action or resumption clearance..."
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
            error
              ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
              : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
          }`}
        />
        {error && <span className="text-xs text-rose-600">{error}</span>}
      </div>

      {errorMessage && (
        <div
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          {errorMessage}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E5E2DA] pt-4">
        <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isPending} disabled={isPending}>
          Resolve Downtime
        </Button>
      </div>
    </form>
  );
}

export function MachineDowntimeSection({ machine }: { machine: MachineDetailRecord }) {
  const user = useAuthStore((s) => s.user);
  const canCreateDowntime = hasAnyPermission(user, [
    'machines.downtime.create',
    'machines.maintenance.report',
  ]);
  const canResolveDowntime = hasAnyPermission(user, [
    'machines.downtime.resolve',
    'machines.maintenance.manage',
  ]);

  const [page, setPage] = useState(1);
  const [categoryFilter, setCategoryFilter] = useState<MachineDowntimeCategory | ''>('');
  const [statusFilter, setStatusFilter] = useState<MachineDowntimeStatus | ''>('');
  const [dateFrom, setDateFrom] = useState('');
  const [dateTo, setDateTo] = useState('');

  const [logModalOpen, setLogModalOpen] = useState(false);
  const [resolveTarget, setResolveTarget] = useState<MachineDowntimeLogRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const downtimeQuery = useMachineDowntimeQuery(machine.id, {
    page,
    limit: 15,
    category: categoryFilter || undefined,
    status: statusFilter || undefined,
    dateFrom: dateFrom || undefined,
    dateTo: dateTo || undefined,
  });

  const { logDowntime, resolveDowntime } = useMachineMutations(machine.id);

  const logs = downtimeQuery.data?.data ?? [];
  const meta = downtimeQuery.data?.meta;

  const handleLogSubmit = async (payload: CreateDowntimeInput) => {
    setModalError(null);
    try {
      await logDowntime.mutateAsync({ targetId: machine.id, payload });
      setLogModalOpen(false);
    } catch (err) {
      setModalError(getSafeMachineErrorMessage(err, 'Failed to record machine downtime.'));
    }
  };

  const handleResolveSubmit = async (payload: ResolveDowntimeInput) => {
    if (!resolveTarget) return;
    setModalError(null);
    try {
      await resolveDowntime.mutateAsync({
        targetId: machine.id,
        downtimeId: resolveTarget.id,
        payload,
      });
      setResolveTarget(null);
    } catch (err) {
      setModalError(getSafeMachineErrorMessage(err, 'Failed to resolve machine downtime.'));
    }
  };

  return (
    <div className="space-y-6">
      <Card
        title="Controlled Downtime Ledger"
        subtitle="Append-only machine downtime events with shift attribution (Asia/Kolkata SHIFT_START_DATE)"
        actions={
          canCreateDowntime && machine.status !== 'RETIRED' ? (
            <Button
              size="sm"
              variant="primary"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              onClick={() => {
                setModalError(null);
                setLogModalOpen(true);
              }}
            >
              Log Downtime
            </Button>
          ) : undefined
        }
      >
        <div className="mb-4 grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <Select
            label="Category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value as MachineDowntimeCategory | '');
              setPage(1);
            }}
            options={[{ value: '', label: 'All Categories' }, ...CATEGORY_OPTIONS]}
          />
          <Select
            label="Status"
            value={statusFilter}
            onChange={(e) => {
              setStatusFilter(e.target.value as MachineDowntimeStatus | '');
              setPage(1);
            }}
            options={[
              { value: '', label: 'All Statuses' },
              ...MACHINE_DOWNTIME_STATUSES.map((s) => ({
                value: s,
                label: s === 'OPEN' ? 'Open' : 'Resolved',
              })),
            ]}
          />
          <Input
            label="From Shift Date"
            type="date"
            value={dateFrom}
            onChange={(e) => {
              setDateFrom(e.target.value);
              setPage(1);
            }}
          />
          <Input
            label="To Shift Date"
            type="date"
            value={dateTo}
            onChange={(e) => {
              setDateTo(e.target.value);
              setPage(1);
            }}
          />
        </div>

        {downtimeQuery.isLoading ? (
          <LoadingState label="Loading machine downtime ledger..." />
        ) : downtimeQuery.isError ? (
          <ErrorState
            title="Unable to load downtime logs"
            message={getSafeMachineErrorMessage(downtimeQuery.error)}
            onRetry={() => {
              void downtimeQuery.refetch();
            }}
          />
        ) : logs.length === 0 ? (
          <EmptyState
            title="No downtime events recorded"
            description="No controlled downtime logs matched the selected filters for this machine."
          />
        ) : (
          <div className="space-y-4">
            <div className="overflow-x-auto">
              <table className="min-w-full divide-y divide-[#E5E2DA] text-left text-xs">
                <thead className="bg-[#FAF9F5] text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2">Downtime #</th>
                    <th className="px-3 py-2">Shift Date</th>
                    <th className="px-3 py-2">Category</th>
                    <th className="px-3 py-2">Status</th>
                    <th className="px-3 py-2">Window</th>
                    <th className="px-3 py-2 text-right">Duration</th>
                    <th className="px-3 py-2">Linked Ref</th>
                    <th className="px-3 py-2">Reason &amp; Resolution</th>
                    <th className="px-3 py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E5E2DA] bg-white">
                  {logs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2 font-mono font-semibold text-[#1E1F22]">
                        {log.downtimeNumber}
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#1E1F22]">{log.shiftProductionDate}</div>
                        <div className="text-[11px] text-[#5C5F66]">
                          {log.shiftCodeSnapshot ?? 'Unassigned'}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <DowntimeCategoryBadge category={log.category} />
                      </td>
                      <td className="px-3 py-2">
                        <DowntimeStatusBadge status={log.status} />
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[#5C5F66]">
                        <div>Start: {formatMachineTimestamp(log.startedAt)}</div>
                        <div>End: {log.endedAt ? formatMachineTimestamp(log.endedAt) : 'Active'}</div>
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-[#1E1F22]">
                        {log.durationMinutes !== null ? `${log.durationMinutes} min` : 'Open'}
                      </td>
                      <td className="px-3 py-2">
                        {log.workOrderId && log.workOrderNumber ? (
                          <Link
                            to={ROUTES.productionDetail(log.workOrderId)}
                            className="block font-semibold text-[#B45309] hover:underline"
                          >
                            {log.workOrderNumber}
                          </Link>
                        ) : null}
                        {log.maintenanceOrderId && log.maintenanceTicketNumber ? (
                          <Link
                            to={ROUTES.maintenanceOrderDetail(log.maintenanceOrderId)}
                            className="block font-mono text-[11px] text-[#5C5F66] hover:underline"
                          >
                            {log.maintenanceTicketNumber}
                          </Link>
                        ) : null}
                        {!log.workOrderId && !log.maintenanceOrderId && (
                          <span className="text-[#5C5F66]">—</span>
                        )}
                      </td>
                      <td className="max-w-xs px-3 py-2">
                        <p className="break-words text-[#1E1F22]">{log.reasonDetail}</p>
                        {log.resolutionNotes && (
                          <p className="mt-1 break-words text-[11px] text-emerald-800">
                            Resolution: {log.resolutionNotes}
                          </p>
                        )}
                      </td>
                      <td className="px-3 py-2 text-right">
                        {log.status === 'OPEN' && canResolveDowntime ? (
                          <Button
                            size="sm"
                            variant="outline"
                            onClick={() => {
                              setModalError(null);
                              setResolveTarget(log);
                            }}
                          >
                            Resolve
                          </Button>
                        ) : (
                          <span className="text-[11px] text-[#5C5F66]">Locked</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {meta && meta.totalPages > 1 && (
              <div className="flex items-center justify-between text-xs text-[#5C5F66]">
                <span>
                  Page {meta.page} of {meta.totalPages} ({meta.total} total events)
                </span>
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                  >
                    Previous
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={page >= meta.totalPages}
                    onClick={() => setPage((p) => p + 1)}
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
        open={logModalOpen}
        onClose={() => {
          setModalError(null);
          setLogModalOpen(false);
        }}
        title={`Log Downtime — ${machine.machineCode}`}
      >
        {logModalOpen ? (
          <LogDowntimeModalBody
            key={`${machine.id}-${logs.length}`}
            machine={machine}
            isPending={logDowntime.isPending}
            errorMessage={modalError}
            onClose={() => {
              setModalError(null);
              setLogModalOpen(false);
            }}
            onSubmit={handleLogSubmit}
          />
        ) : null}
      </Modal>

      <Modal
        open={Boolean(resolveTarget)}
        onClose={() => {
          setModalError(null);
          setResolveTarget(null);
        }}
        title={
          resolveTarget ? `Resolve Downtime — ${resolveTarget.downtimeNumber}` : 'Resolve Downtime'
        }
      >
        {resolveTarget ? (
          <ResolveDowntimeModalBody
            key={resolveTarget.id}
            downtime={resolveTarget}
            isPending={resolveDowntime.isPending}
            errorMessage={modalError}
            onClose={() => {
              setModalError(null);
              setResolveTarget(null);
            }}
            onSubmit={handleResolveSubmit}
          />
        ) : null}
      </Modal>
    </div>
  );
}
