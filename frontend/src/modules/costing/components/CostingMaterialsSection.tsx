import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { useCostingLineMutations } from '../hooks/useCosting';
import {
  COSTING_MATERIAL_INPUT_BASES,
  getDefaultMaterialFormValues,
  mapMaterialToFormValues,
  materialItemFormSchema,
  toMaterialPayload,
  type MaterialItemFormValues,
} from '../schemas/costing.schema';
import type { CostingMaterialItemRecord, CostingSheetDetailRecord } from '../types/costing.types';
import {
  applyCostingApiFieldErrors,
  COSTING_MATERIAL_ALLOWED_FIELDS,
  getSafeCostingErrorMessage,
} from '../utils/costingApiError';
import { formatCostingLabel } from '../utils/costingFormat';

function MaterialModalForm({
  mode,
  initialValues,
  currencyCode,
  isPending,
  serverError,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  initialValues: MaterialItemFormValues;
  currencyCode: string;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (
    values: MaterialItemFormValues,
    setError: UseFormSetError<MaterialItemFormValues>,
  ) => Promise<void>;
}) {
  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors },
  } = useForm<MaterialItemFormValues>({
    resolver: zodResolver(materialItemFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  const inputBasis = useWatch({ control, name: 'inputBasis' });

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'create' ? 'Add Material Line Item' : 'Edit Material Line Item'}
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
            label="Material Name *"
            maxLength={160}
            placeholder="e.g. CRNGO Silicon Steel Coil"
            error={errors.materialName?.message}
            {...register('materialName')}
          />
          <Input
            label="Material Grade *"
            maxLength={100}
            placeholder="e.g. M350-50A"
            error={errors.materialGrade?.message}
            {...register('materialGrade')}
          />
          <Input
            label="Material Form *"
            maxLength={80}
            placeholder="e.g. Slit Coil / Sheet / Bar"
            error={errors.materialForm?.message}
            {...register('materialForm')}
          />
          <Input
            label="Specification"
            maxLength={160}
            placeholder="e.g. EN 10106"
            error={errors.materialSpec?.message}
            {...register('materialSpec')}
          />
          <Select
            label="Weight Input Basis *"
            error={errors.inputBasis?.message}
            options={COSTING_MATERIAL_INPUT_BASES.map((b) => ({
              value: b,
              label: formatCostingLabel(b),
            }))}
            {...register('inputBasis', {
              onChange: (e) => {
                if (e.target.value === 'GROSS_AND_NET_WEIGHT') {
                  setValue('scrapAllowancePct', '', { shouldDirty: true });
                } else {
                  setValue('grossInputWeightKg', '', { shouldDirty: true });
                }
              },
            })}
          />
          <Input
            label="Line Order"
            placeholder="Auto"
            error={errors.lineOrder?.message}
            {...register('lineOrder')}
          />
          <Input
            label="Net Weight (kg/unit) *"
            placeholder="0.4500"
            error={errors.netWeightKg?.message}
            {...register('netWeightKg')}
          />
          {inputBasis === 'GROSS_AND_NET_WEIGHT' ? (
            <Input
              label="Gross Input Weight (kg/unit) *"
              placeholder="0.6000"
              error={errors.grossInputWeightKg?.message}
              {...register('grossInputWeightKg')}
            />
          ) : (
            <Input
              label="Scrap Allowance % *"
              placeholder="15.0000"
              error={errors.scrapAllowancePct?.message}
              {...register('scrapAllowancePct')}
            />
          )}
          <Input
            label={`Material Rate (${currencyCode}/kg) *`}
            placeholder="125.0000"
            error={errors.materialRatePerKg?.message}
            {...register('materialRatePerKg')}
          />
          <Input
            label="Recoverable Scrap Wt (kg/unit) *"
            placeholder="0.0000"
            error={errors.recoverableScrapWeightKg?.message}
            {...register('recoverableScrapWeightKg')}
          />
          <Input
            label={`Scrap Recovery Rate (${currencyCode}/kg) *`}
            placeholder="0.0000"
            error={errors.scrapRecoveryRatePerKg?.message}
            {...register('scrapRecoveryRatePerKg')}
          />
          <Input
            label="Scrap Recovery % *"
            placeholder="100.0000"
            error={errors.scrapRecoveryPct?.message}
            {...register('scrapRecoveryPct')}
          />
        </div>

        <div>
          <label
            htmlFor="material-line-notes"
            className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
          >
            Notes
          </label>
          <textarea
            id="material-line-notes"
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
            {mode === 'create' ? 'Add Material' : 'Save Material'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CostingMaterialsSectionProps {
  sheet: CostingSheetDetailRecord;
  canUpdate: boolean;
  isParentBlocked: boolean;
}

export function CostingMaterialsSection({
  sheet,
  canUpdate,
  isParentBlocked,
}: CostingMaterialsSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<CostingMaterialItemRecord | null>(null);
  const [deletingItem, setDeletingItem] = useState<CostingMaterialItemRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const { addMaterial, updateMaterial, deleteMaterial } = useCostingLineMutations(sheet.id);
  const editable = canUpdate && sheet.status === 'DRAFT' && !isParentBlocked;

  const handleAdd = async (
    values: MaterialItemFormValues,
    setError: UseFormSetError<MaterialItemFormValues>,
  ) => {
    setModalError(null);
    try {
      await addMaterial.mutateAsync(toMaterialPayload(values));
      setAddOpen(false);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_MATERIAL_ALLOWED_FIELDS));
    }
  };

  const handleEdit = async (
    values: MaterialItemFormValues,
    setError: UseFormSetError<MaterialItemFormValues>,
  ) => {
    if (!editingItem) return;
    setModalError(null);
    try {
      await updateMaterial.mutateAsync({
        materialItemId: editingItem.id,
        payload: toMaterialPayload(values),
      });
      setEditingItem(null);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_MATERIAL_ALLOWED_FIELDS));
    }
  };

  const handleDelete = async () => {
    if (!deletingItem) return;
    setModalError(null);
    try {
      await deleteMaterial.mutateAsync(deletingItem.id);
      setDeletingItem(null);
    } catch (err) {
      setModalError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Card
      title={`Material Costing Lines (${sheet.materialItems.length})`}
      subtitle={`Raw materials, gross/net input weights, scrap credit, and backend-computed net material cost per ${sheet.unitOfMeasure}`}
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
            Add Material
          </Button>
        ) : undefined
      }
    >
      {sheet.materialItems.length === 0 ? (
        <EmptyState
          title="No material costing lines added"
          description="Add raw material inputs (alloy grade, form, net/gross weights, and rate per kg) before calculating the sheet."
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2.5">#</th>
                <th className="px-3 py-2.5">Material & Grade</th>
                <th className="px-3 py-2.5">Basis & Weights (kg)</th>
                <th className="px-3 py-2.5">Rate / Scrap</th>
                <th className="px-3 py-2.5">Calc Gross / Credit / Net ({sheet.currencyCode})</th>
                {editable && <th className="px-3 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {sheet.materialItems.map((m) => (
                <tr key={m.id} className="hover:bg-[#FAF9F5]">
                  <td className="px-3 py-2.5 font-mono font-semibold">{m.lineOrder}</td>
                  <td className="px-3 py-2.5">
                    <div className="font-semibold text-[#1E1F22]">{m.materialName}</div>
                    <div className="text-[#5C5F66]">
                      {m.materialGrade} • {m.materialForm}
                      {m.materialSpec ? ` • ${m.materialSpec}` : ''}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#1E1F22]">
                    <div>Net: {m.netWeightKg} kg</div>
                    <div className="text-[11px] text-[#5C5F66]">
                      {m.inputBasis === 'GROSS_AND_NET_WEIGHT'
                        ? `Gross Input: ${m.grossInputWeightKg ?? '—'} kg`
                        : `Scrap Allowance: ${m.scrapAllowancePct ?? '—'}%`}
                    </div>
                    <div className="text-[11px] text-[#5C5F66]">
                      Eff. Gross (Calc): {m.effectiveGrossWeightKg ?? 'Pending'}
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#5C5F66]">
                    <div>Rate: {m.materialRatePerKg}/kg</div>
                    <div className="text-[11px]">
                      Rec Scrap: {m.recoverableScrapWeightKg} kg @ {m.scrapRecoveryRatePerKg}/kg (
                      {m.scrapRecoveryPct}%)
                    </div>
                  </td>
                  <td className="px-3 py-2.5 font-mono">
                    {m.netMaterialCost ? (
                      <div className="space-y-0.5">
                        <div className="text-[#5C5F66]">Gross: {m.grossMaterialCost}</div>
                        <div className="text-[#5C5F66]">Credit: -{m.scrapCredit ?? '0.0000'}</div>
                        <div className="font-semibold text-[#1E1F22]">Net: {m.netMaterialCost}</div>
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
                            setEditingItem(m);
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
                            setDeletingItem(m);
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
        <MaterialModalForm
          key={`add-mat:${sheet.id}:${sheet.materialItems.length}`}
          mode="create"
          initialValues={getDefaultMaterialFormValues()}
          currencyCode={sheet.currencyCode}
          isPending={addMaterial.isPending}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAdd}
        />
      )}

      {editingItem && (
        <MaterialModalForm
          key={`edit-mat:${editingItem.id}:${editingItem.updatedAt}`}
          mode="edit"
          initialValues={mapMaterialToFormValues(editingItem)}
          currencyCode={sheet.currencyCode}
          isPending={updateMaterial.isPending}
          serverError={modalError}
          onClose={() => setEditingItem(null)}
          onSubmit={handleEdit}
        />
      )}

      {deletingItem && (
        <Modal
          open
          onClose={() => setDeletingItem(null)}
          title={`Remove Material #${deletingItem.lineOrder}`}
          footer={
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeletingItem(null)}
                disabled={deleteMaterial.isPending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                isLoading={deleteMaterial.isPending}
                onClick={() => void handleDelete()}
              >
                Remove Material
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
            Remove <strong>{deletingItem.materialName}</strong> ({deletingItem.materialGrade}) from{' '}
            {sheet.costingNumber}? You will need to recalculate the sheet afterward.
          </p>
        </Modal>
      )}
    </Card>
  );
}
