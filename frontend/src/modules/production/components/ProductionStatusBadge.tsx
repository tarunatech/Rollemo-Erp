import { Badge } from '@/components/ui/Badge';

const TONE_MAP: Record<string, 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info'> = {
  DRAFT: 'neutral',
  RELEASED: 'info',
  IN_PROGRESS: 'gold',
  ON_HOLD: 'warning',
  COMPLETED: 'success',
  CANCELLED: 'danger',
  LOCKED: 'neutral',
  READY: 'info',
  PAUSED: 'warning',
  AWAITING_QC: 'gold',
  QC_PARTIALLY_RELEASED: 'warning',
  QC_RELEASED: 'success',
  URGENT: 'danger',
  HIGH: 'gold',
  NORMAL: 'info',
  LOW: 'neutral',
};

export function ProductionStatusBadge({ status }: { status: string }) {
  return <Badge tone={TONE_MAP[status] ?? 'neutral'}>{status.replace(/_/g, ' ')}</Badge>;
}
