import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { EmptyState } from '@/components/feedback';
import { Badge, Button, Card } from '@/components/ui';
import type { CostingSheetDetailRecord, CostingSheetListItem } from '../types/costing.types';
import { cn } from '@/utils/cn';
import {
  formatCostingMoney,
  formatCostingPct,
  formatCostingTimestamp,
} from '../utils/costingFormat';
import { CostingStatusBadge, CostingValidityBadge } from './CostingBadges';

interface CostingSnapshotHistorySectionProps {
  sheet: CostingSheetDetailRecord;
  allVersions: CostingSheetListItem[];
  canUpdate: boolean;
  isAcknowledging: boolean;
  onAcknowledgeInvalidation: (invalidationId: string) => void;
  onSelectVersion: (costingSheetId: string) => void;
}

export function CostingSnapshotHistorySection({
  sheet,
  allVersions,
  canUpdate,
  isAcknowledging,
  onAcknowledgeInvalidation,
  onSelectVersion,
}: CostingSnapshotHistorySectionProps) {
  const snap = sheet.engineeringSnapshotJson;

  return (
    <div className="space-y-5">
      <Card
        title={`Engineering Baseline Snapshot & Invalidations (${sheet.engineeringInvalidations.length})`}
        subtitle="Captured DFM baseline attached to this costing version and append-only engineering invalidation log"
      >
        <div className="space-y-4">
          <dl className="grid grid-cols-1 gap-3 rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5 text-xs sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <dt className="font-semibold uppercase text-[#5C5F66]">DFM Review Baseline</dt>
              <dd className="mt-0.5 font-mono text-[#1E1F22]">
                {snap.dfmNumber} (Cycle #{snap.reviewCycleNumber})
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-[#5C5F66]">Drawing Revision</dt>
              <dd className="mt-0.5 font-mono text-[#1E1F22]">
                {snap.revisionCode
                  ? `${snap.revisionCode} (#${snap.revisionNumber ?? '—'})`
                  : snap.noDrawingWaiverReason
                    ? 'No-Drawing Waiver'
                    : '—'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-[#5C5F66]">Feasibility / Risk</dt>
              <dd className="mt-0.5 text-[#1E1F22]">
                {snap.feasibilityOutcome ?? '—'} • {snap.riskLevel ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="font-semibold uppercase text-[#5C5F66]">Baseline Captured At</dt>
              <dd className="mt-0.5 text-[#1E1F22]">{formatCostingTimestamp(snap.capturedAt)}</dd>
            </div>
            {snap.recommendedMaterial && (
              <div>
                <dt className="font-semibold uppercase text-[#5C5F66]">Recommended Material</dt>
                <dd className="mt-0.5 text-[#1E1F22]">{snap.recommendedMaterial}</dd>
              </div>
            )}
            {snap.recommendedProcess && (
              <div>
                <dt className="font-semibold uppercase text-[#5C5F66]">Recommended Process</dt>
                <dd className="mt-0.5 text-[#1E1F22]">{snap.recommendedProcess}</dd>
              </div>
            )}
            {snap.machineClass && (
              <div>
                <dt className="font-semibold uppercase text-[#5C5F66]">Machine Class</dt>
                <dd className="mt-0.5 text-[#1E1F22]">{snap.machineClass}</dd>
              </div>
            )}
            <div>
              <dt className="font-semibold uppercase text-[#5C5F66]">Baseline Integrity</dt>
              <dd className="mt-0.5">
                <CostingValidityBadge
                  isEngineeringValid={sheet.isEngineeringValid}
                  hasUnacknowledgedInvalidation={sheet.hasUnacknowledgedInvalidation}
                />
              </dd>
            </div>
          </dl>

          {sheet.engineeringInvalidations.length === 0 ? (
            <div className="flex items-center gap-2 rounded-md border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-900">
              <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-700" />
              No engineering invalidation events recorded for {sheet.costingNumber}.
            </div>
          ) : (
            <div className="space-y-2.5">
              {sheet.engineeringInvalidations.map((inv) => (
                <div
                  key={inv.id}
                  className="flex flex-wrap items-start justify-between gap-3 rounded-md border border-amber-300 bg-amber-50 p-3 text-xs text-amber-950"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 font-semibold">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
                      Engineering Baseline Invalidated at status {inv.costingStatusAtInvalidation}
                    </div>
                    <p>{inv.reason}</p>
                    <div className="text-[11px] text-amber-900">
                      Invalidated {formatCostingTimestamp(inv.invalidatedAt)}
                      {inv.acknowledgedAt
                        ? ` • Acknowledged ${formatCostingTimestamp(inv.acknowledgedAt)}`
                        : ' • Unacknowledged'}
                    </div>
                  </div>
                  {inv.acknowledgedAt ? (
                    <Badge tone="success">Acknowledged</Badge>
                  ) : canUpdate ? (
                    <Button
                      size="sm"
                      variant="outline"
                      isLoading={isAcknowledging}
                      onClick={() => onAcknowledgeInvalidation(inv.id)}
                    >
                      Acknowledge
                    </Button>
                  ) : (
                    <Badge tone="danger">Unacknowledged</Badge>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </Card>

      <Card
        title={`Costing Version & Snapshot History (${allVersions.length})`}
        subtitle="Immutable historical approved, superseded, rejected, cancelled, and active costing versions on this RFQ line item"
      >
        {allVersions.length === 0 ? (
          <EmptyState
            title="No costing versions available"
            description="Costing versions created for this RFQ line item appear here."
          />
        ) : (
          <div className="overflow-x-auto rounded-md border border-[#E5E2DA]">
            <table className="w-full border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-[#E5E2DA] bg-[#F5F4F0] font-semibold uppercase tracking-wide text-[#5C5F66]">
                  <th className="px-3 py-2.5">Costing Sheet</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">DFM Baseline</th>
                  <th className="px-3 py-2.5">Engineering Validity</th>
                  <th className="px-3 py-2.5">Selling Price / Margin</th>
                  <th className="px-3 py-2.5">Approved / Updated</th>
                  <th className="px-3 py-2.5 text-right">Inspect</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA]">
                {allVersions.map((ver) => {
                  const isCurrent = ver.id === sheet.id;
                  return (
                    <tr key={ver.id} className={cn('hover:bg-[#FAF9F5]', isCurrent && 'bg-[#FFFDF5]')}>
                      <td className="px-3 py-2.5 font-mono font-semibold text-[#1E1F22]">
                        {ver.costingNumber} (v{ver.versionNumber})
                      </td>
                      <td className="px-3 py-2.5">
                        <CostingStatusBadge status={ver.status} />
                      </td>
                      <td className="px-3 py-2.5 font-mono text-[#5C5F66]">{ver.dfmNumber}</td>
                      <td className="px-3 py-2.5">
                        <CostingValidityBadge
                          isEngineeringValid={ver.isEngineeringValid}
                          hasUnacknowledgedInvalidation={ver.hasUnacknowledgedInvalidation}
                        />
                      </td>
                      <td className="px-3 py-2.5 font-mono">
                        <div>
                          {formatCostingMoney(ver.recommendedSellingPricePerUnit, ver.currencyCode)}
                        </div>
                        <div className="text-[11px] text-[#5C5F66]">
                          Margin: {formatCostingPct(ver.effectiveMarginPct)}
                        </div>
                      </td>
                      <td className="px-3 py-2.5 text-[#5C5F66]">
                        {formatCostingTimestamp(ver.approvedAt ?? ver.updatedAt)}
                      </td>
                      <td className="px-3 py-2.5 text-right">
                        <Button
                          size="sm"
                          variant={isCurrent ? 'primary' : 'outline'}
                          onClick={() => onSelectVersion(ver.id)}
                        >
                          {isCurrent ? 'Viewing' : 'Open Version'}
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  );
}
