import { useState } from 'react';
import { Edit2, Layers, ShieldCheck, Trash2 } from 'lucide-react';
import { Badge, Button, Card, Input } from '@/components/ui';
import { useCostingSheetDetailQuery } from '@/modules/costing/hooks/useCosting';
import type {
  QuotationChargeTaxClassification,
  QuotationDetailRecord,
  QuotationItemRecord,
  QuotationLineCommandPayload,
  QuotationTaxTreatment,
} from '../types/quotations.types';
import {
  QUOTATION_TAX_TREATMENTS,
  quotationLineEditorSchema,
  type QuotationLineEditorValues,
} from '../schemas/quotation.schema';
import { formatQuotationLabel, formatQuotationMoney, formatQuotationTimestamp } from '../utils/quotationFormat';

interface QuotationItemsSectionProps {
  detail: QuotationDetailRecord;
  isDraft: boolean;
  canUpdate: boolean;
  isSaving: boolean;
  serverError: string | null;
  onReplaceItems: (items: QuotationLineCommandPayload[]) => Promise<void>;
}

function buildLineEditorInitialValues(item: QuotationItemRecord): QuotationLineEditorValues {
  const toolingCharge = item.charges.find((c) => c.chargeCategory === 'TOOLING') ?? null;
  const otherCharge = item.charges.find((c) => c.chargeCategory === 'OTHER') ?? null;

  return {
    rfqItemId: item.rfqItemId,
    costingQuantityBreakId: item.costingQuantityBreakId ?? '',
    quotedQuantity: item.quotedQuantity,
    unitSellingPrice: item.unitSellingPrice,
    lineDiscountPct: item.lineDiscountPct,
    hsnSacCode: item.hsnSacCode ?? '',
    gstRatePct: item.gstRatePct,
    oneTimeToolingAmount: toolingCharge?.amount ?? item.oneTimeToolingAmount,
    oneTimeToolingDescription: toolingCharge?.description ?? 'One-time Tooling / NRE',
    oneTimeToolingTaxTreatment: toolingCharge?.taxTreatment ?? 'TAXABLE',
    oneTimeToolingHsnSac: toolingCharge?.hsnSacCode ?? '',
    oneTimeToolingGstRatePct: toolingCharge?.gstRatePct ?? item.gstRatePct,
    oneTimeChargesAmount: otherCharge?.amount ?? item.oneTimeChargesAmount,
    oneTimeChargesDescription: otherCharge?.description ?? 'Other One-Time Charges',
    oneTimeChargesTaxTreatment: otherCharge?.taxTreatment ?? 'TAXABLE',
    oneTimeChargesHsnSac: otherCharge?.hsnSacCode ?? '',
    oneTimeChargesGstRatePct: otherCharge?.gstRatePct ?? item.gstRatePct,
    drawingReference: item.drawingReference ?? '',
    commercialNotes: item.commercialNotes ?? '',
  };
}

function buildChargeTaxPayload(
  amountStr: string,
  taxTreatment: QuotationTaxTreatment,
  hsnSacCode: string,
  gstRatePct: string,
): QuotationChargeTaxClassification | null {
  const amt = Number(amountStr);
  if (!Number.isFinite(amt) || amt <= 0) return null;
  return {
    taxTreatment,
    hsnSacCode: hsnSacCode.trim() || null,
    gstRatePct: gstRatePct.trim(),
  };
}

interface LineEditFormProps {
  item: QuotationItemRecord;
  currencyCode: string;
  taxRegime: 'GST' | 'NONE';
  isSaving: boolean;
  onCancel: () => void;
  onApply: (payload: QuotationLineCommandPayload) => Promise<void>;
}

