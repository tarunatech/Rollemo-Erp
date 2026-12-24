import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { EmptyState, ErrorState, LoadingState } from '@/components/feedback';
import { Badge, Button, Card, Input } from '@/components/ui';
import { useMachineOutcomesQuery } from '../hooks/useMachines';
import type { MachineDetailRecord } from '../types/machines.types';
import { getSafeMachineErrorMessage } from '../utils/machineApiError';
import { formatMachineTimestamp } from '../utils/machineFormat';
import { DowntimeCategoryBadge } from './MachineBadges';

function formatQty(val: number | null | undefined): string {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return 'Unavailable';
  }
  return Number.isInteger(val) ? String(val) : val.toFixed(3).replace(/\.?0+$/, '');
}

function formatVariance(val: number | null | undefined): { text: string; toneClass: string } {
  if (val === null || val === undefined || !Number.isFinite(val)) {
    return { text: 'Unavailable', toneClass: 'text-[#5C5F66]' };
  }
  const formatted = formatQty(Math.abs(val));
  if (val > 0) return { text: `+${formatted}`, toneClass: 'text-emerald-700' };
  if (val < 0) return { text: `-${formatted}`, toneClass: 'text-rose-700' };
  return { text: '0', toneClass: 'text-[#1E1F22]' };
}

