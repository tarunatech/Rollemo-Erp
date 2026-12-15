import { zodResolver } from '@hookform/resolvers/zod';
import { Lock, Save } from 'lucide-react';
import { useState } from 'react';
import { useForm, useWatch, type UseFormSetError } from 'react-hook-form';
import { Button, Card, Input, Select } from '@/components/ui';
import { useCustomerContactsQuery } from '@/modules/customers/hooks/useCustomers';
import {
  buildAllDetailLinePayloads,
  mapHeaderEditorToPayload,
  mapHeaderToEditorValues,
  mapTermsToPayloads,
  QUOTATION_DISCOUNT_TYPES,
  QUOTATION_GST_SUPPLY_TYPES,
  QUOTATION_TAX_REGIMES,
  quotationHeaderEditorSchema,
  type QuotationHeaderEditorValues,
} from '../schemas/quotation.schema';
import type {
  QuotationDetailRecord,
  UpdateDraftQuotationPayload,
} from '../types/quotations.types';
import {
  applyQuotationApiFieldErrors,
  QUOTATION_HEADER_ALLOWED_FIELDS,
} from '../utils/quotationApiError';
import { formatQuotationLabel } from '../utils/quotationFormat';

interface QuotationHeaderEditorCardProps {
  detail: QuotationDetailRecord;
  canUpdate: boolean;
  isSaving: boolean;
  onSave: (payload: UpdateDraftQuotationPayload) => Promise<void>;
}

