import { asc, eq, inArray, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import {
  permissions,
  rolePermissions,
  roles,
  userRoles,
} from '../../database/schema/index.js';

export interface RoleSummaryRecord {
  id: string;
  code: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  isActive: boolean;
  permissionCount: number;
  userCount: number;
  createdAt: Date;
  updatedAt: Date;
}

export interface PermissionRecord {
  id: string;
  key: string;
  module: string;
  resource: string;
  action: string;
  description: string | null;
  isActive: boolean;
}

export interface RoleDetailRecord extends Omit<RoleSummaryRecord, 'permissionCount' | 'userCount'> {
  permissions: PermissionRecord[];
}

export interface RbacAdminRepositoryContract {
  listRoles(tx?: DbExecutor): Promise<RoleSummaryRecord[]>;
  findRoleById(roleId: string, tx?: DbExecutor): Promise<RoleDetailRecord | null>;
  findRoleByCode(code: string, tx?: DbExecutor): Promise<{ id: string; code: string } | null>;
  createRole(
    input: { code: string; name: string; description?: string | null; isActive?: boolean },
    tx: DbExecutor,
  ): Promise<{ id: string; code: string; name: string; description: string | null; isSystem: boolean; isActive: boolean; createdAt: Date; updatedAt: Date }>;
  updateRole(
    roleId: string,
    input: { name?: string; description?: string | null; isActive?: boolean },
    tx: DbExecutor,
  ): Promise<{ id: string; code: string; name: string; description: string | null; isSystem: boolean; isActive: boolean; updatedAt: Date } | null>;
  replaceRolePermissions(
    roleId: string,
    permissionIds: readonly string[],
    tx: DbExecutor,
  ): Promise<void>;
  listPermissions(tx?: DbExecutor): Promise<PermissionRecord[]>;
  findPermissionsByIds(
    permissionIds: readonly string[],
    tx?: DbExecutor,
  ): Promise<PermissionRecord[]>;
}

export function createRbacAdminRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): RbacAdminRepositoryContract {
  return {
    async listRoles(tx?: DbExecutor): Promise<RoleSummaryRecord[]> {
      const executor = tx ?? getExecutor();
      const roleRows = await executor
        .select()
        .from(roles)
        .orderBy(asc(roles.name));

      const permCounts = await executor
        .select({
          roleId: rolePermissions.roleId,
          count: sql<number>`count(*)::int`,
        })
        .from(rolePermissions)
        .groupBy(rolePermissions.roleId);

      const userCounts = await executor
        .select({
          roleId: userRoles.roleId,
          count: sql<number>`count(*)::int`,
        })
        .from(userRoles)
        .groupBy(userRoles.roleId);

      const permCountMap = new Map(permCounts.map((r) => [r.roleId, r.count]));
      const userCountMap = new Map(userCounts.map((r) => [r.roleId, r.count]));

      return roleRows.map((r) => ({
        ...r,
        permissionCount: permCountMap.get(r.id) ?? 0,
        userCount: userCountMap.get(r.id) ?? 0,
      }));
    },

    async findRoleById(roleId: string, tx?: DbExecutor): Promise<RoleDetailRecord | null> {
      const executor = tx ?? getExecutor();
      const [role] = await executor
        .select()
        .from(roles)
        .where(eq(roles.id, roleId))
        .limit(1);
      if (!role) return null;

      const permRows = await executor
        .select({
          id: permissions.id,
          key: permissions.key,
          module: permissions.module,
          resource: permissions.resource,
          action: permissions.action,
          description: permissions.description,
          isActive: permissions.isActive,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(eq(rolePermissions.roleId, roleId))
        .orderBy(asc(permissions.module), asc(permissions.key));

      return {
        ...role,
        permissions: permRows,
      };
    },

    async findRoleByCode(code: string, tx?: DbExecutor) {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select({ id: roles.id, code: roles.code })
        .from(roles)
        .where(eq(roles.code, code.trim().toUpperCase()))
        .limit(1);
      return row ?? null;
    },

    async createRole(input, tx: DbExecutor) {
      const [created] = await tx
        .insert(roles)
        .values({
          code: input.code.trim().toUpperCase(),
          name: input.name.trim(),
          description: input.description ?? null,
          isSystem: false,
          isActive: input.isActive ?? true,
        })
        .returning();
      return created;
    },

    async updateRole(roleId, input, tx: DbExecutor) {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (input.name !== undefined) updates.name = input.name.trim();
      if (input.description !== undefined) updates.description = input.description;
      if (input.isActive !== undefined) updates.isActive = input.isActive;

      const [updated] = await tx
        .update(roles)
        .set(updates)
        .where(eq(roles.id, roleId))
        .returning();
      return updated ?? null;
    },

    async replaceRolePermissions(
      roleId: string,
      permissionIds: readonly string[],
      tx: DbExecutor,
    ): Promise<void> {
      await tx.delete(rolePermissions).where(eq(rolePermissions.roleId, roleId));
      if (permissionIds.length > 0) {
        await tx.insert(rolePermissions).values(
          Array.from(new Set(permissionIds)).map((permissionId) => ({
            roleId,
            permissionId,
          })),
        );
      }
    },

    async listPermissions(tx?: DbExecutor): Promise<PermissionRecord[]> {
      const executor = tx ?? getExecutor();
      return executor
        .select({
          id: permissions.id,
          key: permissions.key,
          module: permissions.module,
          resource: permissions.resource,
          action: permissions.action,
          description: permissions.description,
          isActive: permissions.isActive,
        })
        .from(permissions)
        .orderBy(asc(permissions.module), asc(permissions.key));
    },

    async findPermissionsByIds(
      permissionIds: readonly string[],
      tx?: DbExecutor,
    ): Promise<PermissionRecord[]> {
      if (permissionIds.length === 0) return [];
      const executor = tx ?? getExecutor();
      return executor
        .select({
          id: permissions.id,
          key: permissions.key,
          module: permissions.module,
          resource: permissions.resource,
          action: permissions.action,
          description: permissions.description,
          isActive: permissions.isActive,
        })
        .from(permissions)
        .where(inArray(permissions.id, Array.from(new Set(permissionIds))));
    },
  };
}

export const rbacAdminRepository = createRbacAdminRepository();
