import { useState } from 'react';
import { Plus, Save, Trash2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import {
  useCreateMaterialRequestFromMrpMutation,
  useCreateMaterialRequestMutation,
  useMaterialRequestsLookupsQuery,
} from '../hooks/useMaterialRequests';

interface LineDraft {
  itemKind: 'PART' | 'RAW_MATERIAL_SIZE';
  partId: string;
  rawMaterialSizeId: string;
  requestedQty: string;
  uom: string;
}

export function MaterialRequestCreatePage() {
  const navigate = useNavigate();
  const { data: lookups, isLoading, isError, error, refetch } = useMaterialRequestsLookupsQuery(true);
  const createMut = useCreateMaterialRequestMutation();
  const fromMrpMut = useCreateMaterialRequestFromMrpMutation();

  const [mode, setMode] = useState<'MANUAL' | 'MRP_SHORTAGE'>('MANUAL');
  const [department, setDepartment] = useState('');
  const [requiredByDate, setRequiredByDate] = useState('');
  const [purpose, setPurpose] = useState('');
  const [workOrderId, setWorkOrderId] = useState('');
  const [remarks, setRemarks] = useState('');
  const [lines, setLines] = useState<LineDraft[]>([
    { itemKind: 'PART', partId: '', rawMaterialSizeId: '', requestedQty: '', uom: 'NOS' },
  ]);
  const [selectedShortageIds, setSelectedShortageIds] = useState<string[]>([]);
  const [formError, setFormError] = useState<string | null>(null);

  if (isLoading) return <LoadingState label="Loading items, Work Orders, and MRP shortages..." />;
  if (isError || !lookups) {
    return (
      <ErrorState
        title="Unable to load request creation inputs"
        message={error?.message ?? 'Failed to fetch lookups.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (!department.trim() || !requiredByDate || !purpose.trim()) {
      setFormError('Department, required-by date, and purpose are required.');
      return;
    }

    try {
      if (mode === 'MRP_SHORTAGE') {
        const chosen = lookups.eligibleMrpShortages.filter((s) =>
          selectedShortageIds.includes(s.id),
        );
        if (chosen.length === 0) {
          setFormError('Select at least one eligible MRP shortage.');
          return;
        }
        const runIds = new Set(chosen.map((c) => c.planRunId));
        if (runIds.size > 1) {
          setFormError('Please select shortages from a single MRP plan run.');
          return;
        }
        const res = await fromMrpMut.mutateAsync({
          mrpPlanRunId: chosen[0]!.planRunId,
          requestingDepartment: department.trim(),
          requiredByDate,
          purpose: purpose.trim(),
          remarks: remarks.trim() || null,
          shortageSelections: chosen.map((s) => ({
            mrpShortageId: s.id,
            requestedQty: s.shortageQty,
          })),
        });
        navigate(ROUTES.materialRequestDetail(res.request.id));
        return;
      }

      const validLines = lines
        .filter((l) => l.requestedQty.trim() && (l.itemKind === 'PART' ? l.partId : l.rawMaterialSizeId))
        .map((l) => {
          const rm = lookups.rawMaterialSizes.find((r) => r.sizeId === l.rawMaterialSizeId);
          return {
            itemKind: l.itemKind,
            partId: l.itemKind === 'PART' ? l.partId : null,
            rawMaterialId: l.itemKind === 'RAW_MATERIAL_SIZE' ? (rm?.rawMaterialId ?? null) : null,
            rawMaterialSizeId: l.itemKind === 'RAW_MATERIAL_SIZE' ? l.rawMaterialSizeId : null,
            requestedQty: l.requestedQty.trim(),
            uom: l.uom.trim().toUpperCase(),
          };
        });
      if (validLines.length === 0) {
        setFormError('Add at least one valid line item.');
        return;
      }

      const res = await createMut.mutateAsync({
        sourceType: workOrderId ? 'WORK_ORDER' : 'MANUAL',
        requestingDepartment: department.trim(),
        workOrderId: workOrderId || null,
        requiredByDate,
        purpose: purpose.trim(),
        remarks: remarks.trim() || null,
        lines: validLines,
      });
      navigate(ROUTES.materialRequestDetail(res.request.id));
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to create material request.');
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="New Material Request"
        description="Create a draft requisition manually, linked to a Work Order, or directly from eligible MRP shortages."
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'Material Requests', to: ROUTES.MATERIAL_REQUESTS },
          { label: 'New Request' },
        ]}
      />

      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-6">
        {formError && (
          <div className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
            {formError}
          </div>
        )}

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => setMode('MANUAL')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              mode === 'MANUAL' ? 'bg-[#004B57] text-white' : 'bg-[#FAF9F5] text-[#5C5F66]'
            }`}
          >
            Manual / Work Order
          </button>
          <button
            type="button"
            onClick={() => setMode('MRP_SHORTAGE')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium ${
              mode === 'MRP_SHORTAGE' ? 'bg-[#004B57] text-white' : 'bg-[#FAF9F5] text-[#5C5F66]'
            }`}
          >
            From MRP Shortages ({lookups.eligibleMrpShortages.length})
          </button>
        </div>

        <Card title="Request Details">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label htmlFor="mr-dept" className="block text-xs font-medium text-[#1E1F22]">
                Requesting Department *
              </label>
              <input
                id="mr-dept"
                type="text"
                value={department}
                onChange={(e) => setDepartment(e.target.value)}
                placeholder="e.g. Tool Room / Production"
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
                required
              />
            </div>
            <div>
              <label htmlFor="mr-date" className="block text-xs font-medium text-[#1E1F22]">
                Required-By Date *
              </label>
              <input
                id="mr-date"
                type="date"
                value={requiredByDate}
                onChange={(e) => setRequiredByDate(e.target.value)}
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
                required
              />
            </div>
            <div className="md:col-span-2">
              <label htmlFor="mr-purpose" className="block text-xs font-medium text-[#1E1F22]">
                Purpose *
              </label>
              <input
                id="mr-purpose"
                type="text"
                value={purpose}
                onChange={(e) => setPurpose(e.target.value)}
                placeholder="Brief business purpose for this material request"
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
                required
              />
            </div>
            {mode === 'MANUAL' && (
              <div>
                <label htmlFor="mr-wo" className="block text-xs font-medium text-[#1E1F22]">
                  Work Order (Optional)
                </label>
                <select
                  id="mr-wo"
                  value={workOrderId}
                  onChange={(e) => setWorkOrderId(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
                >
                  <option value="">None (Manual Request)</option>
                  {lookups.activeWorkOrders.map((wo) => (
                    <option key={wo.id} value={wo.id}>
                      {wo.workOrderNumber} — {wo.partNumberSnapshot}
                    </option>
                  ))}
                </select>
              </div>
            )}
            <div className={mode === 'MANUAL' ? '' : 'md:col-span-2'}>
              <label htmlFor="mr-remarks" className="block text-xs font-medium text-[#1E1F22]">
                Remarks
              </label>
              <input
                id="mr-remarks"
                type="text"
                value={remarks}
                onChange={(e) => setRemarks(e.target.value)}
                placeholder="Optional notes"
                className="mt-1 w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm"
              />
            </div>
          </div>
        </Card>

        {mode === 'MANUAL' ? (
          <Card
            title="Requested Items"
            actions={
              <Button
                type="button"
                variant="secondary"
                size="sm"
                onClick={() =>
                  setLines((prev) => [
                    ...prev,
                    { itemKind: 'PART', partId: '', rawMaterialSizeId: '', requestedQty: '', uom: 'NOS' },
                  ])
                }
              >
                <Plus className="mr-1 h-3.5 w-3.5" />
                Add Line
              </Button>
            }
          >
            <div className="space-y-2">
              {lines.map((row, idx) => (
                <div
                  key={idx}
                  className="grid grid-cols-1 gap-2 rounded-md border border-[#E5E2DA] p-2 md:grid-cols-5"
                >
                  <select
                    aria-label={`Line item kind ${idx + 1}`}
                    value={row.itemKind}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx
                            ? {
                                ...r,
                                itemKind: e.target.value as 'PART' | 'RAW_MATERIAL_SIZE',
                                uom: e.target.value === 'PART' ? 'NOS' : 'KG',
                              }
                            : r,
                        ),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  >
                    <option value="PART">Part</option>
                    <option value="RAW_MATERIAL_SIZE">Raw Material Size</option>
                  </select>
                  {row.itemKind === 'PART' ? (
                    <select
                      aria-label={`Line part ${idx + 1}`}
                      value={row.partId}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, partId: e.target.value } : r)),
                        )
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1 text-xs md:col-span-2"
                    >
                      <option value="">Select part...</option>
                      {lookups.parts.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.partNumber} — {p.partDescription}
                        </option>
                      ))}
                    </select>
                  ) : (
                    <select
                      aria-label={`Line material ${idx + 1}`}
                      value={row.rawMaterialSizeId}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) =>
                            i === idx ? { ...r, rawMaterialSizeId: e.target.value } : r,
                          ),
                        )
                      }
                      className="rounded border border-[#E5E2DA] px-2 py-1 text-xs md:col-span-2"
                    >
                      <option value="">Select material...</option>
                      {lookups.rawMaterialSizes.map((rm) => (
                        <option key={rm.sizeId} value={rm.sizeId}>
                          {rm.materialGrade} — {rm.sizeLabel}
                        </option>
                      ))}
                    </select>
                  )}
                  <input
                    type="text"
                    placeholder="Qty"
                    aria-label={`Line quantity ${idx + 1}`}
                    value={row.requestedQty}
                    onChange={(e) =>
                      setLines((prev) =>
                        prev.map((r, i) =>
                          i === idx ? { ...r, requestedQty: e.target.value } : r,
                        ),
                      )
                    }
                    className="rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                  />
                  <div className="flex items-center gap-1">
                    <input
                      type="text"
                      aria-label={`Line UOM ${idx + 1}`}
                      value={row.uom}
                      onChange={(e) =>
                        setLines((prev) =>
                          prev.map((r, i) => (i === idx ? { ...r, uom: e.target.value } : r)),
                        )
                      }
                      className="w-full rounded border border-[#E5E2DA] px-2 py-1 text-xs"
                    />
                    {lines.length > 1 && (
                      <button
                        type="button"
                        aria-label={`Remove line ${idx + 1}`}
                        onClick={() => setLines((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 text-red-600"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </Card>
        ) : (
          <Card title="Select Eligible MRP Shortages">
            {lookups.eligibleMrpShortages.length === 0 ? (
              <p className="text-xs text-[#5C5F66]">No open or acknowledged MRP shortages found.</p>
            ) : (
              <div className="space-y-2">
                {lookups.eligibleMrpShortages.map((sh) => (
                  <label
                    key={sh.id}
                    className="flex cursor-pointer items-center justify-between rounded-md border border-[#E5E2DA] px-3 py-2 text-xs hover:bg-[#FAF9F5]"
                  >
                    <span className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={selectedShortageIds.includes(sh.id)}
                        onChange={() =>
                          setSelectedShortageIds((prev) =>
                            prev.includes(sh.id)
                              ? prev.filter((id) => id !== sh.id)
                              : [...prev, sh.id],
                          )
                        }
                      />
                      <span className="font-semibold">{sh.itemCodeSnapshot}</span>
                      <span className="text-[#5C5F66]">({sh.planNumber})</span>
                    </span>
                    <span className="font-semibold text-red-700">
                      {sh.shortageQty} {sh.baseUom}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </Card>
        )}

        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="secondary"
            onClick={() => navigate(ROUTES.MATERIAL_REQUESTS)}
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={createMut.isPending || fromMrpMut.isPending}
          >
            <Save className="mr-1.5 h-4 w-4" />
            Save Draft Request
          </Button>
        </div>
      </form>
    </div>
  );
}
