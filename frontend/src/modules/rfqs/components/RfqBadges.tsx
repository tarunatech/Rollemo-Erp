import { Badge } from '@/components/ui';
import type { RfqItemStatus, RfqStatus } from '../types/rfqs.types';
import { formatRfqStatusLabel } from '../utils/rfqFormat';

export function RfqStatusBadge({ status }: { status: RfqStatus }) {
  const tone = (() => {
    switch (status) {
      case 'DRAFT':
        return 'neutral';
      case 'RECEIVED':
        return 'gold';
      case 'UNDER_REVIEW':
      case 'FEASIBILITY_PENDING':
        return 'info';
      case 'COSTING_READY':
      case 'QUOTED':
        return 'success';
      case 'CANCELLED':
        return 'danger';
      case 'CLOSED':
      default:
        return 'neutral';
    }
  })();

  return <Badge tone={tone}>{formatRfqStatusLabel(status)}</Badge>;
}

export function RfqItemStatusBadge({ status }: { status: RfqItemStatus }) {
  const tone = (() => {
    switch (status) {
      case 'PENDING_REVIEW':
        return 'gold';
      case 'DFM_IN_PROGRESS':
        return 'info';
      case 'DFM_APPROVED':
      case 'COSTED':
      case 'QUOTED':
        return 'success';
      case 'CANCELLED':
      default:
        return 'danger';
    }
  })();

  return <Badge tone={tone}>{formatRfqStatusLabel(status)}</Badge>;
}
