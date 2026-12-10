import { MutationCache, QueryCache, QueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { CACHE_POLICIES } from '@/constants/queryKeys';
import { NormalizedApiError } from '@/services/api/interceptors';

export function shouldRetryQuery(failureCount: number, error: unknown): boolean {
  if (failureCount >= 1) return false;
  if (error instanceof NormalizedApiError) {
    if (error.code === 'REQUEST_CANCELED') return false;
    if (error.statusCode >= 400 && error.statusCode < 500) return false;
  }
  return true;
}

export function createAppQueryClient(): QueryClient {
  return new QueryClient({
    queryCache: new QueryCache(),
    mutationCache: new MutationCache({
      onError: (error, _variables, _context, mutation) => {
        if (mutation.meta?.skipErrorToast) return;
        const message =
          error instanceof Error ? error.message : 'An unexpected error occurred while saving.';
        toast.error(message);
      },
    }),
    defaultOptions: {
      queries: {
        staleTime: CACHE_POLICIES.STANDARD.staleTime,
        gcTime: CACHE_POLICIES.STANDARD.gcTime,
        refetchOnWindowFocus: false,
        refetchOnReconnect: 'always',
        retry: shouldRetryQuery,
      },
      mutations: {
        retry: 0,
      },
    },
  });
}
