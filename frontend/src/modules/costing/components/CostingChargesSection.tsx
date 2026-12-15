import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { useCostingLineMutations } from '../hooks/useCosting';
import {
  COSTING_CHARGE_ALLOCATION_TYPES,
  COSTING_CHARGE_DOMAINS,
  getDefaultToolingChargeFormValues,
  mapChargeToFormValues,
  TOOLING_CHARGE_DOMAINS,
  toolingChargeFormSchema,
  toToolingChargePayload,
  type ToolingChargeFormValues,
} from '../schemas/costing.schema';
import type { CostingSheetDetailRecord, CostingToolingChargeRecord } from '../types/costing.types';
import {
  applyCostingApiFieldErrors,
  COSTING_CHARGE_ALLOWED_FIELDS,
  getSafeCostingErrorMessage,
} from '../utils/costingApiError';
import { formatCostingLabel } from '../utils/costingFormat';

function ToolingChargeModalForm({
  mode,
  initialValues,
  currencyCode,
  isPending,
  serverError,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  initialValues: ToolingChargeFormValues;
  currencyCode: string;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (
    values: ToolingChargeFormValues,
    setError: UseFormSetError<ToolingChargeFormValues>,
  ) => Promise<void>;
}) {
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm<ToolingChargeFormValues>({
    resolver: zodResolver(toolingChargeFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  const allocationType = useWatch({ control, name: 'allocationType' });
  const chargeDomain = useWatch({ control, name: 'chargeDomain' });
  const isPercentage =
    allocationType === 'PERCENT_OF_MFG_COST' || allocationType === 'PERCENT_OF_CONVERSION';
  const isToolingDomain = TOOLING_CHARGE_DOMAINS.has(chargeDomain);

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'create' ? 'Add Tooling / Charge Line' : 'Edit Tooling / Charge Line'}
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
          <Select
            label="Charge Domain *"
            error={errors.chargeDomain?.message}
            options={COSTING_CHARGE_DOMAINS.map((d) => ({
              value: d,
              label: formatCostingLabel(d),
            }))}
            {...register('chargeDomain')}
          />

          <Select
            label="Allocation Type *"
            error={errors.allocationType?.message}
            options={COSTING_CHARGE_ALLOCATION_TYPES.map((a) => ({
              value: a,
              label: formatCostingLabel(a),
            }))}
            {...register('allocationType', {
              onChange: (e) => {
                const next = e.target.value;
                if (next === 'PERCENT_OF_MFG_COST' || next === 'PERCENT_OF_CONVERSION') {
                  setValue('amount', '0.0000');
                  setValue('amortizationQuantity', '');
                  setValue('expectedToolLifeQty', '');
                  setValue('batchSize', '');
                } else {
                  setValue('percentageValue', '');
                  if (next !== 'AMORTIZED') {
                    setValue('amortizationQuantity', '');
                    setValue('expectedToolLifeQty', '');
                  }
                  if (next !== 'FIXED_PER_BATCH') {
                    setValue('batchSize', '');
                  }
                }
              },
            })}
          />

          <div className="sm:col-span-2">
            <Input
              label="Description *"
              maxLength={200}
              placeholder="e.g. 6-Stage Progressive Die / Factory Overhead / Packing Box"
              error={errors.description?.message}
              {...register('description')}
            />
          </div>

          {isPercentage ? (
            <Input
              label="Percentage Value (%) *"
              placeholder="10.0000"
              error={errors.percentageValue?.message}
              hint={
                isToolingDomain
                  ? 'Percentage allocation is blocked on tooling domains.'
                  : 'Applied on manufacturing or conversion cost.'
              }
              {...register('percentageValue')}
            />
          ) : (
            <Input
              label={`Amount (${currencyCode}) *`}
              placeholder="250000.0000"
              error={errors.amount?.message}
              {...register('amount')}
            />
          )}

          <Input
            label="Line Order"
            placeholder="Auto"
            error={errors.lineOrder?.message}
            {...register('lineOrder')}
          />

          {allocationType === 'AMORTIZED' && (
            <>
              <Input
                label="Amortization Quantity *"
                placeholder="50000.000"
                error={errors.amortizationQuantity?.message}
                {...register('amortizationQuantity')}
              />
              <Input
                label="Expected Tool Life Qty"
                placeholder="Optional >= amort qty"
                error={errors.expectedToolLifeQty?.message}
                {...register('expectedToolLifeQty')}
              />
            </>
          )}

          {allocationType === 'FIXED_PER_BATCH' && (
            <Input
              label="Batch Size *"
              placeholder="1000.000"
              error={errors.batchSize?.message}
              {...register('batchSize')}
            />
          )}
        </div>

        <div>
          <label
            htmlFor="charge-line-notes"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Notes
          </label>
          <textarea
            id="charge-line-notes"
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
            {mode === 'create' ? 'Add Charge' : 'Save Charge'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CostingChargesSectionProps {
  sheet: CostingSheetDetailRecord;
  canUpdate: boolean;
  isParentBlocked: boolean;
}

export function CostingChargesSection({
  sheet,
  canUpdate,
  isParentBlocked,
}: CostingChargesSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingCharge, setEditingCharge] = useState<CostingToolingChargeRecord | null>(null);
  const [deletingCharge, setDeletingCharge] = useState<CostingToolingChargeRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const { addCharge, updateCharge, deleteCharge } = useCostingLineMutations(sheet.id);
  const editable = canUpdate && sheet.status === 'DRAFT' && !isParentBlocked;

  const handleAdd = async (
    values: ToolingChargeFormValues,
    setError: UseFormSetError<ToolingChargeFormValues>,
  ) => {
    setModalError(null);
    try {
      await addCharge.mutateAsync(toToolingChargePayload(values));
      setAddOpen(false);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_CHARGE_ALLOWED_FIELDS));
    }
  };

  const handleEdit = async (
    values: ToolingChargeFormValues,
    setError: UseFormSetError<ToolingChargeFormValues>,
  ) => {
    if (!editingCharge) return;
    setModalError(null);
    try {
      await updateCharge.mutateAsync({
        chargeId: editingCharge.id,
        payload: toToolingChargePayload(values),
      });
      setEditingCharge(null);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_CHARGE_ALLOWED_FIELDS));
    }
  };

  const handleDelete = async () => {
    if (!deletingCharge) return;
    setModalError(null);
    try {
      await deleteCharge.mutateAsync(deletingCharge.id);
      setDeletingCharge(null);
    } catch (err) {
      setModalError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Card
      title={`Tooling & Additional Charges (${sheet.toolingAndCharges.length})`}
      subtitle="Distinguishes one-time NRE/tooling upfront totals from recurring/amortized per-unit allocations"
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
            Add Charge
          </Button>
        ) : undefined
      }
    >
      {sheet.toolingAndCharges.length === 0 ? (
        <EmptyState
          title="No tooling or additional charges added"
          description="Add tooling/die NRE, overheads, utilities, inspection, packing, or freight charges as needed."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2.5">#</th>
                <th className="px-3 py-2.5">Domain & Description</th>
                <th className="px-3 py-2.5">Allocation Basis</th>
                <th className="px-3 py-2.5">Input Rate / Amount</th>
                <th className="px-3 py-2.5">Unit Alloc / One-Time Total ({sheet.currencyCode})</th>
                {editable && <th className="px-3 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {sheet.toolingAndCharges.map((ch) => (
                <tr key={ch.id} className="hover:bg-[#FAF9F5]">
                  <td className="px-3 py-2.5 font-mono font-semibold">{ch.lineOrder}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[#1E1F22]">{ch.description}</div>
                    <div className="mt-0.5 flex flex-wrap gap-1.5">
                      <Badge tone={TOOLING_CHARGE_DOMAINS.has(ch.chargeDomain) ? 'gold' : 'neutral'}>
                        {formatCostingLabel(ch.chargeDomain)}
                      </Badge>
                    </div>
                  </td>
                  <td className="px-3 py-2.5">
                    <Badge tone={ch.allocationType === 'ONE_TIME' ? 'info' : 'neutral'}>
                      {formatCostingLabel(ch.allocationType)}
                    </Badge>
                    {ch.amortizationQuantity && (
                      <div className="mt-0.5 font-mono text-[11px] text-[#5C5F66]">
                        Amort Qty: {ch.amortizationQuantity}
                      </div>
                    )}
                    {ch.batchSize && (
                      <div className="mt-0.5 font-mono text-[11px] text-[#5C5F66]">
                        Batch: {ch.batchSize}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#1E1F22]">
                    {ch.percentageValue !== null ? `${ch.percentageValue}%` : `${ch.amount}`}
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {ch.amortizedOrUnitAmount !== null || ch.oneTimeAmount !== null ? (
                      <div className="space-y-0.5">
                        {ch.oneTimeAmount && Number(ch.oneTimeAmount) > 0 && (
                          <div className="font-semibold text-amber-800">
                            One-Time: {ch.oneTimeAmount}
                          </div>
                        )}
                        <div className="text-[#1E1F22]">
                          Per Unit: {ch.amortizedOrUnitAmount ?? '0.0000'}
                        </div>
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
                            setEditingCharge(ch);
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
                            setDeletingCharge(ch);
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
        <ToolingChargeModalForm
          key={`add-ch:${sheet.id}:${sheet.toolingAndCharges.length}`}
          mode="create"
          initialValues={getDefaultToolingChargeFormValues()}
          currencyCode={sheet.currencyCode}
          isPending={addCharge.isPending}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAdd}
        />
      )}

      {editingCharge && (
        <ToolingChargeModalForm
          key={`edit-ch:${editingCharge.id}:${editingCharge.updatedAt}`}
          mode="edit"
          initialValues={mapChargeToFormValues(editingCharge)}
          currencyCode={sheet.currencyCode}
          isPending={updateCharge.isPending}
          serverError={modalError}
          onClose={() => setEditingCharge(null)}
          onSubmit={handleEdit}
        />
      )}

      {deletingCharge && (
        <Modal
          open
          onClose={() => setDeletingCharge(null)}
          title={`Remove Charge #${deletingCharge.lineOrder}`}
          footer={
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeletingCharge(null)}
                disabled={deleteCharge.isPending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                isLoading={deleteCharge.isPending}
                onClick={() => void handleDelete()}
              >
                Remove Charge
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
            Remove <strong>{deletingCharge.description}</strong> from {sheet.costingNumber}? You
            will need to recalculate the sheet afterward.
          </p>
        </Modal>
      )}
    </Card>
  );
}
