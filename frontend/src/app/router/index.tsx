import { Suspense } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import { LoadingState, RouteErrorBoundary } from "@/components/feedback";
import { AuthLayout } from "@/layouts/AuthLayout";
import { MainLayout } from "@/layouts/MainLayout";
import {
  LazyAuditLedgerPage,
  LazyAuditLogsPage,
  LazyBomCreatePage,
  LazyBomDetailPage,
  LazyBomWhereUsedPage,
  LazyBomsListPage,
  LazyCostingQueuePage,
  LazyCostingWorkspacePage,
  LazyCustomerCreatePage,
  LazyCustomerDetailPage,
  LazyCustomerEditPage,
  LazyCustomersListPage,
  LazyDashboardPage,
  LazyDocumentNumberingPage,
  LazyEmployeeProfileDetailPage,
  LazyItemMasterImportPage,
  LazyLoginPage,
  LazyNotificationsPage,
  LazyOrganizationProfilePage,
  LazyPartDetailPage,
  LazyPartsListPage,
  LazyPeopleDirectoryPage,
  LazyRbacSyncPage,
  LazyReportCategoryPage,
  LazyReportsLandingPage,
  LazyReportViewerPage,
  LazyRoutingRegisterPage,
  LazyRoutingWorkspacePage,
  LazyProductionQueuePage,
  LazyProductionWorkspacePage,
  LazySettingsHubPage,
  LazyShiftDefinitionsPage,
  LazyShiftDetailPage,
  LazyShiftCalendarsPage,
  LazyShiftAssignmentsPage,
  LazySkillMatrixPage,
  LazyRawMaterialDetailPage,
  LazyRawMaterialsListPage,
  LazyEnquiriesListPage,
  LazyEnquiryCreatePage,
  LazyEnquiryDetailPage,
  LazyEnquiryEditPage,
  LazyEngineeringItemDetailPage,
  LazyEngineeringQueuePage,
  LazyQuotationCreatePage,
  LazyQuotationsRegisterPage,
  LazyQuotationWorkspacePage,
  LazyRfqCreatePage,
  LazyRfqDetailPage,
  LazyRfqEditPage,
  LazyRfqsListPage,
  LazyRolePermissionsPage,
  LazyRolesListPage,
  LazySessionsPage,
  LazySystemSettingsPage,
  LazyUserDetailPage,
  LazyUsersListPage,
  LazyVendorCreatePage,
  LazyVendorDetailPage,
  LazyVendorEditPage,
  LazyVendorsListPage,
  LazySalesOrdersRegisterPage,
  LazySalesOrderWorkspacePage,
  LazyQualityDashboardPage,
  LazyQualityHandoversPage,
  LazyQualityInspectionsPage,
  LazyQualityInspectionWorkspacePage,
  LazyQualityGatesPage,
  LazyQualityReworkPage,
  LazyQualityNcrsPage,
  LazyQualityNcrDetailPage,
  LazyQualityCapaPage,
  LazyQualityCalibrationPage,
  LazyQualityCertificatesPage,
  LazyQualityReportsPage,
  LazySalesOrderCreatePage,
  LazyMachinesRegisterPage,
  LazyMachineCreatePage,
  LazyMachineWorkspacePage,
  LazyMachineEditPage,
  LazyMaintenanceConsolePage,
  LazyMaintenanceOrderWorkspacePage,
  LazyMaintenancePlanDetailPage,
  LazyInventoryDashboardPage,
  LazyInventoryItemsPage,
  LazyInventoryItemDetailPage,
  LazyInventoryLotsPage,
  LazyInventoryLotDetailPage,
  LazyInventoryReceiptsPage,
  LazyInventoryReservationsPage,
  LazyInventoryIssuesPage,
  LazyInventoryReturnsAdjustmentsPage,
  LazyInventoryLedgerPage,
  LazyInventoryReportsPage,
  LazyMrpDashboardPage,
  LazyMrpPlansListPage,
  LazyMrpPlanCreatePage,
  LazyMrpPlanDetailPage,
  LazyMrpShortagesPage,
  LazyMaterialRequestsListPage,
  LazyMaterialRequestCreatePage,
  LazyMaterialRequestDetailPage,
  LazyProcurementOverviewPage,
  LazyPurchaseOrderCreatePage,
  LazyPurchaseOrderDetailPage,
  LazyGrnsListPage,
  LazyGrnDetailPage,
  LazyFinanceDashboardPage,
  LazySalesInvoicesPage,
  LazyPurchaseInvoicesPage,
  LazyFinancePaymentsPage,
  LazyDispatchChallansPage,
} from "./lazyPages";
import { ProtectedRoute, PublicOnlyRoute } from "./ProtectedRoute";
import { ROUTES } from "./routes";

