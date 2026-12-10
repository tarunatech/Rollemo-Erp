import { QueryClientProvider } from '@tanstack/react-query';
import { useEffect, useState, type ReactNode } from 'react';
import { QUERY_KEYS } from '@/constants/queryKeys';
import { registerAuthCacheInvalidator } from '@/store/auth.store';
import { createAppQueryClient } from './queryClient';

interface QueryProviderProps {
  children: ReactNode;
}

export function QueryProvider({ children }: QueryProviderProps) {
  const [queryClient] = useState(() => createAppQueryClient());

  useEffect(() => {
    const clearSensitiveQueries = () => {
      queryClient.removeQueries({
        predicate: (query) => query.queryKey[0] !== QUERY_KEYS.health[0],
      });
    };

    registerAuthCacheInvalidator(clearSensitiveQueries);
    return () => {
      registerAuthCacheInvalidator(null);
    };
  }, [queryClient]);

  return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
}
