import { lazy } from 'react';

// Route-level code splitting: modules are downloaded only when their route is visited.
export const LazyDashboardPage = lazy(() => import('@/modules/dashboard/pages/DashboardPage'));
