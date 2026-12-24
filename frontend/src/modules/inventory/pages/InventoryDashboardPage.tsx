import { AlertTriangle, Boxes, Lock, ShieldAlert, Warehouse } from 'lucide-react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { ErrorState, LoadingState } from '@/components/feedback';
import { Card } from '@/components/ui';
import { InventoryNavTabs } from '../components/InventoryNavTabs';
import { InventoryStatusBadge } from '../components/InventoryStatusBadge';
import { useInventoryDashboardQuery } from '../hooks/useInventory';

export function InventoryDashboardPage() {
  const { data, isLoading, isError, error, refetch } = useInventoryDashboardQuery();

  if (isLoading) return <LoadingState label="Loading inventory & FIFO cockpit..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load inventory dashboard"
        message={error?.message ?? 'Failed to fetch live inventory balances.'}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory & FIFO Control"
        description="Single-site lot traceability, strict FIFO allocation, QC/expiry quarantine, and immutable stock ledger."
        breadcrumbs={[{ label: 'Dashboard', to: ROUTES.DASHBOARD }, { label: 'Inventory & FIFO' }]}
      />

      <InventoryNavTabs />

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>Configured Items</span>
            <Boxes className="h-4 w-4 text-[#004B57]" />
          </div>
          <div className="mt-2 text-2xl font-bold text-[#1E1F22]">{data.totalConfiguredItems}</div>
          <div className="mt-1 text-xs text-[#5C5F66]">Active: {data.activeConfiguredItems}</div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>Available Stock Qty</span>
            <Warehouse className="h-4 w-4 text-emerald-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-emerald-700">
            {Number(data.availableStockQty).toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-[#5C5F66]">
            Reserved: {Number(data.reservedStockQty).toLocaleString('en-IN')}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>Quarantined / Expired</span>
            <ShieldAlert className="h-4 w-4 text-amber-700" />
          </div>
          <div className="mt-2 text-2xl font-bold text-amber-800">
            {Number(data.quarantinedStockQty).toLocaleString('en-IN')}
          </div>
          <div className="mt-1 text-xs text-[#5C5F66]">
            Expired on-hand: {Number(data.expiredOnHandQty).toLocaleString('en-IN')}
          </div>
        </Card>

        <Card className="p-4">
          <div className="flex items-center justify-between text-xs font-medium text-[#5C5F66]">
            <span>{data.canViewValuation ? 'On-Hand FIFO Valuation' : 'Low-Stock Alerts'}</span>
            {data.canViewValuation ? (
              <AlertTriangle className="h-4 w-4 text-[#F5B800]" />
            ) : (
              <Lock className="h-4 w-4 text-[#5C5F66]" />
            )}
          </div>
          {data.canViewValuation ? (
            <>
              <div className="mt-2 text-2xl font-bold text-[#1E1F22]">
                ₹{Number(data.totalValuationInr ?? '0').toLocaleString('en-IN', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-1 text-xs text-[#5C5F66]">
                Low-stock items: {data.lowStockAlertCount}
              </div>
            </>
          ) : (
            <>
              <div className="mt-2 text-2xl font-bold text-[#1E1F22]">{data.lowStockAlertCount}</div>
              <div className="mt-1 text-xs text-[#5C5F66]">Valuation restricted to authorized roles</div>
            </>
          )}
        </Card>
      </div>

      {data.lowStockItems.length > 0 && (
        <Card title="Low-Stock Alerts (At or Below Reorder Point)">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {data.lowStockItems.map((it) => (
              <Link
                key={it.id}
                to={ROUTES.inventoryItemDetail(it.id)}
                className="rounded-md border border-amber-300 bg-amber-50/70 p-3 text-xs hover:bg-amber-100/70"
              >
                <div className="font-semibold text-[#1E1F22]">{it.itemCode} — {it.itemName}</div>
                <div className="mt-1 text-[#5C5F66]">
                  Available: <strong className="text-red-700">{it.availableQty}</strong> {it.baseUom} · Reorder:{' '}
                  <strong>{it.reorderPointQty}</strong> {it.baseUom}
                </div>
              </Link>
            ))}
          </div>
        </Card>
      )}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-3">
        <Card
          title="Recent Receipts (IRN)"
          actions={
            <Link to={ROUTES.INVENTORY_RECEIPTS} className="text-xs font-medium text-[#004B57] hover:underline">
              View all
            </Link>
          }
        >
          {data.recentReceipts.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No receipts posted yet.</p>
          ) : (
            <ul className="divide-y divide-[#E5E2DA] text-xs">
              {data.recentReceipts.map((r) => (
                <li key={r.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <div className="font-semibold text-[#1E1F22]">{r.receiptNumber}</div>
                    <div className="text-[11px] text-[#5C5F66]">
                      {r.receiptType.replace(/_/g, ' ')} {r.vendorName ? `• ${r.vendorName}` : ''}
                    </div>
                  </div>
                  <InventoryStatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Recent FIFO Issues (ISS)"
          actions={
            <Link to={ROUTES.INVENTORY_ISSUES} className="text-xs font-medium text-[#004B57] hover:underline">
              View all
            </Link>
          }
        >
          {data.recentIssues.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No issues posted yet.</p>
          ) : (
            <ul className="divide-y divide-[#E5E2DA] text-xs">
              {data.recentIssues.map((i) => (
                <li key={i.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <div className="font-semibold text-[#1E1F22]">{i.issueNumber}</div>
                    <div className="text-[11px] text-[#5C5F66]">{i.itemCode} — {i.issuedQty} {i.uom}</div>
                  </div>
                  {data.canViewValuation && i.totalCostInr !== null && (
                    <span className="font-medium text-[#1E1F22]">₹{Number(i.totalCostInr).toFixed(2)}</span>
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card
          title="Recent Adjustments (IAD)"
          actions={
            <Link
              to={ROUTES.INVENTORY_RETURNS_ADJUSTMENTS}
              className="text-xs font-medium text-[#004B57] hover:underline"
            >
              View all
            </Link>
          }
        >
          {data.recentAdjustments.length === 0 ? (
            <p className="text-xs text-[#5C5F66]">No stock adjustments recorded yet.</p>
          ) : (
            <ul className="divide-y divide-[#E5E2DA] text-xs">
              {data.recentAdjustments.map((a) => (
                <li key={a.id} className="flex items-center justify-between gap-2 py-2">
                  <div>
                    <div className="font-semibold text-[#1E1F22]">{a.adjustmentNumber}</div>
                    <div className="text-[11px] text-[#5C5F66]">
                      {a.lotNumber} • {a.qty} {a.uom} ({a.reasonCode})
                    </div>
                  </div>
                  <InventoryStatusBadge status={a.adjustmentType} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
