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
  admin: {
    organization: ['admin', 'organization'] as const,
    settings: (category?: string) => ['admin', 'settings', category ?? 'ALL'] as const,
    users: createModuleQueryKeys('admin-users'),
    userSessions: (userId: string) => ['admin-users', 'sessions', userId] as const,
    employees: createModuleQueryKeys('admin-employees'),
    roles: createModuleQueryKeys('admin-roles'),
    permissions: ['admin', 'permissions'] as const,
    documentSequences: ['admin', 'document-sequences'] as const,
    auditLogs: createModuleQueryKeys('admin-audit-logs'),
  },
  notifications: {
    all: ['notifications'] as const,
    list: (filters?: Record<string, unknown>) => ['notifications', 'list', filters ?? {}] as const,
    unreadCount: ['notifications', 'unread-count'] as const,
  },
  vendors: {
    ...createModuleQueryKeys('vendors'),
    categories: ['vendors', 'categories'] as const,
  },
  itemMaster: {
    rawMaterials: createModuleQueryKeys('item-master-raw-materials'),
    rawMaterialSizes: {
      all: ['item-master-raw-material-sizes'] as const,
      lists: (rawMaterialId: string) =>
        ['item-master-raw-material-sizes', rawMaterialId, 'list'] as const,
      list: (rawMaterialId: string, params?: Record<string, unknown>) =>
        ['item-master-raw-material-sizes', rawMaterialId, 'list', params ?? {}] as const,
    },
    rawMaterialSuppliers: {
      all: ['item-master-raw-material-suppliers'] as const,
      lists: (rawMaterialId: string) =>
        ['item-master-raw-material-suppliers', rawMaterialId, 'list'] as const,
      list: (rawMaterialId: string, params?: Record<string, unknown>) =>
        ['item-master-raw-material-suppliers', rawMaterialId, 'list', params ?? {}] as const,
    },
    parts: createModuleQueryKeys('item-master-parts'),
    importPreview: {
      all: ['item-master-import-preview'] as const,
      slices: (token: string) => ['item-master-import-preview', token] as const,
      slice: (token: string, params?: Record<string, unknown>) =>
        ['item-master-import-preview', token, params ?? {}] as const,
    },
  },
} as const;
