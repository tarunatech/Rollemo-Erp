import { Plus, Trash2 } from 'lucide-react';
import { useId, useState, type FormEvent } from 'react';
import { Button, Card, Input, Select } from '@/components/ui';
import {
  validateMachineFormValues,
  type CapacityMetricDraft,
  type MachineFormFieldErrors,
  type MachineFormValues,
  type ValidatedMachineFormPayload,
} from '../schemas/machines.schema';
import {
  INITIAL_MACHINE_OPERATIONAL_STATUSES,
  POWER_REQUIREMENT_UNITS,
  type MachineCategoryRecord,
  type MachineDetailRecord,
} from '../types/machines.types';
import { formatMachineStatusLabel } from '../utils/machineFormat';

interface MachineFormProps {
  mode: 'create' | 'edit';
  categories: readonly MachineCategoryRecord[];
  initialMachine?: MachineDetailRecord;
  isSubmitting: boolean;
  apiErrorMessage: string | null;
  submitLabel: string;
  onCancel: () => void;
  onSubmit: (payload: ValidatedMachineFormPayload) => Promise<void>;
}

function buildInitialValues(
  mode: 'create' | 'edit',
  machine?: MachineDetailRecord,
  categories?: readonly MachineCategoryRecord[],
): MachineFormValues {
  if (mode === 'edit' && machine) {
    const specs = machine.specificationsJson ?? {};
    const metrics = (specs.capacityMetrics ?? []).map((m, idx) => ({
      rowId: `existing-${idx}-${m.key}`,
      key: m.key,
      label: m.label,
      value: String(m.value),
      unit: m.unit ?? '',
    }));

    return {
      machineCode: machine.machineCode,
      machineName: machine.machineName,
      categoryId: machine.categoryId,
      manufacturer: machine.manufacturer ?? '',
      model: machine.model ?? '',
      serialNumber: machine.serialNumber ?? '',
      assetTag: machine.assetTag ?? '',
      commissioningDate: machine.commissioningDate ?? '',
      locationDescription: machine.locationDescription ?? '',
      initialStatus: 'IDLE',
      statusReason: '',
      notes: machine.notes ?? '',
      specSummary: specs.summary ?? '',
      specController: specs.controller ?? '',
      specPowerValue:
        specs.powerRequirement?.value !== undefined
          ? String(specs.powerRequirement.value)
          : '',
      specPowerUnit: specs.powerRequirement?.unit ?? 'kW',
      specAxesCount:
        specs.axesCount !== null && specs.axesCount !== undefined
          ? String(specs.axesCount)
          : '',
      specNotes: specs.notes ?? '',
      capacityMetrics: metrics,
    };
  }

  return {
    machineCode: '',
    machineName: '',
    categoryId: categories && categories.length === 1 ? categories[0].id : '',
    manufacturer: '',
    model: '',
    serialNumber: '',
    assetTag: '',
    commissioningDate: '',
    locationDescription: '',
    initialStatus: 'IDLE',
    statusReason: '',
    notes: '',
    specSummary: '',
    specController: '',
    specPowerValue: '',
    specPowerUnit: 'kW',
    specAxesCount: '',
    specNotes: '',
    capacityMetrics: [],
  };
}

