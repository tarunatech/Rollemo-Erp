import { History, Layers } from 'lucide-react';
import { EmptyState } from '@/components/feedback';
import { Badge, Card } from '@/components/ui';
import type { SalesOrderDetailRecord } from '../types/salesOrders.types';
import { formatSalesOrderMoney, formatSalesOrderTimestamp } from '../utils/salesOrderFormat';
import { SalesOrderStatusBadge } from './SalesOrderBadges';

interface SalesOrderRevisionsHistorySectionProps {
  detail: SalesOrderDetailRecord;
}

export function SalesOrderRevisionsHistorySection({
  detail,
}: SalesOrderRevisionsHistorySectionProps) {
  const currency = detail.header.currencyCode;

  return (
    <div className="space-y-4">
      <Card
        title={`Revision Snapshots (${detail.revisions.length})`}
        subtitle="Immutable confirmation baseline (R01) and subsequent approved amendment snapshots."
      >
        {detail.revisions.length === 0 ? (
          <EmptyState
            title="No frozen revision snapshots yet"
            description="Revision R01 is permanently recorded once the sales order is confirmed."
          />
        ) : (
          <div className="space-y-3">
            {detail.revisions.map((rev) => (
              <div
                key={rev.id}
                className="rounded-md border border-[#E5E2DA] bg-white p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Layers className="h-4 w-4 text-[#9A7400]" />
                    <span className="font-mono font-bold text-[#1E1F22]">
                      {detail.header.salesOrderNumber} R{String(rev.revisionNumber).padStart(2, '0')}
                    </span>
                    <Badge tone={rev.revisionNumber === detail.header.currentRevisionNumber ? 'gold' : 'neutral'}>
                      {rev.revisionNumber === detail.header.currentRevisionNumber
                        ? 'Current Revision'
                        : 'Superseded'}
                    </Badge>
                  </div>
                  <div className="font-mono font-bold text-[#1E1F22]">
                    {formatSalesOrderMoney(rev.grandTotal, currency)}
                  </div>
                </div>
                <p className="mt-1 font-medium text-[#1E1F22]">{rev.reason}</p>
                <div className="mt-1 text-[#5C5F66]">
                  Items: {rev.itemsSnapshotJson.length} • Schedules: {rev.schedulesSnapshotJson.length} •
                  Terms: {rev.termsSnapshotJson.length} • Recorded{' '}
                  {formatSalesOrderTimestamp(rev.createdAt)}
                </div>
                <div className="mt-1 font-mono text-[11px] text-[#5C5F66]">
                  Snapshot Hash: {rev.calculationHash}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card
        title={`Lifecycle Status Audit History (${detail.statusHistory.length})`}
        subtitle="Append-only transition log recording every commercial state transition and actor."
      >
        {detail.statusHistory.length === 0 ? (
          <EmptyState
            title="No lifecycle transitions logged"
            description="Lifecycle status events appear here as the sales order moves through approval and confirmation."
          />
        ) : (
          <div className="space-y-2.5">
            {detail.statusHistory.map((entry) => (
              <div
                key={entry.id}
                className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-[#E5E2DA] px-3 py-2.5 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <History className="h-3.5 w-3.5 text-[#5C5F66]" />
                    {entry.fromStatus ? (
                      <>
                        <SalesOrderStatusBadge status={entry.fromStatus} />
                        <span className="text-[#5C5F66]">→</span>
                      </>
                    ) : (
                      <span className="font-semibold text-[#5C5F66]">Created →</span>
                    )}
                    <SalesOrderStatusBadge status={entry.toStatus} />
                  </div>
                  {entry.reason && (
                    <div className="font-medium text-[#1E1F22]">Reason: {entry.reason}</div>
                  )}
                  {entry.remarks && <div className="text-[#5C5F66]">Remarks: {entry.remarks}</div>}
                  {entry.calculationHash && (
                    <div className="font-mono text-[11px] text-[#5C5F66]">
                      Hash: {entry.calculationHash}
                    </div>
                  )}
                </div>
                <div className="text-right text-[#5C5F66]">
                  <div>{formatSalesOrderTimestamp(entry.createdAt)}</div>
                  {entry.actorUserId && (
                    <div className="font-mono text-[11px]">Actor: {entry.actorUserId}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
