export type PlantCode = 'SAVLI-P1' | 'SAVLI-P2' | 'GIDC-TR' | 'YPSILANTI-US';

export interface PlantOption {
  code: PlantCode;
  label: string;
}

export const PLANT_LOCATIONS: readonly PlantOption[] = [
  { code: 'SAVLI-P1', label: 'Savli Plant 1 (Machining)' },
  { code: 'SAVLI-P2', label: 'Savli Plant 2 (Assemblies)' },
  { code: 'GIDC-TR', label: 'GIDC Vadodara (Tool Room)' },
  { code: 'YPSILANTI-US', label: 'Ypsilanti Hub (USA)' },
] as const;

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
  /**
   * UI display/filter context only. Never treated as an authorization scope.
   */
  defaultPlant: (import.meta.env.VITE_DEFAULT_PLANT as PlantCode) || 'SAVLI-P1',
  requestTimeoutMs: 15_000,
  defaultPageSize: 25,
  csrfCookieName: 'rollamo_csrf',
  csrfHeaderName: 'X-CSRF-Token',
} as const;
