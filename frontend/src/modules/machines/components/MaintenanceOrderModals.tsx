import { useState, type FormEvent } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import type { EmployeeProfile } from '@/modules/admin/types/admin.types';
import {
  assignTechnicianFormSchema,
  cancelMaintenanceOrderFormSchema,
  createCorrectiveOrderFormSchema,
  releaseMaintenanceOrderFormSchema,
} from '../schemas/maintenance.schema';
import type { MachineRecord } from '../types/machines.types';
import {
  MAINTENANCE_SEVERITIES,
  type CompleteMaintenanceOrderInput,
  type CreateCorrectiveOrderInput,
  type MaintenanceChecklistExecutionItem,
  type MaintenanceOrderDetailRecord,
  type MaintenanceSeverity,
} from '../types/maintenance.types';
import { formatMaintenanceSeverityLabel } from '../utils/maintenanceFormat';

interface CreateBreakdownModalProps {
  open: boolean;
  onClose: () => void;
  machines: MachineRecord[];
  defaultMachineId?: string;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: CreateCorrectiveOrderInput) => Promise<void>;
}

function BreakdownFormBody({
  machines,
  defaultMachineId,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<CreateBreakdownModalProps, 'open'>) {
  const activeMachines = machines.filter((m) => m.isActive && m.status !== 'RETIRED');
  const [machineId, setMachineId] = useState(defaultMachineId ?? activeMachines[0]?.id ?? '');
  const [severity, setSeverity] = useState<MaintenanceSeverity>('HIGH');
  const [title, setTitle] = useState('');
  const [problemDescription, setProblemDescription] = useState('');
  const [dueDate, setDueDate] = useState('');
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const parsed = createCorrectiveOrderFormSchema.safeParse({
      machineId,
      severity,
      title,
      problemDescription,
      dueDate,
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
      machineId: parsed.data.machineId,
      severity: parsed.data.severity,
      title: parsed.data.title,
      problemDescription: parsed.data.problemDescription?.trim() || null,
      dueDate: parsed.data.dueDate?.trim() || null,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
        Reporting a corrective breakdown immediately activates a blocking maintenance hold and sets
        the machine to <strong>BREAKDOWN</strong> until independent verification and authorized
        return-to-service release.
      </div>

      {!defaultMachineId && (
        <Select
          name="breakdownMachineId"
          label="Machine *"
          value={machineId}
          onChange={(e) => setMachineId(e.target.value)}
          error={fieldErrors.machineId}
          options={[
            { value: '', label: 'Select active machine...' },
            ...activeMachines.map((m) => ({
              value: m.id,
              label: `${m.machineCode} — ${m.machineName} (${m.status})`,
            })),
          ]}
        />
      )}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Select
          name="breakdownSeverity"
          label="Severity *"
          value={severity}
          onChange={(e) => setSeverity(e.target.value as MaintenanceSeverity)}
          error={fieldErrors.severity}
          options={MAINTENANCE_SEVERITIES.map((s) => ({
            value: s,
            label: formatMaintenanceSeverityLabel(s),
          }))}
        />
        <Input
          name="breakdownDueDate"
          type="date"
          label="Target Due Date"
          value={dueDate}
          onChange={(e) => setDueDate(e.target.value)}
          error={fieldErrors.dueDate}
        />
      </div>

      <Input
        name="breakdownTitle"
        label="Breakdown Summary *"
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Spindle cooling pump seal leak / drive alarm..."
        error={fieldErrors.title}
      />

      <div className="flex flex-col gap-1">
        <label htmlFor="breakdown-desc" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Fault Symptoms & Operator Notes
        </label>
        <textarea
          id="breakdown-desc"
          rows={3}
          value={problemDescription}
          onChange={(e) => setProblemDescription(e.target.value)}
          placeholder="Observed alarm codes, noise, leak location, safety lockout state..."
          className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
        />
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
        <Button type="submit" variant="danger" size="sm" isLoading={isPending}>
          Report Breakdown & Hold Machine
        </Button>
      </div>
    </form>
  );
}

export function CreateBreakdownModal(props: CreateBreakdownModalProps) {
  return (
    <Modal open={props.open} onClose={props.onClose} title="Report Corrective Breakdown">
      {props.open ? <BreakdownFormBody {...props} /> : null}
    </Modal>
  );
}

interface AssignTechnicianModalProps {
  open: boolean;
  onClose: () => void;
  employees: EmployeeProfile[];
  currentEmployeeId: string | null;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (employeeId: string) => Promise<void>;
}

export function AssignTechnicianModal({
  open,
  onClose,
  employees,
  currentEmployeeId,
  isPending,
  errorMessage,
  onSubmit,
}: AssignTechnicianModalProps) {
  const [selectedId, setSelectedId] = useState(currentEmployeeId ?? '');
  const [manualId, setManualId] = useState('');
  const [error, setError] = useState<string | null>(null);

  const activeEmployees = employees.filter((e) => e.isActive && e.employmentStatus === 'ACTIVE');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    const candidate = activeEmployees.length > 0 ? selectedId : manualId;
    const parsed = assignTechnicianFormSchema.safeParse({ assignedEmployeeId: candidate });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Select a valid active technician.');
      return;
    }
    setError(null);
    await onSubmit(parsed.data.assignedEmployeeId);
  };

  return (
    <Modal open={open} onClose={onClose} title="Assign Maintenance Technician">
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {activeEmployees.length > 0 ? (
          <Select
            name="assignedEmployeeId"
            label="Active Employee *"
            value={selectedId}
            onChange={(e) => setSelectedId(e.target.value)}
            error={error ?? undefined}
            options={[
              { value: '', label: 'Select technician...' },
              ...activeEmployees.map((emp) => ({
                value: emp.id,
                label: `${emp.employeeCode} — ${emp.firstName} ${emp.lastName}${emp.designation ? ` (${emp.designation})` : ''}`,
              })),
            ]}
          />
        ) : (
          <Input
            name="assignedEmployeeUuid"
            label="Technician Employee ID (UUID) *"
            value={manualId}
            onChange={(e) => setManualId(e.target.value)}
            placeholder="00000000-0000-4000-8000-000000000000"
            error={error ?? undefined}
            hint="Active employee directory requires admin.employees.view; paste active employee UUID directly."
          />
        )}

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
            Assign Technician
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface StartOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: MaintenanceOrderDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: { notes?: string | null }) => Promise<void>;
}

