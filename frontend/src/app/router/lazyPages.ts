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

export const LazyPeopleDirectoryPage = lazy(() =>
  import('@/modules/people/pages/PeopleDirectoryPage').then((m) => ({
    default: m.PeopleDirectoryPage,
  })),
);

export const LazyEmployeeProfileDetailPage = lazy(() =>
  import('@/modules/people/pages/EmployeeProfileDetailPage').then((m) => ({
    default: m.EmployeeProfileDetailPage,
  })),
);

export const LazyShiftDefinitionsPage = lazy(() =>
  import('@/modules/people/pages/ShiftDefinitionsPage').then((m) => ({
    default: m.ShiftDefinitionsPage,
  })),
);

export const LazyShiftDetailPage = lazy(() =>
  import('@/modules/people/pages/ShiftDetailPage').then((m) => ({
    default: m.ShiftDetailPage,
  })),
);

export const LazyShiftCalendarsPage = lazy(() =>
  import('@/modules/people/pages/ShiftCalendarsPage').then((m) => ({
    default: m.ShiftCalendarsPage,
  })),
);

export const LazyShiftAssignmentsPage = lazy(() =>
  import('@/modules/people/pages/ShiftAssignmentsPage').then((m) => ({
    default: m.ShiftAssignmentsPage,
  })),
);

export const LazySkillMatrixPage = lazy(() =>
  import('@/modules/people/pages/SkillMatrixPage').then((m) => ({
    default: m.SkillMatrixPage,
  })),
);

export const LazyReportsLandingPage = lazy(() =>
  import('@/modules/reports/pages/ReportsLandingPage').then((m) => ({
    default: m.ReportsLandingPage,
  })),
);

export const LazyReportCategoryPage = lazy(() =>
  import('@/modules/reports/pages/ReportCategoryPage').then((m) => ({
    default: m.ReportCategoryPage,
  })),
);

export const LazyReportViewerPage = lazy(() =>
  import('@/modules/reports/pages/ReportViewerPage').then((m) => ({
    default: m.ReportViewerPage,
  })),
);

export const LazySettingsHubPage = lazy(() =>
  import('@/modules/settings/pages/SettingsHubPage').then((m) => ({
    default: m.SettingsHubPage,
  })),
);

export const LazyRbacSyncPage = lazy(() =>
  import('@/modules/settings/pages/RbacSyncPage').then((m) => ({
    default: m.RbacSyncPage,
  })),
);

export const LazyAuditLedgerPage = lazy(() =>
  import('@/modules/settings/pages/AuditLedgerPage').then((m) => ({
    default: m.AuditLedgerPage,
  })),
);

export const LazyQualityDashboardPage = lazy(() =>
  import('@/modules/quality/pages/QualityDashboardPage').then((m) => ({
    default: m.QualityDashboardPage,
  })),
);

export const LazyQualityHandoversPage = lazy(() =>
  import('@/modules/quality/pages/QualityHandoversPage').then((m) => ({
    default: m.QualityHandoversPage,
  })),
);

export const LazyQualityInspectionsPage = lazy(() =>
  import('@/modules/quality/pages/QualityInspectionsPage').then((m) => ({
    default: m.QualityInspectionsPage,
  })),
);

export const LazyQualityInspectionWorkspacePage = lazy(() =>
  import('@/modules/quality/pages/QualityInspectionWorkspacePage').then((m) => ({
    default: m.QualityInspectionWorkspacePage,
  })),
);

export const LazyQualityGatesPage = lazy(() =>
  import('@/modules/quality/pages/QualityGatesPage').then((m) => ({
    default: m.QualityGatesPage,
  })),
);

export const LazyQualityReworkPage = lazy(() =>
  import('@/modules/quality/pages/QualityReworkPage').then((m) => ({
    default: m.QualityReworkPage,
  })),
);

export const LazyQualityNcrsPage = lazy(() =>
  import('@/modules/quality/pages/QualityNcrsPage').then((m) => ({
    default: m.QualityNcrsPage,
  })),
);

export const LazyQualityNcrDetailPage = lazy(() =>
  import('@/modules/quality/pages/QualityNcrDetailPage').then((m) => ({
    default: m.QualityNcrDetailPage,
  })),
);

export const LazyQualityCapaPage = lazy(() =>
  import('@/modules/quality/pages/QualityCapaPage').then((m) => ({
    default: m.QualityCapaPage,
  })),
);

export const LazyQualityCalibrationPage = lazy(() =>
  import('@/modules/quality/pages/QualityCalibrationPage').then((m) => ({
    default: m.QualityCalibrationPage,
  })),
);

export const LazyQualityCertificatesPage = lazy(() =>
  import('@/modules/quality/pages/QualityCertificatesPage').then((m) => ({
    default: m.QualityCertificatesPage,
  })),
);

export const LazyQualityReportsPage = lazy(() =>
  import('@/modules/quality/pages/QualityReportsPage').then((m) => ({
    default: m.QualityReportsPage,
  })),
);

export const LazyRoutingRegisterPage = lazy(() =>
  import('@/modules/routing/pages/RoutingRegisterPage').then((m) => ({
    default: m.RoutingRegisterPage,
  })),
);

export const LazyRoutingWorkspacePage = lazy(() =>
  import('@/modules/routing/pages/RoutingWorkspacePage').then((m) => ({
    default: m.RoutingWorkspacePage,
  })),
);

export const LazyProductionQueuePage = lazy(() =>
  import('@/modules/production/pages/ProductionQueuePage').then((m) => ({
    default: m.ProductionQueuePage,
  })),
);

