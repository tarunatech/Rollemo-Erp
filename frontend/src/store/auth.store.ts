import { create } from 'zustand';
import { tokenStorage } from '@/services/storage/tokenStorage';
import type { AuthenticatedUser } from '@/types/api.types';

export type AuthStatus = 'unknown' | 'initializing' | 'authenticated' | 'unauthenticated';

type CacheInvalidator = () => void;
let cacheInvalidator: CacheInvalidator | null = null;

export function registerAuthCacheInvalidator(fn: CacheInvalidator | null): void {
  cacheInvalidator = fn;
}

export function clearAuthenticatedCaches(): void {
  cacheInvalidator?.();
}

interface AuthStoreState {
  status: AuthStatus;
  user: AuthenticatedUser | null;
  setInitializing: () => void;
  setAuthenticated: (user: AuthenticatedUser) => void;
  setUnauthenticated: () => void;
  resetAuthState: () => void;
}

/**
 * Client-side authentication lifecycle & user UI context store (Zustand).
 *
 * Security boundaries:
 * - Access tokens and CSRF tokens remain in `tokenStorage` (never stored in Zustand/storage).
 * - Permissions stored here reflect the authoritative `/auth/me` response for UI gating only;
 *   every API mutation/query is enforced server-side.
 */
export const useAuthStore = create<AuthStoreState>((set) => ({
  status: 'unknown',
  user: null,
  setInitializing: () => set({ status: 'initializing' }),
  setAuthenticated: (user) => set({ status: 'authenticated', user }),
  setUnauthenticated: () => set({ status: 'unauthenticated', user: null }),
  resetAuthState: () => {
    tokenStorage.clearAll();
    clearAuthenticatedCaches();
    set({ status: 'unauthenticated', user: null });
  },
}));
