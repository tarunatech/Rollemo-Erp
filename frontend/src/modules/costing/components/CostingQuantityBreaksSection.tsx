import { zodResolver } from '@hookform/resolvers/zod';
import { Edit2, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card, Input, Modal, Select } from '@/components/ui';
import { useCostingLineMutations } from '../hooks/useCosting';
import {
  COSTING_PRICING_METHODS,
  getDefaultQuantityBreakFormValues,
  mapQuantityBreakToFormValues,
  quantityBreakFormSchema,
  toQuantityBreakPayload,
  type QuantityBreakFormValues,
} from '../schemas/costing.schema';
import type { CostingQuantityBreakRecord, CostingSheetDetailRecord } from '../types/costing.types';
import {
  applyCostingApiFieldErrors,
  COSTING_QTY_BREAK_ALLOWED_FIELDS,
  getSafeCostingErrorMessage,
} from '../utils/costingApiError';
import { formatCostingLabel } from '../utils/costingFormat';

function QuantityBreakModalForm({
  mode,
  initialValues,
  isPending,
  serverError,
  onClose,
  onSubmit,
}: {
  mode: 'create' | 'edit';
  initialValues: QuantityBreakFormValues;
  isPending: boolean;
  serverError: string | null;
  onClose: () => void;
  onSubmit: (
    values: QuantityBreakFormValues,
    setError: UseFormSetError<QuantityBreakFormValues>,
  ) => Promise<void>;
}) {
  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm<QuantityBreakFormValues>({
    resolver: zodResolver(quantityBreakFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: initialValues,
  });

  return (
    <Modal
      open
      onClose={onClose}
      title={mode === 'create' ? 'Add Quantity Pricing Break' : 'Edit Quantity Pricing Break'}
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
            label="Minimum Quantity *"
            placeholder="e.g. 500.000"
            error={errors.minQty?.message}
            {...register('minQty')}
          />
          <Input
            label="Maximum Quantity"
            placeholder="Blank for open-ended"
            error={errors.maxQty?.message}
            {...register('maxQty')}
          />
          <Input
            label="Reference Quantity *"
            placeholder="e.g. 1000.000"
            error={errors.referenceQty?.message}
            {...register('referenceQty')}
          />
          <Input
            label="Tier Order"
            placeholder="Auto"
            error={errors.tierOrder?.message}
            {...register('tierOrder')}
          />
          <Select
            label="Pricing Method Override"
            error={errors.pricingMethodOverride?.message}
            options={[
              { value: '', label: 'Inherit Sheet Method' },
              ...COSTING_PRICING_METHODS.map((m) => ({
                value: m,
                label: formatCostingLabel(m),
              })),
            ]}
            {...register('pricingMethodOverride')}
          />
          <Input
            label="Override Margin / Markup %"
            placeholder="Optional"
            error={errors.targetMarginOrMarkupPctOverride?.message}
            {...register('targetMarginOrMarkupPctOverride')}
          />
        </div>

        <label className="inline-flex items-center gap-2 text-sm text-[#1E1F22]">
          <input
            type="checkbox"
            className="h-4 w-4 rounded border-[#E5E2DA] accent-[#F5B800]"
            {...register('isPrimaryRfqTier')}
          />
          Primary RFQ Quotation Tier
        </label>

        <div className="flex justify-end gap-2 pt-2">
          <Button variant="outline" size="sm" onClick={onClose} disabled={isPending}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm" isLoading={isPending}>
            {mode === 'create' ? 'Add Tier' : 'Save Tier'}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

interface CostingQuantityBreaksSectionProps {
  sheet: CostingSheetDetailRecord;
  canUpdate: boolean;
  isParentBlocked: boolean;
}

export function CostingQuantityBreaksSection({
  sheet,
  canUpdate,
  isParentBlocked,
}: CostingQuantityBreaksSectionProps) {
  const [addOpen, setAddOpen] = useState(false);
  const [editingTier, setEditingTier] = useState<CostingQuantityBreakRecord | null>(null);
  const [deletingTier, setDeletingTier] = useState<CostingQuantityBreakRecord | null>(null);
  const [modalError, setModalError] = useState<string | null>(null);

  const { addQuantityBreak, updateQuantityBreak, deleteQuantityBreak } = useCostingLineMutations(
    sheet.id,
  );
  const editable = canUpdate && sheet.status === 'DRAFT' && !isParentBlocked;

  const handleAdd = async (
    values: QuantityBreakFormValues,
    setError: UseFormSetError<QuantityBreakFormValues>,
  ) => {
    setModalError(null);
    try {
      await addQuantityBreak.mutateAsync(toQuantityBreakPayload(values));
      setAddOpen(false);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_QTY_BREAK_ALLOWED_FIELDS));
    }
  };

  const handleEdit = async (
    values: QuantityBreakFormValues,
    setError: UseFormSetError<QuantityBreakFormValues>,
  ) => {
    if (!editingTier) return;
    setModalError(null);
    try {
      await updateQuantityBreak.mutateAsync({
        quantityBreakId: editingTier.id,
        payload: toQuantityBreakPayload(values),
      });
      setEditingTier(null);
    } catch (err) {
      setModalError(applyCostingApiFieldErrors(err, setError, COSTING_QTY_BREAK_ALLOWED_FIELDS));
    }
  };

  const handleDelete = async () => {
    if (!deletingTier) return;
    setModalError(null);
    try {
      await deleteQuantityBreak.mutateAsync(deletingTier.id);
      setDeletingTier(null);
    } catch (err) {
      setModalError(getSafeCostingErrorMessage(err));
    }
  };

  return (
    <Card
      title={`Volume Quantity Breaks (${sheet.quantityBreaks.length})`}
      subtitle="Volume-dependent setup amortization and unit pricing tiers computed by backend BigInt calculator"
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
            Add Quantity Break
          </Button>
        ) : undefined
      }
    >
      {sheet.quantityBreaks.length === 0 ? (
        <EmptyState
          title="No volume breaks configured"
          description={`Sheet uses single base quantity ${sheet.baseQuantity} ${sheet.unitOfMeasure}. Add tiers for multi-volume price comparison.`}
        />
      ) : (
        <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                <th className="px-3 py-2.5">Tier</th>
                <th className="px-3 py-2.5">Qty Range / Ref</th>
                <th className="px-3 py-2.5">Material / Conv / Overhead</th>
                <th className="px-3 py-2.5">Total Mfg / Unit</th>
                <th className="px-3 py-2.5">Selling Price / Unit</th>
                <th className="px-3 py-2.5">Margin & Tier Value ({sheet.currencyCode})</th>
                {editable && <th className="px-3 py-2.5 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody className="divide-y divide-[#E5E2DA]">
              {sheet.quantityBreaks.map((tb) => (
                <tr key={tb.id} className="hover:bg-[#FAF9F5]">
                  <td className="px-3 py-2.5">
                    <div className="font-mono font-semibold">#{tb.tierOrder}</div>
                    {tb.isPrimaryRfqTier && <Badge tone="gold">Primary Tier</Badge>}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#1E1F22]">
                    <div>
                      {tb.minQty} - {tb.maxQty ?? '∞'}
                    </div>
                    <div className="text-[11px] text-[#5C5F66]">
                      Ref: {tb.referenceQty} {sheet.unitOfMeasure}
                    </div>
                    {(tb.pricingMethodOverride || tb.targetMarginOrMarkupPctOverride) && (
                      <div className="text-[11px] text-[#8E929B]">
                        Override:{' '}
                        {tb.pricingMethodOverride
                          ? formatCostingLabel(tb.pricingMethodOverride)
                          : 'Inherit'}{' '}
                        {tb.targetMarginOrMarkupPctOverride
                          ? `(${tb.targetMarginOrMarkupPctOverride}%)`
                          : ''}
                      </div>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#5C5F66]">
                    {tb.totalMfgCostPerUnit ? (
                      <>
                        <div>Mat: {tb.netMaterialCostPerUnit}</div>
                        <div>
                          Conv: {tb.conversionCostPerUnit} (Setup {tb.setupCostPerUnit})
                        </div>
                        <div>Ovh: {tb.overheadCostPerUnit}</div>
                      </>
                    ) : (
                      'Pending calc'
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-semibold text-[#1E1F22]">
                    {tb.totalMfgCostPerUnit ? (
                      <>
                        <div>{tb.totalMfgCostPerUnit}</div>
                        <div className="text-[11px] font-normal text-[#5C5F66]">
                          w/ Cont: {tb.costWithContingencyPerUnit}
                        </div>
                      </>
                    ) : (
                      <Badge tone="neutral">Pending</Badge>
                    )}
                  </td>
                  <td className="px-3 py-2.5 font-mono font-bold text-[#1E1F22]">
                    {tb.sellingPricePerUnit
                      ? `${sheet.currencyCode} ${tb.sellingPricePerUnit}`
                      : '—'}
                  </td>
                  <td className="px-3 py-2.5 font-mono text-[#1E1F22]">
                    {tb.effectiveMarginPct ? (
                      <>
                        <div>{tb.effectiveMarginPct}%</div>
                        <div className="text-[11px] text-[#5C5F66]">
                          Total: {tb.totalTierReferenceValue}
                        </div>
                      </>
                    ) : (
                      '—'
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
                            setEditingTier(tb);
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
                            setDeletingTier(tb);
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
        <QuantityBreakModalForm
          key={`add-qb:${sheet.id}:${sheet.quantityBreaks.length}`}
          mode="create"
          initialValues={getDefaultQuantityBreakFormValues()}
          isPending={addQuantityBreak.isPending}
          serverError={modalError}
          onClose={() => setAddOpen(false)}
          onSubmit={handleAdd}
        />
      )}

      {editingTier && (
        <QuantityBreakModalForm
          key={`edit-qb:${editingTier.id}:${editingTier.updatedAt}`}
          mode="edit"
          initialValues={mapQuantityBreakToFormValues(editingTier)}
          isPending={updateQuantityBreak.isPending}
          serverError={modalError}
          onClose={() => setEditingTier(null)}
          onSubmit={handleEdit}
        />
      )}

      {deletingTier && (
        <Modal
          open
          onClose={() => setDeletingTier(null)}
          title={`Remove Quantity Break Tier #${deletingTier.tierOrder}`}
          footer={
            <>
              <Button
                size="sm"
                variant="outline"
                onClick={() => setDeletingTier(null)}
                disabled={deleteQuantityBreak.isPending}
              >
                Cancel
              </Button>
              <Button
                size="sm"
                variant="danger"
                isLoading={deleteQuantityBreak.isPending}
                onClick={() => void handleDelete()}
              >
                Remove Tier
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
            Remove tier #{deletingTier.tierOrder} (Ref Qty {deletingTier.referenceQty}) from{' '}
            {sheet.costingNumber}? You will need to recalculate the sheet afterward.
          </p>
        </Modal>
      )}
    </Card>
  );
}
