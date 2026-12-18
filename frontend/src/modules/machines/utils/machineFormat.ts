import type { MachineOperationalStatus } from '../types/machines.types';

const STATUS_LABELS: Record<MachineOperationalStatus, string> = {
  RUNNING: 'Running',
  IDLE: 'Idle',
  MAINTENANCE: 'Maintenance',
  BREAKDOWN: 'Breakdown',
  RETIRED: 'Retired',
};

export function formatMachineStatusLabel(status: MachineOperationalStatus): string {
  return STATUS_LABELS[status] ?? status;
}

export function formatMachineDate(dateStr: string | null | undefined): string {
  if (!dateStr) {
    return '—';
  }
  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim());
  const parsed = dateOnlyMatch
    ? new Date(Date.UTC(Number(dateOnlyMatch[1]), Number(dateOnlyMatch[2]) - 1, Number(dateOnlyMatch[3])))
    : new Date(dateStr);

  if (Number.isNaN(parsed.getTime())) {
    return dateStr;
  }

  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    timeZone: dateOnlyMatch ? 'UTC' : undefined,
  }).format(parsed);
}

export function formatMachineTimestamp(ts: string | null | undefined): string {
  if (!ts) {
    return '—';
  }
  const parsed = new Date(ts);
  if (Number.isNaN(parsed.getTime())) {
    return ts;
  }

  return new Intl.DateTimeFormat('en-IN', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(parsed);
}