export function MachineOutcomesSection({ machine }: { machine: MachineDetailRecord }) {
  const [dateFromDraft, setDateFromDraft] = useState('');
  const [dateToDraft, setDateToDraft] = useState('');
  const [appliedDates, setAppliedDates] = useState<{ dateFrom?: string; dateTo?: string }>({});

  const outcomesQuery = useMachineOutcomesQuery(machine.id, appliedDates);

  const handleApplyDates = () => {
    setAppliedDates({
      dateFrom: dateFromDraft || undefined,
      dateTo: dateToDraft || undefined,
    });
  };

  const handleClearDates = () => {
    setDateFromDraft('');
    setDateToDraft('');
    setAppliedDates({});
  };

  if (outcomesQuery.isLoading) {
    return <LoadingState label="Calculating machine production outcomes & QC reconciliation..." />;
  }

  if (outcomesQuery.isError || !outcomesQuery.data) {
    return (
      <ErrorState
        title="Unable to load machine outcomes"
        message={getSafeMachineErrorMessage(outcomesQuery.error)}
        onRetry={() => {
          void outcomesQuery.refetch();
        }}
      />
    );
  }

  const { kpis, formulaDocumentation, downtimeByCategory, operationsHistory, recentEntries } =
    outcomesQuery.data;
  const shopFloorVariance = formatVariance(kpis.varianceQty);
  const qcVariance = formatVariance(kpis.qcAcceptedVarianceQty);
  const hasFilters = Boolean(appliedDates.dateFrom || appliedDates.dateTo);

  return (
    <div className="space-y-6">
      <Card
        title="Filter Reporting Window"
        subtitle="Filter machine output, expected vs actual variance, and downtime by production date"
      >
        <div className="flex flex-wrap items-end gap-4">
          <div className="w-full sm:w-48">
            <Input
              label="From Date"
              type="date"
              value={dateFromDraft}
              onChange={(e) => setDateFromDraft(e.target.value)}
            />
          </div>
          <div className="w-full sm:w-48">
            <Input
              label="To Date"
              type="date"
              value={dateToDraft}
              onChange={(e) => setDateToDraft(e.target.value)}
            />
          </div>
          <div className="flex items-center gap-2">
            <Button size="sm" variant="primary" onClick={handleApplyDates}>
              Apply Date Filter
            </Button>
            {hasFilters && (
              <Button size="sm" variant="outline" onClick={handleClearDates}>
                Reset
              </Button>
            )}
          </div>
        </div>
      </Card>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-lg border border-[#E5E2DA] bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Expected Output (Routing Cycle)
          </p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">
            {kpis.expectedOutputAvailable ? formatQty(kpis.expectedOutputQty) : 'Unavailable'}
          </p>
          <p className="mt-1 text-xs text-[#5C5F66]">
            Derived from {kpis.totalRunMinutes} logged run min &amp; frozen Module 8 cycle times
          </p>
        </div>

        <div className="rounded-lg border border-[#E5E2DA] bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Shop-Floor Output (Module 11)
          </p>
          <p className="mt-1 text-2xl font-bold text-[#1E1F22]">{formatQty(kpis.producedGoodQty)}</p>
          <p className="mt-1 text-xs text-[#5C5F66]">
            Operator Scrap: {formatQty(kpis.operatorScrapQty)} • Total Logged:{' '}
            {formatQty(kpis.totalLoggedOutputQty)}
          </p>
        </div>

        <div className="rounded-lg border border-[#E5E2DA] bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            QC Accepted (Authoritative Module 18)
          </p>
          <p className="mt-1 text-2xl font-bold text-emerald-700">{formatQty(kpis.qcAcceptedQty)}</p>
          <p className="mt-1 text-xs text-[#5C5F66]">
            Rejected: {formatQty(kpis.qcRejectedQty)} • Rework: {formatQty(kpis.qcReworkQty)} •
            Held: {formatQty(kpis.qcHeldQty)}
          </p>
        </div>

        <div className="rounded-lg border border-[#E5E2DA] bg-white p-4">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
            Variance &amp; Utilization
          </p>
          <div className="mt-1 flex items-baseline gap-2">
            <span className={`text-2xl font-bold ${shopFloorVariance.toneClass}`}>
              {shopFloorVariance.text}
            </span>
            <span className="text-xs text-[#5C5F66]">
              (QC Var:{' '}
              <strong className={qcVariance.toneClass}>{qcVariance.text}</strong>)
            </span>
          </div>
          <p className="mt-1 text-xs text-[#5C5F66]">
            Utilization:{' '}
            <strong>
              {kpis.utilizationStatus === 'CALCULATED' && kpis.utilizationPct !== null
                ? `${kpis.utilizationPct}%`
                : 'Unavailable'}
            </strong>{' '}
            • Setup {kpis.totalSetupMinutes}m • Downtime {kpis.controlledDowntimeMinutes}m
            {kpis.openDowntimeCount > 0 ? ` (${kpis.openDowntimeCount} Open)` : ''}
          </p>
        </div>
      </div>

      <div className="rounded-lg border border-[#E5E2DA] bg-[#FAF9F5] px-4 py-3 text-xs text-[#5C5F66] space-y-1">
        <p className="font-semibold text-[#1E1F22]">Authoritative Calculation &amp; Governance Rules</p>
        <p>
          <strong>Expected Output:</strong> {formulaDocumentation.expectedOutputFormula}
        </p>
        <p>
          <strong>Actual &amp; QC Quantities:</strong> {formulaDocumentation.actualOutputRule}
        </p>
        <p>
          <strong>Variance:</strong> {formulaDocumentation.varianceFormula}
        </p>
      </div>

      {downtimeByCategory.length > 0 && (
        <Card
          title="Controlled Downtime Breakdown"
          subtitle="Aggregated duration by categorized machine downtime events"
        >
          <div className="flex flex-wrap gap-3">
            {downtimeByCategory.map((item) => (
              <div
                key={item.category}
                className="flex items-center gap-2 rounded-md border border-[#E5E2DA] bg-white px-3 py-2 text-xs"
              >
                <DowntimeCategoryBadge category={item.category} />
                <span className="font-semibold text-[#1E1F22]">{item.totalMinutes} min</span>
                <span className="text-[#5C5F66]">({item.eventCount} events)</span>
              </div>
            ))}
          </div>
        </Card>
      )}

      <Card
        title="Assigned Operations & QC Reconciliation"
        subtitle="Module 11 operations executed on this machine reconciled with Module 18 authoritative QC ledger"
      >
        {operationsHistory.length === 0 ? (
          <EmptyState
            title="No assigned production operations yet"
            description="Operations assigned to this machine in Module 11 Work Orders will appear here with cycle expectations and QC disposition totals."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#E5E2DA] text-left text-xs">
              <thead className="bg-[#FAF9F5] text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
                <tr>
                  <th className="px-3 py-2">Work Order</th>
                  <th className="px-3 py-2">Operation</th>
                  <th className="px-3 py-2">Status</th>
                  <th className="px-3 py-2 text-right">Run (m)</th>
                  <th className="px-3 py-2 text-right">Expected</th>
                  <th className="px-3 py-2 text-right">Produced</th>
                  <th className="px-3 py-2 text-right">Scrap</th>
                  <th className="px-3 py-2 text-right">QC Accepted</th>
                  <th className="px-3 py-2 text-right">Rework / Rej</th>
                  <th className="px-3 py-2 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA] bg-white">
                {operationsHistory.map((op) => {
                  const opVar = formatVariance(op.varianceQty);
                  return (
                    <tr key={op.operationId} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2">
                        <Link
                          to={ROUTES.productionDetail(op.workOrderId)}
                          className="font-semibold text-[#B45309] hover:underline"
                        >
                          {op.workOrderNumber}
                        </Link>
                        <div className="text-[11px] text-[#5C5F66]">{op.partNumberSnapshot}</div>
                      </td>
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#1E1F22]">
                          #{op.operationSequence} {op.operationCode}
                        </div>
                        <div className="text-[11px] text-[#5C5F66]">{op.operationName}</div>
                      </td>
                      <td className="px-3 py-2">
                        <Badge tone={op.operationStatus === 'IN_PROGRESS' ? 'info' : 'neutral'}>
                          {op.operationStatus}
                        </Badge>
                      </td>
                      <td className="px-3 py-2 text-right">{op.actualRunMinutes}</td>
                      <td className="px-3 py-2 text-right">{formatQty(op.expectedOutputQty)}</td>
                      <td className="px-3 py-2 text-right font-medium text-[#1E1F22]">
                        {formatQty(op.producedGoodQty)}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-700">
                        {formatQty(op.operatorScrapQty)}
                      </td>
                      <td className="px-3 py-2 text-right font-semibold text-emerald-700">
                        {formatQty(op.qcAcceptedQty)}
                      </td>
                      <td className="px-3 py-2 text-right text-[#5C5F66]">
                        {formatQty(op.qcReworkQty)} / {formatQty(op.qcRejectedQty)}
                      </td>
                      <td className={`px-3 py-2 text-right font-semibold ${opVar.toneClass}`}>
                        {opVar.text}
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
        title="Recent Shop-Floor Production Entries"
        subtitle="Immutable Module 11 operator run logs attributed to this machine"
      >
        {recentEntries.length === 0 ? (
          <EmptyState
            title="No production entries in selected period"
            description="Operator shift production logs on this machine will appear here."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-[#E5E2DA] text-left text-xs">
              <thead className="bg-[#FAF9F5] text-[11px] font-semibold uppercase tracking-wide text-[#5C5F66]">
                <tr>
                  <th className="px-3 py-2">Date / Shift</th>
                  <th className="px-3 py-2">Work Order</th>
                  <th className="px-3 py-2">Operator</th>
                  <th className="px-3 py-2 text-right">Run / Setup / DT (m)</th>
                  <th className="px-3 py-2 text-right">Expected</th>
                  <th className="px-3 py-2 text-right">Good</th>
                  <th className="px-3 py-2 text-right">Scrap</th>
                  <th className="px-3 py-2 text-right">Variance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#E5E2DA] bg-white">
                {recentEntries.map((entry) => {
                  const eVar = formatVariance(entry.varianceQty);
                  return (
                    <tr key={entry.id} className="hover:bg-[#FAF9F5]">
                      <td className="px-3 py-2">
                        <div className="font-medium text-[#1E1F22]">{entry.productionDate}</div>
                        <div className="text-[11px] text-[#5C5F66]">
                          {entry.shiftCode ?? 'Unassigned'} • {formatMachineTimestamp(entry.recordedAt)}
                        </div>
                      </td>
                      <td className="px-3 py-2">
                        <Link
                          to={ROUTES.productionDetail(entry.workOrderId)}
                          className="font-semibold text-[#B45309] hover:underline"
                        >
                          {entry.workOrderNumber}
                        </Link>
                        <div className="text-[11px] text-[#5C5F66]">
                          #{entry.operationSequence} {entry.operationCode}
                        </div>
                      </td>
                      <td className="px-3 py-2 text-[#5C5F66]">{entry.operatorEmail}</td>
                      <td className="px-3 py-2 text-right">
                        {entry.runMinutes} / {entry.setupMinutes} / {entry.downtimeMinutes}
                      </td>
                      <td className="px-3 py-2 text-right">{formatQty(entry.expectedOutputQty)}</td>
                      <td className="px-3 py-2 text-right font-semibold text-[#1E1F22]">
                        {entry.goodQty}
                      </td>
                      <td className="px-3 py-2 text-right text-rose-700">{entry.scrapQty}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${eVar.toneClass}`}>
                        {eVar.text}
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
