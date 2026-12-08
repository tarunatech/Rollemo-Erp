import { createBrowserRouter, Navigate } from 'react-router-dom';
import { RouteErrorBoundary } from '@/components/feedback';
import { MainLayout } from '@/layouts/MainLayout';
import { LazyDashboardPage } from './lazyPages';
import { ProtectedRoute } from './ProtectedRoute';
import { ROUTES } from './routes';

export const router = createBrowserRouter([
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
        ],
      },
    ],
  },
  {
    path: '*',
    element: <Navigate to={ROUTES.HOME} replace />,
  },
]);
