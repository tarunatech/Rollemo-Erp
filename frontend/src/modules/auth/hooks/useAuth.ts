import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CACHE_POLICIES, QUERY_KEYS } from '@/constants/queryKeys';
import { authService, type LoginCredentials } from '@/modules/auth/services/auth.service';
import { crossTabAuthCoordinator } from '@/modules/auth/services/crossTabAuthCoordinator';
import { useAuthStore } from '@/store/auth.store';

export function useCurrentUserQuery() {
  const status = useAuthStore((s) => s.status);

  return useQuery({
    queryKey: QUERY_KEYS.auth.me,
    queryFn: () => authService.fetchMe(),
    enabled: status === 'authenticated',
    staleTime: CACHE_POLICIES.STANDARD.staleTime,
  });
}

export function useSessionsQuery() {
  const status = useAuthStore((s) => s.status);

  return useQuery({
    queryKey: QUERY_KEYS.auth.sessions,
    queryFn: () => authService.listSessions(),
    enabled: status === 'authenticated',
    staleTime: CACHE_POLICIES.REALTIME.staleTime,
  });
}

export function useLoginMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (credentials: LoginCredentials) => authService.login(credentials),
    meta: { skipErrorToast: true },
    onSuccess: (user) => {
      queryClient.setQueryData(QUERY_KEYS.auth.me, user);
    },
  });
}

export function useLogoutMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => authService.logout(),
    meta: { skipErrorToast: true },
    onSettled: () => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== QUERY_KEYS.health[0],
      });
    },
  });
}

export function useLogoutAllMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => authService.logoutAll(),
    onSuccess: () => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== QUERY_KEYS.health[0],
      });
    },
  });
}

export function useRevokeSessionMutation() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (params: { sessionId: string; isCurrent: boolean }) => {
      await authService.revokeSession(params.sessionId);
      return params;
    },
    onSuccess: ({ isCurrent }) => {
      if (isCurrent) {
        useAuthStore.getState().resetAuthState();
        crossTabAuthCoordinator.notifyLogout();
        queryClient.removeQueries({
          predicate: (query) => query.queryKey[0] !== QUERY_KEYS.health[0],
        });
      } else {
        void queryClient.invalidateQueries({ queryKey: QUERY_KEYS.auth.sessions });
      }
    },
  });
}
