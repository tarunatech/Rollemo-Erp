export interface SeedPermissionDef {
  module: string;
  resource: string;
  action: string;
  key: string;
  description: string;
}

export interface SeedRoleDef {
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissionKeys: readonly string[] | '*';
}

function perm(
  module: string,
  resource: string,
  action: string,
  description: string,
): SeedPermissionDef {
  return {
    module,
    resource,
    action,
    key: `${module}.${resource}.${action}`,
    description,
  };
}

/**
 * Proposed initial permission catalog aligned with the planned Rollamo ERP modules.
 * Permissions are data-driven; future modules can append entries via idempotent seeds.
 */
export const INITIAL_PERMISSIONS: readonly SeedPermissionDef[] = [
  // Implemented / Foundation
  perm('dashboard', 'overview', 'read', 'View ERP executive and operations dashboard'),

  // Proposed ERP Module Permissions
  perm('crm', 'customers', 'read', 'View customer master and CRM records'),
  perm('crm', 'customers', 'create', 'Create customer records'),
  perm('crm', 'customers', 'update', 'Update customer records'),

  perm('enquiries', 'records', 'read', 'View customer enquiries'),
  perm('enquiries', 'records', 'create', 'Create customer enquiries'),
  perm('enquiries', 'records', 'update', 'Update customer enquiries'),

  perm('quotations', 'records', 'read', 'View sales quotations'),
  perm('quotations', 'records', 'create', 'Create sales quotations'),
  perm('quotations', 'records', 'update', 'Update sales quotations'),
  perm('quotations', 'records', 'approve', 'Approve sales quotations'),

  perm('engineering', 'dfm', 'read', 'View DFM and engineering reviews'),
  perm('engineering', 'dfm', 'create', 'Create DFM reviews and BOMs'),
  perm('engineering', 'dfm', 'update', 'Update DFM reviews and engineering specs'),
  perm('engineering', 'dfm', 'approve', 'Approve engineering drawings and DFM'),

  perm('costing', 'sheets', 'read', 'View costing sheets'),
  perm('costing', 'sheets', 'create', 'Create costing estimates'),
  perm('costing', 'sheets', 'update', 'Update costing estimates'),
  perm('costing', 'sheets', 'approve', 'Approve costing estimates'),

  perm('sales', 'orders', 'read', 'View sales orders'),
  perm('sales', 'orders', 'create', 'Create sales orders'),
  perm('sales', 'orders', 'update', 'Update sales orders'),
  perm('sales', 'orders', 'approve', 'Approve sales orders'),

  perm('production', 'orders', 'read', 'View production work orders'),
  perm('production', 'orders', 'create', 'Create production work orders'),
  perm('production', 'orders', 'update', 'Update production work orders'),
  perm('production', 'orders', 'complete', 'Mark production work orders complete'),

  perm('mrp', 'plans', 'read', 'View MRP material requirement plans'),
  perm('mrp', 'plans', 'run', 'Execute MRP planning runs'),

  perm('purchase', 'vendors', 'read', 'View vendor master records'),
  perm('purchase', 'vendors', 'create', 'Create vendor master records'),
  perm('purchase', 'vendors', 'update', 'Update vendor master records'),
  perm('purchase', 'orders', 'read', 'View purchase orders'),
  perm('purchase', 'orders', 'create', 'Create purchase orders'),
  perm('purchase', 'orders', 'update', 'Update purchase orders'),
  perm('purchase', 'orders', 'approve', 'Approve purchase orders'),

  perm('inventory', 'stock', 'read', 'View inventory stock balances and ledger'),
  perm('inventory', 'stock', 'adjust', 'Perform inventory stock adjustments'),

  perm('material_requests', 'records', 'read', 'View material requests'),
  perm('material_requests', 'records', 'create', 'Create material requests'),
  perm('material_requests', 'records', 'approve', 'Approve material requests'),

  perm('subcontracting', 'orders', 'read', 'View subcontracting orders'),
  perm('subcontracting', 'orders', 'create', 'Create subcontracting orders'),
  perm('subcontracting', 'orders', 'update', 'Update subcontracting orders'),

  perm('quality', 'inspections', 'read', 'View quality inspection records'),
  perm('quality', 'inspections', 'create', 'Record quality inspection results'),
  perm('quality', 'inspections', 'approve', 'Approve or release quality inspections'),

  perm('dispatch', 'notes', 'read', 'View dispatch notes and shipments'),
  perm('dispatch', 'notes', 'create', 'Create dispatch notes'),
  perm('dispatch', 'notes', 'update', 'Update dispatch notes'),

  perm('finance', 'invoices', 'read', 'View financial invoices'),
  perm('finance', 'invoices', 'create', 'Create financial invoices'),
  perm('finance', 'invoices', 'approve', 'Approve financial invoices'),
  perm('finance', 'gst', 'read', 'View GST tax summaries and filings'),

  perm('employees', 'profiles', 'read', 'View employee profile directory'),
  perm('employees', 'profiles', 'create', 'Create employee profiles'),
  perm('employees', 'profiles', 'update', 'Update employee profiles'),

  perm('machines', 'master', 'read', 'View machine and work-center master'),
  perm('machines', 'master', 'create', 'Create machine master records'),
  perm('machines', 'master', 'update', 'Update machine master records'),

  perm('documents', 'files', 'read', 'View controlled documents'),
  perm('documents', 'files', 'upload', 'Upload controlled documents'),
  perm('documents', 'files', 'delete', 'Delete controlled documents'),

  perm('reports', 'analytics', 'read', 'View operational and financial reports'),
  perm('reports', 'analytics', 'export', 'Export operational and financial reports'),

  perm('settings', 'system', 'read', 'View system configuration'),
  perm('settings', 'system', 'update', 'Update system configuration'),
  perm('settings', 'users', 'read', 'View ERP user accounts'),
  perm('settings', 'users', 'create', 'Create ERP user accounts'),
  perm('settings', 'users', 'update', 'Update ERP user status and profiles'),
  perm('settings', 'roles', 'read', 'View configurable roles and permissions'),
  perm('settings', 'roles', 'create', 'Create configurable roles'),
  perm('settings', 'roles', 'update', 'Update role permissions and active state'),
  perm('settings', 'security_events', 'read', 'View security audit events'),

  // Phase 1 Administration Permissions
  perm('admin', 'organization', 'view', 'View organization profile'),
  perm('admin', 'organization', 'manage', 'Update organization profile'),
  perm('admin', 'users', 'view', 'View user accounts and sessions'),
  perm('admin', 'users', 'create', 'Create user accounts'),
  perm('admin', 'users', 'update', 'Update user accounts, roles, and passwords'),
  perm('admin', 'users', 'delete', 'Deactivate or revoke user access'),
  perm('admin', 'roles', 'view', 'View roles and permissions'),
  perm('admin', 'roles', 'manage', 'Create, update, and assign permissions to roles'),
  perm('admin', 'employees', 'view', 'View employee profiles'),
  perm('admin', 'employees', 'manage', 'Create, update, and link employee profiles'),
  perm('admin', 'settings', 'view', 'View system settings'),
  perm('admin', 'settings', 'manage', 'Update system settings'),
  perm('admin', 'document_sequences', 'view', 'View document numbering configurations'),
  perm('admin', 'document_sequences', 'manage', 'Configure document numbering sequences'),
  perm('admin', 'audit_logs', 'view', 'View business audit logs'),
  perm('admin', 'notifications', 'view', 'View administrative notifications'),

  // Vendor Management Permissions
  perm('vendors', 'vendor', 'view', 'View vendor directory and profiles'),
  perm('vendors', 'vendor', 'create', 'Create new vendor profiles'),
  perm('vendors', 'vendor', 'update', 'Update vendor profiles'),
  perm('vendors', 'vendor', 'activate', 'Activate inactive vendor profiles'),
  perm('vendors', 'vendor', 'deactivate', 'Deactivate active vendor profiles'),
  perm('vendors', 'contact', 'manage', 'Manage vendor contacts'),
  perm('vendors', 'address', 'manage', 'Manage vendor addresses'),
  perm('vendors', 'document', 'view', 'View and download vendor documents'),
  perm('vendors', 'document', 'upload', 'Upload vendor documents'),
  perm('vendors', 'document', 'delete', 'Remove vendor documents'),
  perm('vendors', 'category', 'manage', 'Manage vendor categories'),
  perm('vendors', 'bank_details', 'view', 'View full vendor banking details'),
  perm('vendors', 'bank_details', 'manage', 'Create and update vendor banking details'),
] as const;

