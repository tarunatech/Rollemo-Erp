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
