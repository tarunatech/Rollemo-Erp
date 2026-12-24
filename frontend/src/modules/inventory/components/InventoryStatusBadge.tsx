import { Badge } from '@/components/ui';

const TONE_MAP: Record<string, 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'gold'> = {
  ACCEPTED: 'success',
  POSTED: 'success',
  ACTIVE: 'info',
  PARTIALLY_ACCEPTED: 'gold',
  PARTIALLY_CONSUMED: 'gold',
  PARTIALLY_REVERSED: 'warning',
  CONSUMED: 'success',
  RELEASED: 'neutral',
  PENDING_QC: 'warning',
  QUARANTINED: 'danger',
  REJECTED: 'danger',
  REVERSED: 'neutral',
  CANCELLED: 'neutral',
  INCREASE: 'success',
  DECREASE: 'warning',
  SCRAP_WRITE_OFF: 'danger',
};

export function InventoryStatusBadge({ status }: { status: string }) {
  return (
    <Badge tone={TONE_MAP[status] ?? 'neutral'}>
      {status.replace(/_/g, ' ')}
    </Badge>
  );
}
