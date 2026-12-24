import { useState, type FormEvent } from 'react';
import { Button, Modal, Select } from '@/components/ui';
import {
  changeMachineStatusFormSchema,
  deactivateMachineFormSchema,
  reactivateMachineFormSchema,
  retireMachineFormSchema,
} from '../schemas/machines.schema';
import {
  ALLOWED_MACHINE_STATUS_TRANSITIONS,
  type MachineDetailRecord,
  type MachineOperationalStatus,
} from '../types/machines.types';
import { formatMachineStatusLabel } from '../utils/machineFormat';
import { MachineStatusBadge } from './MachineBadges';

interface StatusTransitionModalProps {
  open: boolean;
  onClose: () => void;
  machine: MachineDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: {
    status: MachineOperationalStatus;
    expectedCurrentStatus: MachineOperationalStatus;
    reason: string;
  }) => Promise<void>;
}

function StatusTransitionFormBody({
  machine,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<StatusTransitionModalProps, 'open'>) {
  const allowedTargets = ALLOWED_MACHINE_STATUS_TRANSITIONS[machine.status];
  const [targetStatus, setTargetStatus] = useState<string>(allowedTargets[0] ?? '');
  const [reason, setReason] = useState('');
  const [confirmRetire, setConfirmRetire] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<{ status?: string; reason?: string }>({});

  const isRetireTarget = targetStatus === 'RETIRED';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending || allowedTargets.length === 0) {
      return;
    }

    const parsed = changeMachineStatusFormSchema.safeParse({
      status: targetStatus,
      expectedCurrentStatus: machine.status,
      reason,
    });

    if (!parsed.success) {
      const nextErrors: { status?: string; reason?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'status' && !nextErrors.status) {
          nextErrors.status = issue.message;
        }
        if (issue.path[0] === 'reason' && !nextErrors.reason) {
          nextErrors.reason = issue.message;
        }
      }
      setFieldErrors(nextErrors);
      return;
    }

    if (!allowedTargets.includes(parsed.data.status)) {
      setFieldErrors({
        status: `Transition from ${machine.status} to ${parsed.data.status} is not permitted.`,
      });
      return;
    }

    setFieldErrors({});
    await onSubmit({
      status: parsed.data.status,
      expectedCurrentStatus: machine.status,
      reason: parsed.data.reason,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3.5 py-2.5 text-sm">
        <span className="font-medium text-[#5C5F66]">Current Operational Status</span>
        <MachineStatusBadge status={machine.status} />
      </div>

      {allowedTargets.length === 0 ? (
        <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-3 text-sm text-amber-900">
          {machine.status === 'RETIRED'
            ? 'Retired is a terminal operational status. Retired machines cannot be transitioned to another status.'
            : 'No operational status transitions are currently available for this machine.'}
        </div>
      ) : (
        <>
          <Select
            label="Target Operational Status"
            required
            value={targetStatus}
            onChange={(e) => {
              setTargetStatus(e.target.value);
              setConfirmRetire(false);
              setFieldErrors((prev) => ({ ...prev, status: undefined }));
            }}
            error={fieldErrors.status}
            options={allowedTargets.map((status) => ({
              value: status,
              label: formatMachineStatusLabel(status),
            }))}
          />

          <div className="flex flex-col gap-1">
            <label
              htmlFor="machine-status-reason"
              className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Transition Reason<span className="ml-0.5 text-rose-600">*</span>
            </label>
            <textarea
              id="machine-status-reason"
              rows={3}
              required
              value={reason}
              onChange={(e) => {
                setReason(e.target.value);
                setFieldErrors((prev) => ({ ...prev, reason: undefined }));
              }}
              placeholder="Explain why the operational status is changing (minimum 3 characters)..."
              className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
                fieldErrors.reason
                  ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
                  : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
              }`}
            />
            {fieldErrors.reason && (
              <span className="text-xs text-rose-600">{fieldErrors.reason}</span>
            )}
          </div>

          {isRetireTarget && (
            <div className="space-y-2 rounded-md border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-900">
              <p className="font-semibold">Permanent Operational Retirement Warning</p>
              <p>
                Transitioning to <strong>RETIRED</strong> permanently locks this machine against
                future edits and operational status transitions.
              </p>
              <label className="flex items-center gap-2 pt-1 font-medium">
                <input
                  type="checkbox"
                  checked={confirmRetire}
                  onChange={(e) => setConfirmRetire(e.target.checked)}
                />
                <span>I understand that retiring this machine is irreversible.</span>
              </label>
            </div>
          )}
        </>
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
        {allowedTargets.length > 0 && (
          <Button
            type="submit"
            variant={isRetireTarget ? 'danger' : 'primary'}
            isLoading={isPending}
            disabled={isPending || (isRetireTarget && !confirmRetire)}
          >
            Confirm Status Change
          </Button>
        )}
      </div>
    </form>
  );
}

export function MachineStatusTransitionModal({
  open,
  onClose,
  machine,
  isPending,
  errorMessage,
  onSubmit,
}: StatusTransitionModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={`Change Status — ${machine.machineCode}`}>
      {open ? (
        <StatusTransitionFormBody
          key={`${machine.id}-${machine.status}-${machine.updatedAt}`}
          machine={machine}
          onClose={onClose}
          isPending={isPending}
          errorMessage={errorMessage}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}

interface DeactivateModalProps {
  open: boolean;
  onClose: () => void;
  machine: MachineDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: { reason: string }) => Promise<void>;
}

function DeactivateFormBody({
  machine,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<DeactivateModalProps, 'open'>) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [reasonError, setReasonError] = useState<string | undefined>();

  const isRunning = machine.status === 'RUNNING';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending || isRunning || !machine.isActive) {
      return;
    }

    const parsed = deactivateMachineFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message ?? 'Deactivation reason is required.');
      return;
    }

    setReasonError(undefined);
    await onSubmit({ reason: parsed.data.reason });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-md border border-amber-200 bg-amber-50 px-3.5 py-3 text-xs text-amber-900">
        <p className="font-semibold">Administrative Deactivation (Not Physical Deletion)</p>
        <p className="mt-1">
          Deactivating <strong>{machine.machineCode}</strong> marks the master record inactive while
          preserving all historical status records and audit trails. Unlike setting operational
          status to <strong>RETIRED</strong>, deactivation controls master-record availability
          without rewriting historical status transitions.
        </p>
      </div>

      {isRunning && (
        <div
          role="alert"
          className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs text-rose-700"
        >
          Running machines cannot be deactivated. Change the operational status out of RUNNING
          first.
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label
          htmlFor="machine-deactivate-reason"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Deactivation Reason<span className="ml-0.5 text-rose-600">*</span>
        </label>
        <textarea
          id="machine-deactivate-reason"
          rows={3}
          required
          disabled={isRunning || !machine.isActive}
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(undefined);
          }}
          placeholder="Document the administrative reason for deactivating this machine record..."
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
            reasonError
              ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
              : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
          }`}
        />
        {reasonError && <span className="text-xs text-rose-600">{reasonError}</span>}
      </div>

      {!isRunning && machine.isActive && (
        <label className="flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
          <input
            type="checkbox"
            checked={confirmed}
            onChange={(e) => setConfirmed(e.target.checked)}
          />
          <span>Confirm administrative deactivation of {machine.machineCode}.</span>
        </label>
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
        <Button
          type="submit"
          variant="danger"
          isLoading={isPending}
          disabled={isPending || isRunning || !machine.isActive || !confirmed}
        >
          Deactivate Machine
        </Button>
      </div>
    </form>
  );
}

export function MachineDeactivateModal({
  open,
  onClose,
  machine,
  isPending,
  errorMessage,
  onSubmit,
}: DeactivateModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={`Deactivate Machine — ${machine.machineCode}`}>
      {open ? (
        <DeactivateFormBody
          key={`${machine.id}-${String(machine.isActive)}-${machine.status}`}
          machine={machine}
          onClose={onClose}
          isPending={isPending}
          errorMessage={errorMessage}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}

interface ReasonModalProps {
  open: boolean;
  onClose: () => void;
  machine: MachineDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: { reason: string }) => Promise<void>;
}

function ReactivateFormBody({
  machine,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<ReasonModalProps, 'open'>) {
  const [reason, setReason] = useState('');
  const [reasonError, setReasonError] = useState<string | undefined>();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending || machine.isActive || machine.status === 'RETIRED') {
      return;
    }

    const parsed = reactivateMachineFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message ?? 'Reactivation reason is required.');
      return;
    }
    setReasonError(undefined);
    await onSubmit({ reason: parsed.data.reason });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-md border border-emerald-200 bg-emerald-50 px-3.5 py-3 text-xs text-emerald-900">
        Reactivating <strong>{machine.machineCode}</strong> restores the machine record to active
        register status. If maintenance holds are clear, shop-floor scheduling eligibility resumes.
      </div>

      <div className="flex flex-col gap-1">
        <label
          htmlFor="machine-reactivate-reason"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Reactivation Reason<span className="ml-0.5 text-rose-600">*</span>
        </label>
        <textarea
          id="machine-reactivate-reason"
          rows={3}
          required
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(undefined);
          }}
          placeholder="Document why this machine is being reactivated (minimum 3 characters)..."
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
            reasonError
              ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
              : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
          }`}
        />
        {reasonError && <span className="text-xs text-rose-600">{reasonError}</span>}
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
          Reactivate Machine
        </Button>
      </div>
    </form>
  );
}

export function MachineReactivateModal({
  open,
  onClose,
  machine,
  isPending,
  errorMessage,
  onSubmit,
}: ReasonModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={`Reactivate Machine — ${machine.machineCode}`}>
      {open ? (
        <ReactivateFormBody
          key={`${machine.id}-reactivate-${String(machine.isActive)}`}
          machine={machine}
          onClose={onClose}
          isPending={isPending}
          errorMessage={errorMessage}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}

function RetireFormBody({
  machine,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<ReasonModalProps, 'open'>) {
  const [reason, setReason] = useState('');
  const [confirmed, setConfirmed] = useState(false);
  const [reasonError, setReasonError] = useState<string | undefined>();

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending || machine.status === 'RETIRED' || !confirmed) {
      return;
    }

    const parsed = retireMachineFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setReasonError(parsed.error.issues[0]?.message ?? 'Retirement reason is required.');
      return;
    }
    setReasonError(undefined);
    await onSubmit({ reason: parsed.data.reason });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-md border border-rose-200 bg-rose-50 px-3.5 py-3 text-xs text-rose-900">
        <p className="font-semibold">Permanent Machine Retirement</p>
        <p className="mt-1">
          Retiring <strong>{machine.machineCode}</strong> permanently sets its status to{' '}
          <strong>RETIRED</strong>, prevents reactivation or assignment, and preserves all audit
          and historical shop-floor records.
        </p>
      </div>

      <div className="flex flex-col gap-1">
        <label
          htmlFor="machine-retire-reason"
          className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
        >
          Retirement Reason<span className="ml-0.5 text-rose-600">*</span>
        </label>
        <textarea
          id="machine-retire-reason"
          rows={3}
          required
          value={reason}
          onChange={(e) => {
            setReason(e.target.value);
            setReasonError(undefined);
          }}
          placeholder="Document permanent retirement justification..."
          className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
            reasonError
              ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
              : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
          }`}
        />
        {reasonError && <span className="text-xs text-rose-600">{reasonError}</span>}
      </div>

      <label className="flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
        <input
          type="checkbox"
          checked={confirmed}
          onChange={(e) => setConfirmed(e.target.checked)}
        />
        <span>I understand that permanently retiring {machine.machineCode} cannot be undone.</span>
      </label>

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
        <Button
          type="submit"
          variant="danger"
          isLoading={isPending}
          disabled={isPending || !confirmed}
        >
          Retire Machine
        </Button>
      </div>
    </form>
  );
}

export function MachineRetireModal({
  open,
  onClose,
  machine,
  isPending,
  errorMessage,
  onSubmit,
}: ReasonModalProps) {
  return (
    <Modal open={open} onClose={onClose} title={`Retire Machine — ${machine.machineCode}`}>
      {open ? (
        <RetireFormBody
          key={`${machine.id}-retire-${machine.status}`}
          machine={machine}
          onClose={onClose}
          isPending={isPending}
          errorMessage={errorMessage}
          onSubmit={onSubmit}
        />
      ) : null}
    </Modal>
  );
}
