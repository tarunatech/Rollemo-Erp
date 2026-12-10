import { lazy } from 'react';

// Route-level code splitting: modules are downloaded only when their route is visited.
export const LazyDashboardPage = lazy(() => import('@/modules/dashboard/pages/DashboardPage'));
export const LazyLoginPage = lazy(() => import('@/modules/auth/pages/LoginPage'));
export const LazySessionsPage = lazy(() => import('@/modules/auth/pages/SessionsPage'));
