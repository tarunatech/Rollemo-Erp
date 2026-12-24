import { Badge } from '@/components/ui';
import type {
  MachineAvailabilityStatus,
  MachineDowntimeCategory,
  MachineDowntimeStatus,
  MachineOperationalStatus,
} from '../types/machines.types';
import { formatMachineStatusLabel } from '../utils/machineFormat';

type BadgeTone = 'neutral' | 'gold' | 'success' | 'warning' | 'danger' | 'info';

const STATUS_TONE: Record<MachineOperationalStatus, BadgeTone> = {
  RUNNING: 'success',
  IDLE: 'info',
  MAINTENANCE: 'warning',
  BREAKDOWN: 'danger',
  RETIRED: 'neutral',
};

const AVAILABILITY_TONE: Record<MachineAvailabilityStatus, BadgeTone> = {
  AVAILABLE: 'success',
  RUNNING: 'info',
  BREAKDOWN: 'danger',
  MAINTENANCE: 'warning',
  INACTIVE: 'neutral',
  RETIRED: 'neutral',
};

const AVAILABILITY_LABELS: Record<MachineAvailabilityStatus, string> = {
  AVAILABLE: 'Available for Assignment',
  RUNNING: 'Busy Running Operation',
  BREAKDOWN: 'Unavailable — Breakdown',
  MAINTENANCE: 'Unavailable — Maintenance',
  INACTIVE: 'Unavailable — Inactive',
  RETIRED: 'Retired',
};

const DOWNTIME_CATEGORY_LABELS: Record<MachineDowntimeCategory, string> = {
  BREAKDOWN: 'Breakdown',
  SETUP: 'Setup / Changeover',
  MATERIAL_WAIT: 'Material Wait',
  REWORK: 'Rework',
  MAINTENANCE: 'Planned Maintenance',
  OTHER: 'Other',
};

const DOWNTIME_CATEGORY_TONE: Record<MachineDowntimeCategory, BadgeTone> = {
  BREAKDOWN: 'danger',
  SETUP: 'info',
  MATERIAL_WAIT: 'warning',
  REWORK: 'gold',
  MAINTENANCE: 'warning',
  OTHER: 'neutral',
};

export function MachineStatusBadge({ status }: { status: MachineOperationalStatus }) {
  return <Badge tone={STATUS_TONE[status]}>{formatMachineStatusLabel(status)}</Badge>;
}

export function MachineActiveBadge({ isActive }: { isActive: boolean }) {
  return <Badge tone={isActive ? 'success' : 'neutral'}>{isActive ? 'Active' : 'Inactive'}</Badge>;
}

export function MachineAvailabilityBadge({ status }: { status: MachineAvailabilityStatus }) {
  return <Badge tone={AVAILABILITY_TONE[status]}>{AVAILABILITY_LABELS[status] ?? status}</Badge>;
}

export function DowntimeCategoryBadge({ category }: { category: MachineDowntimeCategory }) {
  return <Badge tone={DOWNTIME_CATEGORY_TONE[category]}>{DOWNTIME_CATEGORY_LABELS[category] ?? category}</Badge>;
}

export function DowntimeStatusBadge({ status }: { status: MachineDowntimeStatus }) {
  return <Badge tone={status === 'OPEN' ? 'danger' : 'success'}>{status === 'OPEN' ? 'Open' : 'Resolved'}</Badge>;
}
