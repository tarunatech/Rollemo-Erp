import { and, desc, eq, ilike, inArray, or, sql } from 'drizzle-orm';
import { getDb, type DbExecutor } from '../../database/index.js';
import { normalizeEmail } from '../../database/rbac.utils.js';
import {
  employeeProfiles,
  permissions,
  rolePermissions,
  roles,
  userRoles,
  users,
} from '../../database/schema/index.js';
import type { AssignedRoleSummary, PaginationMeta, UserStatus } from '../../types/api.types.js';

export interface AdminUserListFilters {
  page: number;
  limit: number;
  search?: string;
  status?: UserStatus;
  roleId?: string;
}

export interface AdminUserSummary {
  id: string;
  email: string;
  status: UserStatus;
  lastLoginAt: Date | null;
  passwordChangedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  employeeProfile: {
    id: string;
    employeeCode: string;
    firstName: string;
    lastName: string;
    department: string | null;
    designation: string | null;
  } | null;
  roles: AssignedRoleSummary[];
}

export interface UserAdminRepositoryContract {
  listUsers(
    filters: AdminUserListFilters,
    tx?: DbExecutor,
  ): Promise<{ items: AdminUserSummary[]; meta: PaginationMeta }>;
  findByIdBasic(
    userId: string,
    tx?: DbExecutor,
  ): Promise<{
    id: string;
    email: string;
    status: UserStatus;
    lastLoginAt: Date | null;
    passwordChangedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
  } | null>;
  createUser(
    input: { email: string; passwordHash: string; status: UserStatus },
    tx: DbExecutor,
  ): Promise<{
    id: string;
    email: string;
    status: UserStatus;
    createdAt: Date;
    updatedAt: Date;
  }>;
  updateUser(
    userId: string,
    input: { email?: string; status?: UserStatus },
    tx: DbExecutor,
  ): Promise<{
    id: string;
    email: string;
    status: UserStatus;
    updatedAt: Date;
  } | null>;
  replaceUserRoles(
    userId: string,
    roleIds: readonly string[],
    assignedBy: string,
    tx: DbExecutor,
  ): Promise<void>;
  countActiveSuperAdminsExcluding(excludeUserId: string, tx?: DbExecutor): Promise<number>;
  findRolesByIds(
    roleIds: readonly string[],
    tx?: DbExecutor,
  ): Promise<Array<{ id: string; code: string; name: string; isSystem: boolean; isActive: boolean }>>;
  findRolePermissionsByRoleIds?(
    roleIds: readonly string[],
    tx?: DbExecutor,
  ): Promise<Map<string, string[]>>;
}

