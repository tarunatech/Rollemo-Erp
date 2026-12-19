import { Badge } from '@/components/ui/Badge';

const TONE_MAP: Record<string, 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info'> = {
  ACTIVE: 'success',
  CURRENT: 'success',
  APPROVED: 'info',
  PENDING_APPROVAL: 'gold',
  DRAFT: 'neutral',
  SUPERSEDED: 'warning',
  INACTIVE: 'danger',
  FUTURE: 'info',
  EXPIRED: 'danger',
  UNSCHEDULED: 'neutral',
};

export function RoutingStatusBadge({ status }: { status: string }) {
  return <Badge tone={TONE_MAP[status] ?? 'neutral'}>{status.replace(/_/g, ' ')}</Badge>;
}
