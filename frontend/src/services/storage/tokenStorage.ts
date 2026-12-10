import { appConfig } from '@/app/config/app.config';

export interface TokenStorage {
  getToken(): string | null;
  getAccessToken(): string | null;
  setToken(token: string): void;
  setAccessToken(token: string): void;
  clearToken(): void;
  getTokenVersion(): number;
  getCsrfToken(): string | null;
  setCsrfToken(token: string | null): void;
  syncCsrfFromCookie(): string | null;
  resolveCsrfToken(): string | null;
  setSessionTokens(tokens: { accessToken: string; csrfToken?: string | null }): void;
  clearAll(): void;
}

export interface CreateTokenStorageOptions {
  readCookie?: (cookieName: string) => string | null;
}

function defaultReadNonHttpOnlyCookie(cookieName: string): string | null {
  if (typeof document === 'undefined' || typeof document.cookie !== 'string') {
    return null;
  }

  const prefix = `${cookieName}=`;
  const parts = document.cookie.split(';');
  for (const rawPart of parts) {
    const trimmed = rawPart.trim();
    if (trimmed.startsWith(prefix)) {
      const encoded = trimmed.slice(prefix.length);
      if (!encoded) return null;
      try {
        return decodeURIComponent(encoded);
      } catch {
        return encoded;
      }
    }
  }
  return null;
}

/**
 * Factory for isolated in-memory token & CSRF storage instances (one per browser tab).
 *
 * Security invariants:
 * - Access tokens and rotated CSRF tokens are stored in memory only.
 * - Never writes tokens or secrets to localStorage or sessionStorage.
 * - HttpOnly refresh tokens (`rollamo_rt`) are never read by JavaScript.
 */
export function createTokenStorage(options: CreateTokenStorageOptions = {}): TokenStorage {
  const readCookie = options.readCookie ?? defaultReadNonHttpOnlyCookie;
  let inMemoryAccessToken: string | null = null;
  let inMemoryCsrfToken: string | null = null;
  let tokenVersion = 0;

  return {
    getToken() {
      return inMemoryAccessToken;
    },
    getAccessToken() {
      return inMemoryAccessToken;
    },
    setToken(token: string) {
      inMemoryAccessToken = token;
      tokenVersion += 1;
    },
    setAccessToken(token: string) {
      inMemoryAccessToken = token;
      tokenVersion += 1;
    },
    clearToken() {
      inMemoryAccessToken = null;
      tokenVersion += 1;
    },
    getTokenVersion() {
      return tokenVersion;
    },

    getCsrfToken() {
      return inMemoryCsrfToken;
    },
    setCsrfToken(token: string | null) {
      inMemoryCsrfToken = token && token.trim().length > 0 ? token.trim() : null;
    },

    /**
     * Refreshes the in-memory CSRF token from the non-HttpOnly `rollamo_csrf` cookie.
     * Used during reload bootstrap or after another tab rotated browser cookies.
     */
    syncCsrfFromCookie() {
      const fromCookie = readCookie(appConfig.csrfCookieName);
      if (fromCookie && fromCookie.trim().length > 0) {
        inMemoryCsrfToken = fromCookie.trim();
        return inMemoryCsrfToken;
      }
      return null;
    },

    resolveCsrfToken() {
      if (inMemoryCsrfToken) {
        return inMemoryCsrfToken;
      }
      return this.syncCsrfFromCookie();
    },

    setSessionTokens(tokens: { accessToken: string; csrfToken?: string | null }) {
      inMemoryAccessToken = tokens.accessToken;
      tokenVersion += 1;
      if (tokens.csrfToken !== undefined) {
        inMemoryCsrfToken =
          tokens.csrfToken && tokens.csrfToken.trim().length > 0 ? tokens.csrfToken.trim() : null;
      }
    },

    clearAll() {
      inMemoryAccessToken = null;
      inMemoryCsrfToken = null;
      tokenVersion += 1;
    },
  };
}

export const tokenStorage = createTokenStorage();
