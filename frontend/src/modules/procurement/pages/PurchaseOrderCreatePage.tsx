import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import {
  useCreatePurchaseOrderMutation,
  useProcurementLookupsQuery,
} from '../hooks/useProcurement';

interface DraftLine {
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  partId: string;
  rawMaterialId: string;
  rawMaterialSizeId: string;
  materialRequestId: string;
  materialRequestLineId: string;
  orderedQty: string;
  uom: string;
  unitPrice: string;
  discountPct: string;
  taxPct: string;
}

function parseDec4(raw: string): bigint {
  const s = (raw || '0').trim();
  if (!/^\d+(\.\d{1,4})?$/.test(s)) return 0n;
  const [i, f = ''] = s.split('.');
  return BigInt(i) * 10000n + BigInt(f.padEnd(4, '0'));
}

function formatDec4(v: bigint): string {
  const i = v / 10000n;
  const f = (v % 10000n).toString().padStart(4, '0');
  return `${i}.${f}`;
}

function roundHalfUpDiv(num: bigint, den: bigint): bigint {
  const q = num / den;
  const r = num % den;
  return r * 2n >= den ? q + 1n : q;
}

export function PurchaseOrderCreatePage() {
  const navigate = useNavigate();
  const lookups = useProcurementLookupsQuery();
  const createPo = useCreatePurchaseOrderMutation();

  const [vendorId, setVendorId] = useState('');
  const [sourceType, setSourceType] = useState<'MANUAL' | 'MATERIAL_REQUEST'>('MANUAL');
  const [orderDate, setOrderDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expectedDeliveryDate, setExpectedDeliveryDate] = useState('');
  const [otherChargesAmount, setOtherChargesAmount] = useState('0');
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [lines, setLines] = useState<DraftLine[]>([
    {
      itemKind: 'PART',
      partId: '',
      rawMaterialId: '',
      rawMaterialSizeId: '',
      materialRequestId: '',
      materialRequestLineId: '',
      orderedQty: '1',
      uom: 'NOS',
      unitPrice: '0',
      discountPct: '0',
      taxPct: '18',
    },
  ]);

  if (lookups.isLoading) return <LoadingState label="Loading procurement lookups..." />;
  if (lookups.isError || !lookups.data) {
    return (
      <ErrorState
        title="Unable to load lookups"
        message={lookups.error?.message ?? 'Failed to fetch vendors and items.'}
        onRetry={() => void lookups.refetch()}
      />
    );
  }

  const { vendors, parts, rawMaterialSizes, approvedMaterialRequests } = lookups.data;

  // Exact BigInt HALF_UP preview mirroring backend procurement.decimal.ts
  const preview = lines.reduce(
    (acc, l) => {
      const qty4 = parseDec4(l.orderedQty);
      const price4 = parseDec4(l.unitPrice);
      const discPct4 = parseDec4(l.discountPct);
      const taxPct4 = parseDec4(l.taxPct);
      const sub4 = roundHalfUpDiv(qty4 * price4, 10000n);
      const disc4 = roundHalfUpDiv(sub4 * discPct4, 1000000n);
      const taxable4 = sub4 > disc4 ? sub4 - disc4 : 0n;
      const tax4 = roundHalfUpDiv(taxable4 * taxPct4, 1000000n);
      return {
        subtotal: acc.subtotal + sub4,
        discount: acc.discount + disc4,
        taxable: acc.taxable + taxable4,
        tax: acc.tax + tax4,
      };
    },
    { subtotal: 0n, discount: 0n, taxable: 0n, tax: 0n },
  );
  const other4 = parseDec4(otherChargesAmount);
  const grandTotal4 = preview.taxable + preview.tax + other4;

  const addLine = () => {
    setLines((prev) => [
      ...prev,
      {
        itemKind: 'PART',
        partId: '',
        rawMaterialId: '',
        rawMaterialSizeId: '',
        materialRequestId: '',
        materialRequestLineId: '',
        orderedQty: '1',
        uom: 'NOS',
        unitPrice: '0',
        discountPct: '0',
        taxPct: '18',
      },
    ]);
  };

  const handleLoadMrLine = (mrId: string, lineId: string) => {
    const mr = approvedMaterialRequests.find((m) => m.id === mrId);
    const l = mr?.lines.find((x) => x.id === lineId);
    if (!mr || !l) return;
    setSourceType('MATERIAL_REQUEST');
    setLines((prev) => [
      ...prev.filter((x) => x.partId || x.rawMaterialSizeId),
      {
        itemKind: l.itemKind,
        partId: l.partId ?? '',
        rawMaterialId: l.rawMaterialId ?? '',
        rawMaterialSizeId: l.rawMaterialSizeId ?? '',
        materialRequestId: mr.id,
        materialRequestLineId: l.id,
        orderedQty: l.approvedQty,
        uom: l.uom,
        unitPrice: '0',
        discountPct: '0',
        taxPct: '18',
      },
    ]);
  };

  const handleSubmit = async () => {
    setFormError(null);
    if (!vendorId) {
      setFormError('Select an active vendor.');
      return;
    }
    if (lines.length === 0) {
      setFormError('Add at least one line item.');
      return;
    }
    try {
      const res = await createPo.mutateAsync({
        sourceType,
        vendorId,
        orderDate,
        expectedDeliveryDate: expectedDeliveryDate || null,
        otherChargesAmount: otherChargesAmount || '0',
        notes: notes.trim() || null,
        lines: lines.map((l) => ({
          itemKind: l.itemKind,
          partId: l.itemKind === 'PART' ? l.partId || null : null,
          rawMaterialId: l.itemKind === 'RAW_MATERIAL_SIZE' ? l.rawMaterialId || null : null,
          rawMaterialSizeId:
            l.itemKind === 'RAW_MATERIAL_SIZE' ? l.rawMaterialSizeId || null : null,
          materialRequestId: l.materialRequestId || null,
          materialRequestLineId: l.materialRequestLineId || null,
          orderedQty: l.orderedQty.trim(),
          uom: l.uom.trim(),
          unitPrice: l.unitPrice.trim(),
          discountPct: l.discountPct.trim() || '0',
          taxPct: l.taxPct.trim() || '0',
          requiresIncomingQc: true,
        })),
      });
      navigate(ROUTES.procurementPoDetail(res.purchaseOrder.id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create purchase order.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Purchase Order"
        description="Create a PO from an active vendor and approved Material Request lines or manual item selection."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Procurement & GRN', to: ROUTES.PROCUREMENT },
          { label: 'New Purchase Order' },
        ]}
      />

      {formError && (
        <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
          {formError}
        </div>
      )}

      <Card title="Vendor & Order Header">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-4">
          <div className="md:col-span-2">
            <label htmlFor="po-vendor" className="block text-xs font-medium text-[#1E1F22]">
              Active Vendor *
            </label>
            <select
              id="po-vendor"
              value={vendorId}
              onChange={(e) => setVendorId(e.target.value)}
              className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
            >
              <option value="">Select vendor...</option>
              {vendors.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.vendorCode} — {v.displayName}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="po-date" className="block text-xs font-medium text-[#1E1F22]">
              Order Date *
            </label>
            <input
              id="po-date"
              type="date"
              value={orderDate}
              onChange={(e) => setOrderDate(e.target.value)}
              className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="po-delivery" className="block text-xs font-medium text-[#1E1F22]">
              Expected Delivery
            </label>
            <input
              id="po-delivery"
              type="date"
              value={expectedDeliveryDate}
              onChange={(e) => setExpectedDeliveryDate(e.target.value)}
              className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
            />
          </div>
          <div>
            <label htmlFor="po-charges" className="block text-xs font-medium text-[#1E1F22]">
              Other Charges (INR)
            </label>
            <input
              id="po-charges"
              type="text"
              value={otherChargesAmount}
              onChange={(e) => setOtherChargesAmount(e.target.value)}
              className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
            />
          </div>
          <div className="md:col-span-3">
            <label htmlFor="po-notes" className="block text-xs font-medium text-[#1E1F22]">
              Notes / Terms
            </label>
            <input
              id="po-notes"
              type="text"
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="mt-1 w-full rounded border border-[#E5E2DA] px-3 py-2 text-sm"
            />
          </div>
        </div>
      </Card>

      {approvedMaterialRequests.length > 0 && (
        <Card title="Pull from Approved Material Requests (Module 14)">
          <div className="space-y-2 text-xs">
            {approvedMaterialRequests.map((mr) =>
              mr.lines.map((l) => (
                <div
                  key={l.id}
                  className="flex flex-wrap items-center justify-between rounded border border-[#E5E2DA] px-3 py-2"
                >
                  <span>
                    <strong>{mr.requestNumber}</strong> — {l.itemCodeSnapshot} ({l.approvedQty}{' '}
                    {l.uom})
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => handleLoadMrLine(mr.id, l.id)}
                  >
                    Add Line
                  </Button>
                </div>
              )),
            )}
          </div>
        </Card>
      )}

      <Card
        title="PO Line Items"
        actions={
          <Button variant="secondary" size="sm" onClick={addLine}>
            <Plus className="mr-1 h-3.5 w-3.5" />
            Add Line
          </Button>
        }
      >
        <div className="space-y-3">
          {lines.map((l, idx) => (
            <div
              key={idx}
              className="grid grid-cols-1 gap-2 rounded border border-[#E5E2DA] p-3 text-xs md:grid-cols-8"
            >
              <select
                aria-label={`Line ${idx + 1} type`}
                value={l.itemKind}
                onChange={(e) => {
                  const nextKind = e.target.value as 'PART' | 'RAW_MATERIAL_SIZE';
                  setLines((prev) =>
                    prev.map((x, i) =>
                      i === idx
                        ? { ...x, itemKind: nextKind, partId: '', rawMaterialId: '', rawMaterialSizeId: '' }
                        : x,
                    ),
                  );
                }}
                className="rounded border border-[#E5E2DA] px-2 py-1.5"
              >
                <option value="PART">Part</option>
                <option value="RAW_MATERIAL_SIZE">Raw Material</option>
              </select>

              {l.itemKind === 'PART' ? (
                <select
                  aria-label={`Line ${idx + 1} part`}
                  value={l.partId}
                  onChange={(e) => {
                    const p = parts.find((x) => x.id === e.target.value);
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx ? { ...x, partId: e.target.value, uom: p?.uom ?? x.uom } : x,
                      ),
                    );
                  }}
                  className="rounded border border-[#E5E2DA] px-2 py-1.5 md:col-span-2"
                >
                  <option value="">Select part...</option>
                  {parts.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.partNumber} — {p.partDescription}
                    </option>
                  ))}
                </select>
              ) : (
                <select
                  aria-label={`Line ${idx + 1} raw material`}
                  value={l.rawMaterialSizeId}
                  onChange={(e) => {
                    const r = rawMaterialSizes.find((x) => x.rawMaterialSizeId === e.target.value);
                    setLines((prev) =>
                      prev.map((x, i) =>
                        i === idx
                          ? {
                              ...x,
                              rawMaterialSizeId: e.target.value,
                              rawMaterialId: r?.rawMaterialId ?? '',
                              uom: r?.uom ?? 'KG',
                            }
                          : x,
                      ),
                    );
                  }}
                  className="rounded border border-[#E5E2DA] px-2 py-1.5 md:col-span-2"
                >
                  <option value="">Select raw material size...</option>
                  {rawMaterialSizes.map((r) => (
                    <option key={r.rawMaterialSizeId} value={r.rawMaterialSizeId}>
                      {r.materialGrade} — {r.sizeLabel}
                    </option>
                  ))}
                </select>
              )}

              <input
                type="text"
                placeholder="Qty"
                aria-label={`Line ${idx + 1} qty`}
                value={l.orderedQty}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, orderedQty: e.target.value } : x)),
                  )
                }
                className="rounded border border-[#E5E2DA] px-2 py-1.5"
              />
              <input
                type="text"
                placeholder="Unit Price"
                aria-label={`Line ${idx + 1} unit price`}
                value={l.unitPrice}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, unitPrice: e.target.value } : x)),
                  )
                }
                className="rounded border border-[#E5E2DA] px-2 py-1.5"
              />
              <input
                type="text"
                placeholder="Disc %"
                aria-label={`Line ${idx + 1} discount pct`}
                value={l.discountPct}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, discountPct: e.target.value } : x)),
                  )
                }
                className="rounded border border-[#E5E2DA] px-2 py-1.5"
              />
              <input
                type="text"
                placeholder="Tax %"
                aria-label={`Line ${idx + 1} tax pct`}
                value={l.taxPct}
                onChange={(e) =>
                  setLines((prev) =>
                    prev.map((x, i) => (i === idx ? { ...x, taxPct: e.target.value } : x)),
                  )
                }
                className="rounded border border-[#E5E2DA] px-2 py-1.5"
              />
              <div className="flex items-center justify-end">
                <Button
                  variant="secondary"
                  size="sm"
                  disabled={lines.length === 1}
                  onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-4 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
            <div>
              <div className="text-[#5C5F66]">Subtotal</div>
              <div className="font-semibold">{formatDec4(preview.subtotal)}</div>
            </div>
            <div>
              <div className="text-[#5C5F66]">Discount</div>
              <div className="font-semibold text-amber-700">-{formatDec4(preview.discount)}</div>
            </div>
            <div>
              <div className="text-[#5C5F66]">Taxable</div>
              <div className="font-semibold">{formatDec4(preview.taxable)}</div>
            </div>
            <div>
              <div className="text-[#5C5F66]">Tax + Other</div>
              <div className="font-semibold">
                {formatDec4(preview.tax)} + {formatDec4(other4)}
              </div>
            </div>
            <div>
              <div className="text-[#5C5F66]">Estimated Grand Total</div>
              <div className="text-sm font-bold text-[#1E1F22]">{formatDec4(grandTotal4)}</div>
            </div>
          </div>
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <Button variant="secondary" size="sm" onClick={() => navigate(ROUTES.PROCUREMENT)}>
            Cancel
          </Button>
          <Button
            variant="primary"
            size="sm"
            disabled={createPo.isPending}
            onClick={() => void handleSubmit()}
          >
            Create Draft Purchase Order
          </Button>
        </div>
      </Card>
    </div>
  );
}
