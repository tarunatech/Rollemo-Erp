import { Info, TrendingDown, TrendingUp } from 'lucide-react';
import { useState } from 'react';
import { Card } from '@/components/ui';
import type { ReportKpiMetric } from '../types/reports.types';

export interface ReportKpiCardProps {
  metric: ReportKpiMetric;
}

export function ReportKpiCard({ metric }: ReportKpiCardProps) {
  const [showMeta, setShowMeta] = useState(false);
  const delta = metric.comparisonDeltaPct;
  const hasDelta = typeof delta === 'number' && Number.isFinite(delta);

  return (
    <Card className="p-4 flex flex-col justify-between gap-2 bg-white border-[#E5E2DA]">
      <div className="flex items-start justify-between gap-2">
        <span className="text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
          {metric.label}
        </span>
        <button
          type="button"
          onClick={() => setShowMeta((v) => !v)}
          title="View KPI formula and data source rules"
          aria-label={`Inspect formula for ${metric.label}`}
          className="inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-medium text-[#5C5F66] hover:bg-[#F5F4F0] hover:text-[#1E1F22]"
        >
          <Info className="h-3.5 w-3.5" />
          <span>Rule</span>
        </button>
      </div>

      <div className="flex items-baseline justify-between gap-2">
        <div className="text-2xl font-bold tracking-tight text-[#1E1F22]">
          {metric.displayValue}
        </div>
        {hasDelta && (
          <span
            className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-xs font-semibold ${
              delta >= 0
                ? 'bg-emerald-50 text-emerald-700'
                : 'bg-rose-50 text-rose-700'
            }`}
          >
            {delta >= 0 ? (
              <TrendingUp className="h-3.5 w-3.5" />
            ) : (
              <TrendingDown className="h-3.5 w-3.5" />
            )}
            {delta > 0 ? `+${delta}%` : `${delta}%`}
          </span>
        )}
      </div>

      {showMeta && (
        <div className="mt-1 rounded border border-[#E5E2DA] bg-[#FAF9F5] p-2.5 text-[11px] leading-relaxed text-[#5C5F66] space-y-1">
          <div>
            <span className="font-semibold text-[#1E1F22]">Formula:</span>{' '}
            <code className="break-all font-mono text-[10px]">{metric.formula}</code>
          </div>
          <div>
            <span className="font-semibold text-[#1E1F22]">Sources:</span>{' '}
            {metric.sourceTables.join(', ')}
          </div>
          <div>
            <span className="font-semibold text-[#1E1F22]">Date basis:</span> {metric.dateBasis}
          </div>
          <div>
            <span className="font-semibold text-[#1E1F22]">Included:</span> {metric.inclusionRule}
          </div>
          <div>
            <span className="font-semibold text-[#1E1F22]">Excluded:</span> {metric.exclusionRule}
          </div>
        </div>
      )}
    </Card>
  );
}
