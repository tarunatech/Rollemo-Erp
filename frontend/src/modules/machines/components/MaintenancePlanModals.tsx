import { Plus, Trash2 } from 'lucide-react';
import { useState, type FormEvent } from 'react';
import { Button, Input, Modal, Select } from '@/components/ui';
import {
  createMaintenancePlanFormSchema,
  deactivateMaintenancePlanFormSchema,
  postponeMaintenancePlanFormSchema,
} from '../schemas/maintenance.schema';
import type { MachineRecord } from '../types/machines.types';
import {
  PM_RECURRENCE_UNITS,
  type CreateMaintenancePlanInput,
  type GeneratePmSchedulesResponse,
  type MaintenanceChecklistTemplateItem,
  type MaintenancePlanRecord,
  type PmRecurrenceUnit,
  type UpdateMaintenancePlanInput,
} from '../types/maintenance.types';
import { formatPmRecurrenceLabel } from '../utils/maintenanceFormat';

interface MaintenancePlanFormModalProps {
  open: boolean;
  onClose: () => void;
  mode: 'create' | 'edit';
  machines: MachineRecord[];
  initialMachineId?: string;
  existingPlan?: MaintenancePlanRecord;
  isPending: boolean;
  errorMessage: string | null;
  onCreate?: (payload: CreateMaintenancePlanInput) => Promise<void>;
  onUpdate?: (payload: UpdateMaintenancePlanInput) => Promise<void>;
}

