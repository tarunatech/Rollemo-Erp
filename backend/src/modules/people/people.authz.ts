import { and, eq } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { permissions, rolePermissions, roles, userRoles } from '../../database/schema/index.js';
import type { AuthenticatedUser } from '../../types/api.types.js';
import { ApiError } from '../../utils/ApiError.js';

export interface PeopleActorContext {
  userId: string;
  authenticatedUser?: AuthenticatedUser;
  ipAddress?: string | null;
  userAgent?: string | null;
}

export async function resolveActorPermissions(
  actor: PeopleActorContext | undefined,
  tx?: DbExecutor,
): Promise<Set<string>> {
  if (!actor || !actor.userId) {
    throw ApiError.unauthorized();
  }

  if (actor.authenticatedUser) {
    return new Set(actor.authenticatedUser.permissions);
  }

  const db = tx ?? getDb();
  const rows = await db
    .select({ key: permissions.key })
    .from(userRoles)
    .innerJoin(roles, and(eq(userRoles.roleId, roles.id), eq(roles.isActive, true)))
    .innerJoin(rolePermissions, eq(roles.id, rolePermissions.roleId))
    .innerJoin(permissions, and(eq(rolePermissions.permissionId, permissions.id), eq(permissions.isActive, true)))
    .where(eq(userRoles.userId, actor.userId));

  return new Set(rows.map((r) => r.key));
}

export async function assertActorHasAnyPermission(
  actor: PeopleActorContext | undefined,
  requiredPermissions: readonly string[],
  forbiddenMessage = 'Insufficient permissions to access People module resource',
  tx?: DbExecutor,
): Promise<Set<string>> {
  const permSet = await resolveActorPermissions(actor, tx);
  if (actor?.authenticatedUser?.roles.some((r) => r.code === 'SUPER_ADMIN')) {
    return permSet;
  }
  const hasMatch = requiredPermissions.some((p) => permSet.has(p));
  if (!hasMatch) {
    throw ApiError.forbidden(forbiddenMessage);
  }
  return permSet;
}
