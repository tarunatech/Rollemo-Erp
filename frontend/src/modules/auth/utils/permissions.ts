import { ROUTES } from '@/app/router/routes';
import type { AuthenticatedUser } from '@/types/api.types';

export function isSuperAdminUser(
  user: Pick<AuthenticatedUser, 'roles'> | null | undefined,
): boolean {
  return Boolean(user?.roles?.some((role) => role.code === 'SUPER_ADMIN'));
}

export function hasPermission(
  user: Pick<AuthenticatedUser, 'status' | 'permissions'> | null | undefined,
  permissionKey: string,
): boolean {
  if (!user || user.status !== 'ACTIVE' || !permissionKey) {
    return false;
  }
  return user.permissions.includes(permissionKey);
}

export function hasAnyPermission(
  user: Pick<AuthenticatedUser, 'status' | 'permissions'> | null | undefined,
  permissionKeys: readonly string[],
): boolean {
  if (!user || user.status !== 'ACTIVE' || permissionKeys.length === 0) {
    return false;
  }
  return permissionKeys.some((key) => user.permissions.includes(key));
}

export function hasAllPermissions(
  user: Pick<AuthenticatedUser, 'status' | 'permissions'> | null | undefined,
  permissionKeys: readonly string[],
): boolean {
  if (!user || user.status !== 'ACTIVE' || permissionKeys.length === 0) {
    return false;
  }
  return permissionKeys.every((key) => user.permissions.includes(key));
}

/**
 * Ensures post-login redirects only target safe in-app relative paths
 * and never redirect back onto `/login` or to external protocols (`//...`, `http://...`).
 */
export function sanitizeRedirectPath(candidate: unknown): string {
  if (typeof candidate !== 'string') {
    return ROUTES.DASHBOARD;
  }
  const trimmed = candidate.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//') || trimmed.startsWith('/\\')) {
    return ROUTES.DASHBOARD;
  }
  if (trimmed === ROUTES.LOGIN || trimmed.startsWith(`${ROUTES.LOGIN}?`)) {
    return ROUTES.DASHBOARD;
  }
  return trimmed;
}
