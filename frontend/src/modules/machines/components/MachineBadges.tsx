import { Badge } from '@/components/ui';
import type { MachineOperationalStatus } from '../types/machines.types';
import { formatMachineStatusLabel } from '../utils/machineFormat';

type BadgeTone = 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info';

const STATUS_TONE: Record<MachineOperationalStatus, BadgeTone> = {
  RUNNING: 'success',
  IDLE: 'info',
  MAINTENANCE: 'warning',
  BREAKDOWN: 'danger',
  RETIRED: 'neutral',
};

export function MachineStatusBadge({ status }: { status: MachineOperationalStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{formatMachineStatusLabel(status)}</Badge>;
}

export function MachineActiveBadge({ isActive }: { isActive: boolean }) {
  return <Badge tone={isActive ? 'success' : 'neutral'}>{isActive ? 'Active' : 'Inactive'}</Badge>;
}
