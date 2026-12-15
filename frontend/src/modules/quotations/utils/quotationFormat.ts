export function formatQuotationDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    dateStyle: 'medium',
  });
}

export function formatQuotationTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatQuotationLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return value.replaceAll('_', ' ');
}

export function formatQuotationMoney(
  amount: string | null | undefined,
  currencyCode?: string | null,
): string {
  if (amount === null || amount === undefined || amount === '') {
    return '—';
  }
  return currencyCode ? `${currencyCode} ${amount}` : amount;
}

export function formatDocumentSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}
