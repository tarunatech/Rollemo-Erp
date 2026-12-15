import type {
  CommercialActivityType,
  EnquiryPriority,
  EnquirySource,
  EnquiryStatus,
} from '../types/enquiries.types';

export function formatEnquiryDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    dateStyle: 'medium',
  });
}

export function formatEnquiryTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatEnquirySourceLabel(source: EnquirySource): string {
  switch (source) {
    case 'EMAIL':
      return 'Email';
    case 'PHONE':
      return 'Phone';
    case 'WEBSITE':
      return 'Website';
    case 'EXHIBITION':
      return 'Exhibition';
    case 'REFERRAL':
      return 'Referral';
    case 'DIRECT':
      return 'Direct';
    case 'OTHER':
      return 'Other';
  }
}

export function formatEnquiryStatusLabel(status: EnquiryStatus): string {
  return status.replaceAll('_', ' ');
}

export function formatEnquiryPriorityLabel(priority: EnquiryPriority): string {
  return priority;
}

export function formatActivityTypeLabel(type: CommercialActivityType): string {
  return type.replaceAll('_', ' ');
}
