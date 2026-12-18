export const ROUTES = {
  HOME: '/',
  DASHBOARD: '/',
  LOGIN: '/login',
  SESSIONS: '/settings/sessions',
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
} as const;
