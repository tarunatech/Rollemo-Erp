export function formatCostingTimestamp(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return value;
  return parsed.toLocaleString('en-IN', {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function formatCostingLabel(value: string | null | undefined): string {
  if (!value) return '—';
  return value.replaceAll('_', ' ');
}

export function formatCostingMoney(
  amount: string | null | undefined,
  currencyCode?: string | null,
): string {
  if (amount === null || amount === undefined || amount === '') {
    return 'Not calculated';
  }
  return currencyCode ? `${currencyCode} ${amount}` : amount;
}

export function formatCostingPct(value: string | null | undefined): string {
  if (value === null || value === undefined || value === '') {
    return '—';
  }
  return `${value}%`;
}
