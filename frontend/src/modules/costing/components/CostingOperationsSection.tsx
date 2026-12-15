import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { useCostingLineMutations } from '../hooks/useCosting';
import {
  COSTING_LABOUR_BASES,
  COSTING_PROCESS_CATEGORIES,
  getDefaultProcessOpFormValues,
  mapProcessOpToFormValues,
  processOpFormSchema,
  toProcessOpPayload,
  type ProcessOpFormValues,
} from '../schemas/costing.schema';
import type { CostingProcessOpRecord, CostingSheetDetailRecord } from '../types/costing.types';
import {
  applyCostingApiFieldErrors,
  COSTING_PROCESS_ALLOWED_FIELDS,
  getSafeCostingErrorMessage,
} from '../utils/costingApiError';
import { formatCostingLabel } from '../utils/costingFormat';

function ProcessOpModalForm({
  mode,
  initialValues,
  currencyCode,
  isPending,
  serverError,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  initialValues: ProcessOpFormValues;
  currencyCode: string;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (
    values: ProcessOpFormValues,
    setError: UseFormSetError<ProcessOpFormValues>,
  ) => Promise<void>;
}) {
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm<ProcessOpFormValues>({
    resolver: zodResolver(processOpFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  const isSubcontracted = useWatch({ control, name: 'isSubcontracted' });
  const labourBasis = useWatch({ control, name: 'labourBasis' });

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'create' ? 'Add Process Operation' : 'Edit Process Operation'}
    >
      <form
        onSubmit={(e) => void handleSubmit((v) => onSubmit(v, setError))(e)}
        className="space-y-4"
        noValidate
      >
        {serverError && (
          <div
            role="alert"
            className="rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
          >
            {serverError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Input
            label="Operation Name *"
            maxLength={160}
            placeholder="e.g. Blank & Pierce 110T"
            error={errors.operationName?.message}
            {...register('operationName')}
          />
          <Select
            label="Process Category *"
            error={errors.processCategory?.message}
            options={COSTING_PROCESS_CATEGORIES.map((c) => ({
              value: c,
              label: formatCostingLabel(c),
            }))}
            {...register('processCategory')}
          />
          <Input
            label="Operation #"
            placeholder="Auto (10, 20...)"
            error={errors.operationNumber?.message}
            {...register('operationNumber')}
          />
          <Input
            label="Machine / Equipment Class"
            maxLength={120}
            placeholder="e.g. 110T Mechanical Press"
            error={errors.machineClass?.message}
            {...register('machineClass')}
          />
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
            {...register('isSubcontracted', {
              onChange: (e) => {
                if (e.target.checked) {
                  setValue('cycleTimeSec', '0.000');
                  setValue('machineRatePerHr', '0.0000');
                  setValue('setupTimeMins', '0.00');
                  setValue('setupLabourRatePerHr', '0.0000');
                  setValue('operatorCount', '0.00');
                  setValue('directLabourHoursPerUnit', '0.000000');
                  setValue('labourRatePerHr', '0.0000');
                }
              },
            })}
          />
          Subcontracted Operation (uses flat subcontract unit rate)
        </label>

        {isSubcontracted ? (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label={`Subcontract Unit Rate (${currencyCode}) *`}
              placeholder="12.5000"
              error={errors.subcontractUnitRate?.message}
              {...register('subcontractUnitRate')}
            />
            <Input
              label="Subcontract Vendor Hint"
              maxLength={160}
              placeholder="Optional vendor description"
              error={errors.subcontractVendorHint?.message}
              {...register('subcontractVendorHint')}
            />
            <Input
              label="Yield Loss % *"
              placeholder="0.0000"
              error={errors.yieldLossPct?.message}
              {...register('yieldLossPct')}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            <Input
              label="Cycle Time (sec) *"
              placeholder="5.000"
              error={errors.cycleTimeSec?.message}
              {...register('cycleTimeSec')}
            />
            <Input
              label="Cavities / Cycle *"
              placeholder="1"
              error={errors.cavitiesPerCycle?.message}
              {...register('cavitiesPerCycle')}
            />
            <Input
              label={`Machine Rate (${currencyCode}/hr) *`}
              placeholder="950.0000"
              error={errors.machineRatePerHr?.message}
              {...register('machineRatePerHr')}
            />
            <Input
              label="Setup Time (mins) *"
              placeholder="45.00"
              error={errors.setupTimeMins?.message}
              {...register('setupTimeMins')}
            />
            <Input
              label={`Setup Labour Rate (${currencyCode}/hr) *`}
              placeholder="300.0000"
              error={errors.setupLabourRatePerHr?.message}
              {...register('setupLabourRatePerHr')}
            />
            <Input
              label="Batch Capacity (Optional)"
              placeholder="For fixed batch ops"
              error={errors.batchCapacity?.message}
              {...register('batchCapacity')}
            />
            <Input
              label="Yield Loss % (< 100) *"
              placeholder="0.0000"
              error={errors.yieldLossPct?.message}
              {...register('yieldLossPct')}
            />
            <Select
              label="Labour Basis *"
              error={errors.labourBasis?.message}
              options={COSTING_LABOUR_BASES.map((b) => ({
                value: b,
                label: formatCostingLabel(b),
              }))}
              {...register('labourBasis', {
                onChange: (e) => {
                  if (e.target.value === 'CYCLE_BASED') {
                    setValue('directLabourHoursPerUnit', '0.000000');
                  } else {
                    setValue('operatorCount', '0.00');
                  }
                },
              })}
            />
            <Input
              label={`Direct Labour Rate (${currencyCode}/hr) *`}
              placeholder="200.0000"
              error={errors.labourRatePerHr?.message}
              {...register('labourRatePerHr')}
            />
            {labourBasis === 'CYCLE_BASED' ? (
              <Input
                label="Operator Count *"
                placeholder="1.00"
                error={errors.operatorCount?.message}
                {...register('operatorCount')}
              />
            ) : (
              <Input
                label="Direct Labour Hrs / Unit *"
                placeholder="0.025000"
                error={errors.directLabourHoursPerUnit?.message}
                {...register('directLabourHoursPerUnit')}
              />
            )}
          </div>
        )}

        <div>
          <label
            htmlFor="op-notes"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Operation Notes
          </label>
          <textarea
            id="op-notes"
            rows={2}
            className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
            {...register('notes')}
          />
        </div>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            {mode === 'create' ? 'Add Operation' : 'Save Operation'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CostingOperationsSectionProps {
  sheet: CostingSheetDetailRecord;
  canUpdate: boolean;
  isParentBlocked: boolean;
}

export function CostingOperationsSection({
  sheet,
  canUpdate,
  isParentBlocked,
}: CostingOperationsSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingOp, setEditingOp] = useState<CostingProcessOpRecord | null>(null);
  const [deletingOp, setDeletingOp] = useState<CostingProcessOpRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const { addProcessOp, updateProcessOp, deleteProcessOp } = useCostingLineMutations(sheet.id);
  const editable = canUpdate && sheet.status === 'DRAFT' && !isParentBlocked;

  const handleAdd = async (
    values: ProcessOpFormValues,
    setError: UseFormSetError<ProcessOpFormValues>,
  ) => {
    setModalError(null);
    try {
      await addProcessOp.mutateAsync(toProcessOpPayload(values));
      setAddOpen(false);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_PROCESS_ALLOWED_FIELDS));
    }
  };

  const handleEdit = async (
    values: ProcessOpFormValues,
    setError: UseFormSetError<ProcessOpFormValues>,
  ) => {
    if (!editingOp) return;
    setModalError(null);
    try {
      await updateProcessOp.mutateAsync({
        operationId: editingOp.id,
        payload: toProcessOpPayload(values),
      });
      setEditingOp(null);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_PROCESS_ALLOWED_FIELDS));
    }
  };

  const handleDelete = async () => {
    if (!deletingOp) return;
    setModalError(null);
    try {
      await deleteProcessOp.mutateAsync(deletingOp.id);
      setDeletingOp(null);
    } catch (err) {
      setModalError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Card
      title={`Process & Operation Routing (${sheet.processOperations.length})`}
      subtitle={`Machine operations, setup amortization, cycle-based or direct labour, and subcontract steps per ${sheet.unitOfMeasure}`}
      actions={
        editable ? (
          <Button
            variant="primary"
            size="sm"
            leftIcon={<Plus className="h-3.5 w-3.5" />}
            onClick={() => {
              setModalError(null);
              setAddOpen(true);
            }}
          >
            Add Operation
          </Button>
        ) : undefined
      }
    >
      {sheet.processOperations.length === 0 ? (
        <EmptyState
          title="No process operations added"
          description="Add manufacturing operations (cycle times, machine rates, setup times, labour, or subcontract steps) to compute conversion costs."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2.5">Op #</th>
                <th className="px-3 py-2.5">Operation & Category</th>
                <th className="px-3 py-2.5">Parameters / Subcontract</th>
                <th className="px-3 py-2.5">Setup & Yield</th>
                <th className="px-3 py-2.5">Calc Cost / Unit ({sheet.currencyCode})</th>
                {editable && <th className="px-3 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {sheet.processOperations.map((op) => (
                <tr key={op.id} className="hover:bg-[#FAF9F5]">
                  <td className="px-3 py-2.5 font-mono font-semibold">{op.operationNumber}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[#1E1F22]">{op.operationName}</div>
                    <div className="mt-0.5 flex flex-wrap gap-1.5">
                      <Badge tone="neutral">{formatCostingLabel(op.processCategory)}</Badge>
                      {op.isSubcontracted && <Badge tone="gold">Subcontracted</Badge>}
                    </div>
                    {op.machineClass && (
                      <div className="mt-0.5 text-[#5C5F66]">{op.machineClass}</div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#5C5F66]">
                    {op.isSubcontracted ? (
                      <div>
                        Rate: {op.subcontractUnitRate}/unit
                        {op.subcontractVendorHint ? ` (${op.subcontractVendorHint})` : ''}
                      </div>
                    ) : (
                      <div>
                        <div>
                          Cycle: {op.cycleTimeSec}s • {op.cavitiesPerCycle} cav
                        </div>
                        <div className="text-[11px]">
                          M/C: {op.machineRatePerHr}/hr • Labour ({op.labourBasis}):{' '}
                          {op.labourRatePerHr}/hr
                        </div>
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#5C5F66]">
                    <div>
                      Setup: {op.setupTimeMins}m @ {op.setupLabourRatePerHr}/hr
                    </div>
                    <div className="text-[11px]">Yield Loss: {op.yieldLossPct}%</div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {op.processCostPerUnit !== null || op.subcontractCostPerUnit !== null ? (
                      <div className="space-y-0.5 text-[#1E1F22]">
                        {op.isSubcontracted ? (
                          <div>Subcontract: {op.subcontractCostPerUnit}</div>
                        ) : (
                          <>
                            <div>Machine: {op.processCostPerUnit}</div>
                            <div>Setup: {op.setupCostPerUnit}</div>
                            <div>Labour: {op.directLabourCostPerUnit}</div>
                          </>
                        )}
                      </div>
                    ) : (
                      <Badge tone="neutral">Pending Calc</Badge>
                    )}
                  </td>
                  {editable && (
                    <td className="px-3 py-2.5 text-right whitespace-nowrap">
                      <div className="flex justify-end gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setModalError(null);
                            setEditingOp(op);
                          }}
                        >
                          Edit
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                          onClick={() => {
                            setModalError(null);
                            setDeletingOp(op);
                          }}
                        >
                          Remove
                        </Button>
                      </div>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {addOpen && (
        <ProcessOpModalForm
          key={`add-op:${sheet.id}:${sheet.processOperations.length}`}
          mode="create"
          initialValues={getDefaultProcessOpFormValues()}
          currencyCode={sheet.currencyCode}
          isPending={addProcessOp.isPending}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAdd}
        />
      )}

      {editingOp && (
        <ProcessOpModalForm
          key={`edit-op:${editingOp.id}:${editingOp.updatedAt}`}
          mode="edit"
          initialValues={mapProcessOpToFormValues(editingOp)}
          currencyCode={sheet.currencyCode}
          isPending={updateProcessOp.isPending}
          serverError={modalError}
          onClose={() => setEditingOp(null)}
          onSubmit={handleEdit}
        />
      )}

      {deletingOp && (
        <Modal
          open
          onClose={() => setDeletingOp(null)}
          title={`Remove Operation #${deletingOp.operationNumber}`}
          footer={
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeletingOp(null)}
                disabled={deleteProcessOp.isPending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                isLoading={deleteProcessOp.isPending}
                onClick={() => void handleDelete()}
              >
                Remove Operation
              </Button>
            </>
          }
        >
          {modalError && (
            <div
              role="alert"
              className="mb-3 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
            >
              {modalError}
            </div>
          )}
          <p className="text-sm text-[#1E1F22]">
            Remove <strong>{deletingOp.operationName}</strong> from {sheet.costingNumber}? You will
            need to recalculate the sheet afterward.
          </p>
        </Modal>
      )}
    </Card>
  );
}
