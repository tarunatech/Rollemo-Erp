import { Suspense } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import { LoadingState, RouteErrorBoundary } from "@/components/feedback";
import { AuthLayout } from "@/layouts/AuthLayout";
import { MainLayout } from "@/layouts/MainLayout";
import {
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
  LazyEmployeesListPage,
  LazyItemMasterImportPage,
  LazyLoginPage,
  LazyNotificationsPage,
  LazyOrganizationProfilePage,
  LazyPartDetailPage,
  LazyPartsListPage,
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
  LazySalesOrderCreatePage,
  LazyMachinesRegisterPage,
  LazyMachineCreatePage,
  LazyMachineWorkspacePage,
  LazyMachineEditPage,
  LazyMaintenanceConsolePage,
  LazyMaintenanceOrderWorkspacePage,
  LazyMaintenancePlanDetailPage,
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
                path: ROUTES.ADMIN_EMPLOYEES,
                element: <LazyEmployeesListPage />,
              },
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.settings.view",
                  "settings.system.read",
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
            ],
          },
          {
            element: (
              <ProtectedRoute
                requiredPermissions={[
                  "admin.audit_logs.view",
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
        ],
      },
    ],
  },
  {
    path: "*",
    element: <Navigate to={ROUTES.HOME} replace />,
  },
]);
