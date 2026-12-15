import type { RfqActivityType, RfqItemStatus, RfqStatus } from '../types/rfqs.types';

export function formatRfqDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    dateStyle: 'medium',
  });
}

export function formatRfqTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatRfqStatusLabel(status: RfqStatus | RfqItemStatus | string): string {
  return status.replaceAll('_', ' ');
}

export function formatRfqActivityTypeLabel(type: RfqActivityType): string {
  return type.replaceAll('_', ' ');
}
