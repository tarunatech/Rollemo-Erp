import { useState } from 'react';
import { Link } from 'react-router-dom';
import { toast } from 'sonner';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card, Input } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import {
  useInventoryMutation,
  useInventoryReservationsQuery,
  useWorkOrderMaterialsQuery,
} from '@/modules/inventory/hooks/useInventory';
import { inventoryService } from '@/modules/inventory/services/inventory.service';
import type { WorkOrderMaterialRequirement } from '@/modules/inventory/types/inventory.types';
import { useAuthStore } from '@/store/auth.store';

export function WorkOrderMaterialsPanel({ workOrderId }: { workOrderId: string }) {
  const user = useAuthStore((s) => s.user);
  const canReserve = hasPermission(user, 'inventory.reservations.create');
  const canIssue = hasPermission(user, 'inventory.issues.create');

  const { data, isLoading, isError, error, refetch } = useWorkOrderMaterialsQuery(workOrderId);
  const woResQuery = useInventoryReservationsQuery({ workOrderId, page: 1, limit: 100 });
  const reserveMut = useInventoryMutation((b: Record<string, unknown>) =>
    inventoryService.createReservation(b),
  );
  const issueMut = useInventoryMutation((b: Record<string, unknown>) =>
    inventoryService.createIssue(b),
  );

  const [actionTarget, setActionTarget] = useState<{
    mode: 'RESERVE' | 'ISSUE_FIFO' | 'ISSUE_RESERVED';
    req: WorkOrderMaterialRequirement;
    reservationId?: string;
    reservationNumber?: string;
    defaultQty: string;
  } | null>(null);
  const [actionQty, setActionQty] = useState('');
  const [actionReason, setActionReason] = useState('');
  const [allowPartial, setAllowPartial] = useState(false);

  if (isLoading) return <LoadingState label="Computing BOM material requirements & store availability..." />;
  if (isError) {
    return (
      <ErrorState
        title="Unable to load BOM material requirements"
        message={error instanceof Error ? error.message : 'Inventory service request failed'}
        onRetry={() => void refetch()}
      />
    );
  }
  if (!data || data.requirements.length === 0) {
    return (
      <EmptyState
        title="No BOM material requirements found"
        description={data?.warnings?.[0] ?? 'Link an active BOM revision to inspect store availability and FIFO issues.'}
      />
    );
  }

  const openResByItem = new Map<string, { id: string; reservationNumber: string; remainingQty: string }>();
  for (const r of woResQuery.data?.data ?? []) {
    const rem = Number(r.remainingQty ?? 0);
    const cfgId = String(r.itemConfigId ?? '');
    if (rem > 0 && cfgId && !openResByItem.has(cfgId)) {
      openResByItem.set(cfgId, {
        id: String(r.id),
        reservationNumber: String(r.reservationNumber),
        remainingQty: String(r.remainingQty),
      });
    }
  }

  return (
    <Card
      title={`BOM Material Requirements & FIFO Stores (${data.workOrderNumber})`}
      subtitle={`Planned Work Order Qty: ${data.plannedQty} • Today (Asia/Kolkata): ${data.todayIso}`}
      actions={
        <Link
          to={ROUTES.INVENTORY_ISSUES}
          className="text-xs font-medium text-[#004B57] hover:underline"
        >
          Open Inventory Issues
        </Link>
      }
    >
      {data.warnings.length > 0 && (
        <div className="mb-3 rounded-md border border-amber-200 bg-amber-50 p-2.5 text-xs text-amber-800">
          {data.warnings.map((w, idx) => (
            <div key={idx}>• {w}</div>
          ))}
        </div>
      )}

      <div className="overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead>
            <tr className="border-b border-[#E5E2DA] text-[#5C5F66]">
              <th className="py-2">Component</th>
              <th className="py-2">BOM Required</th>
              <th className="py-2">Store Avail</th>
              <th className="py-2">WO Reserved</th>
              <th className="py-2">WO Issued</th>
              <th className="py-2">Shortfall</th>
              <th className="py-2">Remaining Need</th>
              <th className="py-2 text-right">FIFO Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#E5E2DA]">
            {data.requirements.map((req) => {
              const remToReserveNum = Number(req.remainingToReserveQty ?? req.remainingToIssueQty ?? 0);
              const remToIssueNum = Number(req.remainingToIssueQty ?? 0);
              const openRes = req.itemConfigId ? openResByItem.get(req.itemConfigId) : undefined;
              const shortfallNum = Number(req.shortfallQty ?? 0);

              return (
                <tr key={`${req.componentType}:${req.componentId}`}>
                  <td className="py-2">
                    <div className="font-semibold text-[#1E1F22]">{req.componentCode}</div>
                    <div className="text-[11px] text-[#5C5F66]">{req.componentName}</div>
                  </td>
                  <td className="py-2">
                    <div>{req.bomRequiredQty ?? req.requiredQty} {req.bomUom}</div>
                    {req.baseUom && req.baseUom !== req.bomUom && req.uomConverted && (
                      <div className="text-[11px] text-[#5C5F66]">= {req.requiredQty} {req.baseUom}</div>
                    )}
                  </td>
                  <td className="py-2 font-semibold text-emerald-700">
                    {req.isConfiguredInInventory ? `${req.storeAvailableQty} ${req.baseUom}` : 'Not configured'}
                  </td>
                  <td className="py-2 text-sky-700">{req.woReservedOpenQty}</td>
                  <td className="py-2">{req.woNetIssuedQty}</td>
                  <td className={`py-2 ${shortfallNum > 0 ? 'font-semibold text-amber-700' : 'text-[#5C5F66]'}`}>
                    {req.shortfallQty}
                  </td>
                  <td className="py-2 font-bold text-[#1E1F22]">{req.remainingToIssueQty}</td>
                  <td className="py-2 text-right">
                    {req.itemConfigId && req.uomConverted !== false && remToIssueNum > 0 && (
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {canReserve && remToReserveNum > 0 && Number(req.storeAvailableQty) > 0 && (
                          <Button
                            size="sm"
                            variant="secondary"
                            disabled={reserveMut.isPending}
                            onClick={() => {
                              const qty = req.remainingToReserveQty ?? req.remainingToIssueQty;
                              setActionTarget({ mode: 'RESERVE', req, defaultQty: qty });
                              setActionQty(qty);
                              setActionReason(`WO reservation for ${data.workOrderNumber}`);
                            }}
                          >
                            Reserve
                          </Button>
                        )}
                        {canIssue && openRes && (
                          <Button
                            size="sm"
                            disabled={issueMut.isPending}
                            onClick={() => {
                              const qty = openRes.remainingQty;
                              setActionTarget({
                                mode: 'ISSUE_RESERVED',
                                req,
                                reservationId: openRes.id,
                                reservationNumber: openRes.reservationNumber,
                                defaultQty: qty,
                              });
                              setActionQty(qty);
                              setActionReason(`Consume reservation ${openRes.reservationNumber} for ${data.workOrderNumber}`);
                              setAllowPartial(false);
                            }}
                          >
                            Issue Reserved
                          </Button>
                        )}
                        {canIssue && Number(req.storeAvailableQty) > 0 && (
                          <Button
                            size="sm"
                            variant={openRes ? 'secondary' : 'primary'}
                            disabled={issueMut.isPending}
                            onClick={() => {
                              const qty = req.remainingToReserveQty ?? req.remainingToIssueQty;
                              setActionTarget({ mode: 'ISSUE_FIFO', req, defaultQty: qty });
                              setActionQty(qty);
                              setActionReason(`Direct WO FIFO issue for ${data.workOrderNumber}`);
                              setAllowPartial(false);
                            }}
                          >
                            FIFO Issue
                          </Button>
                        )}
                      </div>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {actionTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md rounded-xl border border-[#E5E2DA] bg-white p-6 shadow-xl">
            <h3 className="text-base font-bold text-[#1E1F22]">
              {actionTarget.mode === 'RESERVE'
                ? `Reserve ${actionTarget.req.componentCode}`
                : actionTarget.mode === 'ISSUE_RESERVED'
                  ? `Consume ${actionTarget.reservationNumber} (${actionTarget.req.componentCode})`
                  : `FIFO Issue ${actionTarget.req.componentCode}`}
            </h3>
            <p className="mt-1 text-xs text-[#5C5F66]">
              Base UOM: {actionTarget.req.baseUom} · Default qty: {actionTarget.defaultQty}
            </p>
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                try {
                  if (actionTarget.mode === 'RESERVE') {
                    await reserveMut.mutateAsync({
                      itemConfigId: actionTarget.req.itemConfigId,
                      sourceType: 'WORK_ORDER',
                      workOrderId,
                      sourceReference: data.workOrderNumber,
                      requestedQty: actionQty,
                      notes: actionReason.trim() || null,
                    });
                    toast.success(`Reserved ${actionTarget.req.componentCode} for ${data.workOrderNumber}`);
                  } else if (actionTarget.mode === 'ISSUE_RESERVED') {
                    await issueMut.mutateAsync({
                      itemConfigId: actionTarget.req.itemConfigId,
                      issueType: 'RESERVATION_CONSUMPTION',
                      reservationId: actionTarget.reservationId,
                      workOrderId,
                      requestedQty: actionQty,
                      allowPartialFulfillment: allowPartial,
                      reason: actionReason.trim(),
                    });
                    toast.success(`Issued reserved ${actionTarget.req.componentCode}`);
                  } else {
                    await issueMut.mutateAsync({
                      itemConfigId: actionTarget.req.itemConfigId,
                      issueType: 'WORK_ORDER_ISSUE',
                      workOrderId,
                      requestedQty: actionQty,
                      allowPartialFulfillment: allowPartial,
                      reason: actionReason.trim(),
                    });
                    toast.success(`Issued ${actionTarget.req.componentCode} via FIFO`);
                  }
                  setActionTarget(null);
                } catch (err) {
                  toast.error(err instanceof Error ? err.message : 'Inventory action failed');
                }
              }}
              className="mt-4 space-y-3"
            >
              <Input
                label={`Quantity (${actionTarget.req.baseUom ?? ''}) *`}
                type="number"
                step="0.0001"
                value={actionQty}
                onChange={(e) => setActionQty(e.target.value)}
              />
              <Input
                label="Notes / Reason *"
                value={actionReason}
                onChange={(e) => setActionReason(e.target.value)}
              />
              {actionTarget.mode !== 'RESERVE' && (
                <label className="inline-flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={allowPartial}
                    onChange={(e) => setAllowPartial(e.target.checked)}
                  />
                  Allow partial fulfillment if insufficient
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setActionTarget(null)}>Cancel</Button>
                <Button type="submit" disabled={reserveMut.isPending || issueMut.isPending}>Confirm</Button>
              </div>
            </form>
          </div>
        </div>
      )}
    </Card>
  );
}
