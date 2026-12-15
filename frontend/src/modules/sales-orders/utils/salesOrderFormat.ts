export function formatSalesOrderDate(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleDateString('en-IN', {
    dateStyle: 'medium',
  });
}

export function formatSalesOrderTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatSalesOrderLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return value.replaceAll('_', ' ');
}

export function formatSalesOrderMoney(
  amount: string | null | undefined,
  currencyCode?: string | null,
): string {
  if (amount === null || amount === undefined || amount === '') {
    return '—';
  }
  return currencyCode ? `${currencyCode} ${amount}` : amount;
}

export function formatSalesOrderDocumentSize(bytes: number | null | undefined): string {
  if (bytes === null || bytes === undefined || !Number.isFinite(bytes)) return '—';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export function formatAddressLines(
  snapshot:
    | {
        address?: string | null;
        addressLine?: string | null;
        city?: string | null;
        state?: string | null;
        country?: string | null;
        postalCode?: string | null;
      }
    | null
    | undefined,
): string {
  if (!snapshot) return '—';
  const parts = [
    snapshot.address ?? snapshot.addressLine,
    snapshot.city,
    snapshot.state,
    snapshot.postalCode,
    snapshot.country,
  ].filter((part): part is string => Boolean(part && part.trim().length > 0));
  return parts.length > 0 ? parts.join(', ') : '—';
}