export const INITIAL_ROLES: readonly SeedRoleDef[] = [
  {
    code: 'SUPER_ADMIN',
    name: 'Super Admin',
    description: 'System administrator role with full access across all ERP modules.',
    isSystem: true,
    permissionKeys: '*',
  },
  {
    code: 'PRODUCTION_MANAGER',
    name: 'Production Manager',
    description: 'Manages production orders, MRP, machines, material requests, and subcontracting.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'engineering.dfm.read',
      'sales.orders.read',
      'production.orders.read',
      'production.orders.create',
      'production.orders.update',
      'production.orders.complete',
      'mrp.plans.read',
      'mrp.plans.run',
      'inventory.stock.read',
      'material_requests.records.read',
      'material_requests.records.create',
      'material_requests.records.approve',
      'subcontracting.orders.read',
      'subcontracting.orders.create',
      'subcontracting.orders.update',
      'quality.inspections.read',
      'machines.master.read',
      'machines.master.create',
      'machines.master.update',
      'documents.files.read',
      'documents.files.upload',
      'reports.analytics.read',
    ],
  },
  {
    code: 'QUALITY_HEAD',
    name: 'Quality Head',
    description: 'Oversees quality inspections, engineering specs, and document controls.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'engineering.dfm.read',
      'engineering.dfm.approve',
      'production.orders.read',
      'inventory.stock.read',
      'subcontracting.orders.read',
      'quality.inspections.read',
      'quality.inspections.create',
      'quality.inspections.approve',
      'dispatch.notes.read',
      'documents.files.read',
      'documents.files.upload',
      'reports.analytics.read',
    ],
  },
  {
    code: 'SALES_DIRECTOR',
    name: 'Sales Director',
    description: 'Oversees CRM, enquiries, quotations, costing reviews, and sales orders.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'crm.customers.read',
      'crm.customers.create',
      'crm.customers.update',
      'enquiries.records.read',
      'enquiries.records.create',
      'enquiries.records.update',
      'quotations.records.read',
      'quotations.records.create',
      'quotations.records.update',
      'quotations.records.approve',
      'costing.sheets.read',
      'sales.orders.read',
      'sales.orders.create',
      'sales.orders.update',
      'sales.orders.approve',
      'dispatch.notes.read',
      'documents.files.read',
      'reports.analytics.read',
      'reports.analytics.export',
    ],
  },
  {
    code: 'FINANCE_MANAGER',
    name: 'Finance Manager',
    description: 'Manages invoicing, GST compliance, costing approvals, and financial reports.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'crm.customers.read',
      'quotations.records.read',
      'costing.sheets.read',
      'costing.sheets.approve',
      'sales.orders.read',
      'purchase.orders.read',
      'finance.invoices.read',
      'finance.invoices.create',
      'finance.invoices.approve',
      'finance.gst.read',
      'vendors.vendor.view',
      'vendors.document.view',
      'vendors.bank_details.view',
      'vendors.bank_details.manage',
      'documents.files.read',
      'reports.analytics.read',
      'reports.analytics.export',
    ],
  },
  {
    code: 'PURCHASE_MANAGER',
    name: 'Purchase Manager',
    description: 'Manages vendors, purchase orders, MRP procurement, and subcontracting.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'mrp.plans.read',
      'purchase.vendors.read',
      'purchase.vendors.create',
      'purchase.vendors.update',
      'vendors.vendor.view',
      'vendors.vendor.create',
      'vendors.vendor.update',
      'vendors.vendor.activate',
      'vendors.vendor.deactivate',
      'vendors.contact.manage',
      'vendors.address.manage',
      'vendors.document.view',
      'vendors.document.upload',
      'vendors.document.delete',
      'purchase.orders.read',
      'purchase.orders.create',
      'purchase.orders.update',
      'purchase.orders.approve',
      'inventory.stock.read',
      'material_requests.records.read',
      'subcontracting.orders.read',
      'subcontracting.orders.create',
      'subcontracting.orders.update',
      'documents.files.read',
      'reports.analytics.read',
    ],
  },
  {
    code: 'STORE_MANAGER',
    name: 'Store Manager',
    description: 'Manages inventory stock, material requests, and dispatch operations.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'purchase.orders.read',
      'inventory.stock.read',
      'inventory.stock.adjust',
      'material_requests.records.read',
      'material_requests.records.create',
      'material_requests.records.approve',
      'dispatch.notes.read',
      'dispatch.notes.create',
      'dispatch.notes.update',
      'documents.files.read',
    ],
  },
  {
    code: 'OPERATOR',
    name: 'Operator',
    description: 'Shop-floor operator access to assigned production, machines, and material requests.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'production.orders.read',
      'production.orders.update',
      'material_requests.records.read',
      'material_requests.records.create',
      'quality.inspections.read',
      'machines.master.read',
      'documents.files.read',
    ],
  },
  {
    code: 'EMPLOYEE',
    name: 'Employee',
    description: 'Baseline internal ERP user role with dashboard and document read access.',
    isSystem: false,
    permissionKeys: [
      'dashboard.overview.read',
      'documents.files.read',
    ],
  },
] as const;