export function StartOrderModal({
  open,
  onClose,
  order,
  isPending,
  errorMessage,
  onSubmit,
}: StartOrderModalProps) {
  const [notes, setNotes] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    await onSubmit({ notes: notes.trim() || null });
  };

  return (
    <Modal open={open} onClose={onClose} title={`Start Maintenance — ${order.ticketNumber}`}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-[#5C5F66]">
          {order.maintenanceType === 'PREVENTIVE'
            ? 'Starting preventive maintenance activates a blocking hold and transitions an IDLE machine to MAINTENANCE. Machines currently RUNNING must be stopped via Machine Master first.'
            : 'Starting corrective work records execution start time while keeping the active blocking hold enforced.'}
        </p>

        <div className="flex flex-col gap-1">
          <label htmlFor="start-notes" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Initial Inspection Notes
          </label>
          <textarea
            id="start-notes"
            rows={3}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Lockout/tagout applied, safety guards verified..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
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
            Start Work & Record Hold
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CompleteOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: MaintenanceOrderDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: CompleteMaintenanceOrderInput) => Promise<void>;
}

function CompleteOrderBody({
  order,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<CompleteOrderModalProps, 'open'>) {
  const [diagnosisSummary, setDiagnosisSummary] = useState(order.diagnosisSummary ?? '');
  const [workNotes, setWorkNotes] = useState(order.workNotes ?? '');
  const [downtimeMinutes, setDowntimeMinutes] = useState(
    order.downtimeMinutes !== null && order.downtimeMinutes !== undefined
      ? String(order.downtimeMinutes)
      : '',
  );
  const [checklist, setChecklist] = useState<MaintenanceChecklistExecutionItem[]>(
    order.checklistExecutionJson,
  );
  const [validationError, setValidationError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const missingRequired = checklist.find((item) => item.isRequired && !item.completed);
    if (missingRequired) {
      setValidationError(
        `Required checklist step "${missingRequired.label}" must be completed before marking work complete.`,
      );
      return;
    }

    let parsedMinutes: number | undefined;
    if (downtimeMinutes.trim() !== '') {
      const n = Number(downtimeMinutes);
      if (!Number.isInteger(n) || n < 0) {
        setValidationError('Downtime minutes must be a non-negative whole number.');
        return;
      }
      parsedMinutes = n;
    }

    setValidationError(null);
    await onSubmit({
      diagnosisSummary: diagnosisSummary.trim() || null,
      workNotes: workNotes.trim() || null,
      checklistExecution: checklist,
      downtimeMinutes: parsedMinutes,
    });
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
      <div className="rounded-md border border-blue-200 bg-blue-50 px-3 py-2 text-xs text-blue-900">
        Completing technician work moves the ticket to <strong>WORK_COMPLETED</strong> and records
        your identity as the repair completer. The blocking hold remains active until verification and
        authorized release.
      </div>

      {checklist.length > 0 && (
        <div className="space-y-2 rounded-md border border-[#E5E2DA] p-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Checklist Execution ({checklist.filter((c) => c.completed).length}/{checklist.length})
          </p>
          {checklist.map((item, idx) => (
            <div key={item.stepKey} className="space-y-1.5 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5">
              <label className="flex items-center gap-2 text-xs font-medium text-[#1E1F22]">
                <input
                  type="checkbox"
                  checked={item.completed}
                  onChange={(e) =>
                    setChecklist((prev) =>
                      prev.map((row, i) => (i === idx ? { ...row, completed: e.target.checked } : row)),
                    )
                  }
                />
                <span>
                  {item.label}
                  {item.isRequired && <span className="ml-1 text-rose-600">*</span>}
                </span>
              </label>
              <input
                type="text"
                value={item.notes ?? ''}
                onChange={(e) =>
                  setChecklist((prev) =>
                    prev.map((row, i) => (i === idx ? { ...row, notes: e.target.value } : row)),
                  )
                }
                placeholder="Measurement reading / step note (optional)"
                className="h-8 w-full rounded border border-[#E5E2DA] bg-white px-2 text-xs text-[#1E1F22]"
              />
            </div>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-1">
        <label htmlFor="comp-diag" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Root-Cause / Diagnosis Summary
        </label>
        <textarea
          id="comp-diag"
          rows={2}
          value={diagnosisSummary}
          onChange={(e) => setDiagnosisSummary(e.target.value)}
          className="w-full rounded-md border border-[#E5E2DA] bg-white p-2 text-sm text-[#1E1F22]"
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="comp-notes" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Repair & Spare-Parts Work Notes
        </label>
        <textarea
          id="comp-notes"
          rows={3}
          value={workNotes}
          onChange={(e) => setWorkNotes(e.target.value)}
          className="w-full rounded-md border border-[#E5E2DA] bg-white p-2 text-sm text-[#1E1F22]"
        />
      </div>

      <Input
        name="downtimeMinutes"
        type="number"
        min={0}
        label="Downtime Override (Minutes, Optional)"
        value={downtimeMinutes}
        onChange={(e) => setDowntimeMinutes(e.target.value)}
        hint="Leave blank to compute automatically from startedAt to completion."
      />

      {(validationError || errorMessage) && (
        <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
          {validationError ?? errorMessage}
        </div>
      )}

      <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
        <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
          Mark Work Complete
        </Button>
      </div>
    </form>
  );
}

export function CompleteOrderModal(props: CompleteOrderModalProps) {
  return (
    <Modal open={props.open} onClose={props.onClose} title={`Complete Work — ${props.order.ticketNumber}`}>
      {props.open ? <CompleteOrderBody {...props} /> : null}
    </Modal>
  );
}

interface VerifyOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: MaintenanceOrderDetailRecord;
  currentUserId: string;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (verificationNotes: string | null) => Promise<void>;
}

export function VerifyOrderModal({
  open,
  onClose,
  order,
  currentUserId,
  isPending,
  errorMessage,
  onSubmit,
}: VerifyOrderModalProps) {
  const [verificationNotes, setVerificationNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const isCriticalCorrective =
    order.maintenanceType === 'CORRECTIVE' && order.severity === 'CRITICAL';
  const hasIndependentEvidence = order.documents.some(
    (d) =>
      d.documentKind === 'VERIFICATION_EVIDENCE' &&
      d.uploadedByUserId !== null &&
      d.uploadedByUserId !== order.completedByUserId,
  );
  const isSelfCompleted = order.completedByUserId === currentUserId;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending || isSelfCompleted) return;
    if (isCriticalCorrective) {
      if (verificationNotes.trim().length < 5) {
        setLocalError('CRITICAL breakdowns require verification notes of at least 5 characters.');
        return;
      }
      if (!hasIndependentEvidence) {
        setLocalError(
          'CRITICAL breakdowns require at least one VERIFICATION_EVIDENCE document uploaded independently of the repair completer.',
        );
        return;
      }
    }
    setLocalError(null);
    await onSubmit(verificationNotes.trim() || null);
  };

  return (
    <Modal open={open} onClose={onClose} title={`Verify Maintenance — ${order.ticketNumber}`}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        {isSelfCompleted ? (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            Segregation violation: you completed this repair and cannot independently verify your own
            work (applies to all roles including SUPER_ADMIN).
          </div>
        ) : null}

        {isCriticalCorrective && !hasIndependentEvidence ? (
          <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
            This is a <strong>CRITICAL</strong> corrective breakdown. Upload a{' '}
            <strong>VERIFICATION_EVIDENCE</strong> attachment in Document Evidence before verifying.
          </div>
        ) : null}

        <div className="flex flex-col gap-1">
          <label htmlFor="verify-notes" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Verification Notes {isCriticalCorrective && <span className="text-rose-600">*</span>}
          </label>
          <textarea
            id="verify-notes"
            rows={3}
            value={verificationNotes}
            onChange={(e) => setVerificationNotes(e.target.value)}
            placeholder="Inspection readings, test run checks, safety interlock test results..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
        </div>

        {(localError || errorMessage) && (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {localError ?? errorMessage}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending} disabled={isSelfCompleted}>
            Confirm Independent Verification
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface ReleaseOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: MaintenanceOrderDetailRecord;
  currentUserId: string;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (releaseNotes: string) => Promise<void>;
}

export function ReleaseOrderModal({
  open,
  onClose,
  order,
  currentUserId,
  isPending,
  errorMessage,
  onSubmit,
}: ReleaseOrderModalProps) {
  const [releaseNotes, setReleaseNotes] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);
  const isSelfCompleted = order.completedByUserId === currentUserId;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending || isSelfCompleted) return;
    const parsed = releaseMaintenanceOrderFormSchema.safeParse({ releaseNotes });
    if (!parsed.success) {
      setLocalError(parsed.error.issues[0]?.message ?? 'Release notes required.');
      return;
    }
    setLocalError(null);
    await onSubmit(parsed.data.releaseNotes);
  };

  return (
    <Modal open={open} onClose={onClose} title={`Release Blocking Hold — ${order.ticketNumber}`}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="text-xs text-[#5C5F66]">
          Releasing clears this ticket&apos;s blocking hold and sets order status to{' '}
          <strong>RELEASED</strong>. The machine returns to <strong>IDLE</strong> only when zero
          other blocking holds remain. You can then complete formal ticket closure separately.
        </p>

        {isSelfCompleted && (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            Segregation violation: the repair completer cannot release this machine.
          </div>
        )}

        <div className="flex flex-col gap-1">
          <label htmlFor="release-notes" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Release Authorization Notes <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="release-notes"
            rows={3}
            value={releaseNotes}
            onChange={(e) => setReleaseNotes(e.target.value)}
            placeholder="All guards restored, test cuts verified, safe for production..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
        </div>

        {(localError || errorMessage) && (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {localError ?? errorMessage}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending} disabled={isSelfCompleted}>
            Release Hold
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CloseOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: MaintenanceOrderDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (closureNotes: string | null) => Promise<void>;
}

export function CloseOrderModal({
  open,
  onClose,
  order,
  isPending,
  errorMessage,
  onSubmit,
}: CloseOrderModalProps) {
  const [closureNotes, setClosureNotes] = useState('');

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    await onSubmit(closureNotes.trim() || null);
  };

  return (
    <Modal open={open} onClose={onClose} title={`Close Maintenance Ticket — ${order.ticketNumber}`}>
      <form onSubmit={handleSubmit} className="space-y-4">
        <p className="text-xs text-[#5C5F66]">
          Formally closes this <strong>RELEASED</strong> maintenance order (
          <strong>RELEASED → CLOSED</strong>). Closed orders become permanent read-only historical
          records.
        </p>

        <div className="flex flex-col gap-1">
          <label htmlFor="closure-notes" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Closure Sign-off Notes
          </label>
          <textarea
            id="closure-notes"
            rows={3}
            value={closureNotes}
            onChange={(e) => setClosureNotes(e.target.value)}
            placeholder="Documentation complete, spare parts reconciled..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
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
            Close Order
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CancelOrderModalProps {
  open: boolean;
  onClose: () => void;
  order: MaintenanceOrderDetailRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (reason: string) => Promise<void>;
}

export function CancelOrderModal({
  open,
  onClose,
  order,
  isPending,
  errorMessage,
  onSubmit,
}: CancelOrderModalProps) {
  const [reason, setReason] = useState('');
  const [localError, setLocalError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    const parsed = cancelMaintenanceOrderFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setLocalError(parsed.error.issues[0]?.message ?? 'Reason is required.');
      return;
    }
    setLocalError(null);
    await onSubmit(parsed.data.reason);
  };

  return (
    <Modal open={open} onClose={onClose} title={`Cancel Order — ${order.ticketNumber}`}>
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <p className="text-xs text-[#5C5F66]">
          Cancelling clears this order&apos;s blocking hold (if active). Completed or verified work
          cannot be cancelled and must proceed through verification and release.
        </p>
        <div className="flex flex-col gap-1">
          <label htmlFor="cancel-order-reason" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Cancellation Reason <span className="text-rose-600">*</span>
          </label>
          <textarea
            id="cancel-order-reason"
            rows={3}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="Duplicate report or scheduled cycle superseded..."
            className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
          />
        </div>

        {(localError || errorMessage) && (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {localError ?? errorMessage}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Back
          </Button>
          <Button type="submit" variant="danger" size="sm" isLoading={isPending}>
            Confirm Cancellation
          </Button>
        </div>
      </form>
    </Modal>
  );
}