function PlanFormBody({
  mode,
  machines,
  initialMachineId,
  existingPlan,
  onClose,
  isPending,
  errorMessage,
  onCreate,
  onUpdate,
}: Omit<MaintenancePlanFormModalProps, 'open'>) {
  const activeMachines = machines.filter((m) => m.isActive && m.status !== 'RETIRED');
  const [machineId, setMachineId] = useState(
    existingPlan?.machineId ?? initialMachineId ?? activeMachines[0]?.id ?? '',
  );
  const [planCode, setPlanCode] = useState(existingPlan?.planCode ?? '');
  const [planName, setPlanName] = useState(existingPlan?.planName ?? '');
  const [maintenanceCategory, setMaintenanceCategory] = useState(
    existingPlan?.maintenanceCategory ?? 'PREVENTIVE_INSPECTION',
  );
  const [description, setDescription] = useState(existingPlan?.description ?? '');
  const [recurrenceUnit, setRecurrenceUnit] = useState<PmRecurrenceUnit>(
    existingPlan?.recurrenceUnit ?? 'MONTHLY',
  );
  const [intervalValue, setIntervalValue] = useState(String(existingPlan?.intervalValue ?? 1));
  const [anchorDate, setAnchorDate] = useState(existingPlan?.anchorDate ?? '');
  const [leadTimeDays, setLeadTimeDays] = useState(String(existingPlan?.leadTimeDays ?? 3));
  const [requiresVerification, setRequiresVerification] = useState(
    existingPlan?.requiresVerification ?? true,
  );
  const [maxPostponementsPerCycle, setMaxPostponementsPerCycle] = useState(
    existingPlan?.maxPostponementsPerCycle !== null &&
      existingPlan?.maxPostponementsPerCycle !== undefined
      ? String(existingPlan.maxPostponementsPerCycle)
      : '',
  );
  const [maxPostponementExtensionDays, setMaxPostponementExtensionDays] = useState(
    existingPlan?.maxPostponementExtensionDays !== null &&
      existingPlan?.maxPostponementExtensionDays !== undefined
      ? String(existingPlan.maxPostponementExtensionDays)
      : '',
  );
  const [checklist, setChecklist] = useState<MaintenanceChecklistTemplateItem[]>(
    existingPlan?.checklistTemplateJson ?? [],
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const addChecklistStep = () => {
    const idx = checklist.length + 1;
    setChecklist((prev) => [
      ...prev,
      {
        stepKey: `step_${idx}`,
        label: '',
        instructions: null,
        isRequired: true,
      },
    ]);
  };

  const removeChecklistStep = (idx: number) => {
    setChecklist((prev) => prev.filter((_, i) => i !== idx));
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const parsed = createMaintenancePlanFormSchema.safeParse({
      machineId,
      planCode: mode === 'edit' ? (existingPlan?.planCode ?? planCode) : planCode,
      planName,
      maintenanceCategory,
      description,
      recurrenceUnit: mode === 'edit' ? (existingPlan?.recurrenceUnit ?? recurrenceUnit) : recurrenceUnit,
      intervalValue: mode === 'edit' ? (existingPlan?.intervalValue ?? intervalValue) : intervalValue,
      anchorDate: mode === 'edit' ? (existingPlan?.anchorDate ?? anchorDate) : anchorDate,
      leadTimeDays,
      requiresVerification,
      maxPostponementsPerCycle,
      maxPostponementExtensionDays,
      checklistTemplate: checklist,
    });

    if (!parsed.success) {
      const next: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path.join('.');
        if (!next[key]) next[key] = issue.message;
      }
      setFieldErrors(next);
      return;
    }

    setFieldErrors({});
    const cleanChecklist = parsed.data.checklistTemplate.map((step) => ({
      stepKey: step.stepKey,
      label: step.label,
      instructions: step.instructions?.trim() || null,
      isRequired: step.isRequired,
    }));

    if (mode === 'create' && onCreate) {
      await onCreate({
        machineId: parsed.data.machineId,
        planCode: parsed.data.planCode,
        planName: parsed.data.planName,
        maintenanceCategory: parsed.data.maintenanceCategory,
        description: parsed.data.description?.trim() || null,
        recurrenceUnit: parsed.data.recurrenceUnit,
        intervalValue: parsed.data.intervalValue,
        anchorDate: parsed.data.anchorDate,
        leadTimeDays: parsed.data.leadTimeDays,
        requiresVerification: parsed.data.requiresVerification,
        maxPostponementsPerCycle:
          parsed.data.maxPostponementsPerCycle === '' ||
          parsed.data.maxPostponementsPerCycle === undefined
            ? null
            : Number(parsed.data.maxPostponementsPerCycle),
        maxPostponementExtensionDays:
          parsed.data.maxPostponementExtensionDays === '' ||
          parsed.data.maxPostponementExtensionDays === undefined
            ? null
            : Number(parsed.data.maxPostponementExtensionDays),
        checklistTemplate: cleanChecklist,
      });
    } else if (mode === 'edit' && onUpdate) {
      await onUpdate({
        planName: parsed.data.planName,
        maintenanceCategory: parsed.data.maintenanceCategory,
        description: parsed.data.description?.trim() || null,
        leadTimeDays: parsed.data.leadTimeDays,
        requiresVerification: parsed.data.requiresVerification,
        maxPostponementsPerCycle:
          parsed.data.maxPostponementsPerCycle === '' ||
          parsed.data.maxPostponementsPerCycle === undefined
            ? null
            : Number(parsed.data.maxPostponementsPerCycle),
        maxPostponementExtensionDays:
          parsed.data.maxPostponementExtensionDays === '' ||
          parsed.data.maxPostponementExtensionDays === undefined
            ? null
            : Number(parsed.data.maxPostponementExtensionDays),
        checklistTemplate: cleanChecklist,
      });
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="max-h-[75vh] space-y-4 overflow-y-auto pr-1">
      {mode === 'create' ? (
        <Select
          name="planMachineId"
          label="Machine *"
          value={machineId}
          onChange={(e) => setMachineId(e.target.value)}
          error={fieldErrors.machineId}
          options={[
            { value: '', label: 'Select active machine...' },
            ...activeMachines.map((m) => ({
              value: m.id,
              label: `${m.machineCode} — ${m.machineName}`,
            })),
          ]}
        />
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Input
          name="planCode"
          label="Plan Code *"
          value={planCode}
          disabled={mode === 'edit'}
          onChange={(e) => setPlanCode(e.target.value)}
          placeholder="PM-SPINDLE-01"
          error={fieldErrors.planCode}
        />
        <Input
          name="maintenanceCategory"
          label="Category *"
          value={maintenanceCategory}
          onChange={(e) => setMaintenanceCategory(e.target.value)}
          placeholder="SPINDLE_SERVICE"
          error={fieldErrors.maintenanceCategory}
        />
      </div>

      <Input
        name="planName"
        label="Plan Name *"
        value={planName}
        onChange={(e) => setPlanName(e.target.value)}
        placeholder="Monthly Spindle Runout & Lubrication Check"
        error={fieldErrors.planName}
      />

      {mode === 'create' ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <Select
            name="recurrenceUnit"
            label="Recurrence *"
            value={recurrenceUnit}
            onChange={(e) => setRecurrenceUnit(e.target.value as PmRecurrenceUnit)}
            error={fieldErrors.recurrenceUnit}
            options={PM_RECURRENCE_UNITS.map((unit) => ({
              value: unit,
              label: formatPmRecurrenceLabel(unit),
            }))}
          />
          <Input
            name="intervalValue"
            type="number"
            min={1}
            label="Interval *"
            value={intervalValue}
            onChange={(e) => setIntervalValue(e.target.value)}
            error={fieldErrors.intervalValue}
          />
          <Input
            name="anchorDate"
            type="date"
            label="Anchor Date *"
            value={anchorDate}
            onChange={(e) => setAnchorDate(e.target.value)}
            error={fieldErrors.anchorDate}
            hint="Fixed calendar recurrence base"
          />
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <Input
          name="leadTimeDays"
          type="number"
          min={0}
          max={365}
          label="Lead Days *"
          value={leadTimeDays}
          onChange={(e) => setLeadTimeDays(e.target.value)}
          error={fieldErrors.leadTimeDays}
        />
        <Input
          name="maxPostponementsPerCycle"
          type="number"
          min={1}
          label="Max Postponements"
          value={maxPostponementsPerCycle}
          onChange={(e) => setMaxPostponementsPerCycle(e.target.value)}
          placeholder="Unset"
          error={fieldErrors.maxPostponementsPerCycle}
        />
        <Input
          name="maxPostponementExtensionDays"
          type="number"
          min={1}
          label="Max Extension Days"
          value={maxPostponementExtensionDays}
          onChange={(e) => setMaxPostponementExtensionDays(e.target.value)}
          placeholder="Unset"
          error={fieldErrors.maxPostponementExtensionDays}
        />
      </div>

      <div className="flex flex-col gap-1">
        <label htmlFor="plan-description" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Description
        </label>
        <textarea
          id="plan-description"
          rows={2}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          placeholder="Scope, isolation instructions, OEM inspection references..."
          className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
        />
      </div>

      <label className="flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs font-medium text-[#1E1F22]">
        <input
          type="checkbox"
          checked={requiresVerification}
          onChange={(e) => setRequiresVerification(e.target.checked)}
          className="h-4 w-4 rounded border-[#E5E2DA]"
        />
        Require independent verification before machine release
      </label>

      <div className="space-y-2 rounded-md border border-[#E5E2DA] p-3">
        <div className="flex items-center justify-between gap-2">
          <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Checklist Template ({checklist.length})
          </span>
          <Button
            type="button"
            size="sm"
            variant="outline"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={addChecklistStep}
          >
            Add Step
          </Button>
        </div>

        {checklist.length === 0 ? (
          <p className="text-xs text-[#5C5F66]">No checklist steps configured.</p>
        ) : (
          <div className="space-y-2">
            {checklist.map((step, idx) => (
              <div
                key={`${idx}-${step.stepKey}`}
                className="grid grid-cols-1 gap-2 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2 sm:grid-cols-12 sm:items-end"
              >
                <div className="sm:col-span-4">
                  <Input
                    label="Key *"
                    value={step.stepKey}
                    onChange={(e) =>
                      setChecklist((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, stepKey: e.target.value } : item)),
                      )
                    }
                    error={fieldErrors[`checklistTemplate.${idx}.stepKey`]}
                  />
                </div>
                <div className="sm:col-span-5">
                  <Input
                    label="Label *"
                    value={step.label}
                    onChange={(e) =>
                      setChecklist((prev) =>
                        prev.map((item, i) => (i === idx ? { ...item, label: e.target.value } : item)),
                      )
                    }
                    error={fieldErrors[`checklistTemplate.${idx}.label`]}
                  />
                </div>
                <div className="flex items-center justify-between gap-2 sm:col-span-3">
                  <label className="flex items-center gap-1.5 text-xs text-[#1E1F22]">
                    <input
                      type="checkbox"
                      checked={step.isRequired}
                      onChange={(e) =>
                        setChecklist((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, isRequired: e.target.checked } : item,
                          ),
                        )
                      }
                    />
                    Required
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove step ${idx + 1}`}
                    onClick={() => removeChecklistStep(idx)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-rose-600" />
                  </Button>
                </div>
              </div>
            ))}
          </div>
        )}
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
          {mode === 'create' ? 'Create PM Plan' : 'Save Changes'}
        </Button>
      </div>
    </form>
  );
}

export function MaintenancePlanFormModal(props: MaintenancePlanFormModalProps) {
  return (
    <Modal
      open={props.open}
      onClose={props.onClose}
      title={props.mode === 'create' ? 'Create Preventive Maintenance Plan' : 'Edit PM Plan'}
    >
      {props.open ? <PlanFormBody {...props} /> : null}
    </Modal>
  );
}

interface PostponePlanModalProps {
  open: boolean;
  onClose: () => void;
  plan: MaintenancePlanRecord;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (payload: { revisedDueDate: string; reason: string }) => Promise<void>;
}

function PostponeBody({
  plan,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<PostponePlanModalProps, 'open'>) {
  const [revisedDueDate, setRevisedDueDate] = useState('');
  const [reason, setReason] = useState('');
  const [fieldErrors, setFieldErrors] = useState<{ revisedDueDate?: string; reason?: string }>({});

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;

    const parsed = postponeMaintenancePlanFormSchema.safeParse({ revisedDueDate, reason });
    if (!parsed.success) {
      const next: { revisedDueDate?: string; reason?: string } = {};
      for (const issue of parsed.error.issues) {
        if (issue.path[0] === 'revisedDueDate' && !next.revisedDueDate) {
          next.revisedDueDate = issue.message;
        }
        if (issue.path[0] === 'reason' && !next.reason) {
          next.reason = issue.message;
        }
      }
      setFieldErrors(next);
      return;
    }

    if (parsed.data.revisedDueDate <= plan.nextDueDate) {
      setFieldErrors({
        revisedDueDate: `Revised due date must be strictly after current due date (${plan.nextDueDate}).`,
      });
      return;
    }

    setFieldErrors({});
    await onSubmit(parsed.data);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <div className="grid grid-cols-2 gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
        <div>
          <span className="font-semibold uppercase text-[#5C5F66]">Nominal Scheduled Date</span>
          <p className="mt-0.5 font-mono text-sm font-semibold text-[#1E1F22]">{plan.nextNominalDate}</p>
        </div>
        <div>
          <span className="font-semibold uppercase text-[#5C5F66]">Current Due Date</span>
          <p className="mt-0.5 font-mono text-sm font-semibold text-[#1E1F22]">{plan.nextDueDate}</p>
        </div>
      </div>

      <p className="text-xs text-[#5C5F66]">
        Postponing shifts the current occurrence due date while preserving the original fixed-calendar
        nominal recurrence anchor ({plan.anchorDate}).
      </p>

      <Input
        name="revisedDueDate"
        type="date"
        label="Revised Due Date *"
        value={revisedDueDate}
        onChange={(e) => setRevisedDueDate(e.target.value)}
        error={fieldErrors.revisedDueDate}
      />

      <div className="flex flex-col gap-1">
        <label htmlFor="postpone-reason" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Approval Reason <span className="text-rose-600">*</span>
        </label>
        <textarea
          id="postpone-reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Specify customer batch priority or spare-part lead reason..."
          className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
        />
        {fieldErrors.reason && <span className="text-xs text-rose-600">{fieldErrors.reason}</span>}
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
          Approve Postponement
        </Button>
      </div>
    </form>
  );
}

export function PostponePlanModal(props: PostponePlanModalProps) {
  return (
    <Modal open={props.open} onClose={props.onClose} title={`Postpone ${props.plan.planCode}`}>
      {props.open ? <PostponeBody {...props} /> : null}
    </Modal>
  );
}

interface DeactivatePlanModalProps {
  open: boolean;
  onClose: () => void;
  planCode: string;
  isPending: boolean;
  errorMessage: string | null;
  onSubmit: (reason: string) => Promise<void>;
}

function DeactivatePlanBody({
  planCode,
  onClose,
  isPending,
  errorMessage,
  onSubmit,
}: Omit<DeactivatePlanModalProps, 'open'>) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    const parsed = deactivateMaintenancePlanFormSchema.safeParse({ reason });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? 'Reason is required.');
      return;
    }
    setError(null);
    await onSubmit(parsed.data.reason);
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-4">
      <p className="text-xs text-[#5C5F66]">
        Deactivating <strong>{planCode}</strong> stops future PM ticket generation while keeping any
        already open maintenance orders intact.
      </p>
      <div className="flex flex-col gap-1">
        <label htmlFor="deact-plan-reason" className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          Deactivation Reason <span className="text-rose-600">*</span>
        </label>
        <textarea
          id="deact-plan-reason"
          rows={3}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
          placeholder="Superseded by updated OEM schedule..."
          className="w-full rounded-md border border-[#E5E2DA] bg-white p-2.5 text-sm text-[#1E1F22] focus:outline-none focus:ring-2 focus:ring-[#F5B800]"
        />
        {error && <span className="text-xs text-rose-600">{error}</span>}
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
          Deactivate Plan
        </Button>
      </div>
    </form>
  );
}

export function DeactivatePlanModal(props: DeactivatePlanModalProps) {
  return (
    <Modal open={props.open} onClose={props.onClose} title={`Deactivate ${props.planCode}`}>
      {props.open ? <DeactivatePlanBody {...props} /> : null}
    </Modal>
  );
}

interface GenerateSchedulesModalProps {
  open: boolean;
  onClose: () => void;
  planId?: string;
  planLabel?: string;
  isPending: boolean;
  errorMessage: string | null;
  lastResult: GeneratePmSchedulesResponse | null;
  onSubmit: (payload: {
    asOfDate?: string;
    planId?: string;
    regenerateCancelled?: boolean;
  }) => Promise<void>;
}

export function GenerateSchedulesModal({
  open,
  onClose,
  planId,
  planLabel,
  isPending,
  errorMessage,
  lastResult,
  onSubmit,
}: GenerateSchedulesModalProps) {
  const [asOfDate, setAsOfDate] = useState('');
  const [regenerateCancelled, setRegenerateCancelled] = useState(false);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isPending) return;
    await onSubmit({
      asOfDate: asOfDate.trim() || undefined,
      planId: planId || undefined,
      regenerateCancelled,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={planLabel ? `Evaluate Schedules — ${planLabel}` : 'Generate PM Schedules'}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <Input
          name="asOfDate"
          type="date"
          label="Evaluation Date (Optional)"
          value={asOfDate}
          onChange={(e) => setAsOfDate(e.target.value)}
          hint="Leave blank to use the active organization timezone calendar date."
        />

        <label className="flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#1E1F22]">
          <input
            type="checkbox"
            checked={regenerateCancelled}
            onChange={(e) => setRegenerateCancelled(e.target.checked)}
          />
          Regenerate previously cancelled occurrence if still open for this nominal date
        </label>

        {errorMessage && (
          <div role="alert" className="rounded-md border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-700">
            {errorMessage}
          </div>
        )}

        {lastResult && (
          <div className="max-h-40 space-y-1 overflow-y-auto rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
            <p className="font-semibold text-[#1E1F22]">
              Evaluated as of {lastResult.asOfDate} ({lastResult.results.length} plan(s))
            </p>
            {lastResult.results.map((r) => (
              <div key={`${r.planId}-${r.nominalScheduledDate}`} className="flex justify-between gap-2 text-[#5C5F66]">
                <span className="truncate font-medium text-[#1E1F22]">{r.planCode}</span>
                <span className="font-mono">{r.action}</span>
              </div>
            ))}
          </div>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-[#E5E2DA] pt-3">
          <Button type="button" variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Close
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            Run Schedule Evaluation
          </Button>
        </div>
      </form>
    </Modal>
  );
}
