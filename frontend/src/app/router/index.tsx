import { Suspense } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { LoadingState, RouteErrorBoundary } from '@/components/feedback';
import { AuthLayout } from '@/layouts/AuthLayout';
import { MainLayout } from '@/layouts/MainLayout';
import {
  LazyAuditLogsPage,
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
} from './lazyPages';
import { ProtectedRoute, PublicOnlyRoute } from './ProtectedRoute';
import { ROUTES } from './routes';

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
                requiredPermissions={['admin.organization.view', 'settings.system.read']}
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
                requiredPermissions={['admin.users.view', 'settings.users.read']}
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
                requiredPermissions={['admin.roles.view', 'settings.roles.read']}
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
                requiredPermissions={['admin.employees.view', 'employees.profiles.read']}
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
                requiredPermissions={['admin.settings.view', 'settings.system.read']}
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
                  'admin.document_sequences.view',
                  'admin.settings.view',
                  'settings.system.read',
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
                requiredPermissions={['admin.audit_logs.view', 'settings.security_events.read']}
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
            element: (
              <ProtectedRoute
                requiredPermissions={['vendors.vendor.view', 'purchase.vendors.read']}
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
                requiredPermissions={['vendors.vendor.create', 'purchase.vendors.create']}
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
                requiredPermissions={['vendors.vendor.update', 'purchase.vendors.update']}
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
                requiredPermissions={['item_master.raw_materials.view']}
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
                requiredPermissions={['item_master.parts.view']}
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
                requiredPermissions={['item_master.master_data.import']}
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
        ],
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to={ROUTES.HOME} replace />,
  },
]);
