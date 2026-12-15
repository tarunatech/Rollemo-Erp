import { Badge } from '@/components/ui';
import type { EnquiryPriority, EnquiryStatus } from '../types/enquiries.types';
import { formatEnquiryStatusLabel } from '../utils/enquiryFormat';

export function EnquiryStatusBadge({ status }: { status: EnquiryStatus }) {
  const tone = (() => {
    switch (status) {
      case 'NEW':
        return 'gold';
      case 'IN_REVIEW':
      case 'RFQ_CREATED':
      case 'DFM_PENDING':
      case 'COSTING_PENDING':
      case 'QUOTED':
        return 'info';
      case 'WON':
        return 'success';
      case 'LOST':
      case 'CANCELLED':
        return 'danger';
      case 'CLOSED':
      default:
        return 'neutral';
    }
  })();

  return <Badge tone={tone}>{formatEnquiryStatusLabel(status)}</Badge>;
}

export function EnquiryPriorityBadge({ priority }: { priority: EnquiryPriority }) {
  const tone = (() => {
    switch (priority) {
      case 'URGENT':
        return 'danger';
      case 'HIGH':
        return 'warning';
      case 'MEDIUM':
        return 'info';
      case 'LOW':
      default:
        return 'neutral';
    }
  })();

  return <Badge tone={tone}>{priority}</Badge>;
}
