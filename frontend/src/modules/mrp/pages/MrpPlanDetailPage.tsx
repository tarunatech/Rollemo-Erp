import { useState } from 'react';
import { AlertTriangle, GitCompare, RefreshCw } from 'lucide-react';
import { useParams } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { PageHeader } from '@/components/common';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Button, Card } from '@/components/ui';
import { hasPermission } from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';
import { MrpNavTabs } from '../components/MrpNavTabs';
import { MrpStatusBadge } from '../components/MrpStatusBadge';
import {
  useMrpCompareRunsQuery,
  useMrpPlanDetailQuery,
  useRecalculateMrpPlanMutation,
} from '../hooks/useMrp';

type DetailTab = 'summary' | 'explosion' | 'requirements' | 'shortages' | 'history';

export function MrpPlanDetailPage() {
  const { planId = '' } = useParams<{ planId: string }>();
  const user = useAuthStore((s) => s.user);
  const canRecalculate = hasPermission(user, 'mrp.plans.recalculate');

  const [selectedRunId, setSelectedRunId] = useState<string | undefined>(undefined);
  const [activeTab, setActiveTab] = useState<DetailTab>('summary');
  const [recalcOpen, setRecalcOpen] = useState(false);
  const [recalcReason, setRecalcReason] = useState('');
  const [recalcError, setRecalcError] = useState<string | null>(null);
  const [compareFromId, setCompareFromId] = useState<string | undefined>(undefined);
  const [compareToId, setCompareToId] = useState<string | undefined>(undefined);

  const { data, isLoading, isError, error, refetch } = useMrpPlanDetailQuery(planId, selectedRunId);
  const recalcMutation = useRecalculateMrpPlanMutation(planId);
  const canCompare = Boolean(data && data.runs.length >= 2);
  const compareQuery = useMrpCompareRunsQuery(
    planId,
    compareFromId,
    compareToId,
    activeTab === 'history' && canCompare,
  );

  const handleRecalculate = async () => {
    setRecalcError(null);
    try {
      const updated = await recalcMutation.mutateAsync({
        reason: recalcReason.trim() || 'Manual recalculation',
      });
      setSelectedRunId(updated.run.id);
      setRecalcOpen(false);
      setRecalcReason('');
    } catch (err) {
      setRecalcError(err instanceof Error ? err.message : 'Recalculation failed.');
    }
  };

  if (isLoading) return <LoadingState label="Loading MRP plan details..." />;
  if (isError || !data) {
    return (
      <ErrorState
        title="Unable to load MRP plan"
        message={error?.message ?? 'Failed to fetch MRP plan detail.'}
        onRetry={() => void refetch()}
      />
    );
  }

  const { plan, runs, run, demands, explosionLines, requirements, shortages } = data;
  const summary = run.summaryJson;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`${plan.planNumber} — ${plan.planName}`}
        description={`Immutable Run #${run.runNumber} executed ${new Date(run.executedAt).toLocaleString('en-IN')} (${run.timezone}).`}
        breadcrumbs={[
          { label: 'Dashboard', to: ROUTES.DASHBOARD },
          { label: 'MRP Planning', to: ROUTES.MRP },
          { label: 'Plans', to: ROUTES.MRP_PLANS },
          { label: plan.planNumber },
        ]}
        actions={
          canRecalculate ? (
            <Button
              variant="primary"
              size="sm"
              onClick={() => setRecalcOpen((v) => !v)}
            >
              <RefreshCw className="mr-1.5 h-4 w-4" />
              Recalculate Plan
            </Button>
          ) : undefined
        }
      />

      <MrpNavTabs />

      {recalcOpen && (
        <Card title="Recalculate MRP Plan (Creates New Immutable Run)">
          <div className="space-y-3">
            {recalcError && (
              <div className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
                {recalcError}
              </div>
            )}
            <p className="text-xs text-[#5C5F66]">
              Previous runs remain immutable for audit history. Recalculation reads the latest
              confirmed Sales Orders, active Work Orders, active BOM revisions, and eligible
              Inventory lots.
            </p>
            <input
              type="text"
              value={recalcReason}
              onChange={(e) => setRecalcReason(e.target.value)}
              placeholder="Reason for recalculation (e.g. Updated stock receipt / BOM revision)"
              aria-label="Reason for recalculation"
              className="w-full rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-sm focus:border-[#004B57] focus:outline-none"
            />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" size="sm" onClick={() => setRecalcOpen(false)}>
                Cancel
              </Button>
              <Button
                variant="primary"
                size="sm"
                disabled={recalcMutation.isPending}
                onClick={() => void handleRecalculate()}
              >
                {recalcMutation.isPending ? 'Recalculating...' : 'Confirm Recalculation'}
              </Button>
            </div>
          </div>
        </Card>
      )}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Run Status</div>
          <div className="mt-1">
            <MrpStatusBadge status={run.status} />
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Demands</div>
          <div className="mt-1 text-lg font-bold text-[#1E1F22]">{summary.demandLineCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">BOM Lines</div>
          <div className="mt-1 text-lg font-bold text-[#1E1F22]">{summary.explosionLineCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Requirements</div>
          <div className="mt-1 text-lg font-bold text-[#1E1F22]">
            {summary.requirementItemCount}
          </div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Shortages</div>
          <div className="mt-1 text-lg font-bold text-red-700">{summary.shortageItemCount}</div>
        </Card>
        <Card className="p-3">
          <div className="text-[11px] text-[#5C5F66]">Warnings</div>
          <div className="mt-1 text-lg font-bold text-amber-700">{summary.warningCount}</div>
        </Card>
      </div>

      {run.warningsJson.length > 0 && (
        <Card title={`Calculation Warnings (${run.warningsJson.length})`}>
          <ul className="space-y-1.5 text-xs">
            {run.warningsJson.map((w, idx) => (
              <li
                key={`${w.code}-${idx}`}
                className="flex items-start gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-700" />
                <span>
                  <strong>{w.code}</strong>: {w.message}
                  {w.sourceReference ? ` (${w.sourceReference})` : ''}
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <div className="flex flex-wrap gap-2 border-b border-[#E5E2DA] pb-2">
        {(
          [
            ['summary', `Demands (${demands.length})`],
            ['explosion', `BOM Explosion (${explosionLines.length})`],
            ['requirements', `Requirements & Supply (${requirements.length})`],
            ['shortages', `Shortages (${shortages.length})`],
            ['history', `Run History & Compare (${runs.length})`],
          ] as Array<[DetailTab, string]>
        ).map(([tab, label]) => (
          <button
            key={tab}
            type="button"
            onClick={() => setActiveTab(tab)}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
              activeTab === tab
                ? 'bg-[#004B57] text-white'
                : 'text-[#5C5F66] hover:bg-[#EEECE6] hover:text-[#1E1F22]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {activeTab === 'summary' && (
        <Card title="Frozen Demand Snapshot">
          {demands.length === 0 ? (
            <EmptyState
              title="No demand lines in this run"
              description="No eligible Sales Orders or active Work Orders matched the plan scope."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Source</th>
                    <th className="px-3 py-2 font-medium">Reference</th>
                    <th className="px-3 py-2 font-medium">Part</th>
                    <th className="px-3 py-2 font-medium">Original Qty</th>
                    <th className="px-3 py-2 font-medium">Committed WO</th>
                    <th className="px-3 py-2 font-medium">Net Demand</th>
                    <th className="px-3 py-2 font-medium">Required By</th>
                    <th className="px-3 py-2 font-medium">Mapping</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {demands.map((d) => (
                    <tr key={d.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2">
                        <MrpStatusBadge status={d.sourceType} />
                      </td>
                      <td className="px-3 py-2 font-medium">{d.sourceReference}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1E1F22]">{d.partNumberSnapshot}</div>
                        <div className="text-[11px] text-[#5C5F66]">{d.partNameSnapshot}</div>
                      </td>
                      <td className="px-3 py-2">
                        {d.originalQty} {d.uom}
                      </td>
                      <td className="px-3 py-2 text-[#5C5F66]">{d.committedWoQty}</td>
                      <td className="px-3 py-2 font-semibold text-[#004B57]">
                        {d.netDemandQty} {d.uom}
                      </td>
                      <td className="px-3 py-2 text-[#5C5F66]">{d.requiredByDate ?? 'TBD'}</td>
                      <td className="px-3 py-2">
                        <MrpStatusBadge status={d.mappingStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'explosion' && (
        <Card title="Multi-Level BOM Explosion">
          {explosionLines.length === 0 ? (
            <EmptyState
              title="No BOM explosion lines"
              description="Demands either had zero net quantity or lacked active BOM revisions."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Level</th>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">Type</th>
                    <th className="px-3 py-2 font-medium">Qty / Parent</th>
                    <th className="px-3 py-2 font-medium">Scrap %</th>
                    <th className="px-3 py-2 font-medium">Gross (BOM UOM)</th>
                    <th className="px-3 py-2 font-medium">Gross (Base UOM)</th>
                    <th className="px-3 py-2 font-medium">Leaf?</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {explosionLines.map((l) => (
                    <tr key={l.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2 font-mono">L{l.level}</td>
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1E1F22]">{l.itemCodeSnapshot}</div>
                        <div className="text-[11px] text-[#5C5F66]">{l.itemNameSnapshot}</div>
                      </td>
                      <td className="px-3 py-2">{l.makeBuy}</td>
                      <td className="px-3 py-2">{l.qtyPerParent}</td>
                      <td className="px-3 py-2">{l.scrapPct}%</td>
                      <td className="px-3 py-2">
                        {l.grossQty} {l.bomUom}
                      </td>
                      <td className="px-3 py-2 font-semibold">
                        {l.baseGrossQty} {l.baseUom}
                      </td>
                      <td className="px-3 py-2">{l.isLeafRequirement ? 'Yes' : 'Parent'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'requirements' && (
        <Card title="Gross-to-Net Requirements & Supply Transparency">
          {requirements.length === 0 ? (
            <EmptyState
              title="No requirements generated"
              description="No leaf requirements were produced for this run."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">Gross Req</th>
                    <th className="px-3 py-2 font-medium">Eligible Stock</th>
                    <th className="px-3 py-2 font-medium">Excluded (Res/Quar/Rej/Exp)</th>
                    <th className="px-3 py-2 font-medium">Incoming</th>
                    <th className="px-3 py-2 font-medium">Net Shortage</th>
                    <th className="px-3 py-2 font-medium">Rec. Procure</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {requirements.map((r) => (
                    <tr key={r.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1E1F22]">{r.itemCodeSnapshot}</div>
                        <div className="text-[11px] text-[#5C5F66]">
                          {r.itemNameSnapshot} ({r.baseUom})
                        </div>
                      </td>
                      <td className="px-3 py-2 font-semibold">{r.grossRequirementQty}</td>
                      <td className="px-3 py-2 text-emerald-700">{r.eligibleAvailableQty}</td>
                      <td className="px-3 py-2 text-[#5C5F66]">
                        {r.reservedQty} / {r.quarantinedQty} / {r.rejectedQty} / {r.expiredQty}
                      </td>
                      <td className="px-3 py-2 text-sky-700">{r.eligibleIncomingQty}</td>
                      <td className="px-3 py-2 font-bold text-red-700">{r.shortageQty}</td>
                      <td className="px-3 py-2 font-semibold text-[#004B57]">
                        {r.recommendedProcurementQty}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'shortages' && (
        <Card title="Run Shortage Snapshot">
          {shortages.length === 0 ? (
            <EmptyState
              title="No shortages in this run"
              description="All requirements are covered by eligible inventory and incoming supply."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Item</th>
                    <th className="px-3 py-2 font-medium">Shortage Qty</th>
                    <th className="px-3 py-2 font-medium">Required By</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">MR Integration</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {shortages.map((sh) => (
                    <tr key={sh.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2">
                        <div className="font-semibold text-[#1E1F22]">{sh.itemCodeSnapshot}</div>
                        <div className="text-[11px] text-[#5C5F66]">{sh.itemNameSnapshot}</div>
                      </td>
                      <td className="px-3 py-2 font-bold text-red-700">
                        {sh.shortageQty} {sh.baseUom}
                      </td>
                      <td className="px-3 py-2">{sh.requiredByDate ?? 'TBD'}</td>
                      <td className="px-3 py-2">
                        <MrpStatusBadge status={sh.status} />
                      </td>
                      <td className="px-3 py-2 text-[11px] text-[#5C5F66]">
                        {sh.materialRequestIntegrationStatus}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'history' && (
        <div className="space-y-6">
          <Card title="Historical Runs (Immutable)">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                  <tr>
                    <th className="px-3 py-2 font-medium">Run #</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                    <th className="px-3 py-2 font-medium">Executed</th>
                    <th className="px-3 py-2 font-medium">Shortages</th>
                    <th className="px-3 py-2 font-medium">Reason</th>
                    <th className="px-3 py-2 font-medium">View</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#EEECE6]">
                  {runs.map((r) => (
                    <tr key={r.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2 font-semibold">Run #{r.runNumber}</td>
                      <td className="px-3 py-2">
                        <MrpStatusBadge status={r.status} />
                      </td>
                      <td className="px-3 py-2 text-[#5C5F66]">
                        {new Date(r.executedAt).toLocaleString('en-IN')}
                      </td>
                      <td className="px-3 py-2">{r.summaryJson.shortageItemCount}</td>
                      <td className="px-3 py-2 text-[#5C5F66]">
                        {r.recalculationReason ?? 'Initial execution'}
                      </td>
                      <td className="px-3 py-2">
                        <button
                          type="button"
                          onClick={() => setSelectedRunId(r.id)}
                          className="font-medium text-[#004B57] hover:underline"
                        >
                          {r.id === run.id ? 'Viewing' : 'Open Run'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          {canCompare && (
            <Card
              title="Run Comparison Diff"
              actions={
                <div className="flex items-center gap-2 text-xs">
                  <GitCompare className="h-4 w-4 text-[#004B57]" />
                  <select
                    aria-label="Compare from run"
                    value={compareFromId ?? ''}
                    onChange={(e) => setCompareFromId(e.target.value || undefined)}
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  >
                    <option value="">Previous run</option>
                    {runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        Run #{r.runNumber}
                      </option>
                    ))}
                  </select>
                  <span>→</span>
                  <select
                    aria-label="Compare to run"
                    value={compareToId ?? ''}
                    onChange={(e) => setCompareToId(e.target.value || undefined)}
                    className="rounded border border-[#E5E2DA] px-2 py-1"
                  >
                    <option value="">Latest run</option>
                    {runs.map((r) => (
                      <option key={r.id} value={r.id}>
                        Run #{r.runNumber}
                      </option>
                    ))}
                  </select>
                </div>
              }
            >
              {compareQuery.isLoading ? (
                <LoadingState label="Computing run diff..." />
              ) : compareQuery.data ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap gap-3 text-xs">
                    <span className="rounded bg-red-50 px-2 py-1 font-medium text-red-700">
                      New shortages: {compareQuery.data.newShortageCount}
                    </span>
                    <span className="rounded bg-emerald-50 px-2 py-1 font-medium text-emerald-700">
                      Resolved: {compareQuery.data.resolvedShortageCount}
                    </span>
                    <span className="rounded bg-amber-50 px-2 py-1 font-medium text-amber-800">
                      Qty changed: {compareQuery.data.changedQuantityCount}
                    </span>
                    <span className="rounded bg-sky-50 px-2 py-1 font-medium text-sky-700">
                      Date changed: {compareQuery.data.changedDateCount}
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-[#E5E2DA] bg-[#FAF9F5] text-[#5C5F66]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Item</th>
                          <th className="px-3 py-2 font-medium">Change</th>
                          <th className="px-3 py-2 font-medium">Shortage (Prev → Curr)</th>
                          <th className="px-3 py-2 font-medium">Date (Prev → Curr)</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EEECE6]">
                        {compareQuery.data.items.map((item) => (
                          <tr key={item.itemKey} className="hover:bg-[#FAF9F5]">
                            <td className="px-3 py-2 font-semibold">{item.itemCode}</td>
                            <td className="px-3 py-2">
                              <MrpStatusBadge status={item.changeType} />
                            </td>
                            <td className="px-3 py-2">
                              {item.previousShortageQty} → {item.currentShortageQty} {item.baseUom}
                            </td>
                            <td className="px-3 py-2 text-[#5C5F66]">
                              {item.previousRequiredDate ?? 'TBD'} →{' '}
                              {item.currentRequiredDate ?? 'TBD'}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}
            </Card>
          )}
        </div>
      )}
    </div>
  );
}
