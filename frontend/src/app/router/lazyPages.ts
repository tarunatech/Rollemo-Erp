import { lazy } from 'react';

// Route-level code splitting: modules are downloaded only when their route is visited.
export const LazyDashboardPage = lazy(() => import('@/modules/dashboard/pages/DashboardPage'));
export const LazyLoginPage = lazy(() => import('@/modules/auth/pages/LoginPage'));
export const LazySessionsPage = lazy(() => import('@/modules/auth/pages/SessionsPage'));

export const LazyOrganizationProfilePage = lazy(() =>
  import('@/modules/admin/pages/OrganizationProfilePage').then((m) => ({
    default: m.OrganizationProfilePage,
  })),
);
export const LazyUsersListPage = lazy(() =>
  import('@/modules/admin/pages/UsersListPage').then((m) => ({
    default: m.UsersListPage,
  })),
);
export const LazyUserDetailPage = lazy(() =>
  import('@/modules/admin/pages/UserDetailPage').then((m) => ({
    default: m.UserDetailPage,
  })),
);
export const LazyRolesListPage = lazy(() =>
  import('@/modules/admin/pages/RolesListPage').then((m) => ({
    default: m.RolesListPage,
  })),
);
export const LazyRolePermissionsPage = lazy(() =>
  import('@/modules/admin/pages/RolePermissionsPage').then((m) => ({
    default: m.RolePermissionsPage,
  })),
);
export const LazyEmployeesListPage = lazy(() =>
  import('@/modules/admin/pages/EmployeesListPage').then((m) => ({
    default: m.EmployeesListPage,
  })),
);
export const LazySystemSettingsPage = lazy(() =>
  import('@/modules/admin/pages/SystemSettingsPage').then((m) => ({
    default: m.SystemSettingsPage,
  })),
);
export const LazyDocumentNumberingPage = lazy(() =>
  import('@/modules/admin/pages/DocumentNumberingPage').then((m) => ({
    default: m.DocumentNumberingPage,
  })),
);
export const LazyAuditLogsPage = lazy(() =>
  import('@/modules/admin/pages/AuditLogsPage').then((m) => ({
    default: m.AuditLogsPage,
  })),
);
export const LazyNotificationsPage = lazy(() =>
  import('@/modules/admin/pages/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);

export const LazyVendorsListPage = lazy(() =>
  import('@/modules/vendors/pages/VendorsListPage').then((m) => ({
    default: m.VendorsListPage,
  })),
);

export const LazyCustomersListPage = lazy(() =>
  import('@/modules/customers/pages/CustomersListPage').then((m) => ({
    default: m.CustomersListPage,
  })),
);
export const LazyCustomerCreatePage = lazy(() =>
  import('@/modules/customers/pages/CustomerCreatePage').then((m) => ({
    default: m.CustomerCreatePage,
  })),
);
export const LazyCustomerDetailPage = lazy(() =>
  import('@/modules/customers/pages/CustomerDetailPage').then((m) => ({
    default: m.CustomerDetailPage,
  })),
);
export const LazyCustomerEditPage = lazy(() =>
  import('@/modules/customers/pages/CustomerEditPage').then((m) => ({
    default: m.CustomerEditPage,
  })),
);

export const LazyEnquiriesListPage = lazy(() =>
  import('@/modules/enquiries/pages/EnquiriesListPage').then((m) => ({
    default: m.EnquiriesListPage,
  })),
);
export const LazyEnquiryCreatePage = lazy(() =>
  import('@/modules/enquiries/pages/EnquiryCreatePage').then((m) => ({
    default: m.EnquiryCreatePage,
  })),
);
export const LazyEnquiryDetailPage = lazy(() =>
  import('@/modules/enquiries/pages/EnquiryDetailPage').then((m) => ({
    default: m.EnquiryDetailPage,
  })),
);
export const LazyEnquiryEditPage = lazy(() =>
  import('@/modules/enquiries/pages/EnquiryEditPage').then((m) => ({
    default: m.EnquiryEditPage,
  })),
);

export const LazyRfqsListPage = lazy(() =>
  import('@/modules/rfqs/pages/RfqsListPage').then((m) => ({
    default: m.RfqsListPage,
  })),
);
export const LazyRfqCreatePage = lazy(() =>
  import('@/modules/rfqs/pages/RfqCreatePage').then((m) => ({
    default: m.RfqCreatePage,
  })),
);
export const LazyRfqDetailPage = lazy(() =>
  import('@/modules/rfqs/pages/RfqDetailPage').then((m) => ({
    default: m.RfqDetailPage,
  })),
);
export const LazyRfqEditPage = lazy(() =>
  import('@/modules/rfqs/pages/RfqEditPage').then((m) => ({
    default: m.RfqEditPage,
  })),
);
export const LazyEngineeringQueuePage = lazy(() =>
  import('@/modules/engineering/pages/EngineeringQueuePage').then((m) => ({
    default: m.EngineeringQueuePage,
  })),
);
export const LazyEngineeringItemDetailPage = lazy(() =>
  import('@/modules/engineering/pages/EngineeringItemDetailPage').then((m) => ({
    default: m.EngineeringItemDetailPage,
  })),
);
export const LazyCostingQueuePage = lazy(() =>
  import('@/modules/costing/pages/CostingQueuePage').then((m) => ({
    default: m.CostingQueuePage,
  })),
);
export const LazyCostingWorkspacePage = lazy(() =>
  import('@/modules/costing/pages/CostingWorkspacePage').then((m) => ({
    default: m.CostingWorkspacePage,
  })),
);
export const LazyQuotationsRegisterPage = lazy(() =>
  import('@/modules/quotations/pages/QuotationsRegisterPage').then((m) => ({
    default: m.QuotationsRegisterPage,
  })),
);
export const LazyQuotationCreatePage = lazy(() =>
  import('@/modules/quotations/pages/QuotationCreatePage').then((m) => ({
    default: m.QuotationCreatePage,
  })),
);
export const LazyQuotationWorkspacePage = lazy(() =>
  import('@/modules/quotations/pages/QuotationWorkspacePage').then((m) => ({
    default: m.QuotationWorkspacePage,
  })),
);
export const LazySalesOrdersRegisterPage = lazy(() =>
  import('@/modules/sales-orders/pages/SalesOrdersRegisterPage').then((m) => ({
    default: m.SalesOrdersRegisterPage,
  })),
);
export const LazySalesOrderCreatePage = lazy(() =>
  import('@/modules/sales-orders/pages/SalesOrderCreatePage').then((m) => ({
    default: m.SalesOrderCreatePage,
  })),
);
export const LazySalesOrderWorkspacePage = lazy(() =>
  import('@/modules/sales-orders/pages/SalesOrderWorkspacePage').then((m) => ({
    default: m.SalesOrderWorkspacePage,
  })),
);
export const LazyVendorCreatePage = lazy(() =>
  import('@/modules/vendors/pages/VendorCreatePage').then((m) => ({
    default: m.VendorCreatePage,
  })),
);
export const LazyVendorDetailPage = lazy(() =>
  import('@/modules/vendors/pages/VendorDetailPage').then((m) => ({
    default: m.VendorDetailPage,
  })),
);
export const LazyVendorEditPage = lazy(() =>
  import('@/modules/vendors/pages/VendorEditPage').then((m) => ({
    default: m.VendorEditPage,
  })),
);

export const LazyRawMaterialsListPage = lazy(() =>
  import('@/modules/item-master/pages/RawMaterialsListPage').then((m) => ({
    default: m.RawMaterialsListPage,
  })),
);

export const LazyRawMaterialDetailPage = lazy(() =>
  import('@/modules/item-master/pages/RawMaterialDetailPage').then((m) => ({
    default: m.RawMaterialDetailPage,
  })),
);

export const LazyPartsListPage = lazy(() =>
  import('@/modules/item-master/pages/PartsListPage').then((m) => ({
    default: m.PartsListPage,
  })),
);

export const LazyPartDetailPage = lazy(() =>
  import('@/modules/item-master/pages/PartDetailPage').then((m) => ({
    default: m.PartDetailPage,
  })),
);

export const LazyItemMasterImportPage = lazy(() =>
  import('@/modules/item-master/pages/ItemMasterImportPage').then((m) => ({
    default: m.ItemMasterImportPage,
  })),
);

export const LazyBomsListPage = lazy(() =>
  import('@/modules/bom/pages/BomsListPage').then((m) => ({
    default: m.BomsListPage,
  })),
);

export const LazyBomCreatePage = lazy(() =>
  import('@/modules/bom/pages/BomCreatePage').then((m) => ({
    default: m.BomCreatePage,
  })),
);

export const LazyBomDetailPage = lazy(() =>
  import('@/modules/bom/pages/BomDetailPage').then((m) => ({
    default: m.BomDetailPage,
  })),
);

export const LazyBomWhereUsedPage = lazy(() =>
  import('@/modules/bom/pages/BomWhereUsedPage').then((m) => ({
    default: m.BomWhereUsedPage,
  })),
);

export const LazyMachinesRegisterPage = lazy(() =>
  import('@/modules/machines/pages/MachinesRegisterPage').then((m) => ({
    default: m.MachinesRegisterPage,
  })),
);

export const LazyMachineCreatePage = lazy(() =>
  import('@/modules/machines/pages/MachineCreatePage').then((m) => ({
    default: m.MachineCreatePage,
  })),
);

export const LazyMachineWorkspacePage = lazy(() =>
  import('@/modules/machines/pages/MachineWorkspacePage').then((m) => ({
    default: m.MachineWorkspacePage,
  })),
);

export const LazyMachineEditPage = lazy(() =>
  import('@/modules/machines/pages/MachineEditPage').then((m) => ({
    default: m.MachineEditPage,
  })),
);

export const LazyMaintenanceConsolePage = lazy(() =>
  import('@/modules/machines/pages/MaintenanceConsolePage').then((m) => ({
    default: m.MaintenanceConsolePage,
  })),
);

export const LazyMaintenanceOrderWorkspacePage = lazy(() =>
  import('@/modules/machines/pages/MaintenanceOrderWorkspacePage').then((m) => ({
    default: m.MaintenanceOrderWorkspacePage,
  })),
);

export const LazyMaintenancePlanDetailPage = lazy(() =>
  import('@/modules/machines/pages/MaintenancePlanDetailPage').then((m) => ({
    default: m.MaintenancePlanDetailPage,
  })),
);
