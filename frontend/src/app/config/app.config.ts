function resolveApiBaseUrl(rawUrl: string | undefined): string {
  const candidate = rawUrl?.trim() || 'http://localhost:5000/api/v1';
  try {
    const parsed = new URL(candidate);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      throw new Error('Invalid protocol');
    }
    return candidate.replace(/\/+$/, '');
  } catch {
    throw new Error(`Invalid VITE_API_BASE_URL configuration: "${candidate}"`);
  }
}

export const appConfig = {
  appName: import.meta.env.VITE_APP_NAME || 'Rollamo Engineering ERP',
  apiBaseUrl: resolveApiBaseUrl(import.meta.env.VITE_API_BASE_URL),
  requestTimeoutMs: 15_000,
  defaultPageSize: 25,
  csrfCookieName: 'rollamo_csrf',
  csrfHeaderName: 'X-CSRF-Token',
} as const;
