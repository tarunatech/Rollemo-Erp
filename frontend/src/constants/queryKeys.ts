/**
 * Cache policy tiers tuned for ~4 Mbps connections:
 * - REALTIME: Shop floor, inventory, production counts (short staleTime)
 * - STANDARD: Orders, enquiries, quality records (moderate staleTime)
 * - STATIC: Item master, machine master, plants, settings (longer staleTime)
 */
export const CACHE_POLICIES = {
  REALTIME: {
    staleTime: 10_000,
    gcTime: 2 * 60_000,
  },
  STANDARD: {
    staleTime: 60_000,
    gcTime: 5 * 60_000,
  },
  STATIC: {
    staleTime: 5 * 60_000,
    gcTime: 15 * 60_000,
  },
} as const;

/**
 * Reusable hierarchical query-key factory for ERP modules.
 * Ensures consistent invalidation across list, detail, and module scopes.
 */
export function createModuleQueryKeys<TFilters = Record<string, unknown>>(scope: string) {
  return {
    all: [scope] as const,
    lists: () => [scope, 'list'] as const,
    list: (filters?: TFilters) => [scope, 'list', filters ?? {}] as const,
    details: () => [scope, 'detail'] as const,
    detail: (id: string | number) => [scope, 'detail', id] as const,
  };
}

export const QUERY_KEYS = {
  health: ['health'] as const,
  auth: {
    all: ['auth'] as const,
    me: ['auth', 'me'] as const,
    sessions: ['auth', 'sessions'] as const,
  },
} as const;