export function MachineForm({
  mode,
  categories,
  initialMachine,
  isSubmitting,
  apiErrorMessage,
  submitLabel,
  onCancel,
  onSubmit,
}: MachineFormProps) {
  const formUid = useId();
  const [values, setValues] = useState<MachineFormValues>(() =>
    buildInitialValues(mode, initialMachine, categories),
  );
  const [errors, setErrors] = useState<MachineFormFieldErrors>({});
  const [metricCounter, setMetricCounter] = useState(1);

  const setField = <K extends keyof MachineFormValues>(
    field: K,
    nextValue: MachineFormValues[K],
  ) => {
    setValues((prev) => ({ ...prev, [field]: nextValue }));
    if (errors[field]) {
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    }
  };

  const handleAddMetricRow = () => {
    const nextRow: CapacityMetricDraft = {
      rowId: `${formUid}-metric-${metricCounter}`,
      key: '',
      label: '',
      value: '',
      unit: '',
    };
    setMetricCounter((prev) => prev + 1);
    setValues((prev) => ({
      ...prev,
      capacityMetrics: [...prev.capacityMetrics, nextRow],
    }));
  };

  const handleUpdateMetricRow = (
    rowId: string,
    field: 'key' | 'label' | 'value' | 'unit',
    nextValue: string,
  ) => {
    setValues((prev) => ({
      ...prev,
      capacityMetrics: prev.capacityMetrics.map((row) =>
        row.rowId === rowId ? { ...row, [field]: nextValue } : row,
      ),
    }));
    if (errors.capacityMetricRows?.[rowId]) {
      setErrors((prev) => {
        const nextRows = { ...prev.capacityMetricRows };
        delete nextRows[rowId];
        return { ...prev, capacityMetricRows: nextRows };
      });
    }
  };

  const handleRemoveMetricRow = (rowId: string) => {
    setValues((prev) => ({
      ...prev,
      capacityMetrics: prev.capacityMetrics.filter((row) => row.rowId !== rowId),
    }));
    if (errors.capacityMetricRows?.[rowId]) {
      setErrors((prev) => {
        const nextRows = { ...prev.capacityMetricRows };
        delete nextRows[rowId];
        return { ...prev, capacityMetricRows: nextRows };
      });
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (isSubmitting) {
      return;
    }

    const validated = validateMachineFormValues(values, mode);
    if (validated.errors) {
      setErrors(validated.errors);
      return;
    }

    setErrors({});
    if (validated.data) {
      await onSubmit(validated.data);
    }
  };

  return (
    <form onSubmit={handleSubmit} noValidate className="space-y-6">
      {apiErrorMessage && (
        <div
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-700"
        >
          {apiErrorMessage}
        </div>
      )}

      <Card
        title="Machine Identification & Classification"
        subtitle="Unique machine code, display name, engineering category, and asset details"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
          <Input
            label="Machine Code"
            required
            placeholder="e.g. CNC-T-01"
            value={values.machineCode}
            onChange={(e) => setField('machineCode', e.target.value)}
            error={errors.machineCode}
            hint="Alphanumeric, dashes or underscores; normalized to uppercase."
          />

          <Input
            label="Machine Name"
            required
            placeholder="e.g. Haas ST-20 CNC Lathe"
            value={values.machineName}
            onChange={(e) => setField('machineName', e.target.value)}
            error={errors.machineName}
          />

          <Select
            label="Engineering Category"
            required
            value={values.categoryId}
            onChange={(e) => setField('categoryId', e.target.value)}
            error={errors.categoryId}
            options={[
              { value: '', label: 'Select category...' },
              ...categories.map((cat) => ({
                value: cat.id,
                label: cat.name,
              })),
            ]}
          />

          <Input
            label="Manufacturer"
            placeholder="e.g. Haas / Mazak / Trumpf"
            value={values.manufacturer}
            onChange={(e) => setField('manufacturer', e.target.value)}
            error={errors.manufacturer}
          />

          <Input
            label="Model"
            placeholder="e.g. ST-20Y"
            value={values.model}
            onChange={(e) => setField('model', e.target.value)}
            error={errors.model}
          />

          <Input
            label="Serial Number"
            placeholder="Optional OEM serial"
            value={values.serialNumber}
            onChange={(e) => setField('serialNumber', e.target.value)}
            error={errors.serialNumber}
          />

          <Input
            label="Asset Tag"
            placeholder="e.g. AST-MC-014"
            value={values.assetTag}
            onChange={(e) => setField('assetTag', e.target.value)}
            error={errors.assetTag}
          />

          <Input
            label="Commissioning Date"
            type="date"
            value={values.commissioningDate}
            onChange={(e) => setField('commissioningDate', e.target.value)}
            error={errors.commissioningDate}
          />

          <Input
            label="Location Description"
            placeholder="e.g. Bay A — Turning Cell 1"
            value={values.locationDescription}
            onChange={(e) => setField('locationDescription', e.target.value)}
            error={errors.locationDescription}
          />

          {mode === 'create' && (
            <>
              <Select
                label="Initial Operational Status"
                value={values.initialStatus}
                onChange={(e) =>
                  setField(
                    'initialStatus',
                    e.target.value as MachineFormValues['initialStatus'],
                  )
                }
                options={INITIAL_MACHINE_OPERATIONAL_STATUSES.map((status) => ({
                  value: status,
                  label: formatMachineStatusLabel(status),
                }))}
              />

              <div className="md:col-span-2">
                <Input
                  label="Initial Status Note"
                  placeholder="Optional commissioning or handover note"
                  value={values.statusReason}
                  onChange={(e) => setField('statusReason', e.target.value)}
                  error={errors.statusReason}
                />
              </div>
            </>
          )}
        </div>

        <div className="mt-4 flex flex-col gap-1">
          <label
            htmlFor={`${formUid}-notes`}
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Master Notes
          </label>
          <textarea
            id={`${formUid}-notes`}
            rows={3}
            value={values.notes}
            onChange={(e) => setField('notes', e.target.value)}
            placeholder="Operational notes or general machine master remarks..."
            className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
              errors.notes
                ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
                : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
            }`}
          />
          {errors.notes && <span className="text-xs text-rose-600">{errors.notes}</span>}
        </div>
      </Card>

      <Card
        title="Technical Specifications"
        subtitle="Structured specifications validated against backend JSON contract"
      >
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-4">
          <div className="md:col-span-2 lg:col-span-4">
            <Input
              label="Specification Summary"
              placeholder="Concise summary of machine envelope & configuration"
              value={values.specSummary}
              onChange={(e) => setField('specSummary', e.target.value)}
              error={errors.specSummary}
            />
          </div>

          <Input
            label="Controller"
            placeholder="e.g. Fanuc 0i-TF"
            value={values.specController}
            onChange={(e) => setField('specController', e.target.value)}
            error={errors.specController}
          />

          <Input
            label="Power Value"
            type="number"
            step="any"
            min="0.01"
            placeholder="e.g. 22.5"
            value={values.specPowerValue}
            onChange={(e) => setField('specPowerValue', e.target.value)}
            error={errors.specPowerValue}
          />

          <Select
            label="Power Unit"
            value={values.specPowerUnit}
            onChange={(e) =>
              setField(
                'specPowerUnit',
                e.target.value as MachineFormValues['specPowerUnit'],
              )
            }
            options={POWER_REQUIREMENT_UNITS.map((unit) => ({
              value: unit,
              label: unit,
            }))}
          />

          <Input
            label="Axes Count"
            type="number"
            step="1"
            min="1"
            max="12"
            placeholder="1–12"
            value={values.specAxesCount}
            onChange={(e) => setField('specAxesCount', e.target.value)}
            error={errors.specAxesCount}
          />
        </div>

        <div className="mt-4 flex flex-col gap-1">
          <label
            htmlFor={`${formUid}-spec-notes`}
            className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Specification Notes
          </label>
          <textarea
            id={`${formUid}-spec-notes`}
            rows={2}
            value={values.specNotes}
            onChange={(e) => setField('specNotes', e.target.value)}
            placeholder="Additional technical notes..."
            className={`w-full rounded-md border bg-white px-3 py-2 text-sm text-[#1E1F22] placeholder:text-[#8E929B] focus:outline-none focus:ring-2 ${
              errors.specNotes
                ? 'border-rose-500 focus:border-rose-500 focus:ring-rose-200'
                : 'border-[#E5E2DA] focus:border-[#F5B800] focus:ring-[#F5B800]/30'
            }`}
          />
          {errors.specNotes && (
            <span className="text-xs text-rose-600">{errors.specNotes}</span>
          )}
        </div>

        <div className="mt-6 space-y-3 border-t border-[#E5E2DA] pt-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-xs font-bold uppercase tracking-wide text-[#1E1F22]">
                Capacity Metrics
              </h3>
              <p className="text-xs text-[#5C5F66]">
                Add key/value parameters (max 30, lowercase snake_case keys).
              </p>
            </div>
            <Button
              type="button"
              size="sm"
              variant="outline"
              leftIcon={<Plus className="h-3.5 w-3.5" />}
              disabled={values.capacityMetrics.length >= 30}
              onClick={handleAddMetricRow}
            >
              Add Metric
            </Button>
          </div>

          {errors.capacityMetrics && (
            <p className="text-xs text-rose-600">{errors.capacityMetrics}</p>
          )}

          {values.capacityMetrics.length === 0 ? (
            <p className="rounded-md border border-dashed border-[#E5E2DA] bg-[#FAF9F5] px-4 py-3 text-xs text-[#5C5F66]">
              No capacity metrics added yet.
            </p>
          ) : (
            <div className="space-y-3">
              {values.capacityMetrics.map((row, idx) => {
                const rowErr = errors.capacityMetricRows?.[row.rowId];
                return (
                  <div
                    key={row.rowId}
                    className="grid grid-cols-1 gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 md:grid-cols-12"
                  >
                    <div className="md:col-span-3">
                      <Input
                        label={`Key #${idx + 1}`}
                        placeholder="max_rpm"
                        value={row.key}
                        onChange={(e) => handleUpdateMetricRow(row.rowId, 'key', e.target.value)}
                        error={rowErr?.key}
                      />
                    </div>
                    <div className="md:col-span-3">
                      <Input
                        label="Label"
                        placeholder="Max Spindle Speed"
                        value={row.label}
                        onChange={(e) =>
                          handleUpdateMetricRow(row.rowId, 'label', e.target.value)
                        }
                        error={rowErr?.label}
                      />
                    </div>
                    <div className="md:col-span-3">
                      <Input
                        label="Value"
                        placeholder="4500"
                        value={row.value}
                        onChange={(e) =>
                          handleUpdateMetricRow(row.rowId, 'value', e.target.value)
                        }
                        error={rowErr?.value}
                      />
                    </div>
                    <div className="md:col-span-2">
                      <Input
                        label="Unit"
                        placeholder="RPM"
                        value={row.unit}
                        onChange={(e) =>
                          handleUpdateMetricRow(row.rowId, 'unit', e.target.value)
                        }
                        error={rowErr?.unit}
                      />
                    </div>
                    <div className="flex items-end md:col-span-1 md:justify-end">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`Remove metric ${idx + 1}`}
                        onClick={() => handleRemoveMetricRow(row.rowId)}
                      >
                        <Trash2 className="h-4 w-4 text-rose-600" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap items-center justify-end gap-3">
        <Button type="button" variant="outline" onClick={onCancel} disabled={isSubmitting}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" isLoading={isSubmitting} disabled={isSubmitting}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}