function QuotationLineEditPanel({
  item,
  currencyCode,
  taxRegime,
  isSaving,
  onCancel,
  onApply,
}: LineEditFormProps) {
  const [values, setValues] = useState<QuotationLineEditorValues>(() =>
    buildLineEditorInitialValues(item),
  );
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const costingQuery = useCostingSheetDetailQuery(item.costingSheetId);
  const breaks = costingQuery.data?.quantityBreaks ?? [];

  const handleSelectBreak = (breakId: string) => {
    const chosen = breaks.find((b) => b.id === breakId);
    setValues((prev) => ({
      ...prev,
      costingQuantityBreakId: breakId,
      quotedQuantity: chosen?.referenceQty ?? prev.quotedQuantity,
      unitSellingPrice: chosen?.sellingPricePerUnit ?? prev.unitSellingPrice,
    }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = quotationLineEditorSchema.safeParse(values);
    if (!parsed.success) {
      const nextErrors: Record<string, string> = {};
      for (const issue of parsed.error.issues) {
        const key = String(issue.path[0] ?? '_form');
        if (!nextErrors[key]) nextErrors[key] = issue.message;
      }
      setFieldErrors(nextErrors);
      return;
    }

    setFieldErrors({});
    const v = parsed.data;
    const payload: QuotationLineCommandPayload = {
      lineNumber: item.lineNumber,
      rfqItemId: v.rfqItemId,
      costingQuantityBreakId: v.costingQuantityBreakId.trim() || null,
      quotedQuantity: v.quotedQuantity.trim(),
      unitSellingPrice: v.unitSellingPrice.trim(),
      lineDiscountPct: v.lineDiscountPct.trim(),
      hsnSacCode: v.hsnSacCode.trim() || null,
      gstRatePct: v.gstRatePct.trim(),
      oneTimeToolingAmount: v.oneTimeToolingAmount.trim(),
      oneTimeToolingDescription: v.oneTimeToolingDescription.trim() || null,
      oneTimeToolingTax: buildChargeTaxPayload(
        v.oneTimeToolingAmount,
        v.oneTimeToolingTaxTreatment,
        v.oneTimeToolingHsnSac,
        v.oneTimeToolingGstRatePct,
      ),
      oneTimeChargesAmount: v.oneTimeChargesAmount.trim(),
      oneTimeChargesDescription: v.oneTimeChargesDescription.trim() || null,
      oneTimeChargesTax: buildChargeTaxPayload(
        v.oneTimeChargesAmount,
        v.oneTimeChargesTaxTreatment,
        v.oneTimeChargesHsnSac,
        v.oneTimeChargesGstRatePct,
      ),
      drawingReference: v.drawingReference.trim() || null,
      commercialNotes: v.commercialNotes.trim() || null,
    };
    await onApply(payload);
  };

  return (
    <form
      onSubmit={(e) => void handleSubmit(e)}
      className="mt-3 rounded-lg border border-[#E5C148] bg-[#FFFDF6] p-4 space-y-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-[#9A7400]">
          Edit Line #{item.lineNumber} — {item.customerPartNumber} ({currencyCode})
        </div>
        {costingQuery.isLoading && (
          <span className="text-xs text-[#5C5F66]">Loading costing quantity breaks...</span>
        )}
      </div>

      {breaks.length > 0 && (
        <div>
          <label className="mb-1 block text-xs font-medium text-[#1E1F22]">
            Costing Quantity Break Tier ({item.sourceCostingNumber})
          </label>
          <select
            aria-label={`Quantity break for line ${item.lineNumber}`}
            value={values.costingQuantityBreakId}
            onChange={(e) => handleSelectBreak(e.target.value)}
            className="w-full rounded-md border border-[#D4D0C5] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
          >
            <option value="">Custom / Manual Override</option>
            {breaks.map((b) => (
              <option key={b.id} value={b.id}>
                Tier {b.tierOrder}: {b.minQty}–{b.maxQty ?? '∞'} (Ref {b.referenceQty} {item.uom}) •{' '}
                {b.sellingPricePerUnit ?? '—'}/unit{b.isPrimaryRfqTier ? ' [Primary]' : ''}
              </option>
            ))}
          </select>
        </div>
      )}

      <div className="grid grid-cols-1 gap-3 md:grid-cols-3 lg:grid-cols-5">
        <Input
          label={`Quoted Quantity (${item.uom})`}
          value={values.quotedQuantity}
          onChange={(e) => setValues((p) => ({ ...p, quotedQuantity: e.target.value }))}
          error={fieldErrors.quotedQuantity}
        />
        <Input
          label={`Unit Selling Price (${currencyCode})`}
          value={values.unitSellingPrice}
          onChange={(e) => setValues((p) => ({ ...p, unitSellingPrice: e.target.value }))}
          error={fieldErrors.unitSellingPrice}
        />
        <Input
          label="Line Discount %"
          value={values.lineDiscountPct}
          onChange={(e) => setValues((p) => ({ ...p, lineDiscountPct: e.target.value }))}
          error={fieldErrors.lineDiscountPct}
        />
        <Input
          label="Line HSN / SAC"
          value={values.hsnSacCode}
          placeholder="4/6/8 digits"
          disabled={taxRegime === 'NONE'}
          onChange={(e) => setValues((p) => ({ ...p, hsnSacCode: e.target.value }))}
          error={fieldErrors.hsnSacCode}
        />
        <Input
          label="Line GST %"
          value={values.gstRatePct}
          disabled={taxRegime === 'NONE'}
          onChange={(e) => setValues((p) => ({ ...p, gstRatePct: e.target.value }))}
          error={fieldErrors.gstRatePct}
        />
      </div>

      <div className="grid grid-cols-1 gap-4 rounded-md border border-[#E5E2DA] bg-white p-3 lg:grid-cols-2">
        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            One-Time Tooling / NRE
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input
              label="Tooling Amount"
              value={values.oneTimeToolingAmount}
              onChange={(e) => setValues((p) => ({ ...p, oneTimeToolingAmount: e.target.value }))}
              error={fieldErrors.oneTimeToolingAmount}
            />
            <Input
              label="Tooling Description"
              value={values.oneTimeToolingDescription}
              onChange={(e) =>
                setValues((p) => ({ ...p, oneTimeToolingDescription: e.target.value }))
              }
              error={fieldErrors.oneTimeToolingDescription}
            />
            <div>
              <label className="mb-1 block text-xs font-medium text-[#1E1F22]">
                Tooling Tax Treatment
              </label>
              <select
                value={values.oneTimeToolingTaxTreatment}
                disabled={taxRegime === 'NONE'}
                onChange={(e) =>
                  setValues((p) => ({
                    ...p,
                    oneTimeToolingTaxTreatment: e.target.value as QuotationTaxTreatment,
                  }))
                }
                className="w-full rounded-md border border-[#D4D0C5] bg-white px-2.5 py-2 text-xs text-[#1E1F22]"
              >
                {QUOTATION_TAX_TREATMENTS.map((tt) => (
                  <option key={tt} value={tt}>
                    {formatQuotationLabel(tt)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Tooling HSN/SAC"
                value={values.oneTimeToolingHsnSac}
                disabled={taxRegime === 'NONE'}
                onChange={(e) => setValues((p) => ({ ...p, oneTimeToolingHsnSac: e.target.value }))}
                error={fieldErrors.oneTimeToolingHsnSac}
              />
              <Input
                label="Tooling GST %"
                value={values.oneTimeToolingGstRatePct}
                disabled={taxRegime === 'NONE'}
                onChange={(e) =>
                  setValues((p) => ({ ...p, oneTimeToolingGstRatePct: e.target.value }))
                }
                error={fieldErrors.oneTimeToolingGstRatePct}
              />
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            One-Time Other Charges
          </div>
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            <Input
              label="Other Charges Amount"
              value={values.oneTimeChargesAmount}
              onChange={(e) => setValues((p) => ({ ...p, oneTimeChargesAmount: e.target.value }))}
              error={fieldErrors.oneTimeChargesAmount}
            />
            <Input
              label="Other Charges Description"
              value={values.oneTimeChargesDescription}
              onChange={(e) =>
                setValues((p) => ({ ...p, oneTimeChargesDescription: e.target.value }))
              }
              error={fieldErrors.oneTimeChargesDescription}
            />
            <div>
              <label className="mb-1 block text-xs font-medium text-[#1E1F22]">
                Other Charges Tax Treatment
              </label>
              <select
                value={values.oneTimeChargesTaxTreatment}
                disabled={taxRegime === 'NONE'}
                onChange={(e) =>
                  setValues((p) => ({
                    ...p,
                    oneTimeChargesTaxTreatment: e.target.value as QuotationTaxTreatment,
                  }))
                }
                className="w-full rounded-md border border-[#D4D0C5] bg-white px-2.5 py-2 text-xs text-[#1E1F22]"
              >
                {QUOTATION_TAX_TREATMENTS.map((tt) => (
                  <option key={tt} value={tt}>
                    {formatQuotationLabel(tt)}
                  </option>
                ))}
              </select>
            </div>
            <div className="grid grid-cols-2 gap-2">
              <Input
                label="Charges HSN/SAC"
                value={values.oneTimeChargesHsnSac}
                disabled={taxRegime === 'NONE'}
                onChange={(e) => setValues((p) => ({ ...p, oneTimeChargesHsnSac: e.target.value }))}
                error={fieldErrors.oneTimeChargesHsnSac}
              />
              <Input
                label="Charges GST %"
                value={values.oneTimeChargesGstRatePct}
                disabled={taxRegime === 'NONE'}
                onChange={(e) =>
                  setValues((p) => ({ ...p, oneTimeChargesGstRatePct: e.target.value }))
                }
                error={fieldErrors.oneTimeChargesGstRatePct}
              />
            </div>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
        <Input
          label="Drawing Reference Override"
          value={values.drawingReference}
          onChange={(e) => setValues((p) => ({ ...p, drawingReference: e.target.value }))}
        />
        <div>
          <label
            htmlFor={`line-notes-${item.id}`}
            className="mb-1 block text-xs font-medium text-[#1E1F22]"
          >
            Commercial Line Notes
          </label>
          <textarea
            id={`line-notes-${item.id}`}
            rows={2}
            value={values.commercialNotes}
            onChange={(e) => setValues((p) => ({ ...p, commercialNotes: e.target.value }))}
            className="w-full rounded-md border border-[#D4D0C5] bg-white px-3 py-2 text-sm text-[#1E1F22] focus:border-[#F5B800] focus:outline-none"
          />
        </div>
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" size="sm" onClick={onCancel} disabled={isSaving}>
          Cancel
        </Button>
        <Button type="submit" variant="primary" size="sm" isLoading={isSaving}>
          Save Line Changes
        </Button>
      </div>
    </form>
  );
}

export function QuotationItemsSection({
  detail,
  isDraft,
  canUpdate,
  isSaving,
  serverError,
  onReplaceItems,
}: QuotationItemsSectionProps) {
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const currency = detail.header.currencyCode;

  const toBasePayload = (line: QuotationItemRecord): QuotationLineCommandPayload => {
    const toolingCharge = line.charges.find((c) => c.chargeCategory === 'TOOLING') ?? null;
    const otherCharge = line.charges.find((c) => c.chargeCategory === 'OTHER') ?? null;
    return {
      lineNumber: line.lineNumber,
      rfqItemId: line.rfqItemId,
      costingQuantityBreakId: line.costingQuantityBreakId,
      quotedQuantity: line.quotedQuantity,
      unitSellingPrice: line.unitSellingPrice,
      lineDiscountPct: line.lineDiscountPct,
      hsnSacCode: line.hsnSacCode,
      gstRatePct: line.gstRatePct,
      oneTimeToolingAmount: toolingCharge?.amount ?? line.oneTimeToolingAmount,
      oneTimeToolingDescription: toolingCharge?.description ?? null,
      oneTimeToolingTax: toolingCharge
        ? {
            taxTreatment: toolingCharge.taxTreatment,
            hsnSacCode: toolingCharge.hsnSacCode,
            gstRatePct: toolingCharge.gstRatePct,
            discountEligible: toolingCharge.discountEligible,
          }
        : null,
      oneTimeChargesAmount: otherCharge?.amount ?? line.oneTimeChargesAmount,
      oneTimeChargesDescription: otherCharge?.description ?? null,
      oneTimeChargesTax: otherCharge
        ? {
            taxTreatment: otherCharge.taxTreatment,
            hsnSacCode: otherCharge.hsnSacCode,
            gstRatePct: otherCharge.gstRatePct,
            discountEligible: otherCharge.discountEligible,
          }
        : null,
      drawingReference: line.drawingReference,
      commercialNotes: line.commercialNotes,
    };
  };

  const handleApplyLine = async (updatedLine: QuotationLineCommandPayload) => {
    const nextItems = detail.items.map((existing) =>
      existing.id === editingItemId ? updatedLine : toBasePayload(existing),
    );
    await onReplaceItems(nextItems);
    setEditingItemId(null);
  };

  const handleRemoveLine = async (removeItemId: string) => {
    if (detail.items.length <= 1) return;
    const remaining = detail.items
      .filter((existing) => existing.id !== removeItemId)
      .map((existing, index) => ({
        ...toBasePayload(existing),
        lineNumber: index + 1,
      }));
    await onReplaceItems(remaining);
    if (editingItemId === removeItemId) setEditingItemId(null);
  };

  return (
    <Card
      title={`Quoted Line Items & Frozen Engineering / Costing Snapshots (${detail.items.length})`}
      subtitle="All unit rates, taxes, and one-time tooling charges are calculated server-side and linked to approved DFM & Costing records."
    >
      {serverError && (
        <div
          role="alert"
          className="mb-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700"
        >
          {serverError}
        </div>
      )}

      <div className="space-y-4">
        {detail.items.map((item) => {
          const isEditing = editingItemId === item.id;
          return (
            <div
              key={item.id}
              className="rounded-lg border border-[#E5E2DA] bg-white p-4 space-y-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded bg-[#1E1F22] px-2 py-0.5 font-mono text-xs font-semibold text-white">
                      Line #{item.lineNumber}
                    </span>
                    <span className="font-mono text-sm font-semibold text-[#1E1F22]">
                      {item.customerPartNumber}
                    </span>
                    <span className="text-sm font-medium text-[#1E1F22]">— {item.partName}</span>
                    {item.drawingReference && (
                      <Badge tone="neutral">Drawing: {item.drawingReference}</Badge>
                    )}
                    {item.drawingRevisionCode && (
                      <Badge tone="info">Rev {item.drawingRevisionCode}</Badge>
                    )}
                  </div>
                  {item.frozenDescription && (
                    <p className="mt-1 text-xs text-[#5C5F66]">{item.frozenDescription}</p>
                  )}
                </div>

                {isDraft && canUpdate && (
                  <div className="flex items-center gap-2">
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Edit2 className="h-3.5 w-3.5" />}
                      onClick={() => setEditingItemId(isEditing ? null : item.id)}
                      disabled={isSaving}
                    >
                      {isEditing ? 'Close Editor' : 'Edit Line'}
                    </Button>
                    {detail.items.length > 1 && (
                      <Button
                        size="sm"
                        variant="ghost"
                        leftIcon={<Trash2 className="h-3.5 w-3.5 text-red-600" />}
                        onClick={() => void handleRemoveLine(item.id)}
                        disabled={isSaving}
                      >
                        Remove
                      </Button>
                    )}
                  </div>
                )}
              </div>

              {/* Frozen Upstream Costing & DFM Snapshot */}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] px-3 py-2 text-xs text-[#5C5F66]">
                <span className="inline-flex items-center gap-1 font-medium text-[#1E1F22]">
                  <ShieldCheck className="h-3.5 w-3.5 text-[#16A34A]" />
                  Frozen Snapshot
                </span>
                <span>
                  DFM: <strong className="font-mono text-[#1E1F22]">{item.dfmNumber}</strong>
                </span>
                <span>
                  Costing:{' '}
                  <strong className="font-mono text-[#1E1F22]">
                    {item.sourceCostingNumber} (v{item.sourceCostingVersion})
                  </strong>
                </span>
                <span>
                  Source Ref Qty:{' '}
                  <strong className="font-mono text-[#1E1F22]">
                    {item.sourceReferenceQty} {item.uom}
                  </strong>
                </span>
                <span>
                  Approved At:{' '}
                  <strong className="text-[#1E1F22]">
                    {formatQuotationTimestamp(item.sourceApprovedAt)}
                  </strong>
                </span>
                <span title={item.sourceCalculationHash}>
                  Source Hash:{' '}
                  <strong className="font-mono text-[#1E1F22]">
                    {item.sourceCalculationHash.slice(0, 12)}…
                  </strong>
                </span>
              </div>

              {/* Recurring Price & Tax Row */}
              <div className="grid grid-cols-2 gap-3 text-xs sm:grid-cols-4 lg:grid-cols-8">
                <div>
                  <div className="text-[#5C5F66]">Quoted Qty</div>
                  <div className="mt-0.5 font-mono font-semibold text-[#1E1F22]">
                    {item.quotedQuantity} {item.uom}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">Unit Price</div>
                  <div className="mt-0.5 font-mono font-semibold text-[#1E1F22]">
                    {formatQuotationMoney(item.unitSellingPrice, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">Line Disc %</div>
                  <div className="mt-0.5 font-mono font-medium text-[#1E1F22]">
                    {item.lineDiscountPct}%
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">HSN / SAC</div>
                  <div className="mt-0.5 font-mono font-medium text-[#1E1F22]">
                    {item.hsnSacCode ?? '—'}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">GST %</div>
                  <div className="mt-0.5 font-mono font-medium text-[#1E1F22]">
                    {item.gstRatePct}%
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">Taxable</div>
                  <div className="mt-0.5 font-mono font-semibold text-[#1E1F22]">
                    {formatQuotationMoney(item.taxableAmount, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">Tax</div>
                  <div className="mt-0.5 font-mono font-medium text-[#1E1F22]">
                    {formatQuotationMoney(item.taxAmount, currency)}
                  </div>
                </div>
                <div>
                  <div className="text-[#5C5F66]">Recurring Total</div>
                  <div className="mt-0.5 font-mono font-bold text-[#1E1F22]">
                    {formatQuotationMoney(item.lineTotal, currency)}
                  </div>
                </div>
              </div>

              {/* One-Time Tooling & Other Charges */}
              {item.charges.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-[#5C5F66]">
                    <Layers className="h-3.5 w-3.5" />
                    One-Time Tooling & Commercial Charges (Item #{item.lineNumber})
                  </div>
                  <div className="overflow-x-auto rounded border border-[#E5E2DA]">
                    <table className="w-full border-collapse text-left text-xs">
                      <thead>
                        <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
                          <th className="px-2.5 py-1.5">Category</th>
                          <th className="px-2.5 py-1.5">Description</th>
                          <th className="px-2.5 py-1.5">Tax Treatment</th>
                          <th className="px-2.5 py-1.5">HSN/SAC</th>
                          <th className="px-2.5 py-1.5">GST %</th>
                          <th className="px-2.5 py-1.5 text-right">Amount</th>
                          <th className="px-2.5 py-1.5 text-right">Tax</th>
                          <th className="px-2.5 py-1.5 text-right">Charge Total</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#E5E2DA]">
                        {item.charges.map((ch) => (
                          <tr key={ch.id}>
                            <td className="px-2.5 py-1.5 font-medium text-[#1E1F22]">
                              {ch.chargeCategory}
                            </td>
                            <td className="px-2.5 py-1.5 text-[#1E1F22]">{ch.description}</td>
                            <td className="px-2.5 py-1.5 text-[#5C5F66]">
                              {formatQuotationLabel(ch.taxTreatment)}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[#5C5F66]">
                              {ch.hsnSacCode ?? '—'}
                            </td>
                            <td className="px-2.5 py-1.5 font-mono text-[#5C5F66]">
                              {ch.gstRatePct}%
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono text-[#1E1F22]">
                              {ch.amount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono text-[#5C5F66]">
                              {ch.taxAmount}
                            </td>
                            <td className="px-2.5 py-1.5 text-right font-mono font-semibold text-[#1E1F22]">
                              {ch.chargeTotal}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}

              {item.commercialNotes && (
                <div className="text-xs text-[#5C5F66]">
                  <span className="font-medium text-[#1E1F22]">Commercial Note: </span>
                  {item.commercialNotes}
                </div>
              )}

              {isEditing && (
                <QuotationLineEditPanel
                  key={`${item.id}-${item.updatedAt}`}
                  item={item}
                  currencyCode={currency}
                  taxRegime={detail.header.taxRegime}
                  isSaving={isSaving}
                  onCancel={() => setEditingItemId(null)}
                  onApply={handleApplyLine}
                />
              )}
            </div>
          );
        })}
      </div>
    </Card>
  );
}
