import { Card } from '@/components/ui';
import type { ReportDistributionSlice, ReportTrendPoint } from '../types/reports.types';

export interface ReportChartPanelProps {
  title: string;
  subtitle?: string;
  chartType: 'trend' | 'distribution';
  series: ReportTrendPoint[] | ReportDistributionSlice[];
  valueMode?: 'amountInr' | 'count' | 'secondaryCount';
}

function formatInrCompact(amount: number): string {
  if (amount >= 10_000_000) return `₹${(amount / 10_000_000).toFixed(2)}Cr`;
  if (amount >= 100_000) return `₹${(amount / 100_000).toFixed(2)}L`;
  if (amount >= 1000) return `₹${(amount / 1000).toFixed(1)}K`;
  return `₹${Math.round(amount)}`;
}

export function ReportChartPanel({
  title,
  subtitle,
  chartType,
  series,
  valueMode,
}: ReportChartPanelProps) {
  if (series.length === 0) {
    return (
      <Card title={title} subtitle={subtitle}>
        <div className="py-10 text-center text-sm text-[#5C5F66]">
          No recorded data matches the active filter range.
        </div>
      </Card>
    );
  }

  if (chartType === 'trend') {
    const points = series as ReportTrendPoint[];
    const effectiveMode =
      valueMode ??
      (points.some((p) => typeof p.amountInr === 'number' && p.amountInr > 0)
        ? 'amountInr'
        : 'count');
    const values = points.map((p) =>
      effectiveMode === 'amountInr'
        ? p.amountInr ?? 0
        : effectiveMode === 'secondaryCount'
          ? p.secondaryCount ?? 0
          : p.count,
    );
    const maxVal = Math.max(1, ...values);
    const chartWidth = Math.max(360, points.length * 56);
    const chartHeight = 170;
    const barMaxHeight = 120;

    return (
      <Card title={title} subtitle={subtitle}>
        <div className="overflow-x-auto">
          <svg
            viewBox={`0 0 ${chartWidth} ${chartHeight}`}
            className="h-44 w-full min-w-[320px]"
            role="img"
            aria-label={title}
          >
            <line
              x1="8"
              y1={chartHeight - 32}
              x2={chartWidth - 8}
              y2={chartHeight - 32}
              stroke="#E5E2DA"
              strokeWidth="1"
            />
            {points.map((pt, idx) => {
              const rawVal = values[idx] ?? 0;
              const barHeight = Math.max(rawVal > 0 ? 4 : 0, (rawVal / maxVal) * barMaxHeight);
              const xSlot = 12 + idx * ((chartWidth - 24) / points.length);
              const barWidth = Math.min(34, Math.max(16, (chartWidth - 24) / points.length - 12));
              const y = chartHeight - 32 - barHeight;
              const valueLabel =
                effectiveMode === 'amountInr'
                  ? formatInrCompact(rawVal)
                  : effectiveMode === 'secondaryCount'
                    ? `${Math.round(rawVal)}m`
                    : String(Math.round(rawVal));

              return (
                <g key={pt.period}>
                  <title>{`${pt.label}: ${valueLabel} (${pt.count} records)`}</title>
                  <rect
                    x={xSlot}
                    y={y}
                    width={barWidth}
                    height={barHeight}
                    rx="4"
                    fill="#F5B800"
                    stroke="#1E1F22"
                    strokeOpacity="0.15"
                  />
                  <text
                    x={xSlot + barWidth / 2}
                    y={Math.max(12, y - 5)}
                    textAnchor="middle"
                    fill="#1E1F22"
                    fontSize="10"
                    fontWeight="600"
                  >
                    {valueLabel}
                  </text>
                  <text
                    x={xSlot + barWidth / 2}
                    y={chartHeight - 14}
                    textAnchor="middle"
                    fill="#5C5F66"
                    fontSize="10"
                  >
                    {pt.label.length > 7 ? pt.label.slice(2) : pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </Card>
    );
  }

  const slices = series as ReportDistributionSlice[];
  return (
    <Card title={title} subtitle={subtitle}>
      <div className="space-y-3">
        {slices.map((slice) => (
          <div key={slice.key} className="space-y-1">
            <div className="flex items-center justify-between gap-3 text-xs">
              <span className="font-medium text-[#1E1F22] truncate">{slice.label}</span>
              <span className="shrink-0 font-semibold text-[#5C5F66]">
                {slice.count.toLocaleString('en-IN')} ({slice.percentage}%)
                {typeof slice.amountInr === 'number' && slice.amountInr > 0
                  ? ` · ${formatInrCompact(slice.amountInr)}`
                  : ''}
              </span>
            </div>
            <div className="h-2.5 w-full overflow-hidden rounded-full bg-[#F5F4F0]">
              <div
                className="h-full rounded-full bg-[#F5B800]"
                style={{ width: `${Math.min(100, Math.max(slice.count > 0 ? 2 : 0, slice.percentage))}%` }}
              />
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
