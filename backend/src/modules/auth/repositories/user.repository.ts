import { and, eq, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../../database/index.js';
import { normalizeEmail, resolveEffectivePermissions } from '../../../database/rbac.utils.js';
import {
  employeeProfiles,
  permissions,
  rolePermissions,
  roles,
  userRoles,
  users,
} from '../../../database/schema/index.js';
import type {
  AssignedRoleSummary,
  AuthenticatedUser,
  UserStatus,
} from '../../../types/api.types.js';

export interface AuthUserRecord {
  id: string;
  email: string;
  passwordHash: string;
  status: UserStatus;
  lastLoginAt: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

export interface UserRepositoryContract {
  findByNormalizedEmail(email: string, tx?: DbExecutor): Promise<AuthUserRecord | null>;
  findAuthoritativeContextById(userId: string, tx?: DbExecutor): Promise<AuthenticatedUser | null>;
  updateLastLogin(userId: string, at: Date, tx?: DbExecutor): Promise<void>;
  updatePasswordHash(
    userId: string,
    passwordHash: string,
    changedAt: Date,
    tx?: DbExecutor,
  ): Promise<void>;
}

interface AuthoritativeRoleRow {
  userId: string;
  email: string;
  status: UserStatus;
  employeeProfileId: string | null;
  roleId: string | null;
  roleCode: string | null;
  roleName: string | null;
  roleIsActive: boolean | null;
  permissionKey: string | null;
  permissionIsActive: boolean | null;
}

/**
 * Pure builder translating relational user/role/permission join rows into an
 * authoritative AuthenticatedUser with unioned, deduplicated permissions.
 */
export function assembleAuthoritativeUserContext(
  rows: readonly AuthoritativeRoleRow[],
): AuthenticatedUser | null {
  const first = rows[0];
  if (!first) {
    return null;
  }

  const roleMap = new Map<
    string,
    {
      roleId: string;
      roleCode: string;
      roleName: string;
      roleIsActive: boolean;
      permissions: Array<{ key: string; isActive: boolean }>;
    }
  >();

  for (const row of rows) {
    if (!row.roleId || !row.roleCode || !row.roleName || row.roleIsActive === null) {
      continue;
    }

    let entry = roleMap.get(row.roleId);
    if (!entry) {
      entry = {
        roleId: row.roleId,
        roleCode: row.roleCode,
        roleName: row.roleName,
        roleIsActive: row.roleIsActive,
        permissions: [],
      };
      roleMap.set(row.roleId, entry);
    }

    if (row.permissionKey && row.permissionIsActive !== null) {
      entry.permissions.push({
        key: row.permissionKey,
        isActive: row.permissionIsActive,
      });
    }
  }

  const assignedRoles = Array.from(roleMap.values());
  const effectivePermissions = resolveEffectivePermissions({
    userStatus: first.status,
    assignedRoles,
  });

  const activeRoles: AssignedRoleSummary[] =
    first.status === 'ACTIVE'
      ? assignedRoles
          .filter((r) => r.roleIsActive)
          .map((r) => ({ id: r.roleId, code: r.roleCode, name: r.roleName }))
      : [];

  return {
    id: first.userId,
    email: first.email,
    status: first.status,
    employeeProfileId: first.employeeProfileId,
    roles: activeRoles,
    permissions: effectivePermissions,
  };
}

export function createUserRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): UserRepositoryContract {
  return {
    async findByNormalizedEmail(email: string, tx?: DbExecutor): Promise<AuthUserRecord | null> {
      const normalized = normalizeEmail(email);
      if (!normalized) {
        return null;
      }

      const executor = tx ?? getExecutor();
      const rows = await executor
        .select({
          id: users.id,
          email: users.email,
          passwordHash: users.passwordHash,
          status: users.status,
          lastLoginAt: users.lastLoginAt,
          passwordChangedAt: users.passwordChangedAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(sql`lower(${users.email}) = ${normalized}`)
        .limit(1);

      return rows[0] ?? null;
    },

    async findAuthoritativeContextById(
      userId: string,
      tx?: DbExecutor,
    ): Promise<AuthenticatedUser | null> {
      const executor = tx ?? getExecutor();
      const rows = await executor
        .select({
          userId: users.id,
          email: users.email,
          status: users.status,
          employeeProfileId: employeeProfiles.id,
          roleId: roles.id,
          roleCode: roles.code,
          roleName: roles.name,
          roleIsActive: roles.isActive,
          permissionKey: permissions.key,
          permissionIsActive: permissions.isActive,
        })
        .from(users)
        .leftJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
        .leftJoin(userRoles, eq(userRoles.userId, users.id))
        .leftJoin(roles, and(eq(roles.id, userRoles.roleId), eq(roles.isActive, true)))
        .leftJoin(rolePermissions, eq(rolePermissions.roleId, roles.id))
        .leftJoin(
          permissions,
          and(eq(permissions.id, rolePermissions.permissionId), eq(permissions.isActive, true)),
        )
        .where(eq(users.id, userId));

      return assembleAuthoritativeUserContext(rows);
    },

    async updateLastLogin(userId: string, at: Date, tx?: DbExecutor): Promise<void> {
      const executor = tx ?? getExecutor();
      await executor
        .update(users)
        .set({ lastLoginAt: at, updatedAt: at })
        .where(eq(users.id, userId));
    },

    async updatePasswordHash(
      userId: string,
      passwordHash: string,
      changedAt: Date,
      tx?: DbExecutor,
    ): Promise<void> {
      const executor = tx ?? getExecutor();
      await executor
        .update(users)
        .set({ passwordHash, passwordChangedAt: changedAt, updatedAt: changedAt })
        .where(eq(users.id, userId));
    },
  };
}

export const userRepository = createUserRepository();
