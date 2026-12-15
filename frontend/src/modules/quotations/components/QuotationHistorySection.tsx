import { Link } from 'react-router-dom';
import { GitBranch, History } from 'lucide-react';
import { ROUTES } from '@/app/router/routes';
import { EmptyState } from '@/components/feedback';
import { Badge, Card } from '@/components/ui';
import type { QuotationDetailRecord } from '../types/quotations.types';
import { QuotationStatusBadge } from './QuotationBadges';
import { formatQuotationLabel, formatQuotationMoney, formatQuotationTimestamp } from '../utils/quotationFormat';

interface QuotationHistorySectionProps {
  detail: QuotationDetailRecord;
}

export function QuotationHistorySection({ detail }: QuotationHistorySectionProps) {
  const currentId = detail.header.id;

  return (
    <div className="space-y-5">
      <Card
        title={`Revision Chain (${detail.revisions.length})`}
        subtitle="Immutable quotation revisions share the same quotation number with incrementing revision suffix (R01, R02, ...)."
      >
        {detail.revisions.length === 0 ? (
          <EmptyState title="Single revision" description="No revision history available." />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
                  <th className="px-3 py-2">Revision</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Grand Total</th>
                  <th className="px-3 py-2">Issued At</th>
                  <th className="px-3 py-2">Created</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {detail.revisions.map((rev) => {
                  const isCurrent = rev.id === currentId;
                  return (
                    <tr key={rev.id} className={isCurrent ? 'bg-[#FFFDF6]' : undefined}>
                      <td className="px-3 py-2 font-mono text-xs font-semibold">
                        <span className="inline-flex items-center gap-1.5">
                          <GitBranch className="h-3.5 w-3.5 text-[#5C5F66]" />
                          {isCurrent ? (
                            <span className="text-[#1E1F22]">{rev.displayNumber}</span>
                          ) : (
                            <Link
                              to={ROUTES.quotationDetail(rev.id)}
                              className="text-[#9A7400] hover:underline"
                            >
                              {rev.displayNumber}
                            </Link>
                          )}
                          {isCurrent && <Badge tone="gold">Current</Badge>}
                        </span>
                      </td>
                      <td className="px-3 py-2">
                        <QuotationStatusBadge status={rev.status} />
                      </td>
                      <td className="px-3 py-2 text-right font-mono text-xs font-semibold text-[#1E1F22]">
                        {formatQuotationMoney(rev.grandTotal, rev.currencyCode)}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {formatQuotationTimestamp(rev.issuedAt)}
                      </td>
                      <td className="px-3 py-2 text-xs text-[#5C5F66]">
                        {formatQuotationTimestamp(rev.createdAt)}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card
        title={`Status Audit Timeline (${detail.statusHistory.length})`}
        subtitle="Chronological record of lifecycle transitions, approval notes, rejections, and calculation hashes."
      >
        {detail.statusHistory.length === 0 ? (
          <EmptyState
            title="No lifecycle events yet"
            description="Status history records will appear here as this quotation progresses."
          />
        ) : (
          <ol className="space-y-3">
            {detail.statusHistory.map((entry) => (
              <li
                key={entry.id}
                className="rounded-lg border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2 font-semibold text-[#1E1F22]">
                    <History className="h-3.5 w-3.5 text-[#5C5F66]" />
                    <span>
                      {entry.fromStatus ? `${formatQuotationLabel(entry.fromStatus)} → ` : ''}
                      {formatQuotationLabel(entry.toStatus)}
                    </span>
                  </div>
                  <span className="text-[#5C5F66]">{formatQuotationTimestamp(entry.createdAt)}</span>
                </div>
                {entry.reason && (
                  <p className="mt-1.5 text-[#1E1F22]">
                    <span className="font-medium">Reason:</span> {entry.reason}
                  </p>
                )}
                {entry.remarks && (
                  <p className="mt-1 text-[#5C5F66]">
                    <span className="font-medium text-[#1E1F22]">Remarks:</span> {entry.remarks}
                  </p>
                )}
                <div className="mt-1.5 flex flex-wrap gap-4 text-[11px] text-[#5C5F66]">
                  {entry.actorUserId && <span>Actor ID: {entry.actorUserId}</span>}
                  {entry.calculationHash && (
                    <span className="font-mono" title={entry.calculationHash}>
                      Calc Hash: {entry.calculationHash.slice(0, 12)}…
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ol>
        )}
      </Card>
    </div>
  );
}
