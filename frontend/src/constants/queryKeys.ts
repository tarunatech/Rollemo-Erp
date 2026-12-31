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
  dashboard: {
    all: ["dashboard"] as const,
    cockpit: (filters?: Record<string, unknown>) =>
      ["dashboard", "cockpit", filters ?? {}] as const,
  },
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
  settings: {
    all: ["settings"] as const,
    overview: ["settings", "overview"] as const,
    systemInfo: ["settings", "system-info"] as const,
    history: (filters?: Record<string, unknown>) =>
      ["settings", "history", filters ?? {}] as const,
    rbacSyncPreview: ["settings", "rbac-sync-preview"] as const,
    auditLedger: (filters?: Record<string, unknown>) =>
      ["settings", "audit-ledger", filters ?? {}] as const,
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
    outcomes: (machineId: string, params?: Record<string, unknown>) =>
      ["machines", "outcomes", machineId, params ?? {}] as const,
    downtime: (machineId: string, params?: Record<string, unknown>) =>
      ["machines", "downtime", machineId, params ?? {}] as const,
    maintenancePlans: createModuleQueryKeys("machine-maintenance-plans"),
    maintenanceOrders: createModuleQueryKeys("machine-maintenance-orders"),
    maintenanceOrderDocs: (orderId: string) =>
      ["machine-maintenance-orders", "documents", orderId] as const,
  },
  people: {
    employees: createModuleQueryKeys("people-employees"),
    operationalEmployees: createModuleQueryKeys("people-operational-employees"),
    shifts: {
      ...createModuleQueryKeys("people-shifts"),
      revisions: (shiftId: string) => ["people-shifts", "revisions", shiftId] as const,
    },
    shiftCalendars: {
      ...createModuleQueryKeys("people-shift-calendars"),
      resolve: (calendarId: string, params?: Record<string, unknown>) =>
        ["people-shift-calendars", "resolve", calendarId, params ?? {}] as const,
    },
    shiftAssignments: {
      ...createModuleQueryKeys("people-shift-assignments"),
      resolve: (params?: Record<string, unknown>) =>
        ["people-shift-assignments", "resolve", params ?? {}] as const,
      byEmployee: (employeeId: string, params?: Record<string, unknown>) =>
        ["people-shift-assignments", "by-employee", employeeId, params ?? {}] as const,
      byShift: (shiftId: string, params?: Record<string, unknown>) =>
        ["people-shift-assignments", "by-shift", shiftId, params ?? {}] as const,
      mine: (params?: Record<string, unknown>) =>
        ["people-shift-assignments", "mine", params ?? {}] as const,
      mineResolve: (params?: Record<string, unknown>) =>
        ["people-shift-assignments", "mine-resolve", params ?? {}] as const,
    },
    skills: {
      all: ["people-skills"] as const,
      categories: (params?: Record<string, unknown>) =>
        ["people-skills", "categories", params ?? {}] as const,
      scales: ["people-skills", "scales"] as const,
      definitions: (params?: Record<string, unknown>) =>
        ["people-skills", "definitions", params ?? {}] as const,
      matrix: (params?: Record<string, unknown>) =>
        ["people-skills", "matrix", params ?? {}] as const,
      expiring: (params?: Record<string, unknown>) =>
        ["people-skills", "expiring", params ?? {}] as const,
      missing: (params?: Record<string, unknown>) =>
        ["people-skills", "missing", params ?? {}] as const,
      verificationQueue: (params?: Record<string, unknown>) =>
        ["people-skills", "verification-queue", params ?? {}] as const,
      employeeSkills: (params?: Record<string, unknown>) =>
        ["people-skills", "employee-skills", params ?? {}] as const,
      employeeSkillDetail: (recordId: string) =>
        ["people-skills", "employee-skill", recordId] as const,
      mine: (params?: Record<string, unknown>) =>
        ["people-skills", "mine", params ?? {}] as const,
    },
  },
  reports: {
    all: ["reports"] as const,
    catalog: () => ["reports", "catalog"] as const,
    filterOptions: () => ["reports", "filter-options"] as const,
    executive: (params?: Record<string, unknown>) =>
      ["reports", "executive", params ?? {}] as const,
    categorySummary: (category: string, params?: Record<string, unknown>) =>
      ["reports", "category", category, params ?? {}] as const,
    detail: (reportKey: string, params?: Record<string, unknown>) =>
      ["reports", "detail", reportKey, params ?? {}] as const,
  },
  quality: {
    all: ["quality"] as const,
    dashboard: ["quality", "dashboard"] as const,
    plans: createModuleQueryKeys("quality-plans"),
    gates: createModuleQueryKeys("quality-gates"),
    equipment: {
      ...createModuleQueryKeys("quality-equipment"),
      impactReviews: ["quality-equipment", "impact-reviews"] as const,
    },
    workOrders: createModuleQueryKeys("quality-work-orders"),
    handovers: createModuleQueryKeys("quality-handovers"),
    inspections: createModuleQueryKeys("quality-inspections"),
    reworkOrders: createModuleQueryKeys("quality-rework-orders"),
    rejections: createModuleQueryKeys("quality-rejections"),
    vendorScorecards: (vendorId?: string) =>
      ["quality", "vendor-scorecards", vendorId ?? "ALL"] as const,
    ncrs: createModuleQueryKeys("quality-ncrs"),
    capas: createModuleQueryKeys("quality-capas"),
    certificates: createModuleQueryKeys("quality-certificates"),
    finishedGoodsEligibility: (workOrderId?: string) =>
      ["quality", "finished-goods-eligibility", workOrderId ?? "ALL"] as const,
  },
  routing: {
    all: ["routing"] as const,
    lookups: ["routing", "lookups"] as const,
    list: (params?: Record<string, unknown>) => ["routing", "list", params ?? {}] as const,
    detail: (routingId: string, revisionId?: string) =>
      ["routing", "detail", routingId, revisionId ?? "DEFAULT"] as const,
    compare: (routingId: string, baseRevisionId: string, targetRevisionId: string) =>
      ["routing", "compare", routingId, baseRevisionId, targetRevisionId] as const,
  },
  production: {
    all: ["production"] as const,
    lookups: ["production", "lookups"] as const,
    list: (params?: Record<string, unknown>) => ["production", "list", params ?? {}] as const,
    detail: (workOrderId: string) => ["production", "detail", workOrderId] as const,
  },
  inventory: {
    all: ["inventory"] as const,
    dashboard: ["inventory", "dashboard"] as const,
    lookups: ["inventory", "lookups"] as const,
    items: (params?: Record<string, unknown>) => ["inventory", "items", params ?? {}] as const,
    itemDetail: (id: string) => ["inventory", "item-detail", id] as const,
    lots: (params?: Record<string, unknown>) => ["inventory", "lots", params ?? {}] as const,
    lotDetail: (id: string) => ["inventory", "lot-detail", id] as const,
    receipts: (params?: Record<string, unknown>) => ["inventory", "receipts", params ?? {}] as const,
    reservations: (params?: Record<string, unknown>) =>
      ["inventory", "reservations", params ?? {}] as const,
    issues: (params?: Record<string, unknown>) => ["inventory", "issues", params ?? {}] as const,
    transactionsSummary: (params?: Record<string, unknown>) =>
      ["inventory", "transactions-summary", params ?? {}] as const,
    ledger: (params?: Record<string, unknown>) => ["inventory", "ledger", params ?? {}] as const,
    workOrderMaterials: (workOrderId: string) =>
      ["inventory", "work-order-materials", workOrderId] as const,
  },
  mrp: {
    all: ["mrp"] as const,
    dashboard: ["mrp", "dashboard"] as const,
    lookups: ["mrp", "lookups"] as const,
    plans: (params?: Record<string, unknown>) => ["mrp", "plans", params ?? {}] as const,
    planDetail: (planId: string, runId?: string) =>
      ["mrp", "plan-detail", planId, runId ?? "LATEST"] as const,
    planRuns: (planId: string) => ["mrp", "plan-runs", planId] as const,
    compare: (planId: string, fromRunId?: string, toRunId?: string) =>
      ["mrp", "compare", planId, fromRunId ?? "PREV", toRunId ?? "LATEST"] as const,
    shortages: (params?: Record<string, unknown>) => ["mrp", "shortages", params ?? {}] as const,
  },
  materialRequests: {
    all: ["material-requests"] as const,
    dashboard: ["material-requests", "dashboard"] as const,
    lookups: ["material-requests", "lookups"] as const,
    list: (params?: Record<string, unknown>) => ["material-requests", "list", params ?? {}] as const,
    detail: (id: string) => ["material-requests", "detail", id] as const,
  },
  procurement: {
    all: ["procurement"] as const,
    dashboard: ["procurement", "dashboard"] as const,
    lookups: ["procurement", "lookups"] as const,
    poList: (params?: Record<string, unknown>) => ["procurement", "po-list", params ?? {}] as const,
    poDetail: (id: string) => ["procurement", "po-detail", id] as const,
    grnList: (params?: Record<string, unknown>) => ["procurement", "grn-list", params ?? {}] as const,
    grnDetail: (id: string) => ["procurement", "grn-detail", id] as const,
  },
  finance: {
    root: ["finance"] as const,
    dashboard: () => ["finance", "dashboard"] as const,
    lookups: () => ["finance", "lookups"] as const,
    eligibleSalesOrderLines: (id: string) => ["finance", "eligible-so-lines", id] as const,
    eligiblePurchaseOrderLines: (id: string) => ["finance", "eligible-po-lines", id] as const,
    salesInvoices: (params?: Record<string, unknown>) => ["finance", "sales-invoices", params ?? {}] as const,
    salesInvoiceDetail: (id: string) => ["finance", "sales-invoice-detail", id] as const,
    purchaseInvoices: (params?: Record<string, unknown>) => ["finance", "purchase-invoices", params ?? {}] as const,
    purchaseInvoiceDetail: (id: string) => ["finance", "purchase-invoice-detail", id] as const,
    receivables: () => ["finance", "receivables"] as const,
    payables: () => ["finance", "payables"] as const,
    salesPayments: () => ["finance", "sales-payments"] as const,
    vendorPayments: () => ["finance", "vendor-payments"] as const,
  },
  dispatch: {
    root: ["dispatch"] as const,
    lookups: () => ["dispatch", "lookups"] as const,
    salesOrderContext: (salesOrderId: string) =>
      ["dispatch", "sales-order", salesOrderId] as const,
    challans: (params?: Record<string, unknown>) => ["dispatch", "challans", params ?? {}] as const,
    challanDetail: (id: string) => ["dispatch", "challan-detail", id] as const,
  },
} as const;
