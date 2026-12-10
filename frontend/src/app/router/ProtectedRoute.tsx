import { ShieldOff } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, Navigate, Outlet, useLocation } from 'react-router-dom';
import { ROUTES } from '@/app/router/routes';
import { LoadingState } from '@/components/feedback';
import { Button } from '@/components/ui';
import {
  hasAllPermissions,
  hasAnyPermission,
  hasPermission,
  sanitizeRedirectPath,
} from '@/modules/auth/utils/permissions';
import { useAuthStore } from '@/store/auth.store';

interface ProtectedRouteProps {
  requiredPermission?: string;
  requiredPermissions?: readonly string[];
  requireAll?: boolean;
  redirectTo?: string;
  children?: ReactNode;
}

function AccessDeniedView({ required }: { required: string }) {
  return (
    <div
      role="alert"
      className="flex min-h-[320px] flex-col items-center justify-center gap-4 rounded-lg border border-amber-200 bg-white p-8 text-center shadow-xs"
    >
      <div className="flex h-12 w-12 items-center justify-center rounded-full bg-amber-50 text-amber-600">
        <ShieldOff className="h-6 w-6" />
      </div>
      <div className="space-y-1">
        <h2 className="text-lg font-bold text-[#1E1F22]">Access Denied</h2>
        <p className="max-w-md text-sm text-[#5C5F66]">
          Your account does not currently have the required permission ({required}) to access this
          area.
        </p>
      </div>
      <Link to={ROUTES.DASHBOARD}>
        <Button variant="primary" size="sm">
          Return to Dashboard
        </Button>
      </Link>
    </div>
  );
}

export function ProtectedRoute({
  requiredPermission,
  requiredPermissions,
  requireAll = true,
  redirectTo = ROUTES.LOGIN,
  children,
}: ProtectedRouteProps) {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (status === 'unknown' || status === 'initializing') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F5] p-6">
        <div className="w-full max-w-md">
          <LoadingState label="Verifying authentication..." />
        </div>
      </div>
    );
  }

  if (status !== 'authenticated' || !user) {
    const safeFrom = sanitizeRedirectPath(`${location.pathname}${location.search}`);
    return <Navigate to={redirectTo} state={{ from: safeFrom }} replace />;
  }

  if (requiredPermission && !hasPermission(user, requiredPermission)) {
    return <AccessDeniedView required={requiredPermission} />;
  }

  if (requiredPermissions && requiredPermissions.length > 0) {
    const permitted = requireAll
      ? hasAllPermissions(user, requiredPermissions)
      : hasAnyPermission(user, requiredPermissions);
    if (!permitted) {
      return <AccessDeniedView required={requiredPermissions.join(', ')} />;
    }
  }

  return children ? <>{children}</> : <Outlet />;
}

export function PublicOnlyRoute() {
  const status = useAuthStore((s) => s.status);
  const user = useAuthStore((s) => s.user);
  const location = useLocation();

  if (status === 'unknown' || status === 'initializing') {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FAF9F5] p-6">
        <div className="w-full max-w-md">
          <LoadingState label="Checking active session..." />
        </div>
      </div>
    );
  }

  if (status === 'authenticated' && user) {
    const target = sanitizeRedirectPath((location.state as { from?: unknown } | null)?.from);
    return <Navigate to={target} replace />;
  }

  return <Outlet />;
}
