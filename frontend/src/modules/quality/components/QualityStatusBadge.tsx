import { Badge } from '@/components/ui/Badge';

const TONE_MAP: Record<string, 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info'> = {
  PASSED: 'success',
  QC_PASSED: 'success',
  ACTIVE: 'success',
  ELIGIBLE: 'success',
  ISSUED: 'success',
  VERIFIED_EFFECTIVE: 'success',
  CLOSED: 'success',
  CLEARED: 'success',
  REINSPECTED: 'success',
  CONTAINED: 'warning',
  PENDING_REVIEW: 'gold',
  PARTIALLY_ACCEPTED: 'warning',
  PARTIALLY_RELEASED: 'warning',
  AWAITING_QC: 'gold',
  PENDING_QC: 'gold',
  SUBMITTED: 'info',
  IN_PROGRESS: 'info',
  IN_INSPECTION: 'info',
  RELEASED_TO_PRODUCTION: 'info',
  PENDING: 'neutral',
  OPEN: 'warning',
  CALIBRATION_DUE: 'warning',
  LOCKED: 'danger',
  FAILED: 'danger',
  QC_FAILED: 'danger',
  OVERDUE: 'danger',
  OUT_OF_TOLERANCE: 'danger',
  REWORK_REQUIRED: 'warning',
  REWORK_IN_PROGRESS: 'warning',
  REINSPECTION_PENDING: 'gold',
  CRITICAL: 'danger',
  HIGH: 'danger',
  MEDIUM: 'warning',
  LOW: 'neutral',
};

export function QualityStatusBadge({ status }: { status: string }) {
  const tone = TONE_MAP[status] ?? 'neutral';
  return <Badge tone={tone}>{status.replace(/_/g, ' ')}</Badge>;
}
