export const ROUTES = {
  HOME: '/',
  DASHBOARD: '/',
  LOGIN: '/login',
  SESSIONS: '/settings/sessions',
  SETTINGS: '/settings',
  SETTINGS_ORGANIZATION: '/settings/organization',
  SETTINGS_DOCUMENT_NUMBERING: '/settings/document-numbering',
  SETTINGS_USERS: '/settings/users',
  SETTINGS_USER_DETAIL: '/settings/users/:userId',
  settingsUserDetail: (userId: string) => `/settings/users/${encodeURIComponent(userId)}`,
  SETTINGS_ROLES: '/settings/roles',
  SETTINGS_ROLE_PERMISSIONS: '/settings/roles/:roleId/permissions',
  settingsRolePermissions: (roleId: string) => `/settings/roles/${encodeURIComponent(roleId)}/permissions`,
  SETTINGS_RBAC_SYNC: '/settings/rbac-sync',
  SETTINGS_AUDIT_LEDGER: '/settings/audit-ledger',
  ADMIN_ORGANIZATION: '/admin/organization',
  ADMIN_USERS: '/admin/users',
  ADMIN_USER_DETAIL: '/admin/users/:userId',
  adminUserDetail: (userId: string) => `/admin/users/${encodeURIComponent(userId)}`,
  ADMIN_ROLES: '/admin/roles',
  ADMIN_ROLE_PERMISSIONS: '/admin/roles/:roleId/permissions',
  adminRolePermissions: (roleId: string) => `/admin/roles/${encodeURIComponent(roleId)}/permissions`,
  ADMIN_EMPLOYEES: '/admin/employees',
  ADMIN_SETTINGS: '/admin/settings',
  ADMIN_DOCUMENT_SEQUENCES: '/admin/document-sequences',
  ADMIN_AUDIT_LOGS: '/admin/audit-logs',
  ADMIN_NOTIFICATIONS: '/admin/notifications',
  CUSTOMERS: '/customers',
  CUSTOMER_CREATE: '/customers/new',
  CUSTOMER_DETAIL: '/customers/:customerId',
  customerDetail: (customerId: string) => `/customers/${encodeURIComponent(customerId)}`,
  CUSTOMER_EDIT: '/customers/:customerId/edit',
  customerEdit: (customerId: string) => `/customers/${encodeURIComponent(customerId)}/edit`,
  ENQUIRIES: '/enquiries',
  ENQUIRY_CREATE: '/enquiries/new',
  ENQUIRY_DETAIL: '/enquiries/:enquiryId',
  enquiryDetail: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}`,
  ENQUIRY_EDIT: '/enquiries/:enquiryId/edit',
  enquiryEdit: (enquiryId: string) => `/enquiries/${encodeURIComponent(enquiryId)}/edit`,
  RFQS: '/rfqs',
  RFQ_CREATE: '/rfqs/new',
  RFQ_DETAIL: '/rfqs/:rfqId',
  rfqDetail: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}`,
  RFQ_EDIT: '/rfqs/:rfqId/edit',
  rfqEdit: (rfqId: string) => `/rfqs/${encodeURIComponent(rfqId)}/edit`,
  ENGINEERING_QUEUE: '/engineering',
  ENGINEERING_ITEM_DETAIL: '/engineering/items/:rfqItemId',
  engineeringItemDetail: (rfqItemId: string) => `/engineering/items/${encodeURIComponent(rfqItemId)}`,
  COSTING_QUEUE: '/costing',
  COSTING_ITEM_WORKSPACE: '/costing/items/:rfqItemId',
  costingItemWorkspace: (rfqItemId: string, sheetId?: string) =>
    sheetId
      ? `/costing/items/${encodeURIComponent(rfqItemId)}?sheetId=${encodeURIComponent(sheetId)}`
      : `/costing/items/${encodeURIComponent(rfqItemId)}`,
  COSTING_SHEET_DETAIL: '/costing/sheets/:costingSheetId',
  costingSheetDetail: (costingSheetId: string) =>
    `/costing/sheets/${encodeURIComponent(costingSheetId)}`,
  QUOTATIONS: '/quotations',
  QUOTATION_CREATE: '/quotations/new',
  quotationCreate: (params?: {
    customerId?: string;
    rfqId?: string;
    costingSheetId?: string;
  }) => {
    if (!params) return '/quotations/new';
    const qs = new URLSearchParams();
    if (params.customerId) qs.set('customerId', params.customerId);
    if (params.rfqId) qs.set('rfqId', params.rfqId);
    if (params.costingSheetId) qs.set('costingSheetId', params.costingSheetId);
    const str = qs.toString();
    return str ? `/quotations/new?${str}` : '/quotations/new';
  },
  QUOTATION_DETAIL: '/quotations/:quotationId',
  quotationDetail: (quotationId: string) =>
    `/quotations/${encodeURIComponent(quotationId)}`,
  SALES_ORDERS: '/sales-orders',
  SALES_ORDER_CREATE: '/sales-orders/new',
  salesOrderCreate: (params?: { quotationId?: string; customerId?: string }) => {
    const query = new URLSearchParams();
    if (params?.quotationId) query.set('quotationId', params.quotationId);
    if (params?.customerId) query.set('customerId', params.customerId);
    const suffix = query.toString();
    return suffix ? `/sales-orders/new?${suffix}` : '/sales-orders/new';
  },
  SALES_ORDER_DETAIL: '/sales-orders/:salesOrderId',
  salesOrderDetail: (salesOrderId: string) =>
    `/sales-orders/${encodeURIComponent(salesOrderId)}`,
  VENDORS: '/vendors',
  VENDOR_CREATE: '/vendors/new',
  VENDOR_DETAIL: '/vendors/:vendorId',
  vendorDetail: (vendorId: string) => `/vendors/${encodeURIComponent(vendorId)}`,
  VENDOR_EDIT: '/vendors/:vendorId/edit',
  vendorEdit: (vendorId: string) => `/vendors/${encodeURIComponent(vendorId)}/edit`,
  ITEM_MASTER_RAW_MATERIALS: '/item-master/raw-materials',
  ITEM_MASTER_RAW_MATERIAL_DETAIL: '/item-master/raw-materials/:id',
  itemMasterRawMaterialDetail: (id: string) =>
    `/item-master/raw-materials/${encodeURIComponent(id)}`,
  ITEM_MASTER_PARTS: '/item-master/parts',
  ITEM_MASTER_PART_DETAIL: '/item-master/parts/:id',
  itemMasterPartDetail: (id: string) =>
    `/item-master/parts/${encodeURIComponent(id)}`,
  ITEM_MASTER_IMPORT: '/item-master/import',
  BOMS: '/boms',
  BOM_CREATE: '/boms/new',
  BOM_DETAIL: '/boms/:bomId',
  bomDetail: (bomId: string) => `/boms/${encodeURIComponent(bomId)}`,
  BOM_WHERE_USED: '/boms/where-used',
  bomWhereUsed: (params?: { type?: 'part' | 'size'; id?: string }) => {
    if (!params?.type && !params?.id) return '/boms/where-used';
    const qs = new URLSearchParams();
    if (params.type) qs.set('type', params.type);
    if (params.id) qs.set('id', params.id);
    const str = qs.toString();
    return str ? `/boms/where-used?${str}` : '/boms/where-used';
  },
  MACHINES: '/machines',
  MACHINE_CREATE: '/machines/new',
  MACHINES_MAINTENANCE: '/machines/maintenance',
  machinesMaintenance: (params?: { machineId?: string; tab?: 'overview' | 'orders' | 'plans' }) => {
    if (!params) return '/machines/maintenance';
    const qs = new URLSearchParams();
    if (params.machineId) qs.set('machineId', params.machineId);
    if (params.tab) qs.set('tab', params.tab);
    const suffix = qs.toString();
    return suffix ? `/machines/maintenance?${suffix}` : '/machines/maintenance';
  },
  MAINTENANCE_ORDER_DETAIL: '/machines/maintenance/orders/:orderId',
  maintenanceOrderDetail: (orderId: string) =>
    `/machines/maintenance/orders/${encodeURIComponent(orderId)}`,
  MAINTENANCE_PLAN_DETAIL: '/machines/maintenance/plans/:planId',
  maintenancePlanDetail: (planId: string) =>
    `/machines/maintenance/plans/${encodeURIComponent(planId)}`,
  MACHINE_DETAIL: '/machines/:machineId',
  machineDetail: (machineId: string) => `/machines/${encodeURIComponent(machineId)}`,
  MACHINE_EDIT: '/machines/:machineId/edit',
  machineEdit: (machineId: string) => `/machines/${encodeURIComponent(machineId)}/edit`,
  PEOPLE: '/people',
  PEOPLE_SHIFTS: '/people/shifts',
  PEOPLE_SHIFT_DETAIL: '/people/shifts/:shiftId',
  peopleShiftDetail: (shiftId: string) => `/people/shifts/${encodeURIComponent(shiftId)}`,
  PEOPLE_CALENDARS: '/people/calendars',
  PEOPLE_ASSIGNMENTS: '/people/assignments',
  PEOPLE_SKILLS: '/people/skills',
  PEOPLE_DETAIL: '/people/:employeeId',
  peopleDetail: (employeeId: string) => `/people/${encodeURIComponent(employeeId)}`,
  REPORTS: '/reports',
  REPORTS_CATEGORY: '/reports/category/:category',
  reportsCategory: (category: string) => `/reports/category/${encodeURIComponent(category)}`,
  REPORTS_VIEW: '/reports/view/:reportKey',
  reportsView: (reportKey: string) => `/reports/view/${encodeURIComponent(reportKey)}`,
  QUALITY: '/quality',
  QUALITY_HANDOVERS: '/quality/handovers',
  QUALITY_INSPECTIONS: '/quality/inspections',
  QUALITY_INSPECTION_DETAIL: '/quality/inspections/:inspectionId',
  qualityInspectionDetail: (inspectionId: string) =>
    `/quality/inspections/${encodeURIComponent(inspectionId)}`,
  QUALITY_GATES: '/quality/gates',
  QUALITY_NCRS: '/quality/ncrs',
  QUALITY_NCR_DETAIL: '/quality/ncrs/:ncrId',
  qualityNcrDetail: (ncrId: string) => `/quality/ncrs/${encodeURIComponent(ncrId)}`,
  QUALITY_CAPA: '/quality/capa',
  QUALITY_CALIBRATION: '/quality/calibration',
  QUALITY_REWORK: '/quality/rework',
  QUALITY_CERTIFICATES: '/quality/certificates',
  QUALITY_REPORTS: '/quality/reports',
  ROUTING: '/routing',
  ROUTING_DETAIL: '/routing/:routingId',
  routingDetail: (routingId: string) => `/routing/${encodeURIComponent(routingId)}`,
  PRODUCTION: '/production',
  PRODUCTION_DETAIL: '/production/:workOrderId',
  productionDetail: (workOrderId: string) => `/production/${encodeURIComponent(workOrderId)}`,
  INVENTORY: '/inventory',
  INVENTORY_ITEMS: '/inventory/items',
  INVENTORY_ITEM_DETAIL: '/inventory/items/:itemConfigId',
  inventoryItemDetail: (itemConfigId: string) => `/inventory/items/${encodeURIComponent(itemConfigId)}`,
  INVENTORY_LOTS: '/inventory/lots',
  INVENTORY_LOT_DETAIL: '/inventory/lots/:lotId',
  inventoryLotDetail: (lotId: string) => `/inventory/lots/${encodeURIComponent(lotId)}`,
  INVENTORY_RECEIPTS: '/inventory/receipts',
  INVENTORY_RESERVATIONS: '/inventory/reservations',
  INVENTORY_ISSUES: '/inventory/issues',
  INVENTORY_RETURNS_ADJUSTMENTS: '/inventory/returns-adjustments',
  INVENTORY_LEDGER: '/inventory/ledger',
  INVENTORY_REPORTS: '/inventory/reports',
  MRP: '/mrp',
  MRP_PLANS: '/mrp/plans',
  MRP_PLAN_CREATE: '/mrp/plans/new',
  MRP_PLAN_DETAIL: '/mrp/plans/:planId',
  mrpPlanDetail: (planId: string) => `/mrp/plans/${encodeURIComponent(planId)}`,
  MRP_SHORTAGES: '/mrp/shortages',
  MATERIAL_REQUESTS: '/material-requests',
  MATERIAL_REQUEST_CREATE: '/material-requests/new',
  MATERIAL_REQUEST_DETAIL: '/material-requests/:id',
  materialRequestDetail: (id: string) => `/material-requests/${encodeURIComponent(id)}`,
  PROCUREMENT: '/procurement',
  PROCUREMENT_PO_CREATE: '/procurement/purchase-orders/new',
  PROCUREMENT_PO_DETAIL: '/procurement/purchase-orders/:id',
  procurementPoDetail: (id: string) => `/procurement/purchase-orders/${encodeURIComponent(id)}`,
  PROCUREMENT_GRNS: '/procurement/grns',
  PROCUREMENT_GRN_CREATE: '/procurement/grns/new',
  PROCUREMENT_GRN_DETAIL: '/procurement/grns/:id',
  procurementGrnDetail: (id: string) => `/procurement/grns/${encodeURIComponent(id)}`,
  FINANCE: '/finance',
  FINANCE_SALES_INVOICES: '/finance/sales-invoices',
  FINANCE_PURCHASE_INVOICES: '/finance/purchase-invoices',
  FINANCE_PAYMENTS: '/finance/payments',
  DISPATCH: '/dispatch',
} as const;
