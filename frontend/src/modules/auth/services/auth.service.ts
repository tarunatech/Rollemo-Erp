import { apiClient, apiDelete, apiGet } from '@/services/api/apiClient';
import { API_ENDPOINTS } from '@/services/api/endpoints';
import type { RetriableRequestConfig } from '@/services/api/interceptors';
import { tokenStorage } from '@/services/storage/tokenStorage';
import { useAuthStore } from '@/store/auth.store';
import type {
  ApiSuccessResponse,
  AuthenticatedUser,
  AuthTokenResponse,
  SessionSummary,
} from '@/types/api.types';
import { crossTabAuthCoordinator } from './crossTabAuthCoordinator';

export interface LoginCredentials {
  email: string;
  password: string;
}

let initializePromise: Promise<AuthenticatedUser | null> | null = null;

function extractTokensFromResponse(response: {
  data: ApiSuccessResponse<AuthTokenResponse>;
  headers?: Record<string, unknown>;
}): { accessToken: string; csrfToken?: string } {
  const accessToken = response.data.data.accessToken;
  const headerCsrf =
    typeof response.headers?.['x-csrf-token'] === 'string'
      ? response.headers['x-csrf-token']
      : undefined;
  const csrfToken = response.data.data.csrfToken ?? headerCsrf;
  return { accessToken, csrfToken };
}

export const authService = {
  async fetchMe(config?: RetriableRequestConfig): Promise<AuthenticatedUser> {
    const result = await apiGet<{ user: AuthenticatedUser }>(API_ENDPOINTS.AUTH.ME, config);
    useAuthStore.getState().setAuthenticated(result.user);
    return result.user;
  },

  async login(credentials: LoginCredentials): Promise<AuthenticatedUser> {
    const loginConfig: RetriableRequestConfig = {
      _skipAuthRefresh: true,
      _skipAuthHeader: true,
      withCredentials: true,
    };

    const response = await apiClient.post<ApiSuccessResponse<AuthTokenResponse>>(
      API_ENDPOINTS.AUTH.LOGIN,
      credentials,
      loginConfig,
    );

    const { accessToken, csrfToken } = extractTokensFromResponse(response);
    if (!accessToken) {
      useAuthStore.getState().resetAuthState();
      throw new Error('Authentication failed');
    }

    tokenStorage.setSessionTokens({
      accessToken,
      ...(csrfToken ? { csrfToken } : {}),
    });

    try {
      return await authService.fetchMe({ _skipAuthRefresh: true });
    } catch (error) {
      useAuthStore.getState().resetAuthState();
      throw error;
    }
  },

  async initializeSession(): Promise<AuthenticatedUser | null> {
    if (initializePromise) {
      return initializePromise;
    }

    initializePromise = (async () => {
      useAuthStore.getState().setInitializing();
      try {
        await crossTabAuthCoordinator.runCoordinatedRefresh(async () => {
          const refreshConfig: RetriableRequestConfig = {
            _skipAuthHeader: true,
            _skipAuthRefresh: true,
            withCredentials: true,
          };
          const refreshResponse = await apiClient.post<ApiSuccessResponse<AuthTokenResponse>>(
            API_ENDPOINTS.AUTH.REFRESH,
            undefined,
            refreshConfig,
          );

          const tokens = extractTokensFromResponse(refreshResponse);
          if (!tokens.accessToken) {
            throw new Error('Authentication required');
          }
          return tokens;
        });

        return await authService.fetchMe({ _skipAuthRefresh: true });
      } catch {
        useAuthStore.getState().resetAuthState();
        return null;
      } finally {
        initializePromise = null;
      }
    })();

    return initializePromise;
  },

  async logout(): Promise<void> {
    try {
      await apiClient.post(API_ENDPOINTS.AUTH.LOGOUT, undefined, {
        _skipAuthRefresh: true,
        withCredentials: true,
      } as RetriableRequestConfig);
    } catch {
      // Best-effort network call: always clear local tokens & notify sibling tabs.
    } finally {
      useAuthStore.getState().resetAuthState();
      crossTabAuthCoordinator.notifyLogout();
    }
  },

  async logoutAll(): Promise<number> {
    const result = await apiClient.post<ApiSuccessResponse<{ revokedSessions: number }>>(
      API_ENDPOINTS.AUTH.LOGOUT_ALL,
      undefined,
      { withCredentials: true },
    );
    useAuthStore.getState().resetAuthState();
    crossTabAuthCoordinator.notifyLogout();
    return result.data.data.revokedSessions;
  },

  async listSessions(): Promise<SessionSummary[]> {
    const result = await apiGet<{ sessions: SessionSummary[] }>(API_ENDPOINTS.AUTH.SESSIONS, {
      withCredentials: true,
    });
    return result.sessions;
  },

  async revokeSession(sessionId: string): Promise<boolean> {
    const result = await apiDelete<{ revoked: boolean }>(
      API_ENDPOINTS.AUTH.revokeSession(sessionId),
      { withCredentials: true },
    );
    return result.revoked;
  },
};

export function resetAuthInitializationForTests(): void {
  initializePromise = null;
}
