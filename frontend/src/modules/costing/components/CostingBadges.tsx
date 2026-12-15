import { Badge } from '@/components/ui';
import type { CostingStatus } from '../types/costing.types';
import { formatCostingLabel } from '../utils/costingFormat';

export function CostingStatusBadge({ status }: { status: CostingStatus }) {
  const tone = (() => {
    switch (status) {
      case 'DRAFT':
        return 'info';
      case 'SUBMITTED_FOR_APPROVAL':
        return 'gold';
      case 'APPROVED':
        return 'success';
      case 'REJECTED':
      case 'CANCELLED':
        return 'danger';
      case 'SUPERSEDED':
      default:
        return 'neutral';
    }
  })();

  return <Badge tone={tone}>{formatCostingLabel(status)}</Badge>;
}

export function CostingValidityBadge({
  isEngineeringValid,
  hasUnacknowledgedInvalidation,
}: {
  isEngineeringValid: boolean;
  hasUnacknowledgedInvalidation?: boolean;
}) {
  if (isEngineeringValid) {
    return <Badge tone="success">Engineering Valid</Badge>;
  }
  return (
    <Badge tone="danger">
      {hasUnacknowledgedInvalidation ? 'Stale (Unacknowledged)' : 'Engineering Invalidated'}
    </Badge>
  );
}

export function CalculationFreshnessBadge({
  calculatedAt,
  isCalculationFresh,
}: {
  calculatedAt: string | null;
  isCalculationFresh: boolean;
}) {
  if (!calculatedAt) {
    return <Badge tone="neutral">Not Calculated</Badge>;
  }
  return isCalculationFresh ? (
    <Badge tone="success">Fresh Calculation</Badge>
  ) : (
    <Badge tone="gold">Stale — Recalculate</Badge>
  );
}