export function createUserAdminRepository(
  getExecutor: () => DbExecutor = () => getDb(),
): UserAdminRepositoryContract {
  return {
    async listUsers(
      filters: AdminUserListFilters,
      tx?: DbExecutor,
    ): Promise<{ items: AdminUserSummary[]; meta: PaginationMeta }> {
      const executor = tx ?? getExecutor();
      const conditions = [];

      if (filters.status) {
        conditions.push(eq(users.status, filters.status));
      }

      if (filters.roleId) {
        const userIdsWithRole = executor
          .select({ userId: userRoles.userId })
          .from(userRoles)
          .where(eq(userRoles.roleId, filters.roleId));
        conditions.push(inArray(users.id, userIdsWithRole));
      }

      if (filters.search) {
        const pattern = `%${filters.search}%`;
        conditions.push(
          or(
            ilike(users.email, pattern),
            ilike(employeeProfiles.firstName, pattern),
            ilike(employeeProfiles.lastName, pattern),
            ilike(employeeProfiles.employeeCode, pattern),
          ),
        );
      }

      const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
      const offset = (filters.page - 1) * filters.limit;

      const [countRow] = await executor
        .select({ total: sql<number>`count(*)::int` })
        .from(users)
        .leftJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
        .where(whereClause);

      const total = countRow?.total ?? 0;

      const userRows = await executor
        .select({
          id: users.id,
          email: users.email,
          status: users.status,
          lastLoginAt: users.lastLoginAt,
          passwordChangedAt: users.passwordChangedAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
          empId: employeeProfiles.id,
          empCode: employeeProfiles.employeeCode,
          empFirstName: employeeProfiles.firstName,
          empLastName: employeeProfiles.lastName,
          empDepartment: employeeProfiles.department,
          empDesignation: employeeProfiles.designation,
        })
        .from(users)
        .leftJoin(employeeProfiles, eq(employeeProfiles.userId, users.id))
        .where(whereClause)
        .orderBy(desc(users.createdAt))
        .limit(filters.limit)
        .offset(offset);

      const userIds = userRows.map((u) => u.id);
      const rolesByUserId = new Map<string, AssignedRoleSummary[]>();

      if (userIds.length > 0) {
        const roleRows = await executor
          .select({
            userId: userRoles.userId,
            roleId: roles.id,
            roleCode: roles.code,
            roleName: roles.name,
          })
          .from(userRoles)
          .innerJoin(roles, eq(roles.id, userRoles.roleId))
          .where(inArray(userRoles.userId, userIds));

        for (const r of roleRows) {
          const list = rolesByUserId.get(r.userId) ?? [];
          list.push({ id: r.roleId, code: r.roleCode, name: r.roleName });
          rolesByUserId.set(r.userId, list);
        }
      }

      const items: AdminUserSummary[] = userRows.map((u) => ({
        id: u.id,
        email: u.email,
        status: u.status,
        lastLoginAt: u.lastLoginAt,
        passwordChangedAt: u.passwordChangedAt,
        createdAt: u.createdAt,
        updatedAt: u.updatedAt,
        employeeProfile: u.empId
          ? {
              id: u.empId,
              employeeCode: u.empCode!,
              firstName: u.empFirstName!,
              lastName: u.empLastName!,
              department: u.empDepartment,
              designation: u.empDesignation,
            }
          : null,
        roles: rolesByUserId.get(u.id) ?? [],
      }));

      return {
        items,
        meta: {
          page: filters.page,
          limit: filters.limit,
          total,
          totalPages: Math.max(1, Math.ceil(total / filters.limit)),
        },
      };
    },

    async findByIdBasic(userId: string, tx?: DbExecutor) {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select({
          id: users.id,
          email: users.email,
          status: users.status,
          lastLoginAt: users.lastLoginAt,
          passwordChangedAt: users.passwordChangedAt,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1);
      return row ?? null;
    },

    async createUser(
      input: { email: string; passwordHash: string; status: UserStatus },
      tx: DbExecutor,
    ) {
      const [inserted] = await tx
        .insert(users)
        .values({
          email: normalizeEmail(input.email),
          passwordHash: input.passwordHash,
          status: input.status,
          passwordChangedAt: new Date(),
        })
        .returning({
          id: users.id,
          email: users.email,
          status: users.status,
          createdAt: users.createdAt,
          updatedAt: users.updatedAt,
        });
      return inserted;
    },

    async updateUser(
      userId: string,
      input: { email?: string; status?: UserStatus },
      tx: DbExecutor,
    ) {
      const updates: Record<string, unknown> = { updatedAt: new Date() };
      if (input.email !== undefined) {
        updates.email = normalizeEmail(input.email);
      }
      if (input.status !== undefined) {
        updates.status = input.status;
      }

      const [updated] = await tx
        .update(users)
        .set(updates)
        .where(eq(users.id, userId))
        .returning({
          id: users.id,
          email: users.email,
          status: users.status,
          updatedAt: users.updatedAt,
        });
      return updated ?? null;
    },

    async replaceUserRoles(
      userId: string,
      roleIds: readonly string[],
      assignedBy: string,
      tx: DbExecutor,
    ): Promise<void> {
      await tx.delete(userRoles).where(eq(userRoles.userId, userId));
      if (roleIds.length > 0) {
        await tx.insert(userRoles).values(
          Array.from(new Set(roleIds)).map((roleId) => ({
            userId,
            roleId,
            assignedBy,
          })),
        );
      }
    },

    async countActiveSuperAdminsExcluding(excludeUserId: string, tx?: DbExecutor): Promise<number> {
      const executor = tx ?? getExecutor();
      const [row] = await executor
        .select({ total: sql<number>`count(distinct ${users.id})::int` })
        .from(users)
        .innerJoin(userRoles, eq(userRoles.userId, users.id))
        .innerJoin(roles, eq(roles.id, userRoles.roleId))
        .where(
          and(
            eq(users.status, 'ACTIVE'),
            eq(roles.code, 'SUPER_ADMIN'),
            eq(roles.isActive, true),
            sql`${users.id} <> ${excludeUserId}`,
          ),
        );
      return row?.total ?? 0;
    },

    async findRolesByIds(roleIds: readonly string[], tx?: DbExecutor) {
      if (roleIds.length === 0) return [];
      const executor = tx ?? getExecutor();
      return executor
        .select({
          id: roles.id,
          code: roles.code,
          name: roles.name,
          isSystem: roles.isSystem,
          isActive: roles.isActive,
        })
        .from(roles)
        .where(inArray(roles.id, Array.from(new Set(roleIds))));
    },

    async findRolePermissionsByRoleIds(roleIds: readonly string[], tx?: DbExecutor) {
      const result = new Map<string, string[]>();
      if (roleIds.length === 0) return result;
      const executor = tx ?? getExecutor();
      const rows = await executor
        .select({
          roleId: rolePermissions.roleId,
          permissionKey: permissions.key,
        })
        .from(rolePermissions)
        .innerJoin(permissions, eq(permissions.id, rolePermissions.permissionId))
        .where(inArray(rolePermissions.roleId, Array.from(new Set(roleIds))));
      for (const row of rows) {
        const current = result.get(row.roleId) ?? [];
        current.push(row.permissionKey);
        result.set(row.roleId, current);
      }
      return result;
    },
  };
}

export const userAdminRepository = createUserAdminRepository();
