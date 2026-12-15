import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Save } from 'lucide-react';
import { useState } from 'react';
import { useForm, type UseFormSetError } from 'react-hook-form';
import { Button, Card, Input, Select } from '@/components/ui';
import {
  COSTING_PRICING_METHODS,
  costingHeaderFormSchema,
  mapSheetToHeaderFormValues,
  toUpdateSheetPayload,
  type CostingHeaderFormValues,
} from '../schemas/costing.schema';
import type { CostingSheetDetailRecord, UpdateCostingSheetPayload } from '../types/costing.types';
import {
  applyCostingApiFieldErrors,
  COSTING_HEADER_ALLOWED_FIELDS,
} from '../utils/costingApiError';
import { formatCostingLabel } from '../utils/costingFormat';

interface CostingHeaderFormCardProps {
  sheet: CostingSheetDetailRecord;
  canUpdate: boolean;
  isParentBlocked: boolean;
  isSaving: boolean;
  onSave: (payload: UpdateCostingSheetPayload) => Promise<void>;
}

function InnerHeaderForm({
  sheet,
  canUpdate,
  isParentBlocked,
  isSaving,
  onSave,
}: CostingHeaderFormCardProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const editable = canUpdate && sheet.status === 'DRAFT' && !isParentBlocked;

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors, isDirty },
  } = useForm<CostingHeaderFormValues>({
    resolver: zodResolver(costingHeaderFormSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: mapSheetToHeaderFormValues(sheet),
  });

  const handleSave = async (
    values: CostingHeaderFormValues,
    formSetError: UseFormSetError<CostingHeaderFormValues>,
  ) => {
    setServerError(null);
    try {
      await onSave(toUpdateSheetPayload(values));
    } catch (err) {
      setServerError(applyCostingApiFieldErrors(err, formSetError, COSTING_HEADER_ALLOWED_FIELDS));
    }
  };

  return (
    <Card
      title={`Commercial Parameters & Costing Basis — ${sheet.costingNumber} (v${sheet.versionNumber})`}
      subtitle="Currency, FX rate, base batch quantity, pricing method, margin/markup target, contingency, rounding & commercial terms"
      actions={
        editable ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isSaving}
            leftIcon={<Save className="h-3.5 w-3.5" />}
            onClick={() => void handleSubmit((v) => handleSave(v, setError))()}
          >
            Save Parameters
          </Button>
        ) : undefined
      }
    >
      {!editable && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          Parameters are locked because sheet status is{' '}
          <span className="font-semibold text-[#1E1F22]">{formatCostingLabel(sheet.status)}</span>
          {isParentBlocked ? ' (or parent RFQ/item is locked)' : ''}
          {!canUpdate ? ' or costing update permission is missing' : ''}.
        </div>
      )}

      {serverError && (
        <div
          role="alert"
          className="mb-4 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {serverError}
        </div>
      )}

      <form
        onSubmit={(e) => void handleSubmit((v) => handleSave(v, setError))(e)}
        className="space-y-4"
        noValidate
      >
        <fieldset disabled={!editable} className="space-y-4 disabled:opacity-85">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Input
              label="Currency Code *"
              maxLength={3}
              error={errors.currencyCode?.message}
              {...register('currencyCode')}
            />
            <Input
              label="Exchange Rate to INR *"
              placeholder="1.000000"
              error={errors.exchangeRateToInr?.message}
              {...register('exchangeRateToInr')}
            />
            <Input
              label="Base Batch Quantity *"
              placeholder="1000.000"
              error={errors.baseQuantity?.message}
              {...register('baseQuantity')}
            />
            <Input
              label="Unit of Measure *"
              maxLength={30}
              error={errors.unitOfMeasure?.message}
              {...register('unitOfMeasure')}
            />
            <Select
              label="Pricing Method *"
              error={errors.pricingMethod?.message}
              options={COSTING_PRICING_METHODS.map((m) => ({
                value: m,
                label: formatCostingLabel(m),
              }))}
              {...register('pricingMethod')}
            />
            <Input
              label="Target Margin / Markup % *"
              placeholder="15.0000"
              error={errors.targetMarginOrMarkupPct?.message}
              {...register('targetMarginOrMarkupPct')}
            />
            <Input
              label="Contingency % *"
              placeholder="0.0000"
              error={errors.contingencyPct?.message}
              {...register('contingencyPct')}
            />
            <Input
              label="Rounding Step (HALF_UP) *"
              placeholder="0.0100"
              error={errors.roundingStep?.message}
              {...register('roundingStep')}
            />
            <Input
              label="Validity (Days) *"
              error={errors.validityDays?.message}
              {...register('validityDays')}
            />
            <Input
              label="Lead Time (Days)"
              placeholder="Optional"
              error={errors.leadTimeDays?.message}
              {...register('leadTimeDays')}
            />
            <Input
              label="Payment Terms"
              maxLength={1000}
              error={errors.paymentTerms?.message}
              {...register('paymentTerms')}
            />
            <Input
              label="Delivery Terms"
              maxLength={1000}
              error={errors.deliveryTerms?.message}
              {...register('deliveryTerms')}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            <div>
              <label
                htmlFor="costing-assumptions"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
              >
                Costing Assumptions
              </label>
              <textarea
                id="costing-assumptions"
                rows={2}
                className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0]"
                {...register('assumptions')}
              />
            </div>
            <div>
              <label
                htmlFor="costing-internal-notes"
                className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
              >
                Internal Costing Notes
              </label>
              <textarea
                id="costing-internal-notes"
                rows={2}
                className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0]"
                {...register('internalNotes')}
              />
            </div>
          </div>

          {editable && (
            <div className="flex items-center justify-between border-t border-[#E5E2DA] pt-3">
              <span className="text-xs text-[#5C5F66]">
                {isDirty ? 'Unsaved parameter changes pending' : 'Header parameters saved'}
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSaving}
                leftIcon={<Save className="h-3.5 w-3.5" />}
              >
                Save Parameters
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

export function CostingHeaderFormCard(props: CostingHeaderFormCardProps) {
  return <InnerHeaderForm key={`${props.sheet.id}:${props.sheet.updatedAt}`} {...props} />;
}