function InnerHeaderForm({
  detail,
  canUpdate,
  isSaving,
  onSave,
}: QuotationHeaderEditorCardProps) {
  const [serverError, setServerError] = useState<string | null>(null);
  const editable = canUpdate && detail.header.status === 'DRAFT';

  const { data: contacts } = useCustomerContactsQuery(
    editable ? detail.header.customerId : '',
    { isActive: true },
  );

  const {
    register,
    control,
    handleSubmit,
    setValue,
    setError,
    formState: { errors, isDirty },
  } = useForm<QuotationHeaderEditorValues>({
    resolver: zodResolver(quotationHeaderEditorSchema),
    mode: 'onTouched',
    reValidateMode: 'onChange',
    defaultValues: mapHeaderToEditorValues(detail),
  });

  const taxRegime = useWatch({ control, name: 'taxRegime' });
  const headerDiscountType = useWatch({ control, name: 'headerDiscountType' });
  const activeContacts = (contacts ?? []).filter((c) => c.isActive);

  const submitForm = async (
    values: QuotationHeaderEditorValues,
    formSetError: UseFormSetError<QuotationHeaderEditorValues>,
  ) => {
    setServerError(null);
    try {
      const headerPatch = mapHeaderEditorToPayload(values);
      await onSave({
        ...headerPatch,
        items: buildAllDetailLinePayloads(detail),
        terms: mapTermsToPayloads(detail.terms),
      });
    } catch (err) {
      setServerError(
        applyQuotationApiFieldErrors(err, formSetError, QUOTATION_HEADER_ALLOWED_FIELDS),
      );
    }
  };

  return (
    <Card
      title={`Commercial & Tax Configuration — ${detail.header.displayNumber}`}
      subtitle="Currency, FX rate, GST supply classification, place of supply, header discount, rounding, and validity"
      actions={
        editable ? (
          <Button
            type="button"
            variant="primary"
            size="sm"
            isLoading={isSaving}
            leftIcon={<Save className="h-3.5 w-3.5" />}
            onClick={() => void handleSubmit((v) => submitForm(v, setError))()}
          >
            Save & Recalculate
          </Button>
        ) : undefined
      }
    >
      {!editable && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
          <Lock className="h-3.5 w-3.5 shrink-0" />
          Quotation header parameters are immutable in status{' '}
          <span className="font-semibold text-[#1E1F22]">
            {formatQuotationLabel(detail.header.status)}
          </span>
          {!canUpdate ? ' or quotations.records.update permission is absent' : ''}.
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
        onSubmit={(e) => void handleSubmit((v) => submitForm(v, setError))(e)}
        className="space-y-4"
        noValidate
      >
        <fieldset disabled={!editable} className="space-y-4 disabled:opacity-85">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <Select
              label="Customer Contact"
              error={errors.contactId?.message}
              options={[
                { value: '', label: 'No specific contact' },
                ...activeContacts.map((c) => ({
                  value: c.id,
                  label: c.email ? `${c.name} (${c.email})` : c.name,
                })),
              ]}
              {...register('contactId')}
            />
            <Input
              label="Currency Code *"
              maxLength={3}
              error={errors.currencyCode?.message}
              {...register('currencyCode', {
                onChange: (e) => {
                  if (String(e.target.value).trim().toUpperCase() === 'INR') {
                    setValue('exchangeRateToInr', '1.000000', { shouldDirty: true });
                  }
                },
              })}
            />
            <Input
              label="Exchange Rate to INR *"
              placeholder="1.000000"
              error={errors.exchangeRateToInr?.message}
              {...register('exchangeRateToInr')}
            />
            <Input
              label="Validity (Days) *"
              error={errors.validityDays?.message}
              {...register('validityDays')}
            />

            <Select
              label="Tax Regime *"
              error={errors.taxRegime?.message}
              options={QUOTATION_TAX_REGIMES.map((r) => ({ value: r, label: r }))}
              {...register('taxRegime', {
                onChange: (e) => {
                  if (e.target.value === 'NONE') {
                    setValue('gstSupplyType', '', { shouldDirty: true });
                  } else {
                    setValue('gstSupplyType', 'INTRA_STATE', { shouldDirty: true });
                  }
                },
              })}
            />

            {taxRegime === 'GST' && (
              <Select
                label="GST Supply Type *"
                error={errors.gstSupplyType?.message}
                options={QUOTATION_GST_SUPPLY_TYPES.map((s) => ({
                  value: s,
                  label: formatQuotationLabel(s),
                }))}
                {...register('gstSupplyType')}
              />
            )}

            <Input
              label="Place of Supply State"
              maxLength={100}
              error={errors.placeOfSupplyState?.message}
              {...register('placeOfSupplyState')}
            />
            <Input
              label="Supply Type Override Reason"
              maxLength={500}
              placeholder="Required only for SEZ / same-state IGST overrides"
              error={errors.supplyTypeOverrideReason?.message}
              {...register('supplyTypeOverrideReason')}
            />

            <Select
              label="Header Discount Type *"
              error={errors.headerDiscountType?.message}
              options={QUOTATION_DISCOUNT_TYPES.map((d) => ({
                value: d,
                label: formatQuotationLabel(d),
              }))}
              {...register('headerDiscountType', {
                onChange: (e) => {
                  if (e.target.value === 'NONE') {
                    setValue('headerDiscountValue', '0.0000', { shouldDirty: true });
                  }
                },
              })}
            />

            <Input
              label="Header Discount Value *"
              disabled={!editable || headerDiscountType === 'NONE'}
              error={errors.headerDiscountValue?.message}
              {...register('headerDiscountValue')}
            />

            <Input
              label="Rounding Step *"
              placeholder="0.0100"
              error={errors.roundingStep?.message}
              {...register('roundingStep')}
            />
          </div>

          <div>
            <label
              htmlFor="qt-internal-notes"
              className="mb-1.5 block text-xs font-semibold uppercase tracking-wide text-[#5C5F66]"
            >
              Internal Commercial Notes
            </label>
            <textarea
              id="qt-internal-notes"
              rows={2}
              className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none disabled:bg-[#F5F4F0]"
              {...register('internalNotes')}
            />
          </div>

          {editable && (
            <div className="flex items-center justify-between border-t border-[#E5E2DA] pt-3">
              <span className="text-xs text-[#5C5F66]">
                {isDirty ? 'Unsaved commercial changes pending' : 'All draft parameters saved'}
              </span>
              <Button
                type="submit"
                variant="primary"
                size="sm"
                isLoading={isSaving}
                leftIcon={<Save className="h-3.5 w-3.5" />}
              >
                Save & Recalculate
              </Button>
            </div>
          )}
        </fieldset>
      </form>
    </Card>
  );
}

export function QuotationHeaderEditorCard(props: QuotationHeaderEditorCardProps) {
  return (
    <InnerHeaderForm
      key={`${props.detail.header.id}:${props.detail.header.updatedAt}`}
      {...props}
    />
  );
}
