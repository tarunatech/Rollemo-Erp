/**
 * Cache policy tiers tuned for ~4 Mbps connections:
 * - REALTIME: Shop floor, inventory, production counts (short/zero staleTime)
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

export const QUERY_KEYS = {
  health: ['health'] as const,
} as const;
