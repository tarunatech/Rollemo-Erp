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
export function createModuleQueryKeys<TFilters = Record<string, unknown>>(
  scope: string,
) {
  return {
    all: [scope] as const,
    lists: () => [scope, "list"] as const,
    list: (filters?: TFilters) => [scope, "list", filters ?? {}] as const,
    details: () => [scope, "detail"] as const,
    detail: (id: string | number) => [scope, "detail", id] as const,
  };
}

export const QUERY_KEYS = {
  health: ["health"] as const,
  auth: {
    all: ["auth"] as const,
    me: ["auth", "me"] as const,
    sessions: ["auth", "sessions"] as const,
  },
  admin: {
    organization: ["admin", "organization"] as const,
    settings: (category?: string) =>
      ["admin", "settings", category ?? "ALL"] as const,
    users: createModuleQueryKeys("admin-users"),
    userSessions: (userId: string) =>
      ["admin-users", "sessions", userId] as const,
    employees: createModuleQueryKeys("admin-employees"),
    roles: createModuleQueryKeys("admin-roles"),
    permissions: ["admin", "permissions"] as const,
    documentSequences: ["admin", "document-sequences"] as const,
    auditLogs: createModuleQueryKeys("admin-audit-logs"),
  },
  notifications: {
    all: ["notifications"] as const,
    list: (filters?: Record<string, unknown>) =>
      ["notifications", "list", filters ?? {}] as const,
    unreadCount: ["notifications", "unread-count"] as const,
  },
  vendors: {
    ...createModuleQueryKeys("vendors"),
    categories: ["vendors", "categories"] as const,
  },
  itemMaster: {
    rawMaterials: createModuleQueryKeys("item-master-raw-materials"),
    rawMaterialSizes: {
      all: ["item-master-raw-material-sizes"] as const,
      lists: (rawMaterialId: string) =>
        ["item-master-raw-material-sizes", rawMaterialId, "list"] as const,
      list: (rawMaterialId: string, params?: Record<string, unknown>) =>
        [
          "item-master-raw-material-sizes",
          rawMaterialId,
          "list",
          params ?? {},
        ] as const,
    },
    rawMaterialSuppliers: {
      all: ["item-master-raw-material-suppliers"] as const,
      lists: (rawMaterialId: string) =>
        ["item-master-raw-material-suppliers", rawMaterialId, "list"] as const,
      list: (rawMaterialId: string, params?: Record<string, unknown>) =>
        [
          "item-master-raw-material-suppliers",
          rawMaterialId,
          "list",
          params ?? {},
        ] as const,
    },
    parts: createModuleQueryKeys("item-master-parts"),
    importPreview: {
      all: ["item-master-import-preview"] as const,
      slices: (token: string) => ["item-master-import-preview", token] as const,
      slice: (token: string, params?: Record<string, unknown>) =>
        ["item-master-import-preview", token, params ?? {}] as const,
    },
  },
  customers: {
    ...createModuleQueryKeys("customers"),
    contacts: (customerId: string, filters?: Record<string, unknown>) =>
      ["customers", "contacts", customerId, filters ?? {}] as const,
    documents: (customerId: string, filters?: Record<string, unknown>) =>
      ["customers", "documents", customerId, filters ?? {}] as const,
    relatedCommercial: (customerId: string) =>
      ["customers", "related-commercial", customerId] as const,
  },
  enquiries: {
    ...createModuleQueryKeys("enquiries"),
    activities: (enquiryId: string, filters?: Record<string, unknown>) =>
      ["enquiries", "activities", enquiryId, filters ?? {}] as const,
    documents: (enquiryId: string, filters?: Record<string, unknown>) =>
      ["enquiries", "documents", enquiryId, filters ?? {}] as const,
    linkedRfqs: (enquiryId: string) =>
      ["enquiries", "linked-rfqs", enquiryId] as const,
  },
  rfqs: {
    ...createModuleQueryKeys("rfqs"),
    items: (rfqId: string) => ["rfqs", "items", rfqId] as const,
    activities: (rfqId: string, filters?: Record<string, unknown>) =>
      ["rfqs", "activities", rfqId, filters ?? {}] as const,
    documents: (rfqId: string, filters?: Record<string, unknown>) =>
      ["rfqs", "documents", rfqId, filters ?? {}] as const,
    dfmQueue: (rfqId: string) => ["rfqs", "dfm-queue", rfqId] as const,
    costingSummary: (rfqId: string) =>
      ["rfqs", "costing-summary", rfqId] as const,
    quotations: (rfqId: string) => ["rfqs", "quotations", rfqId] as const,
  },
  engineering: {
    all: ["engineering"] as const,
    queues: () => ["engineering", "queue"] as const,
    queue: (filters?: Record<string, unknown>) =>
      ["engineering", "queue", filters ?? {}] as const,
    itemContexts: () => ["engineering", "item-context"] as const,
    itemContext: (rfqItemId: string) =>
      ["engineering", "item-context", rfqItemId] as const,
    drawingRevisions: (rfqItemId: string) =>
      ["engineering", "drawing-revisions", rfqItemId] as const,
    itemDocuments: (rfqItemId: string, filters?: Record<string, unknown>) =>
      ["engineering", "item-documents", rfqItemId, filters ?? {}] as const,
    reviews: () => ["engineering", "review-detail"] as const,
    reviewDetail: (reviewId: string) =>
      ["engineering", "review-detail", reviewId] as const,
    observations: (reviewId: string) =>
      ["engineering", "observations", reviewId] as const,
    itemCostingSheets: (rfqItemId: string) =>
      ["engineering", "item-costing-sheets", rfqItemId] as const,
  },
  costing: {
    all: ["costing"] as const,
    lists: () => ["costing", "list"] as const,
    list: (filters?: Record<string, unknown>) =>
      ["costing", "list", filters ?? {}] as const,
    sheets: () => ["costing", "sheet"] as const,
    sheet: (costingSheetId: string) =>
      ["costing", "sheet", costingSheetId] as const,
    rfqItemSheets: (rfqItemId: string) =>
      ["costing", "rfq-item-sheets", rfqItemId] as const,
    rfqSummary: (rfqId: string) => ["costing", "rfq-summary", rfqId] as const,
  },
  quotations: {
    ...createModuleQueryKeys("quotations"),
    revisions: (quotationId: string) =>
      ["quotations", "revisions", quotationId] as const,
    history: (quotationId: string) =>
      ["quotations", "history", quotationId] as const,
    documents: (quotationId: string) =>
      ["quotations", "documents", quotationId] as const,
  },
  salesOrders: {
    ...createModuleQueryKeys("sales-orders"),
    items: (salesOrderId: string) =>
      ["sales-orders", "items", salesOrderId] as const,
    itemSchedules: (salesOrderId: string, salesOrderItemId: string) =>
      [
        "sales-orders",
        "item-schedules",
        salesOrderId,
        salesOrderItemId,
      ] as const,
    amendments: (salesOrderId: string) =>
      ["sales-orders", "amendments", salesOrderId] as const,
    revisions: (salesOrderId: string) =>
      ["sales-orders", "revisions", salesOrderId] as const,
    history: (salesOrderId: string) =>
      ["sales-orders", "history", salesOrderId] as const,
    documents: (salesOrderId: string) =>
      ["sales-orders", "documents", salesOrderId] as const,
    byQuotation: (quotationId: string) =>
      ["sales-orders", "by-quotation", quotationId] as const,
    byCustomer: (customerId: string) =>
      ["sales-orders", "by-customer", customerId] as const,
  },
  boms: {
    ...createModuleQueryKeys("boms"),
    revisions: (bomId: string) => ["boms", "revisions", bomId] as const,
    revisionDetail: (bomId: string, revisionId: string) =>
      ["boms", "revision-detail", bomId, revisionId] as const,
    lines: (bomId: string, revisionId: string) =>
      ["boms", "lines", bomId, revisionId] as const,
    tree: (bomId: string, revisionId: string, qty?: string, maxDepth?: number) =>
      ["boms", "tree", bomId, revisionId, qty ?? "1.0000", maxDepth ?? 20] as const,
    explosion: (bomId: string, revisionId: string, qty?: string, maxDepth?: number) =>
      ["boms", "explosion", bomId, revisionId, qty ?? "1.0000", maxDepth ?? 20] as const,
    whereUsedPart: (partId: string, includeHistorical?: boolean, maxDepth?: number) =>
      ["boms", "where-used", "part", partId, Boolean(includeHistorical), maxDepth ?? 20] as const,
    whereUsedMaterialSize: (sizeId: string, includeHistorical?: boolean, maxDepth?: number) =>
      ["boms", "where-used", "size", sizeId, Boolean(includeHistorical), maxDepth ?? 20] as const,
  },
  machines: {
    ...createModuleQueryKeys("machines"),
    categories: ["machines", "categories"] as const,
    maintenancePlans: createModuleQueryKeys("machine-maintenance-plans"),
    maintenanceOrders: createModuleQueryKeys("machine-maintenance-orders"),
    maintenanceOrderDocs: (orderId: string) =>
      ["machine-maintenance-orders", "documents", orderId] as const,
  },
} as const;
