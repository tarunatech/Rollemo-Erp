import { Badge, Card } from '@/components/ui';
import type { QuotationHeaderRecord } from '../types/quotations.types';
import {
  formatQuotationLabel,
  formatQuotationMoney,
  formatQuotationTimestamp,
} from '../utils/quotationFormat';

function SummaryRow({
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

export function QuotationCommercialSummaryCard({
  header,
}: {
  header: QuotationHeaderRecord;
}) {
  const ccy = header.currencyCode;
  const isGst = header.taxRegime === 'GST';
  const isIntra = isGst && header.gstSupplyType === 'INTRA_STATE';
  const isInter = isGst && header.gstSupplyType === 'INTER_STATE';
  const isZeroOrExempt =
    !isGst || header.gstSupplyType === 'EXPORT_ZERO_RATED' || header.gstSupplyType === 'EXEMPT';

  return (
    <Card
      title="Authoritative Quotation Calculation & Tax Breakdown"
      subtitle={`Transaction currency ${ccy} (FX to INR: ${header.exchangeRateToInr}) • Backend BigInt deterministic totals`}
      actions={
        <Badge tone={header.status === 'DRAFT' ? 'info' : 'success'}>
          {header.status === 'DRAFT' ? 'Draft Calculated' : 'Frozen Financial Snapshot'}
        </Badge>
      }
    >
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Subtotals & Discounts
          </h4>
          <SummaryRow
            label="Recurring Lines Subtotal"
            value={formatQuotationMoney(header.linesSubtotal, ccy)}
          />
          <SummaryRow
            label="One-Time Tooling Subtotal"
            value={formatQuotationMoney(header.oneTimeToolingSubtotal, ccy)}
          />
          <SummaryRow
            label="One-Time Other Charges"
            value={formatQuotationMoney(header.oneTimeChargesSubtotal, ccy)}
          />
          <SummaryRow
            label={`Discounts (${formatQuotationLabel(header.headerDiscountType)}: ${header.headerDiscountValue})`}
            value={`-${formatQuotationMoney(header.discountTotal, ccy)}`}
          />
          <SummaryRow
            label="Taxable Subtotal"
            value={formatQuotationMoney(header.taxableSubtotal, ccy)}
            strong
          />
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Tax Breakdown ({header.taxRegime}
            {header.gstSupplyType ? ` • ${formatQuotationLabel(header.gstSupplyType)}` : ''})
          </h4>
          {isIntra && (
            <>
              <SummaryRow label="CGST Total" value={formatQuotationMoney(header.cgstTotal, ccy)} />
              <SummaryRow label="SGST Total" value={formatQuotationMoney(header.sgstTotal, ccy)} />
            </>
          )}
          {isInter && (
            <SummaryRow label="IGST Total" value={formatQuotationMoney(header.igstTotal, ccy)} />
          )}
          {isZeroOrExempt && (
            <SummaryRow
              label="Tax Treatment"
              value={
                header.taxRegime === 'NONE'
                  ? 'Non-Taxable (NONE)'
                  : header.gstSupplyType === 'EXPORT_ZERO_RATED'
                    ? 'Export Zero-Rated (0%)'
                    : 'GST Exempt (0%)'
              }
            />
          )}
          <SummaryRow
            label="Place of Supply"
            value={header.placeOfSupplyState || '—'}
          />
          <SummaryRow
            label="Total Tax"
            value={formatQuotationMoney(header.taxTotal, ccy)}
            strong
          />
        </div>

        <div className="rounded-md border border-[#E5E2DA] bg-[#FAF9F5] p-3.5">
          <h4 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[#5C5F66]">
            Grand Total & Integrity Hash
          </h4>
          <SummaryRow
            label={`Rounding Adjustment (Step ${header.roundingStep})`}
            value={formatQuotationMoney(header.roundingAdjustment, ccy)}
          />
          <SummaryRow
            label="Grand Total"
            value={formatQuotationMoney(header.grandTotal, ccy)}
            strong
          />
          <SummaryRow
            label="Calculated At"
            value={formatQuotationTimestamp(header.calculatedAt)}
          />
          <div className="pt-2 text-[11px] text-[#5C5F66]">
            <div className="font-semibold uppercase">Quotation Calculation Hash</div>
            <div className="mt-0.5 break-all font-mono text-[10px] text-[#1E1F22]">
              {header.calculationHash ?? '—'}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
}