export const router = createBrowserRouter([
  {
    element: <PublicOnlyRoute />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: <AuthLayout />,
        children: [
          {
            path: ROUTES.LOGIN,
            element: (
              <Suspense fallback={<LoadingState label="Loading sign in..." />}>
                <LazyLoginPage />
              </Suspense>
            ),
          },
        ],
      },
    ],
  },
  {
    element: <ProtectedRoute />,
    errorElement: <RouteErrorBoundary />,
    children: [
      {
        element: <MainLayout />,
        children: [
          {
            path: ROUTES.DASHBOARD,
            element: <LazyDashboardPage />,
          },
          {
            path: ROUTES.SESSIONS,
            element: <LazySessionsPage />,
          },
          {
            path: ROUTES.ADMIN_NOTIFICATIONS,
            element: <LazyNotificationsPage />,
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.organization.view",
                  "settings.system.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ADMIN_ORGANIZATION,
                element: <LazyOrganizationProfilePage />,
              },
              {
                path: ROUTES.SETTINGS_ORGANIZATION,
                element: <LazyOrganizationProfilePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.users.view",
                  "settings.users.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ADMIN_USERS,
                element: <LazyUsersListPage />,
              },
              {
                path: ROUTES.ADMIN_USER_DETAIL,
                element: <LazyUserDetailPage />,
              },
              {
                path: ROUTES.SETTINGS_USERS,
                element: <LazyUsersListPage />,
              },
              {
                path: ROUTES.SETTINGS_USER_DETAIL,
                element: <LazyUserDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.roles.view",
                  "settings.roles.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ADMIN_ROLES,
                element: <LazyRolesListPage />,
              },
              {
                path: ROUTES.ADMIN_ROLE_PERMISSIONS,
                element: <LazyRolePermissionsPage />,
              },
              {
                path: ROUTES.SETTINGS_ROLES,
                element: <LazyRolesListPage />,
              },
              {
                path: ROUTES.SETTINGS_ROLE_PERMISSIONS,
                element: <LazyRolePermissionsPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermissions={["people.shifts.read"]} />,
            children: [
              {
                path: ROUTES.PEOPLE_SHIFTS,
                element: <LazyShiftDefinitionsPage />,
              },
              {
                path: ROUTES.PEOPLE_SHIFT_DETAIL,
                element: <LazyShiftDetailPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermissions={["people.shift_calendars.read"]} />,
            children: [
              {
                path: ROUTES.PEOPLE_CALENDARS,
                element: <LazyShiftCalendarsPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "people.shift_assignments.read",
                  "people.shift_assignments.read_self",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.PEOPLE_ASSIGNMENTS,
                element: <LazyShiftAssignmentsPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "people.skills.read",
                  "people.skills.verify",
                  "people.skills.read_self",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.PEOPLE_SKILLS,
                element: <LazySkillMatrixPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.employees.view",
                  "employees.profiles.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.PEOPLE,
                element: <LazyPeopleDirectoryPage />,
              },
              {
                path: ROUTES.PEOPLE_DETAIL,
                element: <LazyEmployeeProfileDetailPage />,
              },
              {
                path: ROUTES.ADMIN_EMPLOYEES,
                element: <Navigate to={ROUTES.PEOPLE} replace />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "reports.analytics.read",
                  "reports.executive.read",
                  "reports.sales.read",
                  "reports.costing.read",
                  "reports.engineering.read",
                  "reports.production.read",
                  "reports.machines.read",
                  "reports.quality.read",
                  "reports.procurement.read",
                  "reports.inventory.read",
                  "reports.finance.read",
                  "reports.people.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.REPORTS,
                element: <LazyReportsLandingPage />,
              },
              {
                path: ROUTES.REPORTS_CATEGORY,
                element: <LazyReportCategoryPage />,
              },
              {
                path: ROUTES.REPORTS_VIEW,
                element: <LazyReportViewerPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.settings.view",
                  "settings.system.read",
                  "settings.security.read",
                  "admin.organization.view",
                  "admin.users.view",
                  "settings.users.read",
                  "admin.roles.view",
                  "settings.roles.read",
                  "admin.audit_logs.view",
                  "settings.audit.read",
                  "settings.rbac.sync",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.SETTINGS,
                element: <LazySettingsHubPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "settings.rbac.sync",
                  "settings.permissions.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.SETTINGS_RBAC_SYNC,
                element: <LazyRbacSyncPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.settings.view",
                  "settings.system.read",
                  "settings.security.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ADMIN_SETTINGS,
                element: <LazySystemSettingsPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.document_sequences.view",
                  "admin.settings.view",
                  "settings.system.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ADMIN_DOCUMENT_SEQUENCES,
                element: <LazyDocumentNumberingPage />,
              },
              {
                path: ROUTES.SETTINGS_DOCUMENT_NUMBERING,
                element: <LazyDocumentNumberingPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.audit_logs.view",
                  "settings.audit.read",
                  "settings.audit_sensitive.read",
                  "settings.security_events.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ADMIN_AUDIT_LOGS,
                element: <LazyAuditLogsPage />,
              },
              {
                path: ROUTES.SETTINGS_AUDIT_LEDGER,
                element: <LazyAuditLedgerPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="crm.customers.read" />,
            children: [
              {
                path: ROUTES.CUSTOMERS,
                element: <LazyCustomersListPage />,
              },
              {
                path: ROUTES.CUSTOMER_DETAIL,
                element: <LazyCustomerDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="crm.customers.create" />
            ),
            children: [
              {
                path: ROUTES.CUSTOMER_CREATE,
                element: <LazyCustomerCreatePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="crm.customers.update" />
            ),
            children: [
              {
                path: ROUTES.CUSTOMER_EDIT,
                element: <LazyCustomerEditPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="enquiries.records.read" />
            ),
            children: [
              {
                path: ROUTES.ENQUIRIES,
                element: <LazyEnquiriesListPage />,
              },
              {
                path: ROUTES.ENQUIRY_DETAIL,
                element: <LazyEnquiryDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="enquiries.records.create" />
            ),
            children: [
              {
                path: ROUTES.ENQUIRY_CREATE,
                element: <LazyEnquiryCreatePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="enquiries.records.update" />
            ),
            children: [
              {
                path: ROUTES.ENQUIRY_EDIT,
                element: <LazyEnquiryEditPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="rfqs.records.read" />,
            children: [
              {
                path: ROUTES.RFQS,
                element: <LazyRfqsListPage />,
              },
              {
                path: ROUTES.RFQ_DETAIL,
                element: <LazyRfqDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="rfqs.records.create" />
            ),
            children: [
              {
                path: ROUTES.RFQ_CREATE,
                element: <LazyRfqCreatePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="rfqs.records.update" />
            ),
            children: [
              {
                path: ROUTES.RFQ_EDIT,
                element: <LazyRfqEditPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="engineering.dfm.read" />
            ),
            children: [
              {
                path: ROUTES.ENGINEERING_QUEUE,
                element: <LazyEngineeringQueuePage />,
              },
              {
                path: ROUTES.ENGINEERING_ITEM_DETAIL,
                element: <LazyEngineeringItemDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="costing.sheets.read" />
            ),
            children: [
              {
                path: ROUTES.COSTING_QUEUE,
                element: <LazyCostingQueuePage />,
              },
              {
                path: ROUTES.COSTING_ITEM_WORKSPACE,
                element: <LazyCostingWorkspacePage />,
              },
              {
                path: ROUTES.COSTING_SHEET_DETAIL,
                element: <LazyCostingWorkspacePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="quotations.records.read" />
            ),
            children: [
              {
                path: ROUTES.QUOTATIONS,
                element: <LazyQuotationsRegisterPage />,
              },
              {
                path: ROUTES.QUOTATION_DETAIL,
                element: <LazyQuotationWorkspacePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="quotations.records.create" />
            ),
            children: [
              {
                path: ROUTES.QUOTATION_CREATE,
                element: <LazyQuotationCreatePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="sales_orders.records.read" />
            ),
            children: [
              {
                path: ROUTES.SALES_ORDERS,
                element: <LazySalesOrdersRegisterPage />,
              },
              {
                path: ROUTES.SALES_ORDER_DETAIL,
                element: <LazySalesOrderWorkspacePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute requiredPermission="sales_orders.records.create" />
            ),
            children: [
              {
                path: ROUTES.SALES_ORDER_CREATE,
                element: <LazySalesOrderCreatePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "vendors.vendor.view",
                  "purchase.vendors.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.VENDORS,
                element: <LazyVendorsListPage />,
              },
              {
                path: ROUTES.VENDOR_DETAIL,
                element: <LazyVendorDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "vendors.vendor.create",
                  "purchase.vendors.create",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.VENDOR_CREATE,
                element: <LazyVendorCreatePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "vendors.vendor.update",
                  "purchase.vendors.update",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.VENDOR_EDIT,
                element: <LazyVendorEditPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={["item_master.raw_materials.view"]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ITEM_MASTER_RAW_MATERIALS,
                element: <LazyRawMaterialsListPage />,
              },
              {
                path: ROUTES.ITEM_MASTER_RAW_MATERIAL_DETAIL,
                element: <LazyRawMaterialDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={["item_master.parts.view"]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ITEM_MASTER_PARTS,
                element: <LazyPartsListPage />,
              },
              {
                path: ROUTES.ITEM_MASTER_PART_DETAIL,
                element: <LazyPartDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={["item_master.master_data.import"]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.ITEM_MASTER_IMPORT,
                element: <LazyItemMasterImportPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="bom.header.view" />,
            children: [
              {
                path: ROUTES.BOMS,
                element: <LazyBomsListPage />,
              },
              {
                path: ROUTES.BOM_WHERE_USED,
                element: <LazyBomWhereUsedPage />,
              },
              {
                path: ROUTES.BOM_DETAIL,
                element: <LazyBomDetailPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="bom.header.create" />,
            children: [
              {
                path: ROUTES.BOM_CREATE,
                element: <LazyBomCreatePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="machines.maintenance.read" />,
            children: [
              {
                path: ROUTES.MACHINES_MAINTENANCE,
                element: <LazyMaintenanceConsolePage />,
              },
              {
                path: ROUTES.MAINTENANCE_ORDER_DETAIL,
                element: <LazyMaintenanceOrderWorkspacePage />,
              },
              {
                path: ROUTES.MAINTENANCE_PLAN_DETAIL,
                element: <LazyMaintenancePlanDetailPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="machines.master.read" />,
            children: [
              {
                path: ROUTES.MACHINES,
                element: <LazyMachinesRegisterPage />,
              },
              {
                path: ROUTES.MACHINE_DETAIL,
                element: <LazyMachineWorkspacePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="machines.master.create" />,
            children: [
              {
                path: ROUTES.MACHINE_CREATE,
                element: <LazyMachineCreatePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="machines.master.update" />,
            children: [
              {
                path: ROUTES.MACHINE_EDIT,
                element: <LazyMachineEditPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.dashboard.read",
                  "quality.inspections.read",
                  "quality.gates.read",
                  "quality.ncr.read",
                  "quality.calibration.read",
                  "quality.certificates.read",
                  "quality.reports.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY,
                element: <LazyQualityDashboardPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.inspections.read",
                  "production.orders.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_HANDOVERS,
                element: <LazyQualityHandoversPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="quality.inspections.read" />,
            children: [
              {
                path: ROUTES.QUALITY_INSPECTIONS,
                element: <LazyQualityInspectionsPage />,
              },
              {
                path: ROUTES.QUALITY_INSPECTION_DETAIL,
                element: <LazyQualityInspectionWorkspacePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.gates.read",
                  "quality.gates.manage",
                  "quality.inspections.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_GATES,
                element: <LazyQualityGatesPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.rework.manage",
                  "quality.inspections.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_REWORK,
                element: <LazyQualityReworkPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.ncr.read",
                  "quality.inspections.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_NCRS,
                element: <LazyQualityNcrsPage />,
              },
              {
                path: ROUTES.QUALITY_NCR_DETAIL,
                element: <LazyQualityNcrDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.capa.manage",
                  "quality.ncr.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_CAPA,
                element: <LazyQualityCapaPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.calibration.read",
                  "quality.calibration.manage",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_CALIBRATION,
                element: <LazyQualityCalibrationPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.certificates.read",
                  "quality.inspections.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_CERTIFICATES,
                element: <LazyQualityCertificatesPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "quality.reports.read",
                  "quality.ncr.read",
                  "reports.quality.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.QUALITY_REPORTS,
                element: <LazyQualityReportsPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermissions={["routing.plans.read"]} />,
            children: [
              {
                path: ROUTES.ROUTING,
                element: <LazyRoutingRegisterPage />,
              },
              {
                path: ROUTES.ROUTING_DETAIL,
                element: <LazyRoutingWorkspacePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermissions={["production.orders.read"]} />,
            children: [
              {
                path: ROUTES.PRODUCTION,
                element: <LazyProductionQueuePage />,
              },
              {
                path: ROUTES.PRODUCTION_DETAIL,
                element: <LazyProductionWorkspacePage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "inventory.stock.read",
                  "inventory.items.read",
                  "inventory.lots.read",
                  "inventory.receipts.read",
                  "inventory.reservations.read",
                  "inventory.issues.read",
                  "inventory.returns.read",
                  "inventory.supplier_returns.read",
                  "inventory.adjustments.read",
                  "inventory.ledger.read",
                  "reports.inventory.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.INVENTORY,
                element: <LazyInventoryDashboardPage />,
              },
              {
                path: ROUTES.INVENTORY_ITEMS,
                element: <LazyInventoryItemsPage />,
              },
              {
                path: ROUTES.INVENTORY_ITEM_DETAIL,
                element: <LazyInventoryItemDetailPage />,
              },
              {
                path: ROUTES.INVENTORY_LOTS,
                element: <LazyInventoryLotsPage />,
              },
              {
                path: ROUTES.INVENTORY_LOT_DETAIL,
                element: <LazyInventoryLotDetailPage />,
              },
              {
                path: ROUTES.INVENTORY_RECEIPTS,
                element: <LazyInventoryReceiptsPage />,
              },
              {
                path: ROUTES.INVENTORY_RESERVATIONS,
                element: <LazyInventoryReservationsPage />,
              },
              {
                path: ROUTES.INVENTORY_ISSUES,
                element: <LazyInventoryIssuesPage />,
              },
              {
                path: ROUTES.INVENTORY_RETURNS_ADJUSTMENTS,
                element: <LazyInventoryReturnsAdjustmentsPage />,
              },
              {
                path: ROUTES.INVENTORY_LEDGER,
                element: <LazyInventoryLedgerPage />,
              },
              {
                path: ROUTES.INVENTORY_REPORTS,
                element: <LazyInventoryReportsPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={["mrp.plans.read", "mrp.shortages.read"]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.MRP,
                element: <LazyMrpDashboardPage />,
              },
              {
                path: ROUTES.MRP_SHORTAGES,
                element: <LazyMrpShortagesPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="mrp.plans.read" />,
            children: [
              {
                path: ROUTES.MRP_PLANS,
                element: <LazyMrpPlansListPage />,
              },
              {
                path: ROUTES.MRP_PLAN_DETAIL,
                element: <LazyMrpPlanDetailPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="mrp.plans.run" />,
            children: [
              {
                path: ROUTES.MRP_PLAN_CREATE,
                element: <LazyMrpPlanCreatePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="material_requests.records.read" />,
            children: [
              {
                path: ROUTES.MATERIAL_REQUESTS,
                element: <LazyMaterialRequestsListPage />,
              },
              {
                path: ROUTES.MATERIAL_REQUEST_DETAIL,
                element: <LazyMaterialRequestDetailPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="material_requests.records.create" />,
            children: [
              {
                path: ROUTES.MATERIAL_REQUEST_CREATE,
                element: <LazyMaterialRequestCreatePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="purchase.orders.read" />,
            children: [
              {
                path: ROUTES.PROCUREMENT,
                element: <LazyProcurementOverviewPage />,
              },
              {
                path: ROUTES.PROCUREMENT_PO_DETAIL,
                element: <LazyPurchaseOrderDetailPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="purchase.orders.create" />,
            children: [
              {
                path: ROUTES.PROCUREMENT_PO_CREATE,
                element: <LazyPurchaseOrderCreatePage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermission="purchase.grn.read" />,
            children: [
              {
                path: ROUTES.PROCUREMENT_GRNS,
                element: <LazyGrnsListPage />,
              },
              {
                path: ROUTES.PROCUREMENT_GRN_DETAIL,
                element: <LazyGrnDetailPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "finance.invoices.read",
                  "finance.sales_invoices.read",
                  "finance.purchase_invoices.read",
                  "finance.receivables.read",
                  "finance.payables.read",
                ]}
                requireAll={false}
              />
            ),
            children: [
              {
                path: ROUTES.FINANCE,
                element: <LazyFinanceDashboardPage />,
              },
              {
                path: ROUTES.FINANCE_SALES_INVOICES,
                element: <LazySalesInvoicesPage />,
              },
              {
                path: ROUTES.FINANCE_PURCHASE_INVOICES,
                element: <LazyPurchaseInvoicesPage />,
              },
              {
                path: ROUTES.FINANCE_PAYMENTS,
                element: <LazyFinancePaymentsPage />,
              },
            ],
          },
          {
            element: <ProtectedRoute requiredPermissions={["dispatch.notes.read"]} />,
            children: [
              {
                path: ROUTES.DISPATCH,
                element: <LazyDispatchChallansPage />,
              },
            ],
          },
        ],
      },
    ],
  },
  {
    path: "*",
    element: <Navigate to={ROUTES.HOME} replace />,
  },
]);
