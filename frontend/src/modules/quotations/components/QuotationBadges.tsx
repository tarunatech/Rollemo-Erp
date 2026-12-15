import { Badge } from '@/components/ui';
import type { QuotationStatus, QuotationTaxRegime } from '../types/quotations.types';
import { formatQuotationLabel } from '../utils/quotationFormat';

export function QuotationStatusBadge({ status }: { status: QuotationStatus }) {
  const tone = (() => {
    switch (status) {
      case 'DRAFT':
        return 'info';
      case 'SUBMITTED_FOR_APPROVAL':
        return 'gold';
      case 'APPROVED':
      case 'ISSUED':
      case 'SENT':
      case 'ACCEPTED':
        return 'success';
      case 'REJECTED':
      case 'EXPIRED':
      case 'CANCELLED':
        return 'danger';
      case 'SUPERSEDED':
      default:
        return 'neutral';
    }
  })();

  return <Badge tone={tone}>{formatQuotationLabel(status)}</Badge>;
}

export function QuotationTaxRegimeBadge({
  taxRegime,
  gstSupplyType,
}: {
  taxRegime: QuotationTaxRegime;
  gstSupplyType: string | null;
}) {
  if (taxRegime === 'NONE') {
    return <Badge tone="neutral">Tax Regime: NONE</Badge>;
  }
  return (
    <Badge tone="gold">
      GST • {gstSupplyType ? formatQuotationLabel(gstSupplyType) : 'Unclassified'}
    </Badge>
  );
}
