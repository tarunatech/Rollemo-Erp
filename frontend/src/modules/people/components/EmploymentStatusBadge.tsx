import { Badge } from '@/components/ui';
import type { EmploymentStatus } from '../types/people.types';
import { formatEmploymentStatusLabel } from '../utils/peopleFormat';

function getEmploymentTone(status: EmploymentStatus): 'success' | 'warning' | 'danger' | 'neutral' {
  if (status === 'ACTIVE') return 'success';
  if (status === 'ON_LEAVE') return 'warning';
  if (status === 'TERMINATED') return 'danger';
  return 'neutral';
}

export function EmploymentStatusBadge({ status }: { status: EmploymentStatus }) {
  return <Badge tone={getEmploymentTone(status)}>{formatEmploymentStatusLabel(status)}</Badge>;
}
