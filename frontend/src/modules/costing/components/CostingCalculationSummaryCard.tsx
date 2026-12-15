import { AlertTriangle, Calculator } from 'lucide-react';
import { Button, Card } from '@/components/ui';
import type { CostingSheetDetailRecord } from '../types/costing.types';
import { formatCostingMoney, formatCostingPct, formatCostingTimestamp } from '../utils/costingFormat';
import { CalculationFreshnessBadge } from './CostingBadges';

interface CostingCalculationSummaryCardProps {
  sheet: CostingSheetDetailRecord;
  canUpdate: boolean;
  isParentBlocked: boolean;
  isCalculating: boolean;
  calcError: string | null;
  onCalculate: () => void;
}

function MetricRow({
  label,
  value,
  strong = false,
}: {
  label: string;
  value: string;
  strong?: boolean;
}) {
  return (
    <div className="flex items-center justify-between gap-4 border-b border-[#F0EDE6] py-1.5 text-xs last:border-b-0">
      <span className={strong ? 'font-semibold text-[#1E1F22]' : 'text-[#5C5F66]'}>{label}</span>
      <span className={strong ? 'font-mono font-bold text-[#1E1F22]' : 'font-mono text-[#1E1F22]'}>
        {value}
      </span>
    </div>
  );
}

export function CostingCalculationSummaryCard({
  sheet,
  canUpdate,
  isParentBlocked,
  isCalculating,
  calcError,
  onCalculate,
}: CostingCalculationSummaryCardProps) {
  const canRecalculate = canUpdate && sheet.status === 'DRAFT' && !isParentBlocked;
  const ccy = sheet.currencyCode;

  return (
    <Card
      title="Authoritative Calculation Summary"
      subtitle={`Backend BigInt fixed-point HALF_UP calculation per ${sheet.unitOfMeasure} (base qty ${sheet.baseQuantity})`}
      actions={
        <div className="flex flex-wrap items-center gap-2">
          <CalculationFreshnessBadge
            calculatedAt={sheet.calculatedAt}
            isCalculationFresh={sheet.isCalculationFresh}
          />
          {canRecalculate && (
            <Button
              variant="primary"
              size="sm"
              isLoading={isCalculating}
              leftIcon={<Calculator className="h-3.5 w-3.5" />}
              onClick={onCalculate}
            >
              Calculate Sheet
            </Button>
          )}
        </div>
      }
    >
      {calcError && (
        <div
          role="alert"
          className="mb-4 rounded border border-rose-300 bg-rose-50 px-3 py-2 text-xs text-rose-700"
        >
          {calcError}
        </div>
      )}

      {sheet.calculatedAt && !sheet.isCalculationFresh && sheet.status === 'DRAFT' && (
        <div className="mb-4 flex items-center gap-2 rounded-md border border-amber-300 bg-amber-50 px-3 py-2 text-xs text-amber-900">
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-700" />
          <span>
            Sheet lines or parameters changed since the last calculation. Recalculate to update the
            calculation hash before submitting for approval.
          </span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Material & Conversion / Unit
          </h4>
          <MetricRow
            label="Gross Material Cost"
            value={formatCostingMoney(sheet.grossMaterialCostPerUnit, ccy)}
          />
          <MetricRow
            label="Scrap Credit Recovery"
            value={formatCostingMoney(sheet.scrapRecoveryPerUnit, ccy)}
          />
          <MetricRow
            label="Net Material Cost"
            value={formatCostingMoney(sheet.netMaterialCostPerUnit, ccy)}
            strong
          />
          <MetricRow
            label="Machine Process Cost"
            value={formatCostingMoney(sheet.processCostPerUnit, ccy)}
          />
          <MetricRow
            label="Setup Cost (Amortized)"
            value={formatCostingMoney(sheet.setupCostPerUnit, ccy)}
          />
          <MetricRow
            label="Subcontract Cost"
            value={formatCostingMoney(sheet.subcontractCostPerUnit, ccy)}
          />
          <MetricRow
            label="Direct Labour Cost"
            value={formatCostingMoney(sheet.directLabourCostPerUnit, ccy)}
          />
          <MetricRow
            label="Conversion Total"
            value={formatCostingMoney(sheet.conversionCostPerUnit, ccy)}
            strong
          />
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Mfg Cost, Contingency & Selling Price
          </h4>
          <MetricRow
            label="Amortized Tooling / Unit"
            value={formatCostingMoney(sheet.amortizedToolingPerUnit, ccy)}
          />
          <MetricRow
            label="Overhead / Recurring Charges"
            value={formatCostingMoney(sheet.overheadCostPerUnit, ccy)}
          />
          <MetricRow
            label="Total Mfg Cost / Unit"
            value={formatCostingMoney(sheet.totalMfgCostPerUnit, ccy)}
            strong
          />
          <MetricRow
            label={`Contingency (${sheet.contingencyPct}%)`}
            value={formatCostingMoney(sheet.contingencyPerUnit, ccy)}
          />
          <MetricRow
            label="Cost with Contingency / Unit"
            value={formatCostingMoney(sheet.costWithContingencyPerUnit, ccy)}
          />
          <MetricRow
            label="Recommended Selling Price / Unit"
            value={formatCostingMoney(sheet.recommendedSellingPricePerUnit, ccy)}
            strong
          />
          <MetricRow
            label="Effective Gross Margin %"
            value={formatCostingPct(sheet.effectiveMarginPct)}
            strong
          />
          <MetricRow
            label={`Total Batch Selling (${sheet.baseQuantity} ${sheet.unitOfMeasure})`}
            value={formatCostingMoney(sheet.totalBatchSellingValue, ccy)}
            strong
          />
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Upfront One-Time Totals & Verification
          </h4>
          <MetricRow
            label="One-Time Tooling Total (Upfront)"
            value={formatCostingMoney(sheet.oneTimeToolingTotal, ccy)}
            strong
          />
          <MetricRow
            label="One-Time Other Charges (Upfront)"
            value={formatCostingMoney(sheet.oneTimeChargesTotal, ccy)}
            strong
          />
          <MetricRow label="Calculated At" value={formatCostingTimestamp(sheet.calculatedAt)} />
          <MetricRow label="Formula Version" value={sheet.formulaVersion ?? '—'} />
          <MetricRow label="Engine Version" value={sheet.engineVersion ?? '—'} />
          <div className="pt-2 text-[11px] text-[#5C5F66]">
            <div className="font-semibold uppercase">Calculation Hash</div>
            <div className="mt-0.5 break-all font-mono text-[10px] text-[#1E1F22]">
              {sheet.calculationHash ?? 'Not calculated yet'}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