export const LazyProductionWorkspacePage = lazy(() =>
  import('@/modules/production/pages/ProductionWorkspacePage').then((m) => ({
    default: m.ProductionWorkspacePage,
  })),
);

export const LazyInventoryDashboardPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryDashboardPage').then((m) => ({
    default: m.InventoryDashboardPage,
  })),
);
export const LazyInventoryItemsPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryItemsPage').then((m) => ({
    default: m.InventoryItemsPage,
  })),
);
export const LazyInventoryItemDetailPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryItemDetailPage').then((m) => ({
    default: m.InventoryItemDetailPage,
  })),
);
export const LazyInventoryLotsPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryLotsPage').then((m) => ({
    default: m.InventoryLotsPage,
  })),
);
export const LazyInventoryLotDetailPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryLotDetailPage').then((m) => ({
    default: m.InventoryLotDetailPage,
  })),
);
export const LazyInventoryReceiptsPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryReceiptsPage').then((m) => ({
    default: m.InventoryReceiptsPage,
  })),
);
export const LazyInventoryReservationsPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryReservationsPage').then((m) => ({
    default: m.InventoryReservationsPage,
  })),
);
export const LazyInventoryIssuesPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryIssuesPage').then((m) => ({
    default: m.InventoryIssuesPage,
  })),
);
export const LazyInventoryReturnsAdjustmentsPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryReturnsAdjustmentsPage').then((m) => ({
    default: m.InventoryReturnsAdjustmentsPage,
  })),
);
export const LazyInventoryLedgerPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryLedgerPage').then((m) => ({
    default: m.InventoryLedgerPage,
  })),
);
export const LazyInventoryReportsPage = lazy(() =>
  import('@/modules/inventory/pages/InventoryReportsPage').then((m) => ({
    default: m.InventoryReportsPage,
  })),
);

export const LazyMrpDashboardPage = lazy(() =>
  import('@/modules/mrp/pages/MrpDashboardPage').then((m) => ({
    default: m.MrpDashboardPage,
  })),
);
export const LazyMrpPlansListPage = lazy(() =>
  import('@/modules/mrp/pages/MrpPlansListPage').then((m) => ({
    default: m.MrpPlansListPage,
  })),
);
export const LazyMrpPlanCreatePage = lazy(() =>
  import('@/modules/mrp/pages/MrpPlanCreatePage').then((m) => ({
    default: m.MrpPlanCreatePage,
  })),
);
export const LazyMrpPlanDetailPage = lazy(() =>
  import('@/modules/mrp/pages/MrpPlanDetailPage').then((m) => ({
    default: m.MrpPlanDetailPage,
  })),
);
export const LazyMrpShortagesPage = lazy(() =>
  import('@/modules/mrp/pages/MrpShortagesPage').then((m) => ({
    default: m.MrpShortagesPage,
  })),
);

export const LazyMaterialRequestsListPage = lazy(() =>
  import('@/modules/material-requests/pages/MaterialRequestsListPage').then((m) => ({
    default: m.MaterialRequestsListPage,
  })),
);
export const LazyMaterialRequestCreatePage = lazy(() =>
  import('@/modules/material-requests/pages/MaterialRequestCreatePage').then((m) => ({
    default: m.MaterialRequestCreatePage,
  })),
);
export const LazyMaterialRequestDetailPage = lazy(() =>
  import('@/modules/material-requests/pages/MaterialRequestDetailPage').then((m) => ({
    default: m.MaterialRequestDetailPage,
  })),
);

export const LazyProcurementOverviewPage = lazy(() =>
  import('@/modules/procurement/pages/ProcurementOverviewPage').then((m) => ({
    default: m.ProcurementOverviewPage,
  })),
);
export const LazyPurchaseOrderCreatePage = lazy(() =>
  import('@/modules/procurement/pages/PurchaseOrderCreatePage').then((m) => ({
    default: m.PurchaseOrderCreatePage,
  })),
);
export const LazyPurchaseOrderDetailPage = lazy(() =>
  import('@/modules/procurement/pages/PurchaseOrderDetailPage').then((m) => ({
    default: m.PurchaseOrderDetailPage,
  })),
);
export const LazyGrnsListPage = lazy(() =>
  import('@/modules/procurement/pages/GrnsListPage').then((m) => ({
    default: m.GrnsListPage,
  })),
);
export const LazyGrnDetailPage = lazy(() =>
  import('@/modules/procurement/pages/GrnDetailPage').then((m) => ({
    default: m.GrnDetailPage,
  })),
);

export const LazyFinanceDashboardPage = lazy(() =>
  import('@/modules/finance/pages/FinanceDashboardPage').then((m) => ({
    default: m.FinanceDashboardPage,
  })),
);
export const LazySalesInvoicesPage = lazy(() =>
  import('@/modules/finance/pages/SalesInvoicesPage').then((m) => ({
    default: m.SalesInvoicesPage,
  })),
);
export const LazyPurchaseInvoicesPage = lazy(() =>
  import('@/modules/finance/pages/PurchaseInvoicesPage').then((m) => ({
    default: m.PurchaseInvoicesPage,
  })),
);
export const LazyFinancePaymentsPage = lazy(() =>
  import('@/modules/finance/pages/FinancePaymentsPage').then((m) => ({
    default: m.FinancePaymentsPage,
  })),
);
export const LazyDispatchChallansPage = lazy(() =>
  import('@/modules/dispatch/pages/DispatchChallansPage').then((m) => ({
    default: m.DispatchChallansPage,
  })),
);
