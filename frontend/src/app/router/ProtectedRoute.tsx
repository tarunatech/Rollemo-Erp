import type { ReactNode } from 'react';
import { Navigate, Outlet } from 'react-router-dom';

interface ProtectedRouteProps {
  isAllowed?: boolean;
  redirectTo?: string;
  children?: ReactNode;
}

/**
 * Extensible route guard for future authentication & RBAC enforcement.
 * Defaults to allowing access until the Auth module is enabled.
 */
export function ProtectedRoute({
  isAllowed = true,
  redirectTo = '/login',
  children,
}: ProtectedRouteProps) {
  if (!isAllowed) {
    return <Navigate to={redirectTo} replace />;
  }

  return children ? <>{children}</> : <Outlet />;
}
