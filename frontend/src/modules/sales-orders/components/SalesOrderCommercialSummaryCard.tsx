import { Lock } from 'lucide-react';
import { Badge, Card } from '@/components/ui';
import type { SalesOrderHeaderRecord } from '../types/salesOrders.types';
import { formatSalesOrderLabel, formatSalesOrderMoney } from '../utils/salesOrderFormat';

interface SalesOrderCommercialSummaryCardProps {
  header: SalesOrderHeaderRecord;
}

export function SalesOrderCommercialSummaryCard({ header }: SalesOrderCommercialSummaryCardProps) {
  const isGst = header.taxRegime === 'GST';

  return (
    <Card
      title="Commercial & Financial Summary"
      subtitle="Exact server-calculated 4-decimal numeric snapshots preserved from accepted quotation pricing"
      actions={
        <div className="flex flex-wrap items-center gap-1.5">
          <Badge tone="gold">{header.currencyCode}</Badge>
          <Badge tone={isGst ? 'info' : 'neutral'}>{formatSalesOrderLabel(header.taxRegime)}</Badge>
          {header.gstSupplyType && (
            <Badge tone="neutral">{formatSalesOrderLabel(header.gstSupplyType)}</Badge>
          )}
        </div>
      }
    >
      <div className="space-y-4">
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3 text-xs">
          <div className="flex items-center gap-1.5 font-semibold text-[#1E1F22]">
            <Lock className="h-3.5 w-3.5 text-[#9A7400]" />
            Commercial Baseline Snapshot
          </div>
          <p className="mt-1 text-[#5C5F66]">
            Source Quotation:{' '}
            <span className="font-mono font-semibold text-[#1E1F22]">
              {header.quotationDisplayNumberSnapshot}
            </span>{' '}
            • Place of Supply: {header.placeOfSupplyState || '—'} • FX Rate:{' '}
            <span className="font-mono">{header.exchangeRateToInr}</span> • Rounding Step:{' '}
            <span className="font-mono">{header.roundingStep}</span>
          </p>
        </div>

        <dl className="space-y-2 text-sm">
          <div className="flex items-center justify-between">
            <dt className="text-[#5C5F66]">Order Lines Subtotal</dt>
            <dd className="font-mono font-medium text-[#1E1F22]">
              {formatSalesOrderMoney(header.linesSubtotal, header.currencyCode)}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-[#5C5F66]">One-Time Tooling Subtotal</dt>
            <dd className="font-mono font-medium text-[#1E1F22]">
              {formatSalesOrderMoney(header.oneTimeToolingSubtotal, header.currencyCode)}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-[#5C5F66]">Other One-Time Charges</dt>
            <dd className="font-mono font-medium text-[#1E1F22]">
              {formatSalesOrderMoney(header.oneTimeChargesSubtotal, header.currencyCode)}
            </dd>
          </div>
          <div className="flex items-center justify-between">
            <dt className="text-[#5C5F66]">
              Header Discount ({formatSalesOrderLabel(header.headerDiscountType)}:{' '}
              {header.headerDiscountValue})
            </dt>
            <dd className="font-mono font-medium text-rose-700">
              - {formatSalesOrderMoney(header.discountTotal, header.currencyCode)}
            </dd>
          </div>
          <div className="flex items-center justify-between border-t border-[#E5E2DA] pt-2">
            <dt className="font-semibold text-[#1E1F22]">Taxable Subtotal</dt>
            <dd className="font-mono font-semibold text-[#1E1F22]">
              {formatSalesOrderMoney(header.taxableSubtotal, header.currencyCode)}
            </dd>
          </div>

          {isGst && (
            <>
              <div className="flex items-center justify-between text-xs text-[#5C5F66]">
                <dt>CGST Total</dt>
                <dd className="font-mono">{formatSalesOrderMoney(header.cgstTotal, header.currencyCode)}</dd>
              </div>
              <div className="flex items-center justify-between text-xs text-[#5C5F66]">
                <dt>SGST Total</dt>
                <dd className="font-mono">{formatSalesOrderMoney(header.sgstTotal, header.currencyCode)}</dd>
              </div>
              <div className="flex items-center justify-between text-xs text-[#5C5F66]">
                <dt>IGST Total</dt>
                <dd className="font-mono">{formatSalesOrderMoney(header.igstTotal, header.currencyCode)}</dd>
              </div>
            </>
          )}

          <div className="flex items-center justify-between">
            <dt className="text-[#5C5F66]">Total Tax</dt>
            <dd className="font-mono font-medium text-[#1E1F22]">
              {formatSalesOrderMoney(header.taxTotal, header.currencyCode)}
            </dd>
          </div>
          <div className="flex items-center justify-between text-xs text-[#5C5F66]">
            <dt>Rounding Adjustment</dt>
            <dd className="font-mono">{formatSalesOrderMoney(header.roundingAdjustment, header.currencyCode)}</dd>
          </div>
          <div className="flex items-center justify-between border-t-2 border-[#1E1F22]/15 pt-2.5">
            <dt className="text-base font-bold text-[#1E1F22]">Grand Total</dt>
            <dd className="font-mono text-base font-bold text-[#1E1F22]">
              {formatSalesOrderMoney(header.grandTotal, header.currencyCode)}
            </dd>
          </div>
        </dl>

        <div className="border-t border-[#E5E2DA] pt-2 text-[11px] text-[#5C5F66]">
          Calculation SHA-256:{' '}
          <span className="font-mono text-[#1E1F22]">{header.calculationHash}</span>
        </div>
      </div>
    </Card>
  );
}
